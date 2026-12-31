import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import supertest = require('supertest');
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { UserRole } from '@biddaloy/shared';
import { configureApiVersioning } from '@test/helpers/e2e-app.helper';
import {
  SEED_ADMIN_EMAIL,
  SEED_ADMIN_PASSWORD,
  SEED_ADMIN_USER_ID,
  SEED_CLASS_1_ID,
  SEED_SECTION_1_ID,
  SEED_TENANT_ID,
} from '@test/constants';
import { AppModule } from '../../app.module';
import { buildValidationPipeOptions } from '../../validation-pipe';
import { AllExceptionsFilter } from '../../common/filters/http-exception.filter';

/** [103.8] `/syllabus-topics/bulk`: teacher scope, file cap and tenant header. */
describe('Syllabus Bulk Upload E2E', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;
  let subjectId: string;
  let className: string;

  const PATH = '/api/v1/syllabus-topics/bulk';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApiVersioning(app);
    app.useGlobalFilters(new AllExceptionsFilter()); // as main.ts: parse errors become 400
    app.useGlobalPipes(new ValidationPipe(buildValidationPipeOptions()));
    await app.init();
    dataSource = app.get(DataSource);

    // One user, both roles; `X-Role` picks one.
    await dataSource.query(
      `INSERT INTO user_tenants (user_id, tenant_id, role, created_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW()) ON CONFLICT DO NOTHING`,
      [SEED_ADMIN_USER_ID, SEED_TENANT_ID, UserRole.TEACHER],
    );
    const res = await supertest(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: SEED_ADMIN_EMAIL, password: SEED_ADMIN_PASSWORD })
      .expect(200);
    token = res.body.access_token;
    [{ name: className }] = await dataSource.query(`SELECT name FROM classes WHERE id = $1`, [
      SEED_CLASS_1_ID,
    ]);
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  // `subjects` is cleared before every test by test/setup.ts.
  beforeEach(async () => {
    [{ id: subjectId }] = await dataSource.query(
      `INSERT INTO subjects (id, tenant_id, name_en, code, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Bulk Syllabus E2E', 'BULKSE', NOW(), NOW()) RETURNING id`,
      [SEED_TENANT_ID],
    );
  });

  const post = (route: string, role: UserRole, tenant: string | null) => {
    const req = supertest(app.getHttpServer())
      .post(`${PATH}/${route}`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Role', role);
    return tenant === null ? req : req.set('X-Tenant-ID', tenant);
  };
  const csv = () => Buffer.from(`class,subject,name\n"${className}",Bulk Syllabus E2E,Fractions`);
  const validate = (role: UserRole, buffer = csv()) =>
    post('validate', role, SEED_TENANT_ID).attach('file', buffer, 'topics.csv');
  const commit = (role: UserRole, stagingId: string) =>
    post('commit', role, SEED_TENANT_ID).send({ staging_id: stagingId });

  async function assignTeacher(): Promise<void> {
    const teacherId = randomUUID();
    await dataSource.query(
      `WITH sp AS (
         INSERT INTO staff_profiles (id, user_id, tenant_id, employee_id, created_at, updated_at)
         VALUES (gen_random_uuid(), $2::uuid, $3::uuid, 'EMP-BULK-' || $1, NOW(), NOW())
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET updated_at = NOW()
         RETURNING id
       )
       INSERT INTO teachers (id, user_id, tenant_id, employee_id, designations, staff_profile_id, created_at, updated_at)
       SELECT $1::uuid, $2::uuid, $3::uuid, 'EMP-BULK-' || $1, '{}', sp.id, NOW(), NOW() FROM sp`,
      [teacherId, SEED_ADMIN_USER_ID, SEED_TENANT_ID],
    );
    await dataSource.query(
      `INSERT INTO teacher_class_sections (id, teacher_id, section_id, tenant_id, subject_id, assignment_type, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'SUBJECT_TEACHER', NOW())`,
      [teacherId, SEED_SECTION_1_ID, SEED_TENANT_ID, subjectId],
    );
  }

  it('lets an assigned teacher validate and commit', async () => {
    await assignTeacher();
    const checked = await validate(UserRole.TEACHER).expect(201);
    expect(checked.body.hard_error_count).toBe(0);
    const res = await commit(UserRole.TEACHER, checked.body.staging_id).expect(201);
    expect(res.body.success_count).toBe(1);
  });

  it('refuses a teacher outside the class and subject, at validate and at commit', async () => {
    const checked = await validate(UserRole.TEACHER).expect(201);
    expect(checked.body.errors[0]).toMatchObject({ row: 2, code: 'NO_ACCESS' });
    await commit(UserRole.TEACHER, checked.body.staging_id).expect(409);
  });

  it('refuses a commit when the teacher is no longer assigned', async () => {
    await assignTeacher();
    const checked = await validate(UserRole.TEACHER).expect(201);
    await dataSource.query(`DELETE FROM teacher_class_sections WHERE subject_id = $1`, [subjectId]);
    const res = await commit(UserRole.TEACHER, checked.body.staging_id).expect(403);
    expect(res.body.details?.code ?? res.body.message?.details?.code).toBe('SYLLABUS_OUT_OF_SCOPE');
  });

  it('refuses non-XLSX bytes named .xlsx and writes nothing', async () => {
    const count = async () =>
      (await dataSource.query('SELECT COUNT(*)::int AS n FROM syllabus_topics'))[0].n;
    const before = await count();
    const res = await post('validate', UserRole.ADMIN, SEED_TENANT_ID).attach(
      'file',
      Buffer.from('not a zip'),
      'topics.xlsx',
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(await count()).toBe(before);
  });

  it('refuses a file over 5MB', async () => {
    await validate(UserRole.ADMIN, Buffer.alloc(5 * 1024 * 1024 + 1, 'a')).expect(413);
  });

  it('validate without X-Tenant-ID is refused', async () => {
    await post('validate', UserRole.ADMIN, null).expect(401);
  });

  it('validate with an invalid X-Tenant-ID is refused', async () => {
    await post('validate', UserRole.ADMIN, 'not-a-uuid').expect(401);
  });

  it('commit without X-Tenant-ID is refused', async () => {
    await post('commit', UserRole.ADMIN, null).send({ staging_id: randomUUID() }).expect(401);
  });

  it('commit with an invalid X-Tenant-ID is refused', async () => {
    await post('commit', UserRole.ADMIN, 'not-a-uuid')
      .send({ staging_id: randomUUID() })
      .expect(401);
  });
});
