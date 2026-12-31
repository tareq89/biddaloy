import { IsUUID } from 'class-validator';
import { BulkImportErrorDto } from '../../bulk-import/dto/bulk-import.dto';

export class SubjectImportPreviewRowDto {
  /** 1-based row number in the uploaded sheet. */
  row: number;
  name_en: string;
  name_bn: string | null;
  code: string;
}

/** Response of `POST /subjects/import/validate`. Nothing has been written yet. */
export class SubjectImportValidateResultDto {
  staging_id: string;
  expires_at: string;
  rows_to_create: number;
  /** The first 20 accepted rows. */
  preview: SubjectImportPreviewRowDto[];
  errors: BulkImportErrorDto[];
  hard_error_count: number;
}

/** Body of `POST /subjects/import/commit`. */
export class CommitSubjectImportDto {
  @IsUUID('4')
  staging_id: string;
}

export class SubjectImportResultDto {
  success_count: number;
}
