import { REGION_BD_BN } from '@biddaloy/ui/i18n';
import { cleanupTestState, renderWithProviders, server } from '@biddaloy/ui/test';
import { formatNumber } from '@biddaloy/ui/utils';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectHelp, withHelp } from '../../../help/test-utils';

import { CellPicker } from './-cell-picker';

afterEach(async () => {
  await cleanupTestState();
});

const section = {
  sectionLabel: 'Class 9 – A',
  sectionId: 'section-1',
  classId: 'class-1',
  academicYearId: 'year-1',
};

const page = <T,>(data: T[]) => ({ data, total: data.length, page: 1, limit: 100, totalPages: 1 });

/** Sunday period 1; `slot` rows below overlap it. */
const timing = {
  routineId: 'routine-1',
  weekday: 0,
  startsAt: '08:00',
  endsAt: '08:40',
  sequence: 1,
  validFrom: '2026-01-01',
  validTo: null,
};

function booked(id: string, over: Record<string, unknown> = {}) {
  return {
    slot: {
      id,
      section_id: 'section-2',
      period_slot_id: 'period-1',
      weekday: 0,
      subject_id: 'subject-eng',
      room_id: null,
      recurrence: 'WEEKLY',
      recurrence_offset: 0,
      valid_from: '2026-01-01',
      valid_to: null,
      ...over,
    },
    teacher_ids: ['teacher-2'],
    warnings: [],
  };
}

/** What availability is worked out from. Override after `mockLookups()`. */
function mockBoard(slots: unknown[] = [], assigned: string[] = []) {
  server.use(
    http.get('/api/v1/routines/routine-1/slots', () => HttpResponse.json(slots)),
    http.get('/api/v1/routines/shifts', () => HttpResponse.json(page([{ id: 'shift-1' }]))),
    http.get('/api/v1/routines/shifts/shift-1/period-slots', () =>
      HttpResponse.json([
        { id: 'period-1', sequence: 1, kind: 'CLASS', starts_at: '08:00', ends_at: '08:40' },
      ]),
    ),
    http.get('/api/v1/classes', () =>
      HttpResponse.json(page([{ id: 'class-1', name: 'Class 9' }])),
    ),
    http.get('/api/v1/classes/class-1/sections', () =>
      HttpResponse.json([{ id: 'section-2', section_name: 'B' }]),
    ),
    http.get('/api/v1/subjects', () =>
      HttpResponse.json(page([{ id: 'subject-eng', name_en: 'English', name_bn: null }])),
    ),
    http.get('/api/v1/classes/class-1/sections/section-1/teachers', () =>
      HttpResponse.json(
        assigned.map((teacherId) => ({
          id: `a-${teacherId}`,
          teacher_id: teacherId,
          subject_id: 'subject-math',
          assignment_type: 'SUBJECT_TEACHER',
        })),
      ),
    ),
  );
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const pressed = (name: string | RegExp) => button(name).getAttribute('aria-pressed');

function row(id: string, name: string, group: string | null) {
  return {
    id: `cs-${id}`,
    group_name: group,
    subject: { id, name_en: name, name_bn: null, code: id, is_active: true },
  };
}

function mockLookups() {
  server.use(
    http.get('/api/v1/classes/class-1/subjects', () =>
      HttpResponse.json([
        row('subject-math', 'Math', null),
        row('subject-eng', 'English', null),
        row('subject-physics', 'Physics', 'Science'),
      ]),
    ),
    http.get('/api/v1/routines/rooms', () =>
      HttpResponse.json({
        data: [
          { id: 'room-1', room_no: '101', building: 'Main', capacity: 30 },
          { id: 'room-2', room_no: '102', building: null, capacity: 30 },
        ],
        total: 2,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
    http.get('/api/v1/teachers', () =>
      HttpResponse.json({
        data: [
          { id: 'teacher-1', user: { full_name: 'Ms Nahar' } },
          { id: 'teacher-2', user: { full_name: 'Mr Karim' } },
        ],
        total: 2,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
  );
}

describe('CellPicker parallel classes', () => {
  it('adds a tab, blocks what the first tab uses, and saves both', async () => {
    mockLookups();
    mockBoard();
    const onSaveAll = vi.fn((values) => Promise.resolve(values));
    const user = userEvent.setup();
    renderWithProviders(
      <CellPicker
        {...section}
        timing={timing}
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        onSaveAll={onSaveAll}
        initialValues={[
          {
            slotId: 'slot-1',
            subjectId: 'subject-math',
            teacherIds: ['teacher-1'],
            recurrence: 'WEEKLY',
            recurrenceOffset: 0,
            roomId: 'room-1',
          },
        ]}
        initialValue={{
          slotId: 'slot-1',
          subjectId: 'subject-math',
          teacherIds: ['teacher-1'],
          recurrence: 'WEEKLY',
          recurrenceOffset: 0,
          roomId: 'room-1',
        }}
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await user.click(await screen.findByRole('button', { name: 'Add a parallel class' }));
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    // Math is already taken by the first tab.
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: /^Math/ })).disabled).toBe(
      true,
    );
    await user.click(button(/^English/));
    await user.click(await screen.findByRole('button', { name: /Karim/ }));
    await user.click(button('Save'));

    await waitFor(() => expect(onSaveAll).toHaveBeenCalled());
    expect(onSaveAll.mock.calls[0]![0]).toMatchObject([
      { slotId: 'slot-1', subjectId: 'subject-math', teacherIds: ['teacher-1'] },
      { subjectId: 'subject-eng' },
    ]);
  });
});

describe('CellPicker', () => {
  it("names the section and hides another group's subjects", async () => {
    mockLookups();
    renderWithProviders(
      <CellPicker {...section} groupName="Arts" open onOpenChange={vi.fn()} onSave={vi.fn()} />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
    expect(screen.getByText('Class 9 – A')).toBeTruthy();
    expect(screen.queryByText('Physics')).toBeNull();
  });

  it('disables Save until a subject and at least one teacher are picked, then saves both', async () => {
    mockLookups();
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<CellPicker {...section} open onOpenChange={vi.fn()} onSave={onSave} />, {
      tenantId: 'tenant-1',
      locale: 'en',
    });

    await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);

    await user.click(screen.getByText('Math'));
    await user.click(button('Ms Nahar'));
    await user.click(button('Mr Karim'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(
      {
        subjectId: 'subject-math',
        teacherIds: ['teacher-1', 'teacher-2'],
        recurrence: 'WEEKLY',
        recurrenceOffset: 0,
        roomId: null,
      },
      [],
    );
  });

  it('saves the picked room, and clears it on a second click', async () => {
    mockLookups();
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<CellPicker {...section} open onOpenChange={vi.fn()} onSave={onSave} />, {
      tenantId: 'tenant-1',
      locale: 'en',
    });
    await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
    await user.click(screen.getByText('Math'));
    await user.click(button('Ms Nahar'));
    await user.click(button('Room 101 · Main'));
    await user.click(button('Save'));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ roomId: 'room-1' }), []);
    await user.click(button('Room 101 · Main'));
    await user.click(button('Save'));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ roomId: null }), []);
  });

  it('pre-filters the subject list from a type-ahead character', async () => {
    mockLookups();
    renderWithProviders(
      <CellPicker {...section} open onOpenChange={vi.fn()} onSave={vi.fn()} initialFilter="e" />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() => expect(screen.getByText('English')).toBeTruthy());
    expect(screen.queryByText('Math')).toBeNull();
  });

  it('[1047] renders conflict violations inside the still-open dialog', async () => {
    mockLookups();
    renderWithProviders(
      <CellPicker
        {...section}
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        violations={[{ code: 'TEACHER_DOUBLE_BOOKED', message: 'Ms Nahar is already booked.' }]}
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(
      'A teacher on this period is already teaching another section at this time.',
    );
    expect(alert.textContent).not.toContain('Ms Nahar is already booked.');
    // Still inside the dialog, not the page behind it.
    expect(screen.getByRole('dialog').contains(alert)).toBe(true);
  });

  it('shows the Bangla subject name on a Bangla screen when it is set', async () => {
    server.use(
      http.get('/api/v1/classes/class-1/subjects', () =>
        HttpResponse.json([
          {
            id: 'cs-math',
            group_name: null,
            subject: { id: 'subject-math', name_en: 'Math', name_bn: 'গণিত', code: 'MATH' },
          },
        ]),
      ),
      http.get('/api/v1/teachers', () =>
        HttpResponse.json({ data: [], total: 0, page: 1, limit: 100, totalPages: 1 }),
      ),
    );
    renderWithProviders(<CellPicker {...section} open onOpenChange={vi.fn()} onSave={vi.fn()} />, {
      tenantId: 'tenant-1',
      locale: 'bn',
    });

    await waitFor(() => expect(screen.getByText('গণিত')).toBeTruthy());
    expect(screen.queryByText('Math')).toBeNull();
  });

  it('names the cell, uses an outline Cancel, and shows a labelled Select for a biweekly offset', async () => {
    mockLookups();
    const user = userEvent.setup();
    renderWithProviders(
      <CellPicker
        {...section}
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        dayLabel="Mon"
        periodLabel="Period 3"
        timeLabel="9:20 AM"
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
    expect(screen.getByText('Mon · Period 3 · 9:20 AM')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' }).getAttribute('data-variant')).toBe(
      'outline',
    );
    expect(screen.queryByRole('group', { name: 'Which week' })).toBeNull();

    await user.click(button('Biweekly'));
    expect(screen.getByRole('group', { name: 'Which week' })).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  describe('repeat offsets [2996]', () => {
    async function open(onSave = vi.fn()) {
      mockLookups();
      const user = userEvent.setup();
      renderWithProviders(<CellPicker {...section} open onOpenChange={vi.fn()} onSave={onSave} />, {
        tenantId: 'tenant-1',
        locale: 'en',
      });
      await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
      await user.click(screen.getByText('Math'));
      await user.click(button('Ms Nahar'));
      return user;
    }

    it('MONTHLY defaults to the 1st occurrence and sends 1, never 0', async () => {
      const onSave = vi.fn();
      const user = await open(onSave);
      await user.click(button('Monthly'));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ recurrence: 'MONTHLY', recurrenceOffset: 1 }),
        [],
      );
    });

    it('MONTHLY "Last" sends -1', async () => {
      const onSave = vi.fn();
      const user = await open(onSave);
      await user.click(button('Monthly'));
      await user.click(button('Last'));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ recurrenceOffset: -1 }), []);
    });

    it('MONTHLY offers 1-5 and Last', async () => {
      const user = await open();
      await user.click(button('Monthly'));
      const offsets = within(screen.getByRole('group', { name: 'Which week' }));
      expect(offsets.getAllByRole('button').map((o) => o.textContent)).toEqual([
        ...[1, 2, 3, 4, 5].map((n) => `Occurrence ${formatNumber(n, REGION_BD_BN)}`),
        'Last',
      ]);
    });

    it('BIWEEKLY still offers Week 1 / Week 2 and sends 0 / 1', async () => {
      const onSave = vi.fn();
      const user = await open(onSave);
      await user.click(button('Biweekly'));
      const offsets = within(screen.getByRole('group', { name: 'Which week' }));
      expect(offsets.getAllByRole('button').map((o) => o.textContent)).toEqual([
        'Week 1',
        'Week 2',
      ]);
      await user.click(button('Week 2'));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ recurrence: 'BIWEEKLY', recurrenceOffset: 1 }),
        [],
      );
    });
  });
});

describe('CellPicker (?) hints [#3293]', () => {
  it('shows the teachers and recurrence (?)', async () => {
    mockLookups();
    renderWithProviders(
      withHelp(<CellPicker {...section} open onOpenChange={vi.fn()} onSave={vi.fn()} />),
      {
        tenantId: 'tenant-1',
        locale: 'en',
      },
    );
    await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
    await userEvent.setup().click(button('Math'));
    await expectHelp('academics.routineBuilder.field.teachers');
    await expectHelp('academics.routineBuilder.field.recurrence');
  });
});

describe('CellPicker availability', () => {
  async function open(
    {
      slots = [],
      assigned = [],
      ...props
    }: Partial<React.ComponentProps<typeof CellPicker>> & {
      slots?: unknown[];
      assigned?: string[];
    } = {},
    onSave = vi.fn(),
  ) {
    mockLookups();
    mockBoard(slots, assigned);
    const user = userEvent.setup();
    renderWithProviders(
      <CellPicker
        {...section}
        timing={timing}
        open
        onOpenChange={vi.fn()}
        onSave={onSave}
        {...props}
      />,
      { tenantId: 'tenant-1', locale: 'en', role: 'ADMIN' },
    );
    await waitFor(() => expect(screen.getByText('Math')).toBeTruthy());
    return user;
  }

  it('shows teachers only after a subject, subject teacher first and pre-selected', async () => {
    const user = await open({ assigned: ['teacher-2'] });
    expect(screen.queryByRole('group', { name: 'Teacher(s)' })).toBeNull();
    await user.click(button('Math'));

    await waitFor(() => expect(pressed('Mr Karim (Subject teacher)')).toBe('true'));
    const teachers = within(screen.getByRole('group', { name: 'Teacher(s)' }));
    expect(teachers.getAllByRole('button')[0]!.textContent).toContain('Mr Karim');
    expect(pressed('Ms Nahar')).toBe('false');
  });

  it('names who will become a subject teacher and reports them on save', async () => {
    const onSave = vi.fn();
    const user = await open({}, onSave);
    await user.click(button('Math'));
    await user.click(button('Ms Nahar'));

    expect(await screen.findByText(/Ms Nahar will also become/)).toBeTruthy();
    await user.click(button('Save'));
    expect(onSave).toHaveBeenCalledWith(expect.anything(), ['teacher-1']);
  });

  it('disables a busy teacher with a link to the other period', async () => {
    const user = await open({ slots: [booked('slot-9')], assigned: ['teacher-2'] });
    await user.click(button('Math'));

    expect(await screen.findByText(/Teaching Class 9 B/)).toBeTruthy();
    expect(button('Mr Karim (Subject teacher)').disabled).toBe(true);
    expect(pressed('Mr Karim (Subject teacher)')).toBe('false');
    expect(screen.getByRole('link', { name: 'Open that period' }).getAttribute('href')).toContain(
      'highlight=slot-9&teacher=teacher-2',
    );
  });

  it('disables an occupied room, and keeps the edited slot out of the count', async () => {
    const user = await open({ slots: [booked('slot-9', { room_id: 'room-1' })] });
    await waitFor(() => expect(button('Room 101 · Main').disabled).toBe(true));
    expect(screen.getByText(/Used by Class 9 B, English/)).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: 'Room (optional)' }), '102');
    expect(screen.queryByRole('button', { name: 'Room 101 · Main' })).toBeNull();
  });

  it('does not block a slot with its own teacher and room, and keeps saved picks', async () => {
    const user = await open({
      slots: [booked('slot-9', { room_id: 'room-1' })],
      assigned: ['teacher-1'],
      timing: { ...timing, slotId: 'slot-9' },
      initialValue: {
        subjectId: 'subject-math',
        teacherIds: ['teacher-2'],
        recurrence: 'WEEKLY',
        recurrenceOffset: 0,
        roomId: 'room-1',
      },
    });
    await waitFor(() => expect(pressed('Mr Karim')).toBe('true'));
    expect(pressed('Ms Nahar (Subject teacher)')).toBe('false');
    expect(pressed('Room 101 · Main')).toBe('true');
    expect(user).toBeTruthy();
  });
});

describe('CellPicker without the assignment list', () => {
  it('blocks Save and offers a retry when subject teachers fail to load', async () => {
    mockLookups();
    mockBoard();
    server.use(
      http.get('/api/v1/classes/class-1/sections/section-1/teachers', () =>
        HttpResponse.json({ statusCode: 400 }, { status: 400 }),
      ),
    );
    renderWithProviders(<CellPicker {...section} open onOpenChange={vi.fn()} onSave={vi.fn()} />, {
      role: 'ADMIN',
      tenantId: 'tenant-1',
      locale: 'en',
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Math' }));
    await user.click(await screen.findByRole('button', { name: 'Ms Nahar' }));
    await screen.findByText("Couldn't load this section's subject teachers.");
    expect(button('Save').disabled).toBe(true);
    expect(button('Try again')).toBeTruthy();
  });
});
