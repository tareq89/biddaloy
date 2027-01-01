import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { DataSource, QueryRunner } from 'typeorm';
import { createTestModule } from '@test/helpers/module.helper';
import { School } from '../src/modules/schools/entities/school.entity';
import { HomeworkGapsFoundation1792800000000 } from '../src/migrations/1792800000000-HomeworkGapsFoundation';

/**
 * [103.0.1/#4469] The homework-gaps columns: present and nullable, a removed
 * lesson delivery still occupies its slot, and `down()` / `up()` round-trips.
 */
describe('HomeworkGapsFoundation1792800000000 (integration)', () => {
  let dataSource: DataSource;
  let queryRunner: QueryRunner;
  const migration = new HomeworkGapsFoundation1792800000000();

  const COLUMNS = [
    'class_sections.homework_overrides',
    'homework.deleted_at',
    'lesson_deliveries.deleted_at',
  ];

  let tenantId: string;
  let sectionId: string;
  let subjectId: string;
  let slotId: string;

  beforeAll(async () => {
    const module = await createTestModule([School], []);
    dataSource = module.get(DataSource);
    queryRunner = dataSource.createQueryRunner();
  }, 60000);

  afterAll(async () => {
    await queryRunner.release();
    await dataSource.destroy();
  });

  const one = async (sql: string, params: unknown[] = []): Promise<string> => {
    const [{ id }] = await dataSource.query(sql, params);
    return id;
  };

  beforeEach(async () => {
    const tag = Math.random().toString(36).slice(2, 10);
    tenantId = await one(
      `INSERT INTO "schools" (name, slug) VALUES ('HW Test School', $1) RETURNING id`,
      [`hw-test-${tag}`],
    );
    const yearId = await one(
      `INSERT INTO "academic_years" (name, start_date, end_date, tenant_id) VALUES ($1, '2026-01-01', '2026-12-31', $2) RETURNING id`,
      [`HW ${tag}`, tenantId],
    );
    const classId = await one(
      `INSERT INTO "classes" (name, academic_year_id, tenant_id) VALUES ('HW Class', $1, $2) RETURNING id`,
      [yearId, tenantId],
    );
    sectionId = await one(
      `INSERT INTO "class_sections" (class_id, section_name, tenant_id) VALUES ($1, 'A', $2) RETURNING id`,
      [classId, tenantId],
    );
    subjectId = await one(
      `INSERT INTO "subjects" (tenant_id, name_en, code) VALUES ($1, 'MATH', 'MATH') RETURNING id`,
      [tenantId],
    );
    const shiftId = await one(
      `INSERT INTO "shifts" (tenant_id, name, day_starts_at, day_ends_at, sequence) VALUES ($1, 'Morning', '08:00', '13:00', 1) RETURNING id`,
      [tenantId],
    );
    slotId = await one(
      `INSERT INTO "period_slots" (tenant_id, shift_id, sequence, kind, starts_at, ends_at) VALUES ($1, $2, 1, 'CLASS', '08:00', '08:45') RETURNING id`,
      [tenantId, shiftId],
    );
  });

  afterEach(async () => {
    await dataSource.query(`DELETE FROM "schools" WHERE id = $1`, [tenantId]);
  });

  async function nullableColumns(): Promise<string[]> {
    const rows: Array<{ name: string }> = await dataSource.query(
      `SELECT table_name || '.' || column_name AS name FROM information_schema.columns
       WHERE table_schema = 'public' AND is_nullable = 'YES' AND table_name || '.' || column_name = ANY($1)`,
      [COLUMNS],
    );
    return rows.map((r) => r.name).sort();
  }

  const insertDelivery = () =>
    one(
      `INSERT INTO "lesson_deliveries" (tenant_id, section_id, subject_id, date, period_slot_id, status) VALUES ($1, $2, $3, '2026-03-01', $4, 'TAUGHT') RETURNING id`,
      [tenantId, sectionId, subjectId, slotId],
    );

  it('is up after global migrations: all three columns exist and are nullable', async () => {
    expect(await nullableColumns()).toEqual(COLUMNS);
  });

  it('keeps the slot occupied by a removed delivery (23505)', async () => {
    const id = await insertDelivery();
    await dataSource.query(`UPDATE "lesson_deliveries" SET deleted_at = now() WHERE id = $1`, [id]);
    await expect(insertDelivery()).rejects.toMatchObject({ code: '23505' });
  });

  it('down() drops the three columns; up() restores them', async () => {
    try {
      await migration.down(queryRunner);
      expect(await nullableColumns()).toEqual([]);
    } finally {
      // Always restore so a failed assertion cannot strand later specs.
      // Per column, so a down() that failed partway is repaired too.
      for (const [column, type] of [
        ['homework.deleted_at', 'TIMESTAMP WITH TIME ZONE'],
        ['lesson_deliveries.deleted_at', 'TIMESTAMP WITH TIME ZONE'],
        ['class_sections.homework_overrides', 'jsonb'],
      ]) {
        const [table, name] = column.split('.');
        await dataSource.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${name}" ${type}`);
      }
    }
    expect(await nullableColumns()).toEqual(COLUMNS);
  });
});
