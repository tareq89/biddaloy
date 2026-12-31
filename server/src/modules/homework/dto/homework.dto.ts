import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { HomeworkAssignmentStatus, HomeworkGradingMode } from '@biddaloy/shared';
import { IsRealDate } from '../../../common/decorators/is-real-date.decorator';
import { SanitizeText } from '../../../common/decorators/sanitize-text.decorator';

/** `POST /homework` — create one Homework. Attachments are uploaded through
 * the shared upload endpoint (22.3.2) and referenced here by key/url, not
 * inline binary. */
export class CreateHomeworkDto {
  @IsUUID()
  subject_id: string;

  @IsUUID()
  class_id: string;

  @IsString()
  @MaxLength(200)
  @SanitizeText()
  title: string;

  @IsOptional()
  @IsString()
  @SanitizeText()
  description?: string;

  @IsEnum(HomeworkGradingMode)
  grading_mode: HomeworkGradingMode;

  @IsOptional()
  @IsArray()
  attachments?: unknown[];
}

/** `PATCH /homework/:id`. A `null` description clears it; `ValidateIf` (not `IsOptional`) makes
 * a `null` title or grading mode a 400. */
export class UpdateHomeworkDto {
  @ValidateIf((o: UpdateHomeworkDto) => o.title !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @SanitizeText()
  title?: string;

  @IsOptional()
  @IsString()
  @SanitizeText()
  description?: string | null;

  @ValidateIf((o: UpdateHomeworkDto) => o.grading_mode !== undefined)
  @IsEnum(HomeworkGradingMode)
  grading_mode?: HomeworkGradingMode;
}

/** `GET /homework` filters. */
export class QueryHomeworkDto {
  @IsOptional()
  @IsUUID()
  class_id?: string;

  @IsOptional()
  @IsUUID()
  section_id?: string;

  @IsOptional()
  @IsUUID()
  subject_id?: string;

  @IsOptional()
  @IsEnum(HomeworkAssignmentStatus)
  status?: HomeworkAssignmentStatus;
}

/** `POST /homework/:id/assign` — target is exactly one of section or
 * student (D24), same rule the DB CHECK constraint enforces. */
export class AssignHomeworkDto {
  @ValidateIf((o: AssignHomeworkDto) => !o.student_id)
  @IsUUID()
  section_id?: string;

  @ValidateIf((o: AssignHomeworkDto) => !o.section_id)
  @IsUUID()
  student_id?: string;

  @IsDateString()
  assigned_date: string;

  @IsDateString()
  due_date: string;
}

/** `PATCH /homework-assignments/:id`: deactivate/reactivate (Q10 D22) and/or move the due
 * date in place (#2900), so handed-in work stays on the same row. SUPERSEDED is set only by
 * `reassign`, so it is not in `@IsIn`. `ValidateIf` (not `IsOptional`) so `null` is a 400. */
export class UpdateHomeworkAssignmentDto {
  @ValidateIf((o: UpdateHomeworkAssignmentDto) => o.status !== undefined)
  @IsIn([HomeworkAssignmentStatus.ACTIVE, HomeworkAssignmentStatus.DEACTIVATED])
  status?: typeof HomeworkAssignmentStatus.ACTIVE | typeof HomeworkAssignmentStatus.DEACTIVATED;

  @ValidateIf((o: UpdateHomeworkAssignmentDto) => o.due_date !== undefined)
  @IsRealDate()
  due_date?: string;
}

export class HomeworkResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() subject_id: string;
  @ApiProperty() class_id: string;
  @ApiProperty() title: string;
  @ApiProperty({ nullable: true }) description: string | null;
  @ApiProperty({ enum: HomeworkGradingMode }) grading_mode: HomeworkGradingMode;
  @ApiProperty({ type: [Object] }) attachments: unknown[];
  @ApiProperty() created_at: Date;
}

export class HomeworkDetailResponseDto extends HomeworkResponseDto {
  /** Submissions handed in or checked; own sections only when `can_edit_all` is false. */
  @ApiProperty() submitted_count: number;
  /** False when the caller lacks rights on a section that has this homework. */
  @ApiProperty() can_edit_all: boolean;
  /** Something is checked, so `grading_mode` can no longer change. */
  @ApiProperty() grading_locked: boolean;
}

export class HomeworkAssignmentResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() homework_id: string;
  @ApiProperty({ nullable: true }) section_id: string | null;
  @ApiProperty({ nullable: true }) student_id: string | null;
  @ApiProperty() assigned_date: string;
  @ApiProperty() due_date: string;
  @ApiProperty({ enum: HomeworkAssignmentStatus }) status: HomeworkAssignmentStatus;
}

/** `GET /homework/:id/assignments` row: the assignment plus its target as names (P4). */
export class HomeworkAssignmentListItemDto extends HomeworkAssignmentResponseDto {
  /** The section the row reaches: its own section, or the student's section. */
  @ApiProperty() target_section_id: string;
  @ApiProperty() section_name: string;
  @ApiProperty({ nullable: true }) student_name: string | null;
}

/** One homework a PARENT/STUDENT can see for a linked child ([8.10.7.4.14]). */
export class FamilyHomeworkItemDto {
  @ApiProperty() assignment_id: string;
  @ApiProperty() title: string;
  @ApiProperty({ nullable: true }) description: string | null;
  @ApiProperty() subject_name_en: string;
  @ApiProperty({ nullable: true }) subject_name_bn: string | null;
  @ApiProperty() assigned_date: string;
  @ApiProperty() due_date: string;
  @ApiProperty({ nullable: true }) submission_id: string | null;
  /** In array order: the position is the `:index` of the file route. */
  @ApiProperty({ type: [String] }) file_names: string[];
  /** D17: a teacher has checked it, so it can no longer be replaced. */
  @ApiProperty() checked: boolean;
}

/** `GET /students/:studentId/homework`. `today` is the school's local date so the
 * client can say "due today / tomorrow" without its own timezone maths. */
export class FamilyHomeworkListDto {
  @ApiProperty() today: string;
  @ApiProperty({ type: [FamilyHomeworkItemDto] }) items: FamilyHomeworkItemDto[];
}
