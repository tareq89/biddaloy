import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { UserRole } from '@biddaloy/shared';
import { createTestModule } from '@test/helpers/module.helper';
import { ALL_ENTITIES } from '@test/all-entities';
import { SEED_ADMIN_USER_ID, SEED_CLASS_1_ID, SEED_TENANT_ID } from '@test/constants';
import { SyllabusBulkUploadService } from './syllabus-bulk-upload.service';
import { ImportStagingService } from '../bulk-import/import-staging.service';
import { TeacherScopeService } from '../classes/teacher-scope.service';
import { AuditService } from '../audit/audit.service';
import { School } from '../schools/entities/school.entity';

/** [103.8] Real-DB tests: append order, duplicates, single use, tenant isolation, closed year. */
describe('SyllabusBulkUploadService (integration)', () => {
  let service: SyllabusBulkUploadService;
  let ds: DataSource;
  let subjectId: string;
  let className: string;

  const TENANT_B = '00000000-0000-4000-8000-000000000098';
  const stages = new Map<string, unknown>();
  // Single use and keyed by tenant + user, like the Redis service.
  const staging = {
    stage: async (tenantId: string, userId: string, payload: unknown) => {
      const stagingId = randomUUID();
      stages.set(`${tenantId}:${userId}:${stagingId}`, payload);
      return { stagingId, expiresAt: new Date().toISOString() };
    },
    consume: async (tenantId: string, userId: string, stagingId: string) => {
      const key = `${tenantId}:${userId}:${stagingId}`;
      const payload = stages.get(key) ?? null;
      stages.delete(key);
      return payload;
    },
  };

  beforeAll(async () => {
    const module = await createTestModule(ALL_ENTITIES, [
      SyllabusBulkUploadService,
      TeacherScopeService,
      AuditService,
      { provide: ImportStagingService, useValue: staging },
    ]);
    service = module.get(SyllabusBulkUploadService);
    ds = module.get<DataSource>(getDataSourceToken());
    [{ name: className }] = await ds.query(`SELECT name FROM classes WHERE id = $1`, [
      SEED_CLASS_1_ID,
    ]);
  }, 60000);

  afterAll(async () => {
    if (ds) await ds.destroy();
  });

  beforeEach(async () => {
    await ds.query(`DELETE FROM syllabus_topics WHERE tenant_id = $1`, [SEED_TENANT_ID]);
    // Two statements: only one current year per tenant is allowed at any moment.
    await ds.query(`UPDATE academic_years SET is_current = false WHERE tenant_id = $1`, [
      SEED_TENANT_ID,
    ]);
    await ds.query(
      `UPDATE academic_years SET is_current = (id = (SELECT academic_year_id FROM classes WHERE id = $1))
        WHERE tenant_id = $2`,
      [SEED_CLASS_1_ID, SEED_TENANT_ID],
    );
    [{ id: subjectId }] = await ds.query(
      `INSERT INTO subjects (id, tenant_id, name_en, code, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Bulk Syllabus', 'BULKSY', NOW(), NOW()) RETURNING id`,
      [SEED_TENANT_ID],
    );
  });

  const file = (...names: string[]) =>
    ({
      originalname: 'topics.csv',
      buffer: Buffer.from(
        ['class,subject,name', ...names.map((n) => `"${className}",Bulk Syllabus,"${n}"`)].join(
          '\n',
        ),
      ),
    }) as Express.Multer.File;
  const validate = (...names: string[]) =>
    service.validate(file(...names), SEED_TENANT_ID, SEED_ADMIN_USER_ID, UserRole.ADMIN);
  const commit = (stagingId: string) =>
    service.commit(stagingId, SEED_TENANT_ID, SEED_ADMIN_USER_ID, UserRole.ADMIN);
  const addTopic = (name: string, sequence: number) =>
    ds.query(
      `INSERT INTO syllabus_topics (id, tenant_id, class_id, subject_id, name, sequence, status, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'PLANNED', NOW(), NOW())`,
      [SEED_TENANT_ID, SEED_CLASS_1_ID, subjectId, name, sequence],
    );
  const topics = () =>
    ds.query(
      `SELECT name, sequence, status FROM syllabus_topics WHERE tenant_id = $1 ORDER BY sequence`,
      [SEED_TENANT_ID],
    );

  it('writes nothing on validate, then appends in file order with one audit row each', async () => {
    await addTopic('Existing', 4);
    const checked = await validate('Second', 'First');
    expect(checked.hard_error_count).toBe(0);
    expect(await topics()).toHaveLength(1);

    const result = await commit(checked.staging_id);

    expect(await topics()).toEqual([
      { name: 'Existing', sequence: 4, status: 'PLANNED' },
      { name: 'Second', sequence: 5, status: 'PLANNED' },
      { name: 'First', sequence: 6, status: 'PLANNED' },
    ]);
    const [{ n }] = await ds.query(
      `SELECT COUNT(*)::int AS n FROM audit_logs WHERE entity_id = ANY($1::uuid[])`,
      [result.created_topic_ids],
    );
    expect(n).toBe(2);
  });

  it('reports names already there or repeated in the file by row number, without the value', async () => {
    await addTopic('Fractions', 1);
    const checked = await validate('fractions', 'Decimals', 'DECIMALS');
    expect(checked.errors.map((e) => [e.row, e.code, e.value])).toEqual([
      [2, 'DUPLICATE_TOPIC', undefined],
      [4, 'DUPLICATE_TOPIC', undefined],
    ]);
    await expect(commit(checked.staging_id)).rejects.toThrow(ConflictException);
    expect(await topics()).toHaveLength(1);
  });

  it('writes nothing when a name appears between validate and commit', async () => {
    const checked = await validate('Alpha', 'Beta');
    await addTopic('Beta', 1);
    await expect(commit(checked.staging_id)).rejects.toThrow(ConflictException);
    expect(await topics()).toHaveLength(1);
  });

  it('commits a staged upload only once', async () => {
    const checked = await validate('Once');
    await commit(checked.staging_id);
    await expect(commit(checked.staging_id)).rejects.toThrow(NotFoundException);
    expect(await topics()).toHaveLength(1);
  });

  it('refuses a commit into a closed year', async () => {
    const checked = await validate('Late');
    // A closed year cannot be current (CHK_academic_years_closed_not_current).
    await ds.query(
      `UPDATE academic_years SET is_current = false, closed_at = NOW()
        WHERE id = (SELECT academic_year_id FROM classes WHERE id = $1)`,
      [SEED_CLASS_1_ID],
    );
    try {
      await expect(commit(checked.staging_id)).rejects.toMatchObject({
        response: { details: { code: 'ACADEMIC_YEAR_CLOSED' } },
      });
      expect(await topics()).toHaveLength(0);
    } finally {
      await ds.query(
        `UPDATE academic_years SET closed_at = NULL
          WHERE id = (SELECT academic_year_id FROM classes WHERE id = $1)`,
        [SEED_CLASS_1_ID],
      );
    }
  });

  it('reports a missing name by row number and writes nothing', async () => {
    const checked = await validate('');
    expect(checked.errors[0]).toMatchObject({ row: 2, column: 'name', code: 'MISSING_FIELD' });
    expect(checked.errors[0].value).toBeUndefined();
    expect(await topics()).toHaveLength(0);
  });

  it('reports a name over 200 characters without echoing it', async () => {
    const checked = await validate('x'.repeat(201));
    expect(checked.errors[0]).toMatchObject({ row: 2, column: 'name', code: 'TOO_LONG' });
    expect(checked.errors[0].value).toBeUndefined();
    expect(await topics()).toHaveLength(0);
  });

  it('reports an unknown subject by row number', async () => {
    const checked = await service.validate(
      {
        originalname: 'topics.csv',
        buffer: Buffer.from(`class,subject,name\n"${className}",No Such Subject,Topic`),
      } as Express.Multer.File,
      SEED_TENANT_ID,
      SEED_ADMIN_USER_ID,
      UserRole.ADMIN,
    );
    expect(checked.errors[0]).toMatchObject({
      row: 2,
      column: 'subject',
      code: 'SUBJECT_NOT_FOUND',
    });
    expect(checked.errors[0].value).toBeUndefined();
    expect(await topics()).toHaveLength(0);
  });

  it('writes nothing for a staged class id that is not in the tenant', async () => {
    const stagingId = randomUUID();
    stages.set(`${SEED_TENANT_ID}:${SEED_ADMIN_USER_ID}:${stagingId}`, {
      hardErrorCount: 0,
      rows: [
        { rowNumber: 2, classId: randomUUID(), subjectId, name: 'Foreign', description: null },
      ],
    });
    await expect(commit(stagingId)).rejects.toThrow('no longer exists');
    expect(await topics()).toHaveLength(0);
  });

  it("does not find another tenant's class or take its staged upload", async () => {
    const schools = ds.getRepository(School);
    if (!(await schools.findOne({ where: { id: TENANT_B } }))) {
      await schools.save({ id: TENANT_B, name: 'Other', slug: 'bulk-syllabus-other' });
    }
    await ds.query(
      `INSERT INTO academic_years (id, tenant_id, name, start_date, end_date, is_current)
       VALUES (gen_random_uuid(), $1, 'B', '2026-01-01', '2026-12-31', true) ON CONFLICT DO NOTHING`,
      [TENANT_B],
    );
    const other = await service.validate(
      file('Stolen'),
      TENANT_B,
      SEED_ADMIN_USER_ID,
      UserRole.ADMIN,
    );
    expect(other.errors[0].code).toBe('CLASS_NOT_FOUND');

    const mine = await validate('Mine');
    await expect(
      service.commit(mine.staging_id, TENANT_B, SEED_ADMIN_USER_ID, UserRole.ADMIN),
    ).rejects.toThrow(NotFoundException);
  });
});
