import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { SanitizeText } from '../../../common/decorators/sanitize-text.decorator';
import type { BulkImportErrorDto } from '../../bulk-import/dto/bulk-import.dto';

/** One spreadsheet row; empty cells arrive as `undefined`. Text rules match `CreateSyllabusTopicDto`. */
export class SyllabusBulkUploadRowDto {
  @IsNotEmpty()
  class: string;

  @IsNotEmpty()
  subject: string;

  @IsNotEmpty()
  @IsString()
  @SanitizeText()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @SanitizeText()
  @MaxLength(2000)
  description?: string;
}

export class SyllabusBulkUploadPreviewRowDto {
  row: number;
  class: string;
  subject: string;
  name: string;
}

/** Response of `POST /syllabus-topics/bulk/validate`. Nothing has been written yet. */
export class SyllabusBulkUploadValidateResultDto {
  staging_id: string;
  expires_at: string;
  rows_to_create: number;
  preview: SyllabusBulkUploadPreviewRowDto[];
  errors: BulkImportErrorDto[];
  hard_error_count: number;
}

/** Body of `POST /syllabus-topics/bulk/commit`. */
export class CommitSyllabusBulkUploadDto {
  @IsUUID('4', { message: 'staging_id must be a valid id' })
  @IsNotEmpty({ message: 'Missing required field: staging_id' })
  staging_id: string;
}

export class SyllabusBulkUploadResultDto {
  total_rows: number;
  success_count: number;
  created_topic_ids: string[];
}
