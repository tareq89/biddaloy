import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { SchoolStatus, UserRole } from '@biddaloy/shared';
import { School } from '../modules/schools/entities/school.entity';
import { User } from '../modules/users/entities/user.entity';
import { UserTenant } from '../modules/auth/entities/user-tenant.entity';
import { hashPassword } from '../modules/auth/password-hash';
import { normalizeEmail } from '../modules/auth/normalize-identifier';
import { createScriptAppContext } from './script-app-context';

/**
 * Makes sure the smoke-test school exists, on every deploy.
 *
 *   node server/dist/scripts/ensure-smoke-school.js
 *
 * Reads SMOKE_SCHOOL_SLUG and SMOKE_{ADMIN,TEACHER}_{EMAIL,PASSWORD} (the same sops values the
 * smoke test logs in with). If a school with that slug exists it changes nothing, so a deploy
 * never overwrites a school someone fixed by hand. If not, one transaction creates the school,
 * an ADMIN and a TEACHER with those logins. If any SMOKE_* value is unset it does nothing: the
 * deploy's own preflight already requires them on prod and staging.
 *
 * Output carries the slug and counts only, never an email or a password (Rule 13).
 * ponytail: direct inserts, no invitation, trial, legal or audit rows: a smoke school needs
 * none of them. Use ProvisioningService if it ever has to behave like a real school.
 */
export type SmokeEnv = Record<string, string | undefined>;

const KEYS = [
  'SMOKE_SCHOOL_SLUG',
  'SMOKE_ADMIN_EMAIL',
  'SMOKE_ADMIN_PASSWORD',
  'SMOKE_TEACHER_EMAIL',
  'SMOKE_TEACHER_PASSWORD',
] as const;

export type EnsureResult = 'skipped' | 'exists' | 'created';

export async function ensureSmokeSchool(ds: DataSource, env: SmokeEnv): Promise<EnsureResult> {
  if (KEYS.some((k) => !env[k]?.trim())) return 'skipped';
  const slug = env.SMOKE_SCHOOL_SLUG!.trim();
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('SMOKE_SCHOOL_SLUG is not a valid slug');

  const people = [
    { role: UserRole.ADMIN, name: 'Smoke Admin', who: 'ADMIN' },
    { role: UserRole.TEACHER, name: 'Smoke Teacher', who: 'TEACHER' },
  ].map((p) => ({
    ...p,
    email: env[`SMOKE_${p.who}_EMAIL`]!.trim(),
    password: env[`SMOKE_${p.who}_PASSWORD`]!,
  }));
  // No strength rule on purpose: these are machine-made secrets (`openssl rand -hex 16`, letters and
  // digits only), which the staff rule refuses, and sign-in never checks it either.
  const hashes = await Promise.all(people.map((p) => hashPassword(p.password)));

  return ds.transaction(async (em) => {
    if (await em.exists(School, { where: { slug }, withDeleted: true })) return 'exists';
    // Only a new school is checked: an existing one keeps whatever emails it already has. The smoke
    // logs in with the email exactly as configured and sign-in matches it exactly, so a new email
    // that would be stored differently (upper case) could never log in.
    if (people.some((p) => normalizeEmail(p.email) !== p.email)) {
      throw new Error('a SMOKE_*_EMAIL must be lowercase');
    }
    const school = await em.save(
      em.create(School, { name: 'Smoke Test School', slug, status: SchoolStatus.ACTIVE }),
    );
    for (const [i, p] of people.entries()) {
      // A fixed text that never echoes the email (Rule 23).
      if (await em.exists(User, { where: { email: p.email }, withDeleted: true })) {
        throw new Error('a smoke login email already belongs to another account');
      }
      const user = await em.save(
        em.create(User, {
          email: p.email,
          full_name: p.name,
          password_hash: hashes[i],
          email_verified_at: new Date(),
        }),
      );
      await em.save(
        em.create(UserTenant, { user_id: user.id, tenant_id: school.id, role: p.role }),
      );
    }
    return 'created';
  });
}

if (require.main === module) {
  void (async () => {
    let code = 1;
    const app = await createScriptAppContext();
    try {
      const result = await ensureSmokeSchool(app.get(DataSource), process.env);
      console.log(`smoke school: ${result}`);
      code = 0;
    } catch (err) {
      // One fixed line for every failure (Rule 23): the cause is in the app logs, not echoed here.
      console.error(
        'ensure-smoke-school failed: check the SMOKE_* values and the existing accounts',
      );
    }
    await app.close();
    process.exit(code);
  })();
}
