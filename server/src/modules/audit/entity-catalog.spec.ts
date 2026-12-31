import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { AUDIT_ENTITY_TYPES } from '@biddaloy/shared';

/**
 * Contract test: `AUDIT_ENTITY_TYPES` (shared/src/audit/entity-types.ts) is
 * the single source of truth for `entity_type` literals written under
 * `server/src`. This test fails if the two ever drift in either direction —
 * a literal the server writes that isn't in the catalog (a filter option
 * the client can never show), or a catalog entry no server code writes
 * anymore (dead option in the client filter).
 *
 * Walks the filesystem directly (not `rg`) so this test has no external
 * tool dependency and runs the same in CI as locally.
 */
const ENTITY_TYPE_LITERAL = /entity_type:\s*'([A-Za-z_]+)'/g;

/** Catalog entries kept only for read-compatibility with historical audit
 * rows — no server code writes them anymore, on purpose (see
 * `entity-types.ts`'s own comment on each). Excluded from the "dead entry"
 * check below, which otherwise exists specifically to catch entries that
 * became dead *by accident*.
 */
const DEPRECATED_READ_ONLY_ENTRIES = new Set(['SchoolHoliday']);

// first written by Epic 67 audit (67.5.01) — delete this set then
const PENDING_EPIC_67_ENTRIES = new Set(['Alert']);

// first written by Epic 68 promotion-run service (#2268) — delete this set then
const PENDING_EPIC_68_ENTRIES = new Set(['PromotionRun']);

// first written by Epic 99 (#3789) — delete this set then
const PENDING_EPIC_99_ENTRIES = new Set([
  'ImpersonationSession',
  'PlatformAnnouncement',
  'PlatformSchoolNote',
]);
// first written by Epic 100 cockpit money services (#3851 onward) — delete this set then
const PENDING_EPIC_100_ENTRIES = new Set([
  'Coupon',
  'Plan',
  'SeatOrder',
  'SmsBundleCatalog',
  'SmsBundleOrder',
  'SmsStockEntry',
]);

// first written by #4463 — delete this set then
const PENDING_EPIC_103_ENTRIES = new Set(['Homework', 'HomeworkAssignment']);

function collectServerSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const fullPath = join(dir, name);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      files.push(...collectServerSourceFiles(fullPath));
    } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

function collectWrittenEntityTypes(serverSrcDir: string): Set<string> {
  const found = new Set<string>();
  for (const file of collectServerSourceFiles(serverSrcDir)) {
    const content = readFileSync(file, 'utf8');
    for (const match of content.matchAll(ENTITY_TYPE_LITERAL)) {
      found.add(match[1]);
    }
  }
  return found;
}

describe('audit entity-type catalog contract', () => {
  const serverSrcDir = join(__dirname, '..', '..');

  it('contains every entity_type literal written under server/src', () => {
    const written = collectWrittenEntityTypes(serverSrcDir);
    const catalog = new Set<string>(AUDIT_ENTITY_TYPES);

    const missingFromCatalog = [...written].filter((type) => !catalog.has(type));
    expect(missingFromCatalog).toEqual([]);
  }, 30_000); // filesystem scan of server/src; hit the 5s default under a full parallel run

  it('has no dead catalog entries — every entry is written somewhere under server/src', () => {
    const written = collectWrittenEntityTypes(serverSrcDir);

    const deadEntries = AUDIT_ENTITY_TYPES.filter(
      (type) =>
        !written.has(type) &&
        !DEPRECATED_READ_ONLY_ENTRIES.has(type) &&
        !PENDING_EPIC_67_ENTRIES.has(type) &&
        !PENDING_EPIC_68_ENTRIES.has(type) &&
        !PENDING_EPIC_99_ENTRIES.has(type) &&
        !PENDING_EPIC_100_ENTRIES.has(type) &&
        !PENDING_EPIC_103_ENTRIES.has(type),
    );
    expect(deadEntries).toEqual([]);
  });
});
