import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { HomeworkGradingMode, type HomeworkSectionOverrides } from '@biddaloy/shared';

/**
 * [103.6] `PUT /homework/sections/:sectionId/overrides`, the whole object. An absent or null
 * key inherits the school's value. The notify keys accept only `false`: a section may switch
 * notices off, never on (D10).
 */
export class HomeworkOverridesDto {
  @ApiPropertyOptional({ enum: [false] })
  @IsOptional()
  @IsIn([false])
  notifyOnAssign?: false;

  @ApiPropertyOptional({ enum: [false] })
  @IsOptional()
  @IsIn([false])
  notifyDefaulters?: false;

  @ApiPropertyOptional({ minimum: 0, maximum: 365 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  defaultDueDays?: number;

  @ApiPropertyOptional({ enum: HomeworkGradingMode })
  @IsOptional()
  @IsEnum(HomeworkGradingMode)
  defaultGradingMode?: HomeworkGradingMode;
}

export class HomeworkEffectiveSettingsDto {
  notifyOnAssign: boolean;
  notifyDefaulters: boolean;
  defaultDueDays: number;
  defaultGradingMode: HomeworkGradingMode;
}

export class HomeworkSectionSettingsResponseDto {
  overrides: HomeworkOverridesDto | null;
  effective: HomeworkEffectiveSettingsDto;
}

/** Stored form: set keys only, in a fixed order (jsonb reorders them); nothing set is `null`. */
export function normalizeHomeworkOverrides(
  value: HomeworkOverridesDto | HomeworkSectionOverrides | null | undefined,
): HomeworkSectionOverrides | null {
  const out: Record<string, unknown> = {};
  for (const key of [
    'notifyOnAssign',
    'notifyDefaulters',
    'defaultDueDays',
    'defaultGradingMode',
  ] as const) {
    if (value?.[key] != null) out[key] = value[key];
  }
  return Object.keys(out).length > 0 ? (out as HomeworkSectionOverrides) : null;
}
