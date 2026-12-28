import { describe, it, expect } from 'vitest';
import { PeriodSlotKind, SlotRecurrence } from '@biddaloy/shared';
import { checkSlot, recurrenceIntersects, dateRangesOverlap, SlotLike } from './constraint-check';

const CLASS_PERIOD = { id: 'period-1', kind: PeriodSlotKind.CLASS };
const BREAK_PERIOD = { id: 'period-break', kind: PeriodSlotKind.BREAK };

/** 40-minute back-to-back periods, keyed off `period_sequence` — matches
 * how a real shift lays out `PeriodSlot.starts_at/ends_at`, so a test
 * that puts two slots at different `period_sequence` values (e.g. the
 * consecutive-period-run tests) doesn't accidentally also overlap them
 * in wall-clock time. */
function timesForSequence(sequence: number): { starts_at: string; ends_at: string } {
  const startMinutes = 8 * 60 + sequence * 40;
  const toTime = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return { starts_at: toTime(startMinutes), ends_at: toTime(startMinutes + 40) };
}

function slot(overrides: Partial<SlotLike> = {}): SlotLike {
  const period_sequence = overrides.period_sequence ?? 0;
  return {
    id: 'existing-1',
    section_id: 'section-1',
    period_slot_id: 'period-1',
    period_sequence,
    ...timesForSequence(period_sequence),
    weekday: 1,
    subject_id: 'subject-1',
    room_id: 'room-1',
    recurrence: SlotRecurrence.WEEKLY,
    recurrence_offset: 0,
    valid_from: '2026-01-01',
    valid_to: null,
    teacher_ids: ['teacher-1'],
    ...overrides,
  };
}

function candidate(overrides: Partial<SlotLike> = {}): SlotLike {
  const period_sequence = overrides.period_sequence ?? 0;
  return {
    section_id: 'section-2',
    period_slot_id: 'period-1',
    period_sequence,
    ...timesForSequence(period_sequence),
    weekday: 1,
    subject_id: 'subject-2',
    room_id: 'room-2',
    recurrence: SlotRecurrence.WEEKLY,
    recurrence_offset: 0,
    valid_from: '2026-01-01',
    valid_to: null,
    teacher_ids: ['teacher-2'],
    ...overrides,
  };
}

describe('recurrenceIntersects (D8)', () => {
  it('WEEKLY intersects WEEKLY', () => {
    expect(
      recurrenceIntersects(
        { recurrence: SlotRecurrence.WEEKLY, recurrence_offset: 0 },
        { recurrence: SlotRecurrence.WEEKLY, recurrence_offset: 0 },
      ),
    ).toBe(true);
  });

  it('BIWEEKLY same offset clashes', () => {
    expect(
      recurrenceIntersects(
        { recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 0 },
        { recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 0 },
      ),
    ).toBe(true);
  });

  it('BIWEEKLY different offsets do not clash', () => {
    expect(
      recurrenceIntersects(
        { recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 0 },
        { recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 1 },
      ),
    ).toBe(false);
  });

  it('WEEKLY always intersects BIWEEKLY (any offset)', () => {
    expect(
      recurrenceIntersects(
        { recurrence: SlotRecurrence.WEEKLY, recurrence_offset: 0 },
        { recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 1 },
      ),
    ).toBe(true);
  });

  it('MONTHLY always intersects WEEKLY', () => {
    expect(
      recurrenceIntersects(
        { recurrence: SlotRecurrence.MONTHLY, recurrence_offset: 0 },
        { recurrence: SlotRecurrence.WEEKLY, recurrence_offset: 0 },
      ),
    ).toBe(true);
  });

  it('MONTHLY always intersects BIWEEKLY', () => {
    expect(
      recurrenceIntersects(
        { recurrence: SlotRecurrence.MONTHLY, recurrence_offset: 0 },
        { recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 1 },
      ),
    ).toBe(true);
  });

  it('MONTHLY always intersects MONTHLY', () => {
    expect(
      recurrenceIntersects(
        { recurrence: SlotRecurrence.MONTHLY, recurrence_offset: 0 },
        { recurrence: SlotRecurrence.MONTHLY, recurrence_offset: 0 },
      ),
    ).toBe(true);
  });
});

describe('dateRangesOverlap', () => {
  it('overlaps when ranges intersect', () => {
    expect(
      dateRangesOverlap(
        { valid_from: '2026-01-01', valid_to: '2026-06-01' },
        { valid_from: '2026-03-01', valid_to: null },
      ),
    ).toBe(true);
  });

  it('does not overlap when one ends before the other begins', () => {
    expect(
      dateRangesOverlap(
        { valid_from: '2026-01-01', valid_to: '2026-03-01' },
        { valid_from: '2026-03-02', valid_to: null },
      ),
    ).toBe(false);
  });

  it('overlaps when one ends on the day the other begins (inclusive endpoints)', () => {
    expect(
      dateRangesOverlap(
        { valid_from: '2026-01-01', valid_to: '2026-03-01' },
        { valid_from: '2026-03-01', valid_to: null },
      ),
    ).toBe(true);
  });
});

describe('checkSlot — hard violations', () => {
  it('flags scheduling into a BREAK period slot', () => {
    const result = checkSlot(candidate(), [], BREAK_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).toContain('BREAK_SLOT');
  });

  it('flags the same teacher double-booked at the same weekday/time', () => {
    const existing = [slot({ teacher_ids: ['teacher-x'] })];
    const c = candidate({ teacher_ids: ['teacher-x'] });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).toContain('TEACHER_DOUBLE_BOOKED');
  });

  it('flags a teacher double-booked across two different shifts whose period slots overlap in wall-clock time', () => {
    // Morning-shift period ending 12:10, day-shift period starting 12:00 —
    // different `period_slot_id`s (different shifts), but they overlap by
    // 10 minutes, so a shared teacher is still double-booked.
    const existing = [
      slot({
        period_slot_id: 'morning-p5',
        starts_at: '11:30',
        ends_at: '12:10',
        teacher_ids: ['teacher-x'],
      }),
    ];
    const c = candidate({
      period_slot_id: 'day-p3',
      starts_at: '12:00',
      ends_at: '12:40',
      teacher_ids: ['teacher-x'],
    });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).toContain('TEACHER_DOUBLE_BOOKED');
  });

  it('does not flag a teacher across two shifts whose periods do not overlap in time', () => {
    const existing = [
      slot({
        period_slot_id: 'morning-p5',
        starts_at: '11:00',
        ends_at: '11:40',
        teacher_ids: ['teacher-x'],
      }),
    ];
    const c = candidate({
      period_slot_id: 'day-p3',
      starts_at: '12:00',
      ends_at: '12:40',
      teacher_ids: ['teacher-x'],
    });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).not.toContain('TEACHER_DOUBLE_BOOKED');
  });

  it('does not flag teacher clash when effective dates do not overlap', () => {
    const existing = [
      slot({ teacher_ids: ['teacher-x'], valid_from: '2026-01-01', valid_to: '2026-03-01' }),
    ];
    const c = candidate({ teacher_ids: ['teacher-x'], valid_from: '2026-03-02', valid_to: null });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).not.toContain('TEACHER_DOUBLE_BOOKED');
  });

  it('flags the same section double-booked at the same weekday/time', () => {
    const existing = [slot({ section_id: 'section-shared' })];
    const c = candidate({ section_id: 'section-shared' });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).toContain('SECTION_DOUBLE_BOOKED');
  });

  it('flags the same room double-booked at the same weekday/time', () => {
    const existing = [slot({ room_id: 'room-shared' })];
    const c = candidate({ room_id: 'room-shared' });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).toContain('ROOM_DOUBLE_BOOKED');
  });

  it('does not flag a room clash when the candidate has no room assigned', () => {
    const existing = [slot({ room_id: null })];
    const c = candidate({ room_id: null });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.map((v) => v.code)).not.toContain('ROOM_DOUBLE_BOOKED');
  });

  it('flags a teacher exceeding maxPeriodsPerTeacherPerDay', () => {
    const existing = [
      slot({ id: 's1', period_slot_id: 'p1', weekday: 1, teacher_ids: ['t1'] }),
      slot({ id: 's2', period_slot_id: 'p2', weekday: 1, teacher_ids: ['t1'] }),
    ];
    const c = candidate({ weekday: 1, period_slot_id: 'p3', teacher_ids: ['t1'] });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {
      maxPeriodsPerTeacherPerDay: 2,
    });
    expect(result.violations.map((v) => v.code)).toContain('TEACHER_OVER_DAILY_LIMIT');
  });

  it('does not flag when under the daily period cap', () => {
    const existing = [slot({ id: 's1', period_slot_id: 'p1', weekday: 1, teacher_ids: ['t1'] })];
    const c = candidate({ weekday: 1, period_slot_id: 'p2', teacher_ids: ['t1'] });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {
      maxPeriodsPerTeacherPerDay: 2,
    });
    expect(result.violations.map((v) => v.code)).not.toContain('TEACHER_OVER_DAILY_LIMIT');
  });
});

describe('checkSlot — soft warnings', () => {
  it('warns when the teacher is not registered against the section/subject', () => {
    const c = candidate({ teacher_ids: ['teacher-unassigned'] });
    const result = checkSlot(c, [], CLASS_PERIOD, new Set(), {});
    expect(result.warnings.map((w) => w.code)).toContain('TEACHER_NOT_ASSIGNED');
    expect(result.violations).toHaveLength(0);
  });

  it('does not warn when the teacher is registered', () => {
    const c = candidate({ teacher_ids: ['teacher-assigned'] });
    const result = checkSlot(c, [], CLASS_PERIOD, new Set(['teacher-assigned']), {});
    expect(result.warnings.map((w) => w.code)).not.toContain('TEACHER_NOT_ASSIGNED');
  });

  it('warns on a consecutive-period run past maxConsecutivePeriods, without blocking', () => {
    const existing = [
      slot({ id: 's1', period_slot_id: 'p1', period_sequence: 0, weekday: 1, teacher_ids: ['t1'] }),
      slot({ id: 's2', period_slot_id: 'p2', period_sequence: 1, weekday: 1, teacher_ids: ['t1'] }),
    ];
    const c = candidate({
      period_slot_id: 'p3',
      period_sequence: 2,
      weekday: 1,
      teacher_ids: ['t1'],
    });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(['t1']), {
      maxConsecutivePeriods: 2,
    });
    expect(result.warnings.map((w) => w.code)).toContain('TEACHER_OVER_CONSECUTIVE_LIMIT');
    expect(result.violations).toHaveLength(0);
  });
});

describe('checkSlot — recurrence matrix (D8)', () => {
  const base = { section_id: 'sec-a', teacher_ids: ['t-shared'] };

  it('weekly x weekly on the same weekday: clash', () => {
    const existing = [slot({ ...base, recurrence: SlotRecurrence.WEEKLY })];
    const c = candidate({ ...base, recurrence: SlotRecurrence.WEEKLY });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it('biweekly x biweekly, same offset: clash', () => {
    const existing = [slot({ ...base, recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 0 })];
    const c = candidate({ ...base, recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 0 });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it('biweekly x biweekly, different offsets: no clash', () => {
    const existing = [slot({ ...base, recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 0 })];
    const c = candidate({ ...base, recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 1 });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations).toHaveLength(0);
  });

  it('monthly x weekly: clash', () => {
    const existing = [slot({ ...base, recurrence: SlotRecurrence.MONTHLY })];
    const c = candidate({ ...base, recurrence: SlotRecurrence.WEEKLY });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it('monthly x biweekly: clash', () => {
    const existing = [slot({ ...base, recurrence: SlotRecurrence.MONTHLY })];
    const c = candidate({ ...base, recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 1 });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it('different weekdays: never clash, regardless of recurrence', () => {
    const existing = [slot({ ...base, recurrence: SlotRecurrence.WEEKLY, weekday: 1 })];
    const c = candidate({ ...base, recurrence: SlotRecurrence.WEEKLY, weekday: 2 });
    const result = checkSlot(c, existing, CLASS_PERIOD, new Set(), {});
    expect(result.violations).toHaveLength(0);
  });
});

// [58.0.03] Slots loaded from another branch (`foreign`) only feed the teacher clash.
describe('checkSlot — foreign-branch slots (D12)', () => {
  const foreign = (overrides: Partial<SlotLike> = {}): SlotLike =>
    slot({
      id: 'foreign-1',
      section_id: '',
      room_id: null,
      foreign: { tenantName: 'North Branch', periodName: 'Period 3' },
      ...overrides,
    });
  const mine = (overrides: Partial<SlotLike> = {}) =>
    candidate({ teacher_ids: ['teacher-1'], ...overrides });

  it('BIWEEKLY vs BIWEEKLY with different offsets still clashes across branches', () => {
    // Offsets count from each branch's own year start, so they cannot be compared.
    const result = checkSlot(
      mine({ recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 0 }),
      [foreign({ recurrence: SlotRecurrence.BIWEEKLY, recurrence_offset: 1 })],
      CLASS_PERIOD,
      new Set(['teacher-1']),
      {},
    );
    expect(result.violations.map((v) => v.code)).toEqual(['TEACHER_DOUBLE_BOOKED']);
    expect(result.violations[0].details).toEqual({
      tenantName: 'North Branch',
      weekday: 1,
      periodName: 'Period 3',
    });
  });

  it('does not count toward the daily cap or the consecutive-period warning', () => {
    const result = checkSlot(
      mine({ period_sequence: 5, ...timesForSequence(5) }),
      [
        foreign({ period_sequence: 4, ...timesForSequence(4) }),
        foreign({ id: 'foreign-2', period_sequence: 3, ...timesForSequence(3) }),
      ],
      CLASS_PERIOD,
      new Set(['teacher-1']),
      { maxPeriodsPerTeacherPerDay: 1, maxConsecutivePeriods: 1 },
    );
    expect(result.violations).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('does not trigger a section or room clash', () => {
    const result = checkSlot(
      mine({ section_id: '', room_id: 'room-9', teacher_ids: ['teacher-2'] }),
      [foreign({ room_id: 'room-9' })],
      CLASS_PERIOD,
      new Set(),
      {},
    );
    expect(result.violations).toEqual([]);
  });
});

describe('checkSlot weekly off-day', () => {
  it('rejects a candidate on an off-day', () => {
    const { violations } = checkSlot(
      {
        section_id: 's',
        period_slot_id: 'p',
        period_sequence: 1,
        starts_at: '09:00',
        ends_at: '09:40',
        weekday: 5,
        subject_id: 'sub',
        room_id: null,
        recurrence: SlotRecurrence.WEEKLY,
        recurrence_offset: 0,
        valid_from: '2026-01-01',
        valid_to: null,
        teacher_ids: [],
      },
      [],
      { id: 'p', kind: PeriodSlotKind.CLASS },
      new Set(),
      { weeklyOffDays: [5] },
    );
    expect(violations.map((v) => v.code)).toEqual(['OFF_DAY']);
  });
});

describe('parallel classes in one period', () => {
  const existing = [slot({ section_id: 'section-shared' })];
  const codes = (c: SlotLike) =>
    checkSlot(c, existing, CLASS_PERIOD, new Set(), {}).violations.map((v) => v.code);

  it('allows another subject in the same section and period when marked parallel', () => {
    expect(codes(candidate({ section_id: 'section-shared', parallel: true }))).toEqual([]);
  });

  it('still refuses the same subject twice', () => {
    const c = candidate({ section_id: 'section-shared', parallel: true, subject_id: 'subject-1' });
    expect(codes(c)).toContain('SECTION_DOUBLE_BOOKED');
  });

  it('still refuses a shared teacher or room between the parallel classes', () => {
    const c = candidate({
      section_id: 'section-shared',
      parallel: true,
      teacher_ids: ['teacher-1'],
      room_id: 'room-1',
    });
    expect(codes(c)).toEqual(['ROOM_DOUBLE_BOOKED', 'TEACHER_DOUBLE_BOOKED']);
  });

  it('lets two sections attend one program with the same teacher and room', () => {
    const c = candidate({
      subject_id: 'subject-1',
      teacher_ids: ['teacher-1'],
      room_id: 'room-1',
      is_program: true,
    });
    expect(codes(c)).toEqual([]);
  });

  it('does not extend that to an ordinary subject', () => {
    const c = candidate({ subject_id: 'subject-1', teacher_ids: ['teacher-1'], room_id: 'room-1' });
    expect(codes(c)).toEqual(['ROOM_DOUBLE_BOOKED', 'TEACHER_DOUBLE_BOOKED']);
  });
});
