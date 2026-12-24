import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DataSource } from 'typeorm';
import { getDataSourceToken } from '@nestjs/typeorm';
import { createTestModule } from '@test/helpers/module.helper';
import { ALL_ENTITIES } from '@test/all-entities';
import { verifyPassword } from '../modules/auth/password-hash';
import { ensureSmokeSchool, type SmokeEnv } from './ensure-smoke-school';

describe('ensure-smoke-school (integration)', () => {
  let ds: DataSource;
  const tag = `${process.pid}-${Date.now()}`;
  const slug = `smoke-it-${tag}`;
  const env: SmokeEnv = {
    SMOKE_SCHOOL_SLUG: slug,
    SMOKE_ADMIN_EMAIL: `smoke-admin-${tag}@example.com`,
    SMOKE_ADMIN_PASSWORD: '0a1b2c3d4e5f60718293a4b5c6d7e8f9',
    SMOKE_TEACHER_EMAIL: `smoke-teacher-${tag}@example.com`,
    SMOKE_TEACHER_PASSWORD: 'f9e8d7c6b5a493827160f5e4d3c2b1a0',
  };

  beforeAll(async () => {
    const module = await createTestModule(ALL_ENTITIES, []);
    ds = module.get<DataSource>(getDataSourceToken());
  });

  afterAll(async () => {
    await ds.query(
      `DELETE FROM user_tenants WHERE tenant_id IN (SELECT id FROM schools WHERE slug = $1)`,
      [slug],
    );
    await ds.query(`DELETE FROM users WHERE email LIKE $1`, [`smoke-%-${tag}@example.com`]);
    await ds.query(`DELETE FROM schools WHERE slug = $1`, [slug]);
  });

  it('does nothing when a SMOKE_* value is unset', async () => {
    expect(await ensureSmokeSchool(ds, { ...env, SMOKE_TEACHER_PASSWORD: '' })).toBe('skipped');
    expect(await ds.query(`SELECT 1 FROM schools WHERE slug = $1`, [slug])).toHaveLength(0);
  });

  it('creates the school with an ADMIN and a TEACHER whose passwords verify', async () => {
    expect(await ensureSmokeSchool(ds, env)).toBe('created');
    const rows = await ds.query(
      `SELECT u.email, u.password_hash, ut.role
         FROM schools s JOIN user_tenants ut ON ut.tenant_id = s.id JOIN users u ON u.id = ut.user_id
        WHERE s.slug = $1 ORDER BY ut.role`,
      [slug],
    );
    expect(rows.map((r: { role: string }) => r.role)).toEqual(['ADMIN', 'TEACHER']);
    // Stored exactly as configured: the smoke logs in with that same string.
    expect(rows[0].email).toBe(env.SMOKE_ADMIN_EMAIL);
    expect(await verifyPassword(env.SMOKE_ADMIN_PASSWORD!, rows[0].password_hash)).toBe(true);
    expect(await verifyPassword(env.SMOKE_TEACHER_PASSWORD!, rows[1].password_hash)).toBe(true);
  });

  it('leaves an existing school exactly as it is', async () => {
    // A hand-fixed password must survive the next deploy.
    await ds.query(`UPDATE users SET full_name = 'Edited by hand' WHERE email = $1`, [
      env.SMOKE_TEACHER_EMAIL!.toLowerCase(),
    ]);
    // Business rule: an existing school keeps the stored smoke login hashes unchanged.
    const logins = () =>
      ds.query(`SELECT email, password_hash FROM users WHERE email = ANY($1) ORDER BY email`, [
        [env.SMOKE_ADMIN_EMAIL!.toLowerCase(), env.SMOKE_TEACHER_EMAIL!.toLowerCase()],
      ]);
    const before = await logins();
    expect(before).toHaveLength(2); // so the comparison below cannot pass on empty results
    expect(
      await ensureSmokeSchool(ds, {
        ...env,
        SMOKE_ADMIN_PASSWORD: 'ffffffffffffffffffffffffffffffff',
        // A legacy mixed-case email on an existing school is not refused.
        SMOKE_ADMIN_EMAIL: env.SMOKE_ADMIN_EMAIL!.toUpperCase(),
      }),
    ).toBe('exists');
    expect(await logins()).toEqual(before);
    const [u] = await ds.query(`SELECT full_name FROM users WHERE email = $1`, [
      env.SMOKE_TEACHER_EMAIL!.toLowerCase(),
    ]);
    expect(u.full_name).toBe('Edited by hand');
  });

  it('refuses a login email that another account already holds, and creates nothing', async () => {
    const other = `smoke-other-${tag}`;
    await expect(
      ensureSmokeSchool(ds, {
        ...env,
        SMOKE_SCHOOL_SLUG: other,
        SMOKE_ADMIN_EMAIL: env.SMOKE_TEACHER_EMAIL, // already taken above
      }),
    ).rejects.toThrow('already belongs to another account');
    // The whole transaction rolled back: no half-made school.
    expect(await ds.query(`SELECT 1 FROM schools WHERE slug = $1`, [other])).toHaveLength(0);
  });

  it('refuses an upper-case login email before writing', async () => {
    const other = `smoke-case-${tag}`;
    await expect(
      ensureSmokeSchool(ds, {
        ...env,
        SMOKE_SCHOOL_SLUG: other,
        SMOKE_TEACHER_EMAIL: `Smoke-Case-${tag}@example.com`,
      }),
    ).rejects.toThrow('must be lowercase');
    expect(await ds.query(`SELECT 1 FROM schools WHERE slug = $1`, [other])).toHaveLength(0);
  });

  it('refuses a bad slug before writing', async () => {
    await expect(ensureSmokeSchool(ds, { ...env, SMOKE_SCHOOL_SLUG: 'Bad Slug' })).rejects.toThrow(
      'not a valid slug',
    );
  });
});
