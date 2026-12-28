import type { EntityManager } from 'typeorm';
import { TeacherDesignation } from '@biddaloy/shared';
import { Teacher } from '../../../academics/entities/teacher.entity';
import { fromCell, formatDateOnly } from '../../codec/cell-format';
import { optionalKeyOf } from '../../codec/tab-spec';
import type {
  ColumnSpec,
  ExportContext,
  ImportContext,
  RowError,
  TabSpec,
} from '../../codec/tab-spec';

/**
 * The `teachers` tab: staff profiles extending a `users` row.
 *
 * `entity: Teacher`, table `teachers`. `employee_id` is the natural key —
 * unique per school (`teacher.entity.ts`).
 *
 * `designations` is a Postgres enum array on the entity, but is exported as
 * a plain `;`-joined `string` column rather than `ref-list`: a `ref-list`
 * column must name a `ref` target that is itself a registered tab
 * (`registry.ts`), and `TeacherDesignation` is an enum, not a tab. If a
 * later lane adds an `enum-list` `ColumnType`, this column should migrate
 * to it.
 */
export interface TeacherRow {
  id: string;
  /** Null when the cell is blank (the member left); the stored login is kept. */
  user_id: string | null;
  employee_id: string;
  designations: TeacherDesignation[];
  subject_specialization: string | null;
  short_name: string | null;
  joining_date: string | null; // 'YYYY-MM-DD', as fromCell('date') yields
  // The users tab's own natural key (email, falling back to phone), kept
  // alongside the resolved `user_id` so `keyOf` could build the same string
  // for a row as for an entity should the natural key ever grow to include
  // it. Unused by `keyOf` today — `employee_id` alone is the whole natural
  // key — but kept for parity with the row/entity branching pattern used
  // elsewhere (`sections.tab.ts`, `classes.tab.ts`).
  user_key: string;
}

const columns: readonly ColumnSpec[] = [
  { key: 'id', type: 'uuid', required: true, label: { en: 'ID', bn: 'আইডি' } },
  {
    key: 'user',
    type: 'ref',
    ref: 'users',
    requiredOnNewRow: true,
    label: { en: 'User', bn: 'ব্যবহারকারী' },
  },
  {
    key: 'employee_id',
    type: 'string',
    required: true,
    label: { en: 'Employee ID', bn: 'কর্মচারী আইডি' },
  },
  {
    // Documentary only: `fromCell` never consults `enumValues` for
    // `type: 'string'` (`cell-format.ts`); the real check against
    // `TeacherDesignation` happens by hand in `fromRow` below. Kept here so
    // a future dropdown generator has the allowed list to read.
    key: 'designations',
    type: 'string',
    enumValues: Object.values(TeacherDesignation),
    label: { en: 'Designations', bn: 'পদবি' },
  },
  {
    // `Teacher.subject_specialization` is `@deprecated since [9.1]` on the
    // entity, but a backup must round-trip whatever a destination already
    // has stored there, so it stays exported rather than moving to `excluded`.
    key: 'subject_specialization',
    type: 'string',
    label: { en: 'Subject specialization', bn: 'বিষয় বিশেষজ্ঞতা' },
  },
  { key: 'short_name', type: 'string', label: { en: 'Short name', bn: 'সংক্ষিপ্ত নাম' } },
  {
    key: 'joining_date',
    type: 'date',
    label: { en: 'Joining date', bn: 'যোগদানের তারিখ' },
  },
];

/**
 * `Teacher` columns deliberately left out of the workbook. The completeness
 * gate (`registry.completeness.spec.ts`) fails if a new `Teacher` column
 * appears in neither `columns` nor here.
 */
const excluded: readonly string[] = [
  'user_id', // exported instead as the `user` ref column, keyed by the referenced tab's natural key
  'staff_profile_id', // [36.1.1] derived FK set by the staff-profiles backfill/module code, not user-editable workbook data
];

const MAX_LENGTHS: Record<string, number> = {
  employee_id: 50,
  subject_specialization: 100,
  short_name: 20,
};

export const teachersTab: TabSpec<Teacher, TeacherRow> = {
  name: 'teachers',
  entity: Teacher,
  excluded,
  dependsOn: ['users'],
  columns,
  naturalKey: ['employee_id'],
  deleteByAbsence: true,

  load(tenantId: string, m: EntityManager): Promise<Teacher[]> {
    // `user` is loaded eagerly: `toRow`'s `user` cell and `keyOf`'s
    // user-key fragment both need it. TypeORM excludes soft-deleted rows
    // from a default `find`, so a soft-deleted teacher is correctly absent
    // without passing `withDeleted`.
    return m.find(Teacher, { where: { tenant_id: tenantId }, relations: ['user'] });
  },

  toRow(entity: Teacher, ctx: ExportContext): Record<string, unknown> {
    return {
      id: entity.id,
      user: optionalKeyOf(ctx, 'users', entity.user_id),
      employee_id: entity.employee_id,
      // Joined explicitly rather than via `toCell('string', ...)`, which
      // would `String(array)` into a comma-joined `"A,B"` instead of `;`.
      designations: (entity.designations ?? []).join(';'),
      subject_specialization: entity.subject_specialization,
      joining_date: entity.joining_date,
      short_name: entity.short_name,
    };
  },

  fromRow(
    cells: Record<string, string>,
    rowNo: number,
    ctx: ImportContext,
  ): { row: TeacherRow } | { errors: RowError[] } {
    const errors: RowError[] = [];
    const values: Record<string, unknown> = {};

    for (const column of columns) {
      const raw = cells[column.key] ?? '';
      const result = fromCell(column, raw, 'teachers', rowNo);
      if ('error' in result) {
        errors.push(result.error);
        continue;
      }

      const limit = MAX_LENGTHS[column.key];
      if (
        limit !== undefined &&
        typeof result.value === 'string' &&
        (result.value.length > limit * 2 || [...result.value].length > limit)
      ) {
        errors.push({
          tab: 'teachers',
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

    if (errors.length > 0) return { errors };

    let userId: string | undefined;
    const userKey = values.user as string;
    if (userKey) {
      userId = ctx.ref('users', userKey);
      if (!userId) {
        errors.push({
          tab: 'teachers',
          row: rowNo,
          column: 'user',
          message: `Column "user": no user was found.`,
          severity: 'error',
          value: userKey,
        });
      }
    }

    // `designations` is a `;`-joined string, hand-validated against
    // `TeacherDesignation` because `fromCell` only checks `enumValues` for
    // `type: 'enum'`, not `type: 'string'` (cell-format.ts).
    const designationsText = (values.designations as string | null) ?? '';
    const tokens = designationsText
      .split(';')
      .map((t) => t.trim())
      .filter((t) => t !== '');
    const designations: TeacherDesignation[] = [];
    for (const token of tokens) {
      if (!(Object.values(TeacherDesignation) as string[]).includes(token)) {
        errors.push({
          tab: 'teachers',
          row: rowNo,
          column: 'designations',
          message: `Column "designations": "${token}" is not one of the allowed values: ${Object.values(
            TeacherDesignation,
          ).join(', ')}.`,
          severity: 'error',
          value: designationsText,
        });
        continue;
      }
      designations.push(token as TeacherDesignation);
    }

    if (errors.length > 0) return { errors };

    return {
      row: {
        id: values.id as string,
        user_id: userId ?? null,
        employee_id: values.employee_id as string,
        designations,
        subject_specialization: (values.subject_specialization as string | null) ?? null,
        joining_date: (values.joining_date as string | null) ?? null,
        short_name: (values.short_name as string | null) ?? null,
        user_key: userKey,
      },
    };
  },

  // `employee_id` is the whole natural key: human-readable text, never a
  // uuid, and already identical on both the row and the entity branch.
  keyOf(x: TeacherRow | Teacher): string {
    return x.employee_id;
  },

  diffFields(row: TeacherRow, existing: Teacher): string[] {
    const changed: string[] = [];
    if (row.user_id && row.user_id !== existing.user_id) changed.push('user_id');
    if (row.employee_id !== existing.employee_id) changed.push('employee_id');
    if (row.subject_specialization !== existing.subject_specialization) {
      changed.push('subject_specialization');
    }
    if ((row.short_name ?? null) !== (existing.short_name ?? null)) changed.push('short_name');
    const rowJoiningDate = row.joining_date;
    const existingJoiningDate = existing.joining_date
      ? formatDateOnly(existing.joining_date)
      : null;
    if (rowJoiningDate !== existingJoiningDate) changed.push('joining_date');

    // A Postgres enum array's order is not meaningful, so compare as sets —
    // otherwise an unchanged teacher shows up as changed whenever the
    // database happens to return the designations in a different order.
    const rowSet = [...row.designations].sort().join(',');
    const existingSet = [...(existing.designations ?? [])].sort().join(',');
    if (rowSet !== existingSet) changed.push('designations');

    return changed;
  },

  async upsert(
    row: TeacherRow,
    existing: Teacher | null,
    tenantId: string,
    m: EntityManager,
  ): Promise<Teacher> {
    // Tenant-scoped: `teachers (tenant_id, employee_id)` is unique per school
    // (`UQ_teachers_tenant_employee_id`, D10), so another school's teacher with
    // the same employee id is a different person. A soft-deleted teacher of this
    // school is revived rather than re-inserted next to it, but a LIVE row with
    // the same id wins: reviving a soft-deleted twin beside it would hit 23505.
    const where = { employee_id: row.employee_id, tenant_id: tenantId };
    let teacher =
      existing ??
      (await m.findOne(Teacher, { where })) ??
      (await m.findOne(Teacher, { where, withDeleted: true }));

    // The login is NOT NULL, so a blank cell (a departed member) never clears it.
    const userId = row.user_id ?? teacher?.user_id;
    if (!userId) throw new Error(`Teacher "${row.employee_id}" needs a login.`);

    // `teachers (tenant_id, user_id)` is unique among LIVE rows too
    // (`UQ_teachers_tenant_user`, D11). The row's user may already hold a
    // different live teacher row here (its employee id edited after export),
    // and a soft-deleted match may carry this user beside a live twin. Either
    // way `m.save` would hit 23505 and abort the restore, so name it instead.
    // With no match by employee id, the user's own row is taken over.
    if (teacher?.user_id !== userId || teacher.deleted_at !== null) {
      const byUser = { user_id: userId, tenant_id: tenantId };
      const live = await m.findOne(Teacher, { where: byUser });
      if (live && teacher && live.id !== teacher.id) {
        throw new Error(
          `Teacher with user "${row.user_key || userId}" already belongs to a different ` +
            `teacher record and cannot be reassigned by a restore.`,
        );
      }
      teacher ??= live ?? (await m.findOne(Teacher, { where: byUser, withDeleted: true }));
    }

    if (teacher) {
      teacher.deleted_at = null;
    } else {
      teacher = new Teacher();
    }

    teacher.tenant_id = tenantId;
    teacher.user_id = userId;
    teacher.employee_id = row.employee_id;
    teacher.designations = row.designations;
    teacher.subject_specialization = row.subject_specialization;
    teacher.short_name = row.short_name;
    teacher.joining_date = row.joining_date ? new Date(row.joining_date) : null;

    // `teachers.staff_profile_id` (NOT NULL since [36.1.1]) is filled in by
    // `TeacherStaffProfileSubscriber`'s `beforeInsert` hook, not here — see
    // that subscriber for why this is centralized rather than per-caller.

    return m.save(Teacher, teacher);
  },

  async remove(entity: Teacher, m: EntityManager): Promise<void> {
    await m.softRemove(Teacher, entity);
  },
};
