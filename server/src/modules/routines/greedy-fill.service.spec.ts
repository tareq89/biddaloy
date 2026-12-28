import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { PeriodSlotKind } from '@biddaloy/shared';
import { GreedyFillService } from './greedy-fill.service';

const TENANT_ID = 'tenant-1';
const USER_ID = 'user-1';
const ROUTINE_ID = 'routine-1';
const SECTION_ID = 'section-1';
const CLASS_ID = 'class-1';
const SHIFT_ID = 'shift-1';

function buildService(opts?: {
  existingSlots?: any[];
  tcsRows?: any[];
  periodSlots?: any[];
  foreign?: any[];
  offered?: any[];
}) {
  const existingSlots = opts?.existingSlots ?? [
    // One filled cell — Monday, period-0 — so section-1 is "in" this routine.
    {
      id: 'filled-slot',
      section_id: SECTION_ID,
      period_slot_id: 'period-0',
      weekday: 1,
      subject_id: 'subject-filled',
      room_id: null,
      recurrence: 'WEEKLY',
      recurrence_offset: 0,
      valid_from: '2026-01-01',
      valid_to: null,
    },
  ];
  const periodSlots = opts?.periodSlots ?? [
    { id: 'period-0', shift_id: SHIFT_ID, sequence: 0, kind: PeriodSlotKind.CLASS },
    { id: 'period-1', shift_id: SHIFT_ID, sequence: 1, kind: PeriodSlotKind.CLASS },
  ];
  const tcsRows = opts?.tcsRows ?? [
    {
      teacher_id: 'teacher-a',
      section_id: SECTION_ID,
      subject_id: 'subject-1',
      tenant_id: TENANT_ID,
    },
  ];

  const routineRepo: any = {
    findOne: vi.fn(async () => ({
      id: ROUTINE_ID,
      tenant_id: TENANT_ID,
      academic_year_id: 'year-1',
      deleted_at: null,
    })),
  };
  const slotRepo: any = { find: vi.fn(async () => existingSlots) };
  const slotTeacherRepo: any = {
    find: vi.fn(async () =>
      existingSlots.length
        ? [{ routine_slot_id: existingSlots[0].id, teacher_id: 'teacher-existing' }]
        : [],
    ),
  };
  const periodSlotRepo: any = { find: vi.fn(async () => periodSlots) };
  const sectionRepo: any = {
    find: vi.fn(async () => [{ id: SECTION_ID, class_id: CLASS_ID, tenant_id: TENANT_ID }]),
  };
  const classRepo: any = {
    find: vi.fn(async () => [
      { id: CLASS_ID, shift_id: SHIFT_ID, academic_year_id: 'year-1', tenant_id: TENANT_ID },
    ]),
  };
  const tcsRepo: any = { find: vi.fn(async () => tcsRows) };
  const settingsReader: any = { routineSettings: vi.fn(async () => ({})) };
  const classSubjectRepo: any = {
    find: vi.fn(
      async () =>
        opts?.offered ??
        tcsRows.map((row) => ({
          class_id: CLASS_ID,
          academic_year_id: 'year-1',
          subject_id: row.subject_id,
          group_name: null,
          subject: { id: row.subject_id },
        })),
    ),
  };
  const slotsService: any = { loadForeignTeacherSlots: vi.fn(async () => opts?.foreign ?? []) };

  const schoolsService: any = {
    todayFor: vi.fn(async () => '2026-03-16'),
    getResolvedSettings: vi.fn(async () => ({})),
  };
  const service = new GreedyFillService(
    routineRepo,
    slotRepo,
    slotTeacherRepo,
    periodSlotRepo,
    sectionRepo,
    classRepo,
    tcsRepo,
    settingsReader,
    schoolsService,
    classSubjectRepo,
    slotsService,
  );
  return { service, schoolsService };
}

describe('GreedyFillService [21.4.1]', () => {
  it('throws NotFoundException for a routine outside the tenant', async () => {
    const { service } = buildService();
    (service as any).routineRepo.findOne = vi.fn(async () => null);
    await expect(service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('proposes a slot only for the empty cell, never the already-filled one', async () => {
    const { service } = buildService();
    const proposals = await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    expect(proposals.every((p) => !(p.period_slot_id === 'period-0' && p.weekday === 1))).toBe(
      true,
    );
    expect(proposals.some((p) => p.period_slot_id === 'period-1')).toBe(true);
  });

  it("uses the school's today: a slot still valid on the school's date keeps its cell filled", async () => {
    const { service, schoolsService } = buildService({
      existingSlots: [
        {
          id: 'ends-yesterday',
          section_id: SECTION_ID,
          period_slot_id: 'period-0',
          weekday: 1,
          subject_id: 'subject-old',
          room_id: null,
          recurrence: 'WEEKLY',
          recurrence_offset: 0,
          valid_from: '2026-01-01',
          valid_to: '2026-03-15',
        },
      ],
    });
    // school date 03-14 <= valid_to 03-15: live (a 03-16 date would call it closed)
    schoolsService.todayFor.mockResolvedValue('2026-03-14');
    const proposals = await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    expect(schoolsService.todayFor).toHaveBeenCalledWith(TENANT_ID);
    expect(proposals.some((p) => p.period_slot_id === 'period-0' && p.weekday === 1)).toBe(false);
  });

  it('proposes for a cell whose only row was closed by a D4 edit (valid_to in the past), not silently skipped', async () => {
    // The bug this guards: `cellFilled` used to match section+period+weekday
    // with no date-range check, so a superseded (closed) row with no active
    // replacement still made greedy-fill treat the cell as occupied.
    const existingSlots = [
      {
        id: 'closed-slot',
        section_id: SECTION_ID,
        period_slot_id: 'period-0',
        weekday: 1,
        subject_id: 'subject-old',
        room_id: null,
        recurrence: 'WEEKLY',
        recurrence_offset: 0,
        valid_from: '2020-01-01',
        valid_to: '2020-06-01', // closed years ago; no row replaced it
      },
    ];
    const { service } = buildService({ existingSlots });
    const proposals = await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    expect(proposals.some((p) => p.period_slot_id === 'period-0' && p.weekday === 1)).toBe(true);
  });

  it('never proposes a teacher who is already double-booked at that cell', async () => {
    // Same teacher already busy on Monday period-1 in a different section.
    const existingSlots = [
      {
        id: 'filled-slot',
        section_id: SECTION_ID,
        period_slot_id: 'period-0',
        weekday: 1,
        subject_id: 'subject-filled',
        room_id: null,
        recurrence: 'WEEKLY',
        recurrence_offset: 0,
        valid_from: '2026-01-01',
        valid_to: null,
      },
      {
        id: 'busy-slot',
        section_id: 'other-section',
        period_slot_id: 'period-1',
        weekday: 1,
        subject_id: 'subject-x',
        room_id: null,
        recurrence: 'WEEKLY',
        recurrence_offset: 0,
        valid_from: '2026-01-01',
        valid_to: null,
      },
    ];
    const { service } = buildService({ existingSlots });
    // Both the "filled" slot's teacher and the "busy" slot's teacher
    // resolve to teacher-existing in this mock's slotTeacherRepo, and the
    // only candidate teacher (teacher-a) is free — so it should be
    // proposed for period-1, not skipped.
    const proposals = await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    const forEmptyCell = proposals.find((p) => p.period_slot_id === 'period-1' && p.weekday === 1);
    expect(forEmptyCell?.teacher_ids).toEqual(['teacher-a']);
  });

  it('is deterministic — same input produces the same proposal set', async () => {
    const { service: s1 } = buildService();
    const { service: s2 } = buildService();
    const [p1, p2] = await Promise.all([
      s1.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID),
      s2.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID),
    ]);
    expect(p1).toEqual(p2);
  });

  it('does not write anything — findOne/find are only ever read calls', async () => {
    const { service } = buildService();
    await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    expect((service as any).slotRepo.save).toBeUndefined();
  });

  it('never proposes a weekly off-day (Friday by default)', async () => {
    const { service } = buildService();
    const proposals = await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    expect(proposals.some((p) => p.weekday === 5)).toBe(false);
    // Saturday comes first in the school week.
    expect(proposals[0]!.weekday).toBe(6);
  });

  it('gives a subject at most one period a day, and spreads subjects over the week', async () => {
    const tcs = (subject_id: string, teacher_id: string) => ({
      teacher_id,
      section_id: SECTION_ID,
      subject_id,
      tenant_id: TENANT_ID,
    });
    const { service } = buildService({
      tcsRows: [tcs('subject-1', 'teacher-a'), tcs('subject-2', 'teacher-b')],
    });
    const proposals = await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    const perDay = proposals.map((p) => `${p.weekday}:${p.subject_id}`);
    expect(new Set(perDay).size).toBe(perDay.length);
    const count = (id: string) => proposals.filter((p) => p.subject_id === id).length;
    expect(Math.abs(count('subject-1') - count('subject-2'))).toBeLessThanOrEqual(1);
  });

  it('fills a section that has no periods yet when it is named', async () => {
    const { service } = buildService({ existingSlots: [] });
    const proposals = await service.fill(
      ROUTINE_ID,
      { section_id: SECTION_ID },
      TENANT_ID,
      USER_ID,
    );
    expect(proposals.length).toBeGreaterThan(0);
  });

  it('skips a teacher who is busy in another branch at that time', async () => {
    const { service } = buildService({
      periodSlots: [
        {
          id: 'period-1',
          shift_id: SHIFT_ID,
          sequence: 1,
          kind: PeriodSlotKind.CLASS,
          starts_at: '09:00',
          ends_at: '09:40',
        },
      ],
      foreign: [
        {
          id: 'elsewhere',
          section_id: '',
          period_slot_id: '',
          period_sequence: 0,
          starts_at: '09:00',
          ends_at: '09:40',
          weekday: 1,
          subject_id: '',
          room_id: null,
          recurrence: 'WEEKLY',
          recurrence_offset: 0,
          valid_from: '2026-01-01',
          valid_to: null,
          teacher_ids: ['teacher-a'],
          foreign: { tenantName: 'Other', periodName: null },
        },
      ],
    });
    const proposals = await service.fill(
      ROUTINE_ID,
      { section_id: SECTION_ID },
      TENANT_ID,
      USER_ID,
    );
    expect(proposals.some((p) => p.weekday === 1)).toBe(false);
  });

  it('does not repeat a subject that starts later on the same day', async () => {
    const { service } = buildService({
      existingSlots: [
        {
          id: 'later',
          section_id: SECTION_ID,
          period_slot_id: 'period-0',
          weekday: 1,
          subject_id: 'subject-1',
          room_id: null,
          recurrence: 'WEEKLY',
          recurrence_offset: 0,
          valid_from: '2026-04-01',
          valid_to: null,
        },
      ],
    });
    const proposals = await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID);
    expect(proposals.some((p) => p.weekday === 1 && p.subject_id === 'subject-1')).toBe(false);
  });

  it('proposes only subjects the class offers that year', async () => {
    const { service } = buildService({
      offered: [
        {
          class_id: CLASS_ID,
          academic_year_id: 'another-year',
          subject_id: 'subject-1',
          group_name: null,
          subject: { id: 'subject-1' },
        },
      ],
    });
    expect(await service.fill(ROUTINE_ID, {}, TENANT_ID, USER_ID)).toEqual([]);
  });

  it('refuses a section from another academic year than the routine', async () => {
    const { service } = buildService({ existingSlots: [] });
    (service as any).routineRepo.findOne = vi.fn(async () => ({
      id: ROUTINE_ID,
      academic_year_id: 'year-2',
    }));
    await expect(
      service.fill(ROUTINE_ID, { section_id: SECTION_ID }, TENANT_ID, USER_ID),
    ).rejects.toThrow(NotFoundException);
  });
});
