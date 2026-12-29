import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { SanitizeText } from '../../../common/decorators/sanitize-text.decorator';

/** Request body for `POST /designations`. 23.2.1. */
export class CreateDesignationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @SanitizeText()
  title_en: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @SanitizeText()
  title_bn?: string;

  @IsBoolean()
  is_teaching: boolean;
}

/** Request body for `PATCH /designations/:id`. 23.2.1. */
export class UpdateDesignationDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @SanitizeText()
  title_en?: string;

  /** An empty string clears it: the service stores null. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @SanitizeText()
  title_bn?: string;

  @IsOptional()
  @IsBoolean()
  is_teaching?: boolean;
}
