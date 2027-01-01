import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { StudyPlan } from '../study-plans/entities/study-plan.entity';
import { PlanScheduleService } from '../study-plans/plan-schedule.service';
import { StudyPlanDashboardService } from '../study-plans/study-plan-dashboard.service';
import { localToday } from '../attendance/attendance-policy.util';
import { SchoolsService } from '../schools/schools.service';
import {
  AuditAction,
  Permission,
  SyllabusTopicStatus,
  UserRole,
  hasTenantScope,
  roleHasPermission,
} from '@biddaloy/shared';
import { SyllabusTopic } from './entities/syllabus-topic.entity';
import { Class } from '../academics/entities/class.entity';
import { AcademicYear } from '../academics/entities/academic-year.entity';
import type { SyllabusProgressWidgetDto, SyllabusVsPlanDto } from './dto/homework-dashboard.dto';
import { Subject } from '../academics/entities/subject.entity';
import {
  CreateSyllabusTopicDto,
  UpdateSyllabusTopicDto,
  ReorderSyllabusTopicItemDto,
} from './dto/syllabus.dto';
import { TeacherScopeService } from '../classes/teacher-scope.service';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../../common/request-context.util';

@Injectable()
export class SyllabusService {
  constructor(
    @InjectRepository(SyllabusTopic)
    private readonly repo: Repository<SyllabusTopic>,
    @InjectRepository(Class)
    private readonly classRepo: Repository<Class>,
    @InjectRepository(Subject)
    private readonly subjectRepo: Repository<Subject>,
    private readonly auditService: AuditService,
    private readonly teacherScope: TeacherScopeService,
    @InjectRepository(StudyPlan)
    private readonly planRepo: Repository<StudyPlan>,
    private readonly planSchedule: PlanScheduleService,
    private readonly planDashboard: StudyPlanDashboardService,
    private readonly schools: SchoolsService,
  ) {}

  /**
   * [8.10.7.2.05] Done / in-progress / total topics per class of the current
   * academic year, one query. Classes with no topics are left out. Class order
   * is the class picker's (`name ASC`).
   */
  async progressByClass(
    tenantId: string,
    /** Passed in by `syllabusVsPlan`, which needs the same map, so it is computed once. */
    expectedByClass?: ReturnType<StudyPlanDashboardService['expectedByClass']>,
  ): Promise<SyllabusProgressWidgetDto> {
    const rows = await this.repo
      .createQueryBuilder('st')
      .innerJoin(
        Class,
        'c',
        'c.id = st.class_id AND c.tenant_id = :tenantId AND c.deleted_at IS NULL',
      )
      .innerJoin(
        AcademicYear,
        'ay',
        'ay.id = c.academic_year_id AND ay.tenant_id = :tenantId AND ay.is_current = true',
      )
      .select('c.id', 'class_id')
      .addSelect('c.name', 'class_name')
      .addSelect(`COUNT(*) FILTER (WHERE st.status = :done)`, 'done')
      .addSelect(`COUNT(*) FILTER (WHERE st.status = :inProgress)`, 'in_progress')
      .addSelect('COUNT(*)', 'total')
      .where('st.tenant_id = :tenantId')
      .groupBy('c.id')
      .addGroupBy('c.name')
      .orderBy('c.name', 'ASC')
      .addOrderBy('c.id', 'ASC')
      .setParameters({
        tenantId,
        done: SyllabusTopicStatus.DONE,
        inProgress: SyllabusTopicStatus.IN_PROGRESS,
      })
      .getRawMany<{
        class_id: string;
        class_name: string;
        done: string;
        in_progress: string;
        total: string;
      }>();

    const pct = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);
    const expected = await (expectedByClass ?? this.planDashboard.expectedByClass(tenantId));
    const classes = rows.map((r) => {
      const done = Number(r.done);
      const total = Number(r.total);
      return {
        class_id: r.class_id,
        class_name: r.class_name,
        done,
        in_progress: Number(r.in_progress),
        total,
        percentage: pct(done, total),
        expected_percentage: expected.get(r.class_id)?.expected_percentage ?? null,
      };
    });
    const done = classes.reduce((n, c) => n + c.done, 0);
    const total = classes.reduce((n, c) => n + c.total, 0);
    const behind_count = classes.filter(
      (c) => c.expected_percentage !== null && c.expected_percentage > c.percentage,
    ).length;
    return { classes, overall: { done, total, percentage: pct(done, total) }, behind_count };
  }

  /**
   * [8.10.7.7.04] Taught vs the study plan's expectation per class. Only classes
   * with a current plan. Joined in JS with `progressByClass` so both cards agree.
   */
  async syllabusVsPlan(tenantId: string): Promise<SyllabusVsPlanDto> {
    const expectedByClass = this.planDashboard.expectedByClass(tenantId);
    const [progress, expected, settings] = await Promise.all([
      this.progressByClass(tenantId, expectedByClass),
      expectedByClass,
      this.schools.getResolvedSettings(tenantId),
    ]);
    const classes = progress.classes.flatMap((c) => {
      const e = expected.get(c.class_id);
      if (!e) return [];
      return [
        {
          class_id: c.class_id,
          class_name: c.class_name,
          done_percentage: c.percentage,
          expected_percentage: e.expected_percentage,
          behind_by: Math.max(0, e.expected_percentage - c.percentage),
          not_updated: e.not_updated,
        },
      ];
    });
    return {
      as_of: localToday(settings.region?.timezone ?? 'UTC'),
      behind_count: classes.filter((c) => c.behind_by > 0).length,
      not_updated_count: classes.reduce((n, c) => n + c.not_updated, 0),
      classes,
    };
  }

  /**
   * [66.2.07/D31] Per topic of one class x subject: in how many sections a live
   * study plan links it (`sections_planned`) and in how many of those every
   * linked lesson is DONE (`sections_taught`). Derived only; topic status is
   * never touched. A section with several plans (year + terms) counts once.
   * One resolver pass per section (`schedulesFor`).
   */
  async coverageFor(
    classId: string,
    subjectId: string,
    tenantId: string,
  ): Promise<Map<string, { sections_planned: number; sections_taught: number }>> {
    const plans = await this.planRepo
      .createQueryBuilder('p')
      .innerJoin(
        'class_sections',
        'cs',
        'cs.id = p.section_id AND cs.tenant_id = :tenantId AND cs.class_id = :classId AND cs.deleted_at IS NULL',
        { tenantId, classId },
      )
      .where('p.tenant_id = :tenantId AND p.subject_id = :subjectId', { tenantId, subjectId })
      .getMany();

    // section -> topic -> "every linked lesson so far is DONE"
    const bySection = new Map<string, Map<string, boolean>>();
    const linked = plans.filter((p) => p.lessons.some((l) => l.topic_id));
    // One resolver pass per section; term/year gone = no schedule = nothing counts as done.
    const scheds = await this.planSchedule.schedulesFor(linked, tenantId);
    for (const plan of linked) {
      const done = new Map(
        (scheds.get(plan.id)?.raw.lessons ?? []).map((l) => [l.id, l.status] as const),
      );
      const topics = bySection.get(plan.section_id) ?? new Map<string, boolean>();
      for (const lesson of plan.lessons) {
        if (!lesson.topic_id) continue;
        const isDone = done.get(lesson.id) === 'DONE';
        topics.set(lesson.topic_id, (topics.get(lesson.topic_id) ?? true) && isDone);
      }
      bySection.set(plan.section_id, topics);
    }

    const out = new Map<string, { sections_planned: number; sections_taught: number }>();
    for (const topics of bySection.values()) {
      for (const [topicId, allDone] of topics) {
        const c = out.get(topicId) ?? { sections_planned: 0, sections_taught: 0 };
        c.sections_planned += 1;
        if (allDone) c.sections_taught += 1;
        out.set(topicId, c);
      }
    }
    return out;
  }

  /** IDOR guard: class_id/subject_id must belong to the caller's own
   * tenant — mirrors ExamComponentsService.assertSubjectBelongsToTenant. */
  private async assertClassAndSubjectBelongToTenant(
    classId: string,
    subjectId: string,
    tenantId: string,
  ): Promise<void> {
    const [klass, subject] = await Promise.all([
      this.classRepo.findOne({ where: { id: classId, tenant_id: tenantId } }),
      this.subjectRepo.findOne({ where: { id: subjectId, tenant_id: tenantId } }),
    ]);
    if (!klass) {
      throw new BadRequestException('Class not found');
    }
    if (!subject) {
      throw new BadRequestException('Subject not found');
    }
  }

  /** D16: a tenant-wide role with SYLLABUS_MANAGE (ADMIN, SUPER_ADMIN) writes
   * anywhere; a TEACHER only for a class x subject they hold a SUBJECT_TEACHER
   * row for. `hasTenantScope`, not `hasTenantDataScope`: SUPER_ADMIN could
   * write syllabus topics before D16 and this gate must not take that away. */
  private async assertCanWrite(
    role: string,
    userId: string,
    tenantId: string,
    classId: string,
    subjectId: string,
  ): Promise<void> {
    if (hasTenantScope(role) && roleHasPermission(role, Permission.SYLLABUS_MANAGE)) return;
    if (
      role === UserRole.TEACHER &&
      (await this.teacherScope.teachesSubjectInClass({ userId, tenantId, classId, subjectId }))
    ) {
      return;
    }
    throw new ForbiddenException({
      message: 'You can only change syllabus topics of a class and subject you teach.',
      details: { code: 'SYLLABUS_OUT_OF_SCOPE' },
    });
  }

  async create(
    dto: CreateSyllabusTopicDto,
    tenantId: string,
    role: string,
    userId: string,
    context: RequestContext = { ip: null, userAgent: null },
  ): Promise<SyllabusTopic> {
    await this.assertClassAndSubjectBelongToTenant(dto.class_id, dto.subject_id, tenantId);
    await this.assertCanWrite(role, userId, tenantId, dto.class_id, dto.subject_id);

    return this.repo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(SyllabusTopic);
      const entity = repo.create({
        class_id: dto.class_id,
        subject_id: dto.subject_id,
        name: dto.name,
        description: dto.description ?? null,
        sequence: dto.sequence,
        status: dto.status ?? SyllabusTopicStatus.PLANNED,
        tenant_id: tenantId,
      });
      const saved = await repo.save(entity);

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
          new_values: { name: saved.name, class_id: saved.class_id, subject_id: saved.subject_id },
        },
        manager,
      );

      return saved;
    });
  }

  async findAll(tenantId: string, classId?: string, subjectId?: string): Promise<SyllabusTopic[]> {
    const where: Record<string, unknown> = { tenant_id: tenantId };
    if (classId) where.class_id = classId;
    if (subjectId) where.subject_id = subjectId;
    return this.repo.find({
      where: { ...where, subject: { tenant_id: tenantId } },
      relations: { subject: true },
      // `SyllabusTopic` has no deleted_at of its own, so this only keeps a
      // soft-deleted subject's name on its topics.
      withDeleted: true,
      order: { sequence: 'ASC' },
    });
  }

  async findOne(id: string, tenantId: string): Promise<SyllabusTopic> {
    const entity = await this.repo.findOne({ where: { id, tenant_id: tenantId } });
    if (!entity) {
      throw new NotFoundException('Syllabus topic not found');
    }
    return entity;
  }

  async update(
    id: string,
    dto: UpdateSyllabusTopicDto,
    tenantId: string,
    role: string,
    userId: string,
    context: RequestContext = { ip: null, userAgent: null },
  ): Promise<SyllabusTopic> {
    const existing = await this.findOne(id, tenantId);
    await this.assertCanWrite(role, userId, tenantId, existing.class_id, existing.subject_id);

    const changedKeys = Object.keys(dto);
    if (changedKeys.length > 0) {
      await this.repo.manager.transaction(async (manager) => {
        const repo = manager.getRepository(SyllabusTopic);
        const oldValues = Object.fromEntries(
          changedKeys.map((key) => [key, (existing as any)[key]]),
        );

        await repo.update({ id, tenant_id: tenantId }, dto);

        await this.auditService.record(
          {
            action: AuditAction.UPDATE,
            entity_type: 'SyllabusTopic',
            entity_id: id,
            tenant_id: tenantId,
            performed_by_user_id: userId,
            ip_address: context.ip,
            user_agent: context.userAgent,
            old_values: oldValues,
            new_values: { ...dto },
          },
          manager,
        );
      });
    }

    return this.findOne(id, tenantId);
  }

  async remove(
    id: string,
    tenantId: string,
    role: string,
    userId: string,
    context: RequestContext = { ip: null, userAgent: null },
  ): Promise<void> {
    const existing = await this.findOne(id, tenantId);
    await this.assertCanWrite(role, userId, tenantId, existing.class_id, existing.subject_id);

    await this.repo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(SyllabusTopic);
      // Lock first, then query: a lesson save holding a share lock on the topic
      // commits before the next statement reads the plans.
      const locked = await repo.findOne({
        where: { id, tenant_id: tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw new NotFoundException('Syllabus topic not found');
      await this.assertNotInLessonPlan(manager, locked.id, tenantId, role, userId);
      await repo.delete({ id, tenant_id: tenantId });

      await this.auditService.record(
        {
          action: AuditAction.DELETE,
          entity_type: 'SyllabusTopic',
          entity_id: id,
          tenant_id: tenantId,
          performed_by_user_id: userId,
          ip_address: context.ip,
          user_agent: context.userAgent,
          old_values: { name: existing.name },
          new_values: null,
        },
        manager,
      );
    });
  }

  /** [103.4/D5] `topic_id` sits inside `study_plans.lessons` jsonb, so no FK guards it.
   * Soft-deleted plans are skipped; a soft-deleted subject or section still blocks. */
  private async assertNotInLessonPlan(
    manager: EntityManager,
    topicId: string,
    tenantId: string,
    role: string,
    userId: string,
  ): Promise<void> {
    const plans = await manager.query<Record<string, string | null>[]>(
      `SELECT p.id, p.section_id, cs.section_name, p.subject_id,
              s.name_en AS subject_name_en, s.name_bn AS subject_name_bn,
              p.academic_term_id, t.name AS term_name
         FROM study_plans p
         LEFT JOIN class_sections cs ON cs.id = p.section_id AND cs.tenant_id = $1
         LEFT JOIN subjects s ON s.id = p.subject_id AND s.tenant_id = $1
         LEFT JOIN academic_terms t ON t.id = p.academic_term_id AND t.tenant_id = $1
        WHERE p.tenant_id = $1 AND p.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(p.lessons) l
                       WHERE lower(l ->> 'topic_id') = $2)
        ORDER BY cs.section_name, t.name, p.id`,
      [tenantId, topicId],
    );
    if (plans.length) {
      // Security rule 2: a teacher is told about assigned sections only; the block stays.
      const own =
        role === UserRole.TEACHER
          ? new Set(await this.teacherScope.sectionIds({ userId, tenantId }))
          : null;
      throw new ConflictException({
        message: 'This topic is used by a lesson plan. Remove it from those lessons first.',
        details: {
          code: 'SYLLABUS_TOPIC_IN_USE',
          plans: own ? plans.filter((p) => own.has(p.section_id!)) : plans,
        },
      });
    }
  }

  /** Bulk sequence rewrite: every id must exist in this tenant. Unlike
   * AcademicTermsService.reorder, this does not require `items` to cover
   * every topic of a class/subject — a caller may resequence a subset.
   * There's no unique index on (class_id, subject_id, sequence), so a
   * single-pass update is safe (no unique-constraint collision risk). */
  async reorder(
    items: ReorderSyllabusTopicItemDto[],
    tenantId: string,
    role: string,
    userId: string,
    context: RequestContext = { ip: null, userAgent: null },
  ): Promise<SyllabusTopic[]> {
    const ids = items.map((item) => item.id);
    const uniqueIds = new Set(ids);
    if (uniqueIds.size !== ids.length) {
      throw new BadRequestException('Duplicate id in reorder payload.');
    }

    return this.repo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(SyllabusTopic);
      const topics = await repo.find({ where: { id: In(ids), tenant_id: tenantId } });
      const tenantIds = new Set(topics.map((t) => t.id));
      const missing = ids.filter((id) => !tenantIds.has(id));
      if (missing.length > 0) {
        throw new NotFoundException('Syllabus topic not found');
      }

      // All-or-nothing: check every distinct class x subject before any update.
      const pairs = new Map(topics.map((t) => [`${t.class_id}|${t.subject_id}`, t]));
      await Promise.all(
        Array.from(pairs.values(), (t) =>
          this.assertCanWrite(role, userId, tenantId, t.class_id, t.subject_id),
        ),
      );

      for (const item of items) {
        await repo.update({ id: item.id, tenant_id: tenantId }, { sequence: item.sequence });
      }

      await this.auditService.record(
        {
          action: AuditAction.UPDATE,
          entity_type: 'SyllabusTopic',
          entity_id: ids[0],
          tenant_id: tenantId,
          performed_by_user_id: userId,
          ip_address: context.ip,
          user_agent: context.userAgent,
          old_values: null,
          new_values: { reordered_ids: ids, reordered: items },
        },
        manager,
      );

      return repo
        .createQueryBuilder('t')
        .where('t.id IN (:...ids)', { ids })
        .andWhere('t.tenant_id = :tenantId', { tenantId })
        .orderBy('t.sequence', 'ASC')
        .getMany();
    });
  }
}
