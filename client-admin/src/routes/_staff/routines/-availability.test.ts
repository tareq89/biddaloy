import { describe, expect, it } from 'vitest';

import { roomHolder, teacherState, type BookedSlot, type Candidate } from './-availability';

const candidate: Candidate = {
  weekday: 0,
  starts_at: '08:00',
  ends_at: '08:40',
  period_sequence: 3,
  recurrence: 'WEEKLY',
  recurrence_offset: 0,
  valid_from: '2026-01-01',
  valid_to: null,
};

const slot = (id: string, over: Partial<BookedSlot> = {}): BookedSlot => ({
  ...candidate,
  id,
  section_id: 's',
  subject_id: 'x',
  room_id: 'room',
  teacher_ids: ['t'],
  ...over,
});

const later = (id: string, sequence: number) =>
  slot(id, {
    starts_at: `1${sequence}:00`,
    ends_at: `1${sequence}:40`,
    period_sequence: sequence,
  });

describe('availability', () => {
  it('finds a clash from another shift by clock time', () => {
    const other = [slot('a', { starts_at: '08:30', ends_at: '09:10' })];
    expect(teacherState('t', candidate, other, {}).kind).toBe('busy');
    expect(roomHolder('room', candidate, other)?.id).toBe('a');
  });

  it('lets opposite biweekly weeks share a room and a teacher', () => {
    const mine = { ...candidate, recurrence: 'BIWEEKLY' as const };
    const other = [slot('a', { recurrence: 'BIWEEKLY', recurrence_offset: 1 })];
    expect(teacherState('t', mine, other, {}).kind).toBe('free');
    expect(roomHolder('room', mine, other)).toBeUndefined();
  });

  it('blocks over the daily limit and only warns for too many in a row', () => {
    const day = [later('a', 2), later('b', 4)];
    expect(teacherState('t', candidate, day, { maxPeriodsPerTeacherPerDay: 2 }).kind).toBe(
      'dailyLimit',
    );
    expect(teacherState('t', candidate, day, { maxConsecutivePeriods: 2 })).toEqual({
      kind: 'inARow',
      run: 3,
      max: 2,
    });
    expect(teacherState('t', candidate, day, {}).kind).toBe('free');
  });
});
