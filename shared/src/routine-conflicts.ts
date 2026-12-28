/**
 * Pure time-overlap rules for routine slots. The server enforces them on save
 * (`constraint-check.ts`) and the period picker uses the same ones to grey out
 * busy teachers and rooms, so the two cannot disagree.
 */
import { SlotRecurrence } from './enums/index';

export interface RoutineTiming {
  id?: string | undefined;
  weekday: number;
  /** Wall-clock `HH:MM[:SS]` of the period. */
  starts_at: string;
  ends_at: string;
  recurrence: SlotRecurrence;
  recurrence_offset: number;
  valid_from: string;
  /** `null` = still in force. */
  valid_to: string | null;
}

/**
 * D8 recurrence intersection — the single most likely source of a wrong
 * "no conflict" if it's wrong. Two slots recur on the same weekday
 * forever unless told otherwise; `WEEKLY` hits every occurrence, so it
 * intersects anything. `BIWEEKLY` only fires on alternating weeks — two
 * `BIWEEKLY` slots clash only when their `recurrence_offset` (which of
 * the two weeks) matches. `MONTHLY` is treated as "could fall on any
 * week" (no week-parity tracking exists for it), so it always intersects
 * `WEEKLY` and `BIWEEKLY` — a monthly slot is a superset risk, not one
 * this module can safely wave through.
 */
export function recurrenceIntersects(
  a: { recurrence: SlotRecurrence; recurrence_offset: number },
  b: { recurrence: SlotRecurrence; recurrence_offset: number },
): boolean {
  if (a.recurrence === SlotRecurrence.MONTHLY || b.recurrence === SlotRecurrence.MONTHLY) {
    return true;
  }
  if (a.recurrence === SlotRecurrence.WEEKLY || b.recurrence === SlotRecurrence.WEEKLY) {
    return true;
  }
  // Both BIWEEKLY: only the same-offset week actually coincides.
  return a.recurrence_offset === b.recurrence_offset;
}

/** Inclusive `[valid_from, valid_to]` date-range overlap. `null` valid_to
 * means "still in force" — treated as unbounded. `valid_to` is the last
 * day a row is still valid (see `RoutineSlotsService.update`'s
 * `dayBefore` closing boundary), so two ranges sharing that endpoint do
 * overlap. */
export function dateRangesOverlap(
  a: { valid_from: string; valid_to: string | null },
  b: { valid_from: string; valid_to: string | null },
): boolean {
  const aEnd = a.valid_to ?? '9999-12-31';
  const bEnd = b.valid_to ?? '9999-12-31';
  return a.valid_from <= bEnd && b.valid_from <= aEnd;
}

/** Same weekday/recurrence/date-range gate as `slotsCoexist`, but the
 * time test is wall-clock interval overlap (`a.starts < b.ends &&
 * b.starts < a.ends`) instead of `period_slot_id` equality — two slots
 * from different shifts can still clash a teacher or a room even though
 * they reference different `PeriodSlot` rows. */
export function slotsOverlapInTime(
  a: RoutineTiming,
  b: RoutineTiming,
  compareRecurrence = true,
): boolean {
  return (
    a.weekday === b.weekday &&
    a.starts_at < b.ends_at &&
    b.starts_at < a.ends_at &&
    (!compareRecurrence || recurrenceIntersects(a, b)) &&
    dateRangesOverlap(a, b) &&
    a.id !== b.id
  );
}

/** Longest run of consecutive `period_sequence` values (including
 * `candidateSeq`) among a teacher's slots on one weekday. */
export function longestConsecutiveRun(sequences: number[], candidateSeq: number): number {
  const all = Array.from(new Set([...sequences, candidateSeq])).sort((a, b) => a - b);
  let best = 1;
  let run = 1;
  for (let i = 1; i < all.length; i++) {
    run = all[i] === all[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}
