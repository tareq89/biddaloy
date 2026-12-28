import {
  PeriodSlotKind,
  SlotRecurrence,
  dateRangesOverlap,
  longestConsecutiveRun,
  recurrenceIntersects,
  slotsOverlapInTime,
} from '@biddaloy/shared';

export { dateRangesOverlap, recurrenceIntersects };

/**
 * [21.4.1] Pure constraint-checking module. No repository access, no
 * NestJS DI — `RoutineSlotsService` (real writes) and `GreedyFillService`
 * (proposals) both call the same functions here so "does this candidate
 * slot clash with what's already there" is answered identically in both
 * places (D9 invariant: one implementation, never two that can drift).
 *
 * Everything a caller needs to check a candidate slot is passed in
 * explicitly — the candidate itself, the existing slots it would coexist
 * with (already tenant/routine-scoped by the caller), the period-slot
 * metadata (kind/shift window), and the tenant's `RoutineSettings`. This
 * module never reaches into a database itself.
 */

/** Minimal shape of a slot (existing or candidate) needed to check it
 * against others. Mirrors the load-bearing columns of `RoutineSlot`, not
 * the whole entity, so callers (including tests) can build these by hand
 * without touching TypeORM. */
export interface SlotLike {
  /** `undefined` for a not-yet-saved candidate. Used only so a slot is
   * never checked against itself when the caller includes it in
   * `existing` (e.g. re-validating after a partial update). */
  id?: string;
  section_id: string;
  period_slot_id: string;
  /** Wall-clock start/end of the `PeriodSlot` this slot uses, `'HH:MM'`.
   * A routine can hold sections from several shifts, and two different
   * shifts' `PeriodSlot`s can overlap in wall-clock time (e.g. morning
   * shift 11:30-12:10 vs day shift 12:00-12:40) despite having different
   * `period_slot_id`s — teacher/room clashes are checked on this
   * interval, not on `period_slot_id` equality. */
  starts_at: string;
  ends_at: string;
  weekday: number;
  /** `PeriodSlot.sequence` of `period_slot_id` — needed to detect
   * consecutive-period runs for the soft `maxConsecutivePeriods`
   * warning. Denormalized onto the slot by the caller (it's the same
   * value the period-slot row already carries). */
  period_sequence: number;
  subject_id: string;
  room_id: string | null;
  recurrence: SlotRecurrence;
  recurrence_offset: number;
  valid_from: string;
  /** `null` = still in force. */
  valid_to: string | null;
  /** Teacher ids assigned to this slot (via `RoutineSlotTeacher`). */
  teacher_ids: string[];
  /** Candidate only: the caller adds this as one more class of a period that
   * already has one. Without it a second class is a double booking. */
  parallel?: boolean;
  /** Candidate only: its subject is a program, so several sections may attend
   * together (same teacher, room and period). */
  is_program?: boolean;
  /** [58.0.03] Set only on a slot loaded from ANOTHER branch (tenant) where
   * the acting user is also a member. It takes part in the teacher-overlap
   * check and nothing else, and carries no section/subject/room data. */
  foreign?: { tenantName: string; periodName: string | null };
}

/** The period-slot metadata a candidate references — enough to tell a
 * `BREAK` slot from a class period. */
export interface PeriodSlotMeta {
  id: string;
  kind: PeriodSlotKind;
}

export interface RoutineConstraintSettings {
  maxPeriodsPerTeacherPerDay?: number | null;
  maxConsecutivePeriods?: number | null;
  /** The school's weekly off-days; no class can be placed on one. */
  weeklyOffDays?: readonly number[];
}

export type ViolationCode =
  | 'BREAK_SLOT'
  | 'OFF_DAY'
  | 'TEACHER_DOUBLE_BOOKED'
  | 'SECTION_DOUBLE_BOOKED'
  | 'ROOM_DOUBLE_BOOKED'
  | 'TEACHER_OVER_DAILY_LIMIT';

export type WarningCode = 'TEACHER_NOT_ASSIGNED' | 'TEACHER_OVER_CONSECUTIVE_LIMIT';

export interface Violation {
  code: ViolationCode;
  message: string;
  /** Only on a cross-branch `TEACHER_DOUBLE_BOOKED`: "busy at that period". */
  details?: { tenantName: string; weekday: number; periodName: string | null };
}

export interface Warning {
  code: WarningCode;
  message: string;
}

export interface ConstraintCheckResult {
  violations: Violation[];
  warnings: Warning[];
}

/** Two slots "coexist" — actually compete for the same weekday-time —
 * only if their weekday, recurrence and effective-date range all
 * intersect, and `a.id !== b.id`. Section clashes additionally require
 * the same `period_slot_id` (a section belongs to one shift, so
 * same-period is the right test there); teacher/room clashes use
 * `slotsOverlapInTime` instead, since a routine spans multiple shifts. */
function slotsCoexist(a: SlotLike, b: SlotLike): boolean {
  return (
    a.weekday === b.weekday &&
    // Same PeriodSlot = same time-of-day in the same shift. Two slots on
    // the same weekday but different periods (e.g. Monday period 1 and
    // Monday period 2) don't compete for anything.
    a.period_slot_id === b.period_slot_id &&
    recurrenceIntersects(a, b) &&
    dateRangesOverlap(a, b) &&
    a.id !== b.id
  );
}

/** One gathering: a program several sections attend together. */
function isSameGathering(candidate: SlotLike, s: SlotLike): boolean {
  return (
    !!candidate.is_program &&
    s.subject_id === candidate.subject_id &&
    s.section_id !== candidate.section_id &&
    s.room_id === candidate.room_id &&
    s.teacher_ids.length === candidate.teacher_ids.length &&
    s.teacher_ids.every((id) => candidate.teacher_ids.includes(id)) &&
    s.starts_at === candidate.starts_at &&
    s.ends_at === candidate.ends_at
  );
}

/**
 * Check one candidate slot against the slots it would coexist with.
 * `existing` is the same routine's slots, plus (only for the teacher
 * clash) slots with `foreign` set from the actor's other branches. This
 * function does no tenant filtering itself; the caller's query does.
 */
export function checkSlot(
  candidate: SlotLike,
  existing: SlotLike[],
  periodSlot: PeriodSlotMeta,
  assignedSections: ReadonlySet<string>,
  settings: RoutineConstraintSettings,
): ConstraintCheckResult {
  const violations: Violation[] = [];
  const warnings: Warning[] = [];

  if (periodSlot.kind === PeriodSlotKind.BREAK) {
    violations.push({
      code: 'BREAK_SLOT',
      message: 'Cannot schedule a class into a BREAK period slot.',
    });
  }

  if (settings.weeklyOffDays?.includes(candidate.weekday)) {
    violations.push({ code: 'OFF_DAY', message: 'This day is a weekly off-day.' });
  }

  // Foreign-branch slots only matter for the teacher clash below; every
  // other rule (section, room, caps) is per-branch.
  const foreignSlots = existing.filter((s) => s.foreign);
  existing = existing.filter((s) => !s.foreign);
  const coexisting = existing.filter((s) => slotsCoexist(candidate, s));
  const timeOverlapping = existing.filter((s) => slotsOverlapInTime(candidate, s));

  // Same section, two subjects at once. A section belongs to one shift,
  // so same-`period_slot_id` (via `slotsCoexist`) is the right test here.
  const sectionClash = coexisting.some(
    (s) =>
      s.section_id === candidate.section_id &&
      !(candidate.parallel && s.subject_id !== candidate.subject_id),
  );
  if (sectionClash) {
    violations.push({
      code: 'SECTION_DOUBLE_BOOKED',
      message: 'This section already has a class scheduled at this weekday/time.',
    });
  }

  // Same room, two sections at once. A teacher/room can be double-booked
  // across shifts, so this uses wall-clock overlap rather than
  // `period_slot_id` equality.
  if (candidate.room_id) {
    const roomClash = timeOverlapping.some(
      (s) => s.room_id === candidate.room_id && !isSameGathering(candidate, s),
    );
    if (roomClash) {
      violations.push({
        code: 'ROOM_DOUBLE_BOOKED',
        message: 'This room is already booked at this weekday/time.',
      });
    }
  }

  // Same teacher, two sections at once (possibly in different shifts).
  const teacherClash = timeOverlapping.some(
    (s) =>
      !isSameGathering(candidate, s) &&
      s.teacher_ids.some((t) => candidate.teacher_ids.includes(t)),
  );
  if (teacherClash) {
    violations.push({
      code: 'TEACHER_DOUBLE_BOOKED',
      message: 'A teacher on this slot is already teaching another section at this weekday/time.',
    });
  }
  // [58.0.03] Same person, another branch, overlapping wall-clock time.
  const foreignClash = foreignSlots.find(
    (s) =>
      // Recurrence is not compared: BIWEEKLY offsets count from each
      // branch's own year start, so across branches they can't be matched
      // (same stance as MONTHLY: assume they may meet).
      slotsOverlapInTime(candidate, s, false) &&
      s.teacher_ids.some((t) => candidate.teacher_ids.includes(t)),
  );
  if (foreignClash?.foreign) {
    violations.push({
      code: 'TEACHER_DOUBLE_BOOKED',
      message: `A teacher on this slot is already teaching at ${foreignClash.foreign.tenantName} at this weekday/time.`,
      details: {
        tenantName: foreignClash.foreign.tenantName,
        weekday: foreignClash.weekday,
        periodName: foreignClash.foreign.periodName,
      },
    });
  }

  // Daily period-count cap per teacher (hard, D-cited in RoutineSettings).
  // `existing` includes historical rows a D4 edit has already closed
  // (`loadExisting` loads every slot in the routine, not just active
  // ones) — date-range-overlap-gate them out here too, same as
  // `slotsCoexist` does for the clash checks above, so a superseded row
  // never counts toward today's cap.
  if (settings.maxPeriodsPerTeacherPerDay != null) {
    for (const teacherId of candidate.teacher_ids) {
      // Counted by period, not by row: a program's sections share one period.
      const taught = existing.filter(
        (s) =>
          s.id !== candidate.id &&
          !isSameGathering(candidate, s) &&
          s.weekday === candidate.weekday &&
          s.teacher_ids.includes(teacherId) &&
          recurrenceIntersects(candidate, s) &&
          dateRangesOverlap(candidate, s),
      );
      // One period, or one gathering that sections of different shifts attend, counts once.
      const sameSitting = (a: SlotLike, b: SlotLike) =>
        a.period_slot_id === b.period_slot_id ||
        (a.section_id !== b.section_id &&
          a.subject_id === b.subject_id &&
          a.room_id === b.room_id &&
          a.starts_at === b.starts_at &&
          a.ends_at === b.ends_at);
      const dailyCount =
        taught.filter((s, i) => taught.findIndex((o) => sameSitting(o, s)) === i).length + 1;
      if (dailyCount > settings.maxPeriodsPerTeacherPerDay) {
        violations.push({
          code: 'TEACHER_OVER_DAILY_LIMIT',
          message: `Teacher would exceed the ${settings.maxPeriodsPerTeacherPerDay}-period/day cap.`,
        });
        break;
      }
    }
  }

  // Soft warning: teacher not assigned to this section/subject in
  // TeacherClassSection.
  const unassigned = candidate.teacher_ids.filter((t) => !assignedSections.has(t));
  if (unassigned.length > 0) {
    warnings.push({
      code: 'TEACHER_NOT_ASSIGNED',
      message: 'Assigned teacher is not registered against this section/subject.',
    });
  }

  // Soft warning: consecutive-period run (same weekday, any recurrence —
  // "in a row" is a same-day layout concern, not a recurrence-intersection
  // one, so this checks the raw weekday match rather than `slotsCoexist`).
  // Same historical-row gate as the daily-cap check above.
  if (settings.maxConsecutivePeriods != null) {
    for (const teacherId of candidate.teacher_ids) {
      const sameDaySequences = existing
        .filter(
          (s) =>
            s.id !== candidate.id &&
            s.weekday === candidate.weekday &&
            s.teacher_ids.includes(teacherId) &&
            recurrenceIntersects(candidate, s) &&
            dateRangesOverlap(candidate, s),
        )
        .map((s) => s.period_sequence);
      const run = longestConsecutiveRun(sameDaySequences, candidate.period_sequence);
      if (run > settings.maxConsecutivePeriods) {
        warnings.push({
          code: 'TEACHER_OVER_CONSECUTIVE_LIMIT',
          message: `Teacher would teach ${run} consecutive periods, above the ${settings.maxConsecutivePeriods}-period soft limit.`,
        });
        break;
      }
    }
  }

  return { violations, warnings };
}
