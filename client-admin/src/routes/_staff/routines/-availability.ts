/**
 * Which teachers and rooms are free for one period. Same overlap rules as the
 * server's `constraint-check.ts` (shared in `@biddaloy/shared`). The server
 * still has the final say on save: it also sees other branches, which this
 * screen cannot.
 */
import {
  dateRangesOverlap,
  longestConsecutiveRun,
  recurrenceIntersects,
  slotsOverlapInTime,
  type RoutineTiming,
} from '@biddaloy/shared';

/** One period already on the routine. */
export interface BookedSlot extends RoutineTiming {
  id: string;
  section_id: string;
  subject_id: string;
  period_sequence: number;
  room_id: string | null;
  teacher_ids: string[];
}

export type Candidate = RoutineTiming & { period_sequence: number };

export interface Limits {
  maxPeriodsPerTeacherPerDay?: number | null | undefined;
  maxConsecutivePeriods?: number | null | undefined;
}

export type TeacherState =
  | { kind: 'free' }
  | { kind: 'busy'; slot: BookedSlot }
  | { kind: 'dailyLimit'; count: number; max: number; slot: BookedSlot }
  | { kind: 'inARow'; run: number; max: number };

export function teacherState(
  teacherId: string,
  candidate: Candidate,
  booked: BookedSlot[],
  limits: Limits,
): TeacherState {
  const own = booked.filter((s) => s.id !== candidate.id && s.teacher_ids.includes(teacherId));
  const clash = own.find((s) => slotsOverlapInTime(candidate, s));
  if (clash) return { kind: 'busy', slot: clash };

  const sameDay = own.filter(
    (s) =>
      s.weekday === candidate.weekday &&
      recurrenceIntersects(candidate, s) &&
      dateRangesOverlap(candidate, s),
  );
  const daily = limits.maxPeriodsPerTeacherPerDay;
  if (daily != null && sameDay.length + 1 > daily) {
    return { kind: 'dailyLimit', count: sameDay.length, max: daily, slot: sameDay[0]! };
  }
  const max = limits.maxConsecutivePeriods;
  if (max != null) {
    const run = longestConsecutiveRun(
      sameDay.map((s) => s.period_sequence),
      candidate.period_sequence,
    );
    if (run > max) return { kind: 'inARow', run, max };
  }
  return { kind: 'free' };
}

/** The period already using this room at an overlapping time, if any. */
export function roomHolder(
  roomId: string,
  candidate: Candidate,
  booked: BookedSlot[],
): BookedSlot | undefined {
  return booked.find(
    (s) => s.id !== candidate.id && s.room_id === roomId && slotsOverlapInTime(candidate, s),
  );
}
