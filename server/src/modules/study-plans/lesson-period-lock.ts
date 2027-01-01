import { EntityManager, IsNull } from 'typeorm';
import { LessonDelivery } from './entities/lesson-delivery.entity';

export interface LessonPeriod {
  section_id: string;
  date: string;
  period_slot_id: string;
}

const periodOf = (p: LessonPeriod) => `${p.section_id}|${p.date}|${p.period_slot_id}`;

/** One writer at a time per section, date and period, until the transaction ends. Locks are
 * taken in one order, so two bulk writers cannot deadlock. */
export async function lockLessonPeriods(
  m: EntityManager,
  tenantId: string,
  periods: LessonPeriod[],
): Promise<void> {
  for (const key of [...new Set(periods.map(periodOf))].sort()) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`lesson:${tenantId}|${key}`]);
  }
}

/** Locks the periods, then drops those an extra class holds (D40). */
export async function withoutExtraClassPeriods<T extends LessonPeriod>(
  m: EntityManager,
  tenantId: string,
  rows: T[],
): Promise<T[]> {
  if (!rows.length) return rows;
  await lockLessonPeriods(m, tenantId, rows);
  const extras = await m.getRepository(LessonDelivery).find({
    where: rows.map((r) => ({
      tenant_id: tenantId,
      section_id: r.section_id,
      date: r.date,
      period_slot_id: r.period_slot_id,
      is_extra: true,
      deleted_at: IsNull(),
    })),
  });
  const held = new Set(extras.map(periodOf));
  return rows.filter((r) => !held.has(periodOf(r)));
}
