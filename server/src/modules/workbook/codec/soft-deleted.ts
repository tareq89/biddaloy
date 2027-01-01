import type { EntityManager } from 'typeorm';
import type { TabSpec } from './tab-spec';

/** Table, soft-delete column and tenant column of a tab's entity, or null when the entity is not
 * both tenant-scoped and soft-deleted (then there is nothing to revive). */
function softDeleteTarget(tab: TabSpec<any, any>, m: EntityManager) {
  if (!m.connection?.hasMetadata(tab.entity)) return null; // test doubles have no schema
  const meta = m.connection.getMetadata(tab.entity);
  const deleted =
    meta.deleteDateColumn ??
    (tab.softDeleteProperty ? meta.findColumnWithPropertyName(tab.softDeleteProperty) : undefined);
  const tenant = meta.findColumnWithPropertyName('tenant_id');
  const id = meta.findColumnWithPropertyName('id');
  if (!deleted || !tenant || !id) return null;
  return { table: meta.tableName, deleted: deleted.databaseName, tenant: tenant.databaseName };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idsOf = (rows: readonly unknown[]): string[] =>
  rows
    .map((r) => (r as { id?: unknown }).id)
    .filter((id): id is string => typeof id === 'string' && UUID.test(id));

/**
 * [#688] Ids from the workbook's rows that name a soft-deleted row of this school. A backup
 * restore removes rows by soft delete, so the same file restored again must bring the row back
 * (revive), not insert a duplicate or hit a unique constraint. Matched by id only: the key of a
 * row read without the tab's relations is not reliable. Read only.
 */
export async function softDeletedRowIds(
  tab: TabSpec<any, any>,
  rows: readonly unknown[],
  tenantId: string,
  m: EntityManager,
): Promise<Set<string>> {
  const target = softDeleteTarget(tab, m);
  let candidates = rows;
  // A tab with its own `softDeleteProperty` may have a live twin under the same natural key. Child
  // rows resolve by that key, so the row must match the twin instead of reviving its old id.
  if (target && tab.softDeleteProperty && idsOf(rows).length > 0) {
    const live = new Set((await tab.load(tenantId, m)).map((e) => tab.keyOf(e)));
    candidates = rows.filter((r) => !live.has(tab.keyOf(r)));
  }
  const ids = idsOf(candidates);
  if (!target || ids.length === 0) return new Set();
  const found: { id: string }[] = await m.query(
    `SELECT id FROM "${target.table}"
      WHERE "${target.tenant}" = $1 AND id = ANY($2::uuid[]) AND "${target.deleted}" IS NOT NULL`,
    [tenantId, ids],
  );
  return new Set(found.map((r) => r.id));
}

/** Clears `deleted_at` on those rows; returns how many came back. */
export async function reviveRows(
  tab: TabSpec<any, any>,
  ids: ReadonlySet<string>,
  tenantId: string,
  m: EntityManager,
): Promise<number> {
  const target = softDeleteTarget(tab, m);
  if (!target || ids.size === 0) return 0;
  // A deleted year may still hold is_current while another live year holds it too; the live-current
  // unique index would refuse the revival before the file's own value is applied. The tab's
  // upsert writes the imported is_current right after.
  if (tab.name === 'academic_years') {
    await m.query(
      `UPDATE academic_years SET is_current = false
        WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NOT NULL`,
      [tenantId, [...ids]],
    );
  }
  const [, count]: [unknown, number] = await m.query(
    `UPDATE "${target.table}" SET "${target.deleted}" = NULL
      WHERE "${target.tenant}" = $1 AND id = ANY($2::uuid[]) AND "${target.deleted}" IS NOT NULL`,
    [tenantId, [...ids]],
  );
  return count;
}
