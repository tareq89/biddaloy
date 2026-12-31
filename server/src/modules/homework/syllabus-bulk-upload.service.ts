import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AuditAction,
  Permission,
  SyllabusTopicStatus,
  UserRole,
  hasTenantScope,
  roleHasPermission,
} from '@biddaloy/shared';
import { assertYearOpen } from '../../common/utils/year-open.guard';
import type { RequestContext } from '../../common/request-context.util';
import { assertDemoRowLimit } from '../demo/demo-row-limit';
import { AcademicYear } from '../academics/entities/academic-year.entity';
import { Class } from '../academics/entities/class.entity';
import { Subject } from '../academics/entities/subject.entity';
import { AuditService } from '../audit/audit.service';
import { ImportStagingService } from '../bulk-import/import-staging.service';
import type { BulkImportErrorDto } from '../bulk-import/dto/bulk-import.dto';
import { TeacherScopeService } from '../classes/teacher-scope.service';
import { SyllabusTopic } from './entities/syllabus-topic.entity';
import { ParsedRow, parseSpreadsheet } from './syllabus-bulk-upload.parser';
import {
  SyllabusBulkUploadResultDto,
  SyllabusBulkUploadRowDto,
  SyllabusBulkUploadValidateResultDto,
} from './dto/syllabus-bulk-upload.dto';

const STAGING_KIND = 'syllabus-topics';

/** A row problem. Carries the column and a code, never the cell's value. */
class RowError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly column: string | null = null,
  ) {
    super(message);
  }
}

interface StagedRow {
  rowNumber: number;
  classId: string;
  subjectId: string;
  name: string;
  description: string | null;
}

interface StagedUpload {
  rows: StagedRow[];
  hardErrorCount: number;
}

/** Name → id; `null` marks a name that more than one record has. */
type NameLookup = Map<string, string | null>;

const addName = (lookup: NameLookup, name: string, id: string) => {
  const existing = lookup.get(name);
  lookup.set(name, existing === undefined || existing === id ? id : null);
};

const pairOf = (r: { classId: string; subjectId: string }) => `${r.classId}|${r.subjectId}`;
/** Duplicate rule: same class and subject, name compared trimmed and case-insensitive. */
const nameKey = (name: string) => name.trim().toLowerCase();

@Injectable()
export class SyllabusBulkUploadService {
  constructor(
    @InjectRepository(SyllabusTopic)
    private readonly topicRepo: Repository<SyllabusTopic>,
    @InjectRepository(Class)
    private readonly classRepo: Repository<Class>,
    @InjectRepository(Subject)
    private readonly subjectRepo: Repository<Subject>,
    @InjectRepository(AcademicYear)
    private readonly academicYearRepo: Repository<AcademicYear>,
    @Inject(ImportStagingService) private readonly staging: ImportStagingService,
    private readonly teacherScope: TeacherScopeService,
    private readonly auditService: AuditService,
  ) {}

  /** Checks the file and stages the good rows. Writes nothing to the database. */
  async validate(
    file: Express.Multer.File | undefined,
    tenantId: string,
    userId: string,
    role: string,
  ): Promise<SyllabusBulkUploadValidateResultDto> {
    if (!file) throw new BadRequestException('No file uploaded');
    const parsedRows = await parseSpreadsheet(file.buffer, file.originalname);
    assertDemoRowLimit(parsedRows.length);

    const classes = await this.buildClassLookup(tenantId);
    const subjects = await this.buildSubjectLookup(tenantId);
    const access = new Map<string, boolean>();
    /** Per (class, subject): names already in the database or earlier in the file. */
    const taken = new Map<string, Set<string>>();

    const errors: BulkImportErrorDto[] = [];
    const rows: StagedRow[] = [];
    const preview: SyllabusBulkUploadValidateResultDto['preview'] = [];

    for (const parsed of parsedRows) {
      try {
        const { row, className, subjectName } = await this.readRow(parsed, classes, subjects);
        const pair = pairOf(row);

        // Access before duplicates: an outsider must not learn which names exist.
        let allowed = access.get(pair);
        if (allowed === undefined) {
          allowed = await this.canWrite(role, userId, tenantId, row);
          access.set(pair, allowed);
        }
        if (!allowed) {
          throw new RowError('You do not teach this class and subject', 'NO_ACCESS', 'subject');
        }

        let names = taken.get(pair);
        if (!names) {
          names = await this.existingNames(this.topicRepo.manager, tenantId, row);
          taken.set(pair, names);
        }
        if (names.has(nameKey(row.name))) {
          throw new RowError(
            'This topic is already there for this class and subject',
            'DUPLICATE_TOPIC',
            'name',
          );
        }
        names.add(nameKey(row.name));

        rows.push(row);
        preview.push({
          row: row.rowNumber,
          class: className,
          subject: subjectName,
          name: row.name,
        });
      } catch (err) {
        if (!(err instanceof RowError)) throw err;
        errors.push({
          row: parsed.rowNumber,
          column: err.column,
          severity: 'error',
          code: err.code,
          message: err.message,
        });
      }
    }

    const payload: StagedUpload = { rows, hardErrorCount: errors.length };
    const { stagingId, expiresAt } = await this.staging.stage(
      tenantId,
      userId,
      payload,
      undefined,
      STAGING_KIND,
    );

    return {
      staging_id: stagingId,
      expires_at: expiresAt,
      rows_to_create: rows.length,
      preview: preview.slice(0, 20),
      errors,
      hard_error_count: errors.length,
    };
  }

  /** Uses the staged rows once (a second call is a 404). All rows are written, or none. */
  async commit(
    stagingId: string,
    tenantId: string,
    userId: string,
    role: string,
    context: RequestContext = { ip: null, userAgent: null },
  ): Promise<SyllabusBulkUploadResultDto> {
    const staged = await this.staging.consume<StagedUpload>(
      tenantId,
      userId,
      stagingId,
      STAGING_KIND,
    );
    if (!staged) {
      throw new NotFoundException(
        'No staged upload found for this id. It may have expired or already been committed.',
      );
    }
    assertDemoRowLimit(staged.rows.length);
    if (staged.hardErrorCount > 0) {
      throw new ConflictException(
        'This staged upload had validation errors and cannot be committed. Re-validate the file first.',
      );
    }

    // Sorted, so two commits take the advisory locks in one order.
    const pairs = [...new Map(staged.rows.map((r) => [pairOf(r), r])).entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, row]) => row);

    // The teacher's assignment may have changed since validate.
    for (const pair of pairs) {
      if (!(await this.canWrite(role, userId, tenantId, pair))) {
        throw new ForbiddenException({
          message: 'You can only change syllabus topics of a class and subject you teach.',
          details: { code: 'SYLLABUS_OUT_OF_SCOPE' },
        });
      }
    }

    const ids = await this.topicRepo.manager.transaction(async (manager) => {
      await this.assertTargetsWritable(manager, tenantId, pairs);

      const taken = new Map<string, Set<string>>();
      const sequence = new Map<string, number>();
      for (const pair of pairs) {
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          `syllabus:${tenantId}|${pairOf(pair)}`,
        ]);
        taken.set(pairOf(pair), await this.existingNames(manager, tenantId, pair));
        const [{ max }]: { max: number }[] = await manager.query(
          `SELECT COALESCE(MAX(sequence), 0)::int AS max FROM syllabus_topics
            WHERE tenant_id = $1 AND class_id = $2 AND subject_id = $3`,
          [tenantId, pair.classId, pair.subjectId],
        );
        sequence.set(pairOf(pair), max);
      }

      const duplicates = staged.rows
        .filter((r) => taken.get(pairOf(r))!.has(nameKey(r.name)))
        .map((r) => r.rowNumber);
      if (duplicates.length > 0) {
        throw new ConflictException({
          message: 'Some topics were added after this file was checked. Check the file again.',
          details: { code: 'SYLLABUS_TOPIC_DUPLICATE', rows: duplicates },
        });
      }

      const repo = manager.getRepository(SyllabusTopic);
      const created: string[] = [];
      for (const row of staged.rows) {
        const next = sequence.get(pairOf(row))! + 1;
        sequence.set(pairOf(row), next);
        const saved = await repo.save(
          repo.create({
            class_id: row.classId,
            subject_id: row.subjectId,
            name: row.name,
            description: row.description,
            sequence: next,
            status: SyllabusTopicStatus.PLANNED,
            tenant_id: tenantId,
          }),
        );
        await this.auditService.record(
          {
            action: AuditAction.CREATE,
            entity_type: 'SyllabusTopic',
            entity_id: saved.id,
            tenant_id: tenantId,
            performed_by_user_id: userId,
            ip_address: context.ip,
            user_agent: context.userAgent,
            old_values: null,
            new_values: {
              name: saved.name,
              class_id: saved.class_id,
              subject_id: saved.subject_id,
            },
          },
          manager,
        );
        created.push(saved.id);
      }
      return created;
    });

    return { total_rows: staged.rows.length, success_count: ids.length, created_topic_ids: ids };
  }

  /** Classes and subjects still exist in this tenant, and no class is in a closed year. */
  private async assertTargetsWritable(
    manager: EntityManager,
    tenantId: string,
    pairs: StagedRow[],
  ): Promise<void> {
    const classIds = [...new Set(pairs.map((p) => p.classId))];
    const subjectIds = [...new Set(pairs.map((p) => p.subjectId))];
    const classes = await manager.getRepository(Class).find({
      where: { id: In(classIds), tenant_id: tenantId, deleted_at: IsNull() },
    });
    const subjects = await manager.getRepository(Subject).count({
      where: { id: In(subjectIds), tenant_id: tenantId, deleted_at: IsNull() },
    });
    if (classes.length !== classIds.length || subjects !== subjectIds.length) {
      throw new ConflictException(
        'A class or subject in this file no longer exists. Check the file again.',
      );
    }
    for (const yearId of [...new Set(classes.map((c) => c.academic_year_id))].sort()) {
      await assertYearOpen(manager, tenantId, yearId);
    }
  }

  /** Same rule as `SyllabusService.assertCanWrite` (66.0 D16). */
  private async canWrite(
    role: string,
    userId: string,
    tenantId: string,
    { classId, subjectId }: { classId: string; subjectId: string },
  ): Promise<boolean> {
    if (hasTenantScope(role) && roleHasPermission(role, Permission.SYLLABUS_MANAGE)) return true;
    return (
      role === UserRole.TEACHER &&
      this.teacherScope.teachesSubjectInClass({ userId, tenantId, classId, subjectId })
    );
  }

  private async existingNames(
    manager: EntityManager,
    tenantId: string,
    { classId, subjectId }: { classId: string; subjectId: string },
  ): Promise<Set<string>> {
    const topics = await manager.getRepository(SyllabusTopic).find({
      select: { name: true },
      where: { tenant_id: tenantId, class_id: classId, subject_id: subjectId },
    });
    return new Set(topics.map((t) => nameKey(t.name)));
  }

  private async readRow(
    parsed: ParsedRow,
    classes: NameLookup,
    subjects: NameLookup,
  ): Promise<{ row: StagedRow; className: string; subjectName: string }> {
    const dto = plainToInstance(
      SyllabusBulkUploadRowDto,
      Object.fromEntries(Object.entries(parsed.values).map(([k, v]) => [k, v || undefined])),
    );
    const [failed] = await validate(dto);
    if (failed) {
      const constraints = failed.constraints ?? {};
      if ('isNotEmpty' in constraints) {
        throw new RowError('This cell is empty but required', 'MISSING_FIELD', failed.property);
      }
      if ('maxLength' in constraints) {
        throw new RowError('This text is too long', 'TOO_LONG', failed.property);
      }
      throw new RowError('This row is not valid', 'ROW_INVALID', failed.property);
    }
    // Sanitizing can leave only spaces.
    const name = dto.name.trim();
    if (!name) throw new RowError('This cell is empty but required', 'MISSING_FIELD', 'name');

    const classId = classes.get(dto.class);
    if (classId === null) {
      throw new RowError('More than one class has this name', 'CLASS_AMBIGUOUS', 'class');
    }
    if (!classId) {
      throw new RowError(
        'No class with this name for the current academic year',
        'CLASS_NOT_FOUND',
        'class',
      );
    }
    const subjectId = subjects.get(dto.subject);
    if (subjectId === null) {
      throw new RowError('More than one subject has this name', 'SUBJECT_AMBIGUOUS', 'subject');
    }
    if (!subjectId) {
      throw new RowError('No subject with this name', 'SUBJECT_NOT_FOUND', 'subject');
    }

    return {
      row: {
        rowNumber: parsed.rowNumber,
        classId,
        subjectId,
        name,
        description: dto.description || null,
      },
      className: dto.class,
      subjectName: dto.subject,
    };
  }

  private async buildClassLookup(tenantId: string): Promise<NameLookup> {
    const year = await this.academicYearRepo.findOne({
      where: { tenant_id: tenantId, is_current: true, deleted_at: IsNull() },
    });
    if (!year) {
      throw new BadRequestException('No current academic year configured for this tenant');
    }
    const lookup: NameLookup = new Map();
    for (const c of await this.classRepo.find({
      where: { tenant_id: tenantId, academic_year_id: year.id, deleted_at: IsNull() },
    })) {
      addName(lookup, c.name, c.id);
    }
    return lookup;
  }

  private async buildSubjectLookup(tenantId: string): Promise<NameLookup> {
    const lookup: NameLookup = new Map();
    for (const s of await this.subjectRepo.find({
      where: { tenant_id: tenantId, deleted_at: IsNull() },
    })) {
      addName(lookup, s.name_en, s.id);
      if (s.name_bn) addName(lookup, s.name_bn, s.id);
    }
    return lookup;
  }
}
