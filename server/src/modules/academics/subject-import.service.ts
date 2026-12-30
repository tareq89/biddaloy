import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ImportFileErrorCode } from '@biddaloy/shared';
import { plainToInstance } from 'class-transformer';
import { validate as validateDto } from 'class-validator';
import { IsNull, Repository } from 'typeorm';
import { ImportFileError } from '../../common/errors/import-file.error';
import { loadWorksheet } from '../../common/utils/spreadsheet-loader.util';
import type { BulkImportErrorDto } from '../bulk-import/dto/bulk-import.dto';
import { ImportStagingService } from '../bulk-import/import-staging.service';
import { assertDemoRowLimit } from '../demo/demo-row-limit';
import { cellToString } from '../homework/homework-bulk-upload.parser';
import { CreateSubjectDto } from './dto/subjects.dto';
import {
  SubjectImportPreviewRowDto,
  SubjectImportResultDto,
  SubjectImportValidateResultDto,
} from './dto/subject-import.dto';
import { Subject } from './entities/subject.entity';

const REQUIRED_HEADERS = ['name_en', 'code'] as const;
const HEADERS = ['name_en', 'name_bn', 'code'] as const;
type Header = (typeof HEADERS)[number];

const MAX_ROWS = 500;
const KIND = 'subjects';

interface StagedImport {
  rows: SubjectImportPreviewRowDto[];
  hardErrorCount: number;
}

/** Adds many subjects from one CSV/XLSX: `validate` checks and stages, `commit` saves all or nothing. */
@Injectable()
export class SubjectImportService {
  constructor(
    @InjectRepository(Subject)
    private readonly repo: Repository<Subject>,
    private readonly staging: ImportStagingService,
  ) {}

  async validate(
    file: Express.Multer.File | undefined,
    tenantId: string,
    userId: string,
  ): Promise<SubjectImportValidateResultDto> {
    if (!file) throw new BadRequestException('No file uploaded');
    const parsed = await this.parse(file.buffer, file.originalname);
    assertDemoRowLimit(parsed.length);

    const existing = await this.repo.find({
      where: { tenant_id: tenantId, deleted_at: IsNull() },
      select: { id: true, code: true },
    });
    const taken = new Set(existing.map((subject) => subject.code));
    const inFile = new Set<string>();

    const errors: BulkImportErrorDto[] = [];
    const rows: SubjectImportPreviewRowDto[] = [];
    for (const { row, values } of parsed) {
      const fail = (column: Header, code: string, message: string) =>
        errors.push({
          row,
          column,
          value: values[column] || undefined,
          severity: 'error',
          code,
          message,
        });

      // The same rules (and HTML stripping) as adding one subject by hand.
      const dto = plainToInstance(CreateSubjectDto, {
        name_en: values.name_en,
        name_bn: values.name_bn || undefined,
        code: values.code,
      });
      const problems = await validateDto(dto);
      for (const problem of problems) {
        const column = problem.property as Header;
        if (problem.constraints?.isNotEmpty) {
          fail(column, 'MISSING_FIELD', 'This cell is empty but required');
        } else {
          fail(column, 'TOO_LONG', 'This text is too long');
        }
      }
      if (problems.length > 0) continue;

      if (taken.has(dto.code)) {
        fail('code', 'SUBJECT_CODE_TAKEN', 'A subject with this code already exists');
      } else if (inFile.has(dto.code)) {
        fail('code', 'SUBJECT_CODE_REPEATED', 'This code is used more than once in the file');
      } else {
        inFile.add(dto.code);
        rows.push({ row, name_en: dto.name_en, name_bn: dto.name_bn || null, code: dto.code });
      }
    }

    const payload: StagedImport = { rows, hardErrorCount: errors.length };
    const { stagingId, expiresAt } = await this.staging.stage(
      tenantId,
      userId,
      payload,
      undefined,
      KIND,
    );
    return {
      staging_id: stagingId,
      expires_at: expiresAt,
      rows_to_create: rows.length,
      preview: rows.slice(0, 20),
      errors,
      hard_error_count: errors.length,
    };
  }

  async commit(
    stagingId: string,
    tenantId: string,
    userId: string,
  ): Promise<SubjectImportResultDto> {
    const staged = await this.staging.consume<StagedImport>(tenantId, userId, stagingId, KIND);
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
    // One save() is one transaction. A code taken since `validate` hits the unique
    // index, so nothing is saved and the caller gets a 409 (known-errors.ts).
    await this.repo.save(
      staged.rows.map(({ name_en, name_bn, code }) =>
        this.repo.create({ name_en, name_bn, code, is_active: true, tenant_id: tenantId }),
      ),
    );
    return { success_count: staged.rows.length };
  }

  private async parse(buffer: Buffer, filename: string) {
    const sheet = await loadWorksheet(
      buffer,
      filename,
      ImportFileError,
      MAX_ROWS + 1 + 10,
      MAX_ROWS,
    );
    const columnOf = new Map<string, number>();
    sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, column) => {
      // Excel's "CSV UTF-8" starts the file with a BOM, which would hide the first header.
      columnOf.set(
        cellToString(cell.value)
          .replace(/^\uFEFF/, '')
          .trim(),
        column,
      );
    });
    const missing = REQUIRED_HEADERS.filter((header) => !columnOf.has(header));
    if (missing.length > 0) {
      throw new ImportFileError(
        ImportFileErrorCode.MISSING_COLUMNS,
        `Missing required columns: ${missing.join(', ')}`,
      );
    }

    const rows: { row: number; values: Record<Header, string> }[] = [];
    // Only rows the file really holds: `getRow()` would create every blank row
    // between two far-apart ones.
    sheet.eachRow((sheetRow, row) => {
      if (row < 2) return;
      const values = {} as Record<Header, string>;
      for (const header of HEADERS) {
        const column = columnOf.get(header);
        values[header] =
          column === undefined ? '' : cellToString(sheetRow.getCell(column).value).trim();
      }
      if (HEADERS.some((header) => values[header] !== '')) rows.push({ row, values });
      // Thrown here because eachRow has no other way to stop.
      if (rows.length > MAX_ROWS) {
        throw new ImportFileError(
          ImportFileErrorCode.TOO_MANY_ROWS,
          `File has too many rows (max ${MAX_ROWS})`,
        );
      }
    });
    if (rows.length === 0) {
      throw new ImportFileError(ImportFileErrorCode.NO_ROWS, 'File contains no data rows');
    }
    return rows;
  }
}
