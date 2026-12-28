import { IsNull, Not, type EntityManager } from 'typeorm';
import { Subject } from '../../../academics/entities/subject.entity';
import { Program } from '../../../programs/entities/program.entity';
import { fromCell } from '../../codec/cell-format';
import type {
  ColumnSpec,
  ExportContext,
  ImportContext,
  RowError,
  TabSpec,
} from '../../codec/tab-spec';

/**
 * The `programs` tab (Epic 34.0, [34.1.4]): one row per tenant-wide program
 * (e.g. a hifz or scouting track). Programs aren't year-scoped (D2), so the
 * natural key is just `name`, which also carries the entity's own
 * `(tenant_id, name)` unique index.
 */
export interface ProgramRow {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  show_on_report_card: boolean;
  /** The hidden subject that puts this program into the routine. */
  /** `undefined`: the file has no such column, so the link is left alone. */
  routine_subject_id: string | null | undefined;
}

const columns: readonly ColumnSpec[] = [
  { key: 'id', type: 'uuid', required: true, label: { en: 'ID', bn: 'আইডি' } },
  { key: 'name', type: 'string', required: true, label: { en: 'Name', bn: 'নাম' } },
  { key: 'description', type: 'string', label: { en: 'Description', bn: 'বিবরণ' } },
  {
    key: 'is_active',
    type: 'bool',
    required: true,
    label: { en: 'Active', bn: 'সক্রিয়' },
  },
  {
    key: 'show_on_report_card',
    type: 'bool',
    required: true,
    label: { en: 'Show on report card', bn: 'রিপোর্ট কার্ডে দেখান' },
  },
  {
    key: 'routine_subject',
    type: 'ref',
    ref: 'subjects',
    label: { en: 'Routine subject', bn: 'রুটিন বিষয়' },
  },
];

/** A loaded program with its routine subject attached. */
type LoadedProgram = Program & { routine_subject_id?: string | null };

export const programsTab: TabSpec<Program, ProgramRow> = {
  name: 'programs',
  entity: Program,
  excluded: [],
  dependsOn: ['subjects'],
  columns,
  naturalKey: ['name'],
  deleteByAbsence: true,

  async load(tenantId: string, m: EntityManager): Promise<LoadedProgram[]> {
    const [programs, subjects] = await Promise.all([
      m.find(Program, { where: { tenant_id: tenantId } }),
      m.find(Subject, { where: { tenant_id: tenantId, program_id: Not(IsNull()) } }),
    ]);
    const subjectOf = new Map(subjects.map((s) => [s.program_id, s.id]));
    return programs.map((p) =>
      Object.assign(p, { routine_subject_id: subjectOf.get(p.id) ?? null }),
    );
  },

  toRow(entity: LoadedProgram, ctx: ExportContext): Record<string, unknown> {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      is_active: entity.is_active,
      show_on_report_card: entity.show_on_report_card,
      routine_subject: entity.routine_subject_id
        ? ctx.keyOf('subjects', entity.routine_subject_id)
        : null,
    };
  },

  fromRow(
    cells: Record<string, string>,
    rowNo: number,
    ctx: ImportContext,
  ): { row: ProgramRow } | { errors: RowError[] } {
    const errors: RowError[] = [];
    const values: Record<string, unknown> = {};

    for (const column of columns) {
      const raw = cells[column.key] ?? '';
      const result = fromCell(column, raw, 'programs', rowNo);
      if ('error' in result) {
        errors.push(result.error);
        continue;
      }
      values[column.key] = result.value;
    }

    const subjectKey = (values.routine_subject as string | null | undefined) ?? null;
    if (subjectKey && !ctx.ref('subjects', subjectKey)) {
      errors.push({
        tab: 'programs',
        row: rowNo,
        column: 'routine_subject',
        message: 'Column "routine_subject": no subject was found.',
        severity: 'error',
        value: subjectKey,
      });
    }
    if (errors.length > 0) return { errors };

    return {
      row: {
        id: values.id as string,
        name: values.name as string,
        description: (values.description as string | null) ?? null,
        is_active: values.is_active as boolean,
        show_on_report_card: values.show_on_report_card as boolean,
        routine_subject_id: !('routine_subject' in cells)
          ? undefined
          : subjectKey
            ? (ctx.ref('subjects', subjectKey) ?? null)
            : null,
      },
    };
  },

  keyOf(x: ProgramRow | Program): string {
    return x.name;
  },

  /** Two programs cannot claim one routine subject: refused before anything is written. */
  secondaryKeyOf(x: ProgramRow | LoadedProgram): string | null {
    return x.routine_subject_id ?? null;
  },

  diffFields(row: ProgramRow, existing: LoadedProgram): string[] {
    const changed: string[] = [];
    if (row.description !== existing.description) changed.push('description');
    if (row.is_active !== existing.is_active) changed.push('is_active');
    if (row.show_on_report_card !== existing.show_on_report_card) {
      changed.push('show_on_report_card');
    }
    if (
      row.routine_subject_id !== undefined &&
      row.routine_subject_id !== (existing.routine_subject_id ?? null)
    ) {
      changed.push('routine_subject');
    }
    return changed;
  },

  async upsert(
    row: ProgramRow,
    existing: Program | null,
    tenantId: string,
    m: EntityManager,
  ): Promise<Program> {
    const program = existing ?? new Program();
    program.tenant_id = tenantId;
    program.name = row.name;
    program.description = row.description;
    program.is_active = row.is_active;
    program.show_on_report_card = row.show_on_report_card;
    const saved = await m.save(Program, program);
    if (row.routine_subject_id === null) {
      await m.update(Subject, { tenant_id: tenantId, program_id: saved.id }, { program_id: null });
    }
    if (row.routine_subject_id) {
      // One subject per program (unique index): unlink whatever holds it now.
      await m.update(Subject, { tenant_id: tenantId, program_id: saved.id }, { program_id: null });
      await m.update(
        Subject,
        { id: row.routine_subject_id, tenant_id: tenantId },
        { program_id: saved.id },
      );
    }
    return saved;
  },

  async remove(entity: Program, m: EntityManager): Promise<void> {
    // No foreign key: unlink here.
    await m.update(
      Subject,
      { tenant_id: entity.tenant_id, program_id: entity.id },
      { program_id: null },
    );
    await m.remove(Program, entity);
  },
};
