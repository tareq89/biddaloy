import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest = require('supertest');
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import { configureApiVersioning } from '@test/helpers/e2e-app.helper';
import { buildValidationPipeOptions } from '../../validation-pipe';
import { AllExceptionsFilter } from '../../common/filters/http-exception.filter';
import { UserRole } from '@biddaloy/shared';
import {
  SEED_TENANT_ID,
  SEED_ADMIN_EMAIL,
  SEED_ADMIN_USER_ID,
  SEED_ADMIN_PASSWORD,
  SEED_ACADEMIC_YEAR_ID,
  SEED_CLASS_1_ID,
} from '@test/constants';

/**
 * E2E tests for the Subjects endpoints (`/subjects`,
 * `/classes/:classId/subjects`). Covers every route's allowed and denied
 * role, and missing/wrong `X-Tenant-ID`.
 */
describe('Subjects E2E', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let adminToken: string;

  const TENANT_ID = SEED_TENANT_ID;
  const OTHER_TENANT_ID = '00000000-0000-4000-8000-000000000099';

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/biddaloy';
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-do-not-use-in-production';
    process.env.NODE_ENV = 'test';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApiVersioning(app);
    app.useGlobalPipes(new ValidationPipe(buildValidationPipeOptions()));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    await app.listen(0);

    dataSource = app.get(DataSource);

    await dataSource.query(
      `INSERT INTO schools (id, name, slug, created_at, updated_at)
       VALUES ('${OTHER_TENANT_ID}', 'Other School', 'other-school', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );
    // The seed admin also holds ADMIN in OTHER_TENANT_ID, purely so this
    // spec can set up an "other tenant's subject" fixture through the
    // same HTTP API rather than inserting rows directly — the token's
    // memberships array (not the X-Tenant-ID header alone) is what
    // ContextGuard checks, so this must be a real membership row.
    await dataSource.query(
      `INSERT INTO user_tenants (user_id, tenant_id, role, created_at, updated_at)
       VALUES ('${SEED_ADMIN_USER_ID}', '${OTHER_TENANT_ID}', '${UserRole.ADMIN}', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );

    const loginRes = await supertest(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: SEED_ADMIN_EMAIL, password: SEED_ADMIN_PASSWORD })
      .expect(200);
    adminToken = loginRes.body.access_token;
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  async function studentToken(): Promise<string> {
    await dataSource.query(
      `INSERT INTO user_tenants (user_id, tenant_id, role, created_at, updated_at)
       VALUES ('${SEED_ADMIN_USER_ID}', '${SEED_TENANT_ID}', '${UserRole.STUDENT}', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );
    const loginRes = await supertest(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: SEED_ADMIN_EMAIL, password: SEED_ADMIN_PASSWORD })
      .expect(200);
    return loginRes.body.access_token;
  }

  async function teacherToken(): Promise<string> {
    await dataSource.query(
      `INSERT INTO user_tenants (user_id, tenant_id, role, created_at, updated_at)
       VALUES ('${SEED_ADMIN_USER_ID}', '${SEED_TENANT_ID}', '${UserRole.TEACHER}', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );
    const loginRes = await supertest(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: SEED_ADMIN_EMAIL, password: SEED_ADMIN_PASSWORD })
      .expect(200);
    return loginRes.body.access_token;
  }

  describe('POST /subjects', () => {
    it('creates a subject as ADMIN', async () => {
      const res = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Mathematics', code: 'MATH' })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.code).toBe('MATH');
      expect(res.body.tenant_id).toBe(TENANT_ID);
    });

    it('returns 401 without X-Tenant-ID', async () => {
      const res = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name_en: 'Mathematics', code: 'MATH2' })
        .expect(401);

      expect(res.body.message).toBe('X-Tenant-ID header is required');
    });

    it('returns 401 for a tenant the caller has no membership in', async () => {
      const NO_MEMBERSHIP_TENANT_ID = '00000000-0000-4000-8000-000000000098';
      await dataSource.query(
        `INSERT INTO schools (id, name, slug, created_at, updated_at)
         VALUES ('${NO_MEMBERSHIP_TENANT_ID}', 'No Membership School', 'no-membership-school', NOW(), NOW())
         ON CONFLICT DO NOTHING`,
      );

      const res = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', NO_MEMBERSHIP_TENANT_ID)
        .send({ name_en: 'Mathematics', code: 'MATH2B' })
        .expect(401);

      expect(res.body.message).toContain('not a member');
    });

    it('returns 403 for STUDENT role', async () => {
      const token = await studentToken();
      await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant-ID', TENANT_ID)
        .set('X-Role', UserRole.STUDENT)
        .send({ name_en: 'Mathematics', code: 'MATH3' })
        .expect(403);
    });

    it('returns 400 on missing required fields', async () => {
      await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({})
        .expect(400);
    });
  });

  describe('GET /subjects', () => {
    it('lists subjects for TEACHER role', async () => {
      await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Bangla', code: 'BAN' })
        .expect(201);

      const token = await teacherToken();
      const res = await supertest(app.getHttpServer())
        .get('/api/v1/subjects')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant-ID', TENANT_ID)
        .set('X-Role', UserRole.TEACHER)
        .expect(200);

      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe('GET /subjects/:id', () => {
    it('returns 404 for a subject that does not belong to the tenant', async () => {
      const createRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', OTHER_TENANT_ID)
        .send({ name_en: 'English', code: 'ENG' })
        .expect(201);

      await supertest(app.getHttpServer())
        .get(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(404);
    });
  });

  describe('PATCH /subjects/:id', () => {
    it('updates a subject as ADMIN', async () => {
      const createRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Physics', code: 'PHY' })
        .expect(201);

      const res = await supertest(app.getHttpServer())
        .patch(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Physics (updated)' })
        .expect(200);

      expect(res.body.name_en).toBe('Physics (updated)');
    });

    it('returns 403 for STUDENT role', async () => {
      const createRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Chemistry', code: 'CHE' })
        .expect(201);

      const token = await studentToken();
      await supertest(app.getHttpServer())
        .patch(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant-ID', TENANT_ID)
        .set('X-Role', UserRole.STUDENT)
        .send({ name_en: 'Changed' })
        .expect(403);
    });
  });

  describe('DELETE /subjects/:id', () => {
    it('soft-deletes a subject as ADMIN', async () => {
      const createRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Geography', code: 'GEO' })
        .expect(201);

      await supertest(app.getHttpServer())
        .delete(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(200);

      await supertest(app.getHttpServer())
        .get(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(404);
    });

    it('[2627] returns 409 SUBJECT_IN_USE when an exam component uses the subject', async () => {
      const createRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Civics 2627', code: 'CIV2627' })
        .expect(201);
      const [year] = await dataSource.query(
        `INSERT INTO academic_years (tenant_id, name, start_date, end_date, created_at, updated_at)
         VALUES ($1, 'Subj guard 2627', '2018-01-01', '2018-12-31', NOW(), NOW()) RETURNING id`,
        [TENANT_ID],
      );
      const [klass] = await dataSource.query(
        `INSERT INTO classes (tenant_id, academic_year_id, name, created_at, updated_at)
         VALUES ($1, $2, 'Subj guard class', NOW(), NOW()) RETURNING id`,
        [TENANT_ID, year.id],
      );
      const [exam] = await dataSource.query(
        `INSERT INTO exams (tenant_id, academic_year_id, class_id, name, kind, created_at, updated_at)
         VALUES ($1, $2, $3, 'Subj guard exam', 'TERM', NOW(), NOW()) RETURNING id`,
        [TENANT_ID, year.id, klass.id],
      );
      await dataSource.query(
        `INSERT INTO exam_components (tenant_id, exam_id, subject_id, name, kind, full_marks, sequence, created_at, updated_at)
         VALUES ($1, $2, $3, 'Written', 'WRITTEN', 100, 1, NOW(), NOW())`,
        [TENANT_ID, exam.id, createRes.body.id],
      );

      const res = await supertest(app.getHttpServer())
        .delete(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(409);

      expect(res.body.details?.code).toBe('SUBJECT_IN_USE');
      expect(res.body.details?.exam_components_count).toBe(1);
      await supertest(app.getHttpServer())
        .get(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(200);
    });

    it('returns 403 for STUDENT role', async () => {
      const createRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'History', code: 'HIS' })
        .expect(201);

      const token = await studentToken();
      await supertest(app.getHttpServer())
        .delete(`/api/v1/subjects/${createRes.body.id}`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant-ID', TENANT_ID)
        .set('X-Role', UserRole.STUDENT)
        .expect(403);
    });
  });

  describe('class-subject attachment routes', () => {
    it('attaches, lists, and detaches a subject on a class', async () => {
      const subjectRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Art', code: 'ART' })
        .expect(201);

      await supertest(app.getHttpServer())
        .post(`/api/v1/classes/${SEED_CLASS_1_ID}/subjects`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ subject_id: subjectRes.body.id, academic_year_id: SEED_ACADEMIC_YEAR_ID })
        .expect(201);

      const listRes = await supertest(app.getHttpServer())
        .get(`/api/v1/classes/${SEED_CLASS_1_ID}/subjects`)
        .query({ academic_year_id: SEED_ACADEMIC_YEAR_ID })
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(200);

      expect(listRes.body).toHaveLength(1);
      expect(listRes.body[0].subject_id).toBe(subjectRes.body.id);

      await supertest(app.getHttpServer())
        .delete(`/api/v1/classes/${SEED_CLASS_1_ID}/subjects/${subjectRes.body.id}`)
        .query({ academic_year_id: SEED_ACADEMIC_YEAR_ID })
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(200);

      const listAfterRes = await supertest(app.getHttpServer())
        .get(`/api/v1/classes/${SEED_CLASS_1_ID}/subjects`)
        .query({ academic_year_id: SEED_ACADEMIC_YEAR_ID })
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(200);

      expect(listAfterRes.body).toHaveLength(0);

      const [detachedRow] = await dataSource.query(
        `SELECT deleted_at FROM class_subjects
         WHERE class_id = $1 AND subject_id = $2 AND academic_year_id = $3`,
        [SEED_CLASS_1_ID, subjectRes.body.id, SEED_ACADEMIC_YEAR_ID],
      );
      expect(detachedRow.deleted_at).not.toBeNull();
    });

    it('returns 403 attaching a subject as STUDENT', async () => {
      const subjectRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ name_en: 'Music', code: 'MUS' })
        .expect(201);

      const token = await studentToken();
      await supertest(app.getHttpServer())
        .post(`/api/v1/classes/${SEED_CLASS_1_ID}/subjects`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-Tenant-ID', TENANT_ID)
        .set('X-Role', UserRole.STUDENT)
        .send({ subject_id: subjectRes.body.id, academic_year_id: SEED_ACADEMIC_YEAR_ID })
        .expect(403);
    });

    it('returns 404 attaching a subject from another tenant', async () => {
      const otherSubjectRes = await supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', OTHER_TENANT_ID)
        .send({ name_en: 'Drama', code: 'DRA' })
        .expect(201);

      await supertest(app.getHttpServer())
        .post(`/api/v1/classes/${SEED_CLASS_1_ID}/subjects`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .send({ subject_id: otherSubjectRes.body.id, academic_year_id: SEED_ACADEMIC_YEAR_ID })
        .expect(404);
    });
  });

  describe('POST /subjects/import', () => {
    function validate(csv: string, headers: Record<string, string> = {}, name = 'subjects.csv') {
      return supertest(app.getHttpServer())
        .post('/api/v1/subjects/import/validate')
        .set({ Authorization: `Bearer ${adminToken}`, 'X-Tenant-ID': TENANT_ID, ...headers })
        .attach('file', Buffer.from(csv, 'utf8'), name);
    }
    function commit(stagingId: string, headers: Record<string, string> = {}) {
      return supertest(app.getHttpServer())
        .post('/api/v1/subjects/import/commit')
        .set({ Authorization: `Bearer ${adminToken}`, 'X-Tenant-ID': TENANT_ID, ...headers })
        .send({ staging_id: stagingId });
    }
    function addSubject(code: string, tenantId = TENANT_ID) {
      return supertest(app.getHttpServer())
        .post('/api/v1/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', tenantId)
        .send({ name_en: 'Existing', code })
        .expect(201);
    }
    const saved = (tenantId = TENANT_ID): Promise<Record<string, unknown>[]> =>
      dataSource.query(
        `SELECT name_en, name_bn, code, is_active FROM subjects
         WHERE tenant_id = $1 AND deleted_at IS NULL ORDER BY code`,
        [tenantId],
      );

    it('checks without writing, then saves every row once', async () => {
      // BOM first, as Excel's "CSV UTF-8" writes it; the blank line is skipped.
      const checked = await validate(
        '\uFEFFname_en,name_bn,code\nArabic,আরবি,ARA\n,,\nCivics,,CIV\n',
      ).expect(201);
      expect(checked.body).toMatchObject({ rows_to_create: 2, hard_error_count: 0, errors: [] });
      expect(await saved()).toEqual([]);

      const done = await commit(checked.body.staging_id).expect(201);
      expect(done.body).toEqual({ success_count: 2 });
      expect(await saved()).toEqual([
        { name_en: 'Arabic', name_bn: 'আরবি', code: 'ARA', is_active: true },
        { name_en: 'Civics', name_bn: null, code: 'CIV', is_active: true },
      ]);
      await commit(checked.body.staging_id).expect(404);
    });

    it('reports each problem row and refuses to save the file', async () => {
      await addSubject('TAKEN');
      // Another school's code is free here.
      await addSubject('OTHER', OTHER_TENANT_ID);
      const checked = await validate(
        [
          'name_en,code',
          'Fine,OTHER',
          'Again,OTHER',
          'Clash,TAKEN',
          ',NONAME',
          `Long,${'X'.repeat(21)}`,
        ].join('\n'),
      ).expect(201);
      expect(
        checked.body.errors.map((e: { row: number; column: string; code: string }) => [
          e.row,
          e.column,
          e.code,
        ]),
      ).toEqual([
        [3, 'code', 'SUBJECT_CODE_REPEATED'],
        [4, 'code', 'SUBJECT_CODE_TAKEN'],
        [5, 'name_en', 'MISSING_FIELD'],
        [6, 'code', 'TOO_LONG'],
      ]);
      await commit(checked.body.staging_id).expect(409);
      expect(await saved()).toHaveLength(1);
    });

    it('saves nothing when a code is taken between the check and the save', async () => {
      const checked = await validate('name_en,code\nArabic,ARA\nCivics,CIV').expect(201);
      await addSubject('CIV');
      await commit(checked.body.staging_id).expect(409);
      expect((await saved()).map((s) => s.code)).toEqual(['CIV']);
    });

    it('takes the code of a deleted subject again', async () => {
      const old = await addSubject('ARA');
      await supertest(app.getHttpServer())
        .delete(`/api/v1/subjects/${old.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-ID', TENANT_ID)
        .expect(200);
      const checked = await validate('name_en,code\nArabic,ARA').expect(201);
      expect(checked.body.hard_error_count).toBe(0);
      await commit(checked.body.staging_id).expect(201);
    });

    it('refuses a file without the code column, and a wrong file type', async () => {
      await validate('name_en\nArabic').expect(400);
      await validate('name_en,code\nArabic,ARA', {}, 'subjects.txt').expect(400);
    });

    it('refuses a file with more than 500 subjects', async () => {
      const rows = Array.from({ length: 501 }, (_, i) => `Subject ${i},S${i}`);
      await validate(['name_en,code', ...rows].join('\n')).expect(400);
    });

    it('needs a school the caller belongs to, and CLASS_MANAGE', async () => {
      const csv = 'name_en,code\nArabic,ARA';
      const { staging_id } = (await validate(csv).expect(201)).body as { staging_id: string };
      const noSchool = { 'X-Tenant-ID': '00000000-0000-4000-8000-000000000098' };
      await validate(csv, noSchool).expect(401);
      await commit(staging_id, noSchool).expect(401);
      // A file checked in one school cannot be saved into another.
      await commit(staging_id, { 'X-Tenant-ID': OTHER_TENANT_ID }).expect(404);

      for (const path of ['validate', 'commit']) {
        await supertest(app.getHttpServer())
          .post(`/api/v1/subjects/import/${path}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(401);
      }

      const asTeacher = {
        Authorization: `Bearer ${await teacherToken()}`,
        'X-Role': UserRole.TEACHER,
      };
      await validate(csv, asTeacher).expect(403);
      await commit(staging_id, asTeacher).expect(403);
      expect(await saved()).toEqual([]);
    });
  });
});
