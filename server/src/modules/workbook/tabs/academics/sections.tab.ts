import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { HomeworkSectionOverrides } from '@biddaloy/shared';
import type { EntityManager } from 'typeorm';
import { ClassSection } from '../../../academics/entities/class-section.entity';
import {
  HomeworkOverridesDto,
  normalizeHomeworkOverrides,
} from '../../../homework/dto/homework-overrides.dto';
import { fromCell } from '../../codec/cell-format';
import type {
  ColumnSpec,
  ExportContext,
  ImportContext,
  RowError,
  TabSpec,
} from '../../codec/tab-spec';
import { classesTab } from './classes.tab';

/**
 * The `sections` tab: divisions within a class (e.g. "Section A").
 *
 * Sheet name is `sections`; the ticket calls the entity "sections" even
 * though the table itself is `class_sections`. Two `ref` columns: `class`
 * resolves against the `classes` tab (whose own natural key already embeds
 * its academic year), and `academic_year` resolves against `academic_years`
 * directly — carried on the row for readability and so a section's year is
 * checkable without cross-referencing the `classes` sheet.
 *
 * `capacity` is entity-nullable and kept per the ticket's column list
 * (dropped only if the entity had none — it does have one).
 */

export interface ClassSectionRow {
  id: string;
  class_id: string;
  academic_year_id: string;
  section_name: string;
  capacity: number | null;
  // The referenced tabs' own natural keys, kept alongside the resolved
  // local ids so `keyOf` can build the same key format for a row as for an
  // entity, without a uuid ever appearing in a natural key.
  class_key: string;
  academic_year_key: string;
  group_name: string | null;
  /** Absent (an older file without the column) leaves the stored value alone; blank clears it. */
  homework_overrides?: HomeworkSectionOverrides | null;
}

const columns: readonly ColumnSpec[] = [
  { key: 'id', type: 'uuid', required: true, label: { en: 'ID', bn: 'আইডি' } },
  {
    key: 'class',
    type: 'ref',
    ref: 'classes',
    required: true,
    label: { en: 'Class', bn: 'শ্রেণী' },
  },
  {
    key: 'academic_year',
    type: 'ref',
    ref: 'academic_years',
    required: true,
    label: { en: 'Academic year', bn: 'শিক্ষাবর্ষ' },
  },
  {
    key: 'section_name',
    type: 'string',
    required: true,
    label: { en: 'Section name', bn: 'শাখার নাম' },
  },
  { key: 'capacity', type: 'int', label: { en: 'Capacity', bn: 'ধারণক্ষমতা' } },
  // [33.2.1] Not part of `naturalKey` below — `group` doesn't change what
  // makes a section name unique within a class (the DB unique index on
  // `class_sections` is untouched by 33.2.1), so it's exported like any
  // other plain column.
  { key: 'group_name', type: 'string', label: { en: 'Group', bn: 'গ্রুপ' } },
  {
    key: 'homework_overrides',
    type: 'json',
    label: { en: 'Homework overrides', bn: 'বাড়ির কাজের নিজস্ব নিয়ম' },
  },
];

/** The same shape rules as the API, so a restore cannot store what `PUT` refuses (D10). */
function isValidOverrides(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const errors = validateSync(plainToInstance(HomeworkOverridesDto, value), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.length === 0;
}

/**
 * Entity columns deliberately left out of the workbook. The completeness
 * gate (`registry.completeness.spec.ts`) fails if a new `ClassSection`
 * column appears in neither `columns` nor here.
 */
const excluded: readonly string[] = [
  'class_id', // exported instead as the `class` ref column, keyed by the referenced tab's natural key
];

const MAX_LENGTHS: Record<string, number> = {
  section_name: 20,
  group_name: 50,
};

export const sectionsTab: TabSpec<ClassSection, ClassSectionRow> = {
  name: 'sections',
  entity: ClassSection,
  excluded,
  dependsOn: ['classes', 'academic_years'],
  columns,
  naturalKey: ['class', 'academic_year', 'section_name'],
  deleteByAbsence: true,

  load(tenantId: string, m: EntityManager): Promise<ClassSection[]> {
    // `class` (and its own `academic_year`) are loaded eagerly: `toRow` needs
    // the parent class's `academic_year_id` to export the `academic_year` ref
    // column, and `keyOf` needs both the class's and the year's natural-key
    // text (never a uuid) to build a key that matches a freshly-imported row.
    return m.find(ClassSection, {
      where: { tenant_id: tenantId },
      relations: ['class', 'class.academic_year'],
    });
  },

  toRow(entity: ClassSection, ctx: ExportContext): Record<string, unknown> {
    return {
      id: entity.id,
      class: ctx.keyOf('classes', entity.class_id),
      // `class`'s own natural key is `name|academic_year_id`; splitting it
      // back out here would be fragile, so the year is exported straight
      // from the section's own class relation via a second, independent
      // ref lookup instead of parsing the class key.
      academic_year: ctx.keyOf('academic_years', entity.class?.academic_year_id ?? ''),
      section_name: entity.section_name,
      capacity: entity.capacity,
      group_name: entity.group_name,
      homework_overrides: entity.homework_overrides,
    };
  },

  fromRow(
    cells: Record<string, string>,
    rowNo: number,
    ctx: ImportContext,
  ): { row: ClassSectionRow } | { errors: RowError[] } {
    const errors: RowError[] = [];
    const values: Record<string, unknown> = {};

    for (const column of columns) {
      const raw = cells[column.key] ?? '';
      const result = fromCell(column, raw, 'sections', rowNo);
      if ('error' in result) {
        errors.push(result.error);
        continue;
      }

      const limit = MAX_LENGTHS[column.key];
      if (limit !== undefined && typeof result.value === 'string' && result.value.length > limit) {
        errors.push({
          tab: 'sections',
          row: rowNo,
          column: column.key,
          message: `Column "${column.key}": is longer than the ${limit} characters allowed.`,
          severity: 'error',
          value: raw,
        });
        continue;
      }

      values[column.key] = result.value;
    }

    const overrides = values.homework_overrides;
    if (overrides != null && !isValidOverrides(overrides)) {
      errors.push({
        tab: 'sections',
        row: rowNo,
        column: 'homework_overrides',
        message: `Column "homework_overrides": is not a valid set of homework overrides.`,
        severity: 'error',
        value: cells.homework_overrides ?? '',
      });
    }

    if (errors.length > 0) return { errors };

    let classId: string | undefined;
    const classKey = values.class as string;
    if (classKey) {
      classId = ctx.ref('classes', classKey);
      if (!classId) {
        errors.push({
          tab: 'sections',
          row: rowNo,
          column: 'class',
          message: `Column "class": no class was found.`,
          severity: 'error',
          value: classKey,
        });
      }
    }

    let academicYearId: string | undefined;
    const academicYearKey = values.academic_year as string;
    if (academicYearKey) {
      academicYearId = ctx.ref('academic_years', academicYearKey);
      if (!academicYearId) {
        errors.push({
          tab: 'sections',
          row: rowNo,
          column: 'academic_year',
          message: `Column "academic_year": no academic year was found.`,
          severity: 'error',
          value: academicYearKey,
        });
      }
    }

    if (errors.length > 0) return { errors };

    // `classKey` embeds its own academic year (`classesTab.keyOf` builds it
    // as `${name}|${yearKey}|${shift}|${version}`, [33.2.1]) — reject a
    // row whose separately given `academic_year` names a different year,
    // since persistence only saves `class_id` and would otherwise
    // silently ignore the contradiction. Split rather than
    // slice-after-first-pipe: the key now has two more `|`-separated
    // segments after the year (shift, version), so "everything after the
    // first pipe" would wrongly include them too.
    const classYearKey = classKey.split('|')[1] ?? '';
    if (classYearKey !== academicYearKey) {
      return {
        errors: [
          {
            tab: 'sections',
            row: rowNo,
            column: 'academic_year',
            message: `Column "academic_year": "${academicYearKey}" does not match the academic year of class "${classKey}".`,
            severity: 'error',
            value: academicYearKey,
          },
        ],
      };
    }

    return {
      row: {
        id: values.id as string,
        class_id: classId as string,
        academic_year_id: academicYearId as string,
        section_name: values.section_name as string,
        capacity: (values.capacity as number | null) ?? null,
        class_key: classKey,
        academic_year_key: academicYearKey,
        group_name: (values.group_name as string | null) ?? null,
        homework_overrides:
          cells.homework_overrides === undefined
            ? undefined
            : normalizeHomeworkOverrides(overrides as HomeworkSectionOverrides | null | undefined),
      },
    };
  },

  keyOf(x: ClassSectionRow | ClassSection): string {
    // A natural key is never a uuid (see key-index.ts): a row carries the
    // referenced tabs' key text directly, an entity must derive it from the
    // (eagerly loaded) `class` (and its own `academic_year`) relation.
    const classKey =
      x instanceof ClassSection ? (x.class ? classesTab.keyOf(x.class) : '') : x.class_key;
    const yearKey =
      x instanceof ClassSection ? (x.class?.academic_year?.name ?? '') : x.academic_year_key;
    return `${classKey}|${yearKey}|${x.section_name}`;
  },

  diffFields(row: ClassSectionRow, existing: ClassSection): string[] {
    const changed: string[] = [];
    if (row.class_id !== existing.class_id) changed.push('class');
    if (row.section_name !== existing.section_name) changed.push('section_name');
    if (row.capacity !== existing.capacity) changed.push('capacity');
    if (row.group_name !== existing.group_name) changed.push('group_name');
    if (
      row.homework_overrides !== undefined &&
      JSON.stringify(row.homework_overrides) !==
        JSON.stringify(normalizeHomeworkOverrides(existing.homework_overrides))
    ) {
      changed.push('homework_overrides');
    }
    return changed;
  },

  async upsert(
    row: ClassSectionRow,
    existing: ClassSection | null,
    tenantId: string,
    m: EntityManager,
  ): Promise<ClassSection> {
    const section = existing ?? new ClassSection();
    section.tenant_id = tenantId;
    section.class_id = row.class_id;
    section.section_name = row.section_name;
    section.capacity = row.capacity;
    section.group_name = row.group_name;
    if (row.homework_overrides !== undefined) section.homework_overrides = row.homework_overrides;

    return m.save(ClassSection, section);
  },

  async remove(entity: ClassSection, m: EntityManager): Promise<void> {
    await m.softRemove(ClassSection, entity);
  },
};
