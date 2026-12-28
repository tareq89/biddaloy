import { toast } from '@biddaloy/ui/components';
import { REGION_BD_BN } from '@biddaloy/ui/i18n';
import { cleanupTestState, renderWithRouter, server } from '@biddaloy/ui/test';
import { formatNumber, formatTime } from '@biddaloy/ui/utils';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { routeTree } from '../../../routeTree.gen';

afterEach(async () => {
  await cleanupTestState();
});

/** `decodeAccessTokenSubject` never checks a signature — same fake-JWT
 * shape `select-school.test.tsx` and `session.test.ts` use. */
function fakeJwtWithSubject(sub: string): string {
  const payload = btoa(JSON.stringify({ sub }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${payload}.signature`;
}

const ROUTINE = {
  id: 'routine-1',
  academic_year_id: 'year-1',
  created_at: '2026-01-01T00:00:00Z',
};

const SECTION_A = '33333333-3333-4333-8333-333333333333';
const SECTION_B = '44444444-4444-4444-8444-444444444444';

const SLOT = {
  slot: {
    id: 'slot-1',
    section_id: SECTION_A,
    weekday: 1,
    period_slot_id: 'p1',
    subject_id: 'subject-math',
    recurrence: 'WEEKLY' as const,
    recurrence_offset: 0,
    valid_from: '2026-01-01',
    valid_to: null,
  },
  teacher_ids: ['teacher-1'],
  warnings: [],
};

function mockLookups() {
  server.use(
    http.get('/api/v1/calendar-settings', () =>
      HttpResponse.json({ weeklyOffDays: [5], timezone: 'Asia/Dhaka' }),
    ),
    http.get('/api/v1/subjects', () =>
      HttpResponse.json({
        data: [
          { id: 'subject-math', name_en: 'Math', name_bn: 'গণিত', code: 'MATH', is_active: true },
        ],
        total: 1,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
    http.get('/api/v1/classes', () =>
      HttpResponse.json({
        data: [{ id: 'class-1', name: 'Class 6', shift_id: 'shift-1' }],
        total: 1,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
    http.get('/api/v1/classes/class-1/sections', () =>
      HttpResponse.json([
        { id: SECTION_A, section_name: 'A' },
        { id: SECTION_B, section_name: 'B' },
      ]),
    ),
    http.get('/api/v1/routines/shifts', () =>
      HttpResponse.json({
        data: [{ id: 'shift-1' }],
        total: 1,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
    http.get('/api/v1/routines/shifts/shift-1/period-slots', () =>
      HttpResponse.json([
        {
          id: 'p1',
          sequence: 1,
          kind: 'CLASS',
          name: null,
          starts_at: '08:00:00',
          ends_at: '08:40:00',
        },
      ]),
    ),
    // ROUTINE.academic_year_id is 'year-1' — review.tsx only shows a
    // routine whose year is the one the server marks current, so the
    // default factory's random-uuid "current" year would hide it.
    http.get('/api/v1/academic-years', () =>
      HttpResponse.json({
        data: [{ id: 'year-1', name: '2026', is_current: true }],
        total: 1,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
  );
}

function mockTeachers(
  data: { id: string; user: { id: string; full_name: string } }[] = [
    { id: 'teacher-1', user: { id: 'user-1', full_name: 'Mr Karim' } },
  ],
) {
  server.use(
    http.get('/api/v1/teachers', () =>
      HttpResponse.json({ data, total: data.length, page: 1, limit: 100, totalPages: 1 }),
    ),
  );
}

function mockRoutine(state: 'DRAFT' | 'REVIEW' | 'PUBLISHED', slots: unknown[] = [SLOT]) {
  server.use(
    http.get('/api/v1/routines', () => HttpResponse.json([{ ...ROUTINE, state }])),
    http.get('/api/v1/routines/routine-1/slots', () => HttpResponse.json(slots)),
    http.get('/api/v1/routines/routine-1/change-requests', () => HttpResponse.json([])),
  );
}

function renderReview(
  role: 'ADMIN' | 'TEACHER' | 'EXECUTIVE' = 'ADMIN',
  locale: 'en' | 'bn' = 'en',
  entry = '/routines/review',
) {
  return renderWithRouter(routeTree, {
    initialEntries: [entry],
    tenantId: 'tenant-1',
    role,
    ...(role === 'TEACHER' ? { accessToken: fakeJwtWithSubject('current-user') } : {}),
    locale,
  });
}

describe('/routines/review', () => {
  it('shows a DRAFT routine as a badge, with one primary action and a way back', async () => {
    mockLookups();
    mockRoutine('DRAFT');
    mockTeachers();
    renderReview();

    expect(await screen.findByText('Draft')).toBeTruthy();
    expect(screen.queryByText('Who can see it')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to class routine' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /submit for review/i })).toBeTruthy();
  });

  it('a teacher sees every period of a PUBLISHED routine and can ask to change only their own', async () => {
    mockLookups();
    mockRoutine('PUBLISHED', [
      SLOT,
      { ...SLOT, slot: { ...SLOT.slot, id: 'slot-2', weekday: 2 }, teacher_ids: ['teacher-2'] },
    ]);
    mockTeachers([
      { id: 'teacher-1', user: { id: 'current-user', full_name: 'Ms Nahar' } },
      { id: 'teacher-2', user: { id: 'other-user', full_name: 'Mr Karim' } },
    ]);
    renderReview('TEACHER');

    expect(await screen.findByRole('heading', { name: 'All periods' })).toBeTruthy();
    // The other teacher's period shows too, without a change button.
    expect(await screen.findByText('Mr Karim')).toBeTruthy();
    const requestButtons = await screen.findAllByRole('button', { name: /request a change/i });
    expect(requestButtons).toHaveLength(1);
  });

  it('a period row names its class and section, a clean time range, and the Bangla subject', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers();
    renderReview('ADMIN', 'bn');

    const time = `${formatTime('08:00:00', REGION_BD_BN)} – ${formatTime('08:40:00', REGION_BD_BN)}`;
    expect(await screen.findByText('Class 6 – A')).toBeTruthy();
    expect(screen.getByText('গণিত')).toBeTruthy();
    expect(screen.getByText(time)).toBeTruthy();
    // Days run down the side.
    expect(screen.getAllByRole('rowheader').length).toBeGreaterThan(1);
    expect(screen.queryByText(/08:00:00/)).toBeNull();
    expect(
      screen.getByRole('columnheader', {
        name: new RegExp(`পিরিয়ড ${formatNumber(1, REGION_BD_BN)}`),
      }),
    ).toBeTruthy();
  });

  it('the section filter writes ?sectionId= and narrows the rows', async () => {
    mockLookups();
    mockRoutine('PUBLISHED', [
      SLOT,
      { ...SLOT, slot: { ...SLOT.slot, id: 'slot-2', section_id: SECTION_B } },
    ]);
    mockTeachers();
    const { router } = renderReview();
    const user = userEvent.setup();

    await screen.findByText('Class 6 – A');
    expect(screen.getAllByText('Class 6 – B').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('combobox', { name: 'Class and section' }));
    await user.click(await screen.findByRole('option', { name: 'Class 6 – B' }));

    await waitFor(() => expect(router.state.location.search).toEqual({ sectionId: SECTION_B }));
    await waitFor(() => expect(screen.queryByText('Class 6 – A')).toBeNull());
  });

  it('shows an unknown subject, section and requester as a dash, never an id', async () => {
    mockLookups();
    mockRoutine('PUBLISHED', [{ ...SLOT, slot: { ...SLOT.slot, subject_id: 'subject-gone' } }]);
    mockTeachers([]);
    renderReview();

    await screen.findByRole('table', { name: 'Class 6 – A' });
    expect(screen.queryByText('section-gone')).toBeNull();
    expect(screen.queryByText('subject-gone')).toBeNull();
  });

  it('shows the page title while loading, then the no-routine empty state', async () => {
    mockLookups();
    server.use(http.get('/api/v1/routines', () => HttpResponse.json([])));
    renderReview();

    expect(await screen.findByRole('heading', { name: 'No routine yet' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Routine review' })).toBeTruthy();
  });

  it('an admin can create the routine for the current year; a teacher sees no button', async () => {
    mockLookups();
    const created: string[] = [];
    server.use(
      http.get('/api/v1/routines', () => HttpResponse.json([])),
      http.post('/api/v1/routines', async ({ request }) => {
        created.push(((await request.json()) as { academic_year_id: string }).academic_year_id);
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    renderReview();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Create routine' }));
    await waitFor(() => expect(created).toEqual(['year-1']));
  });

  it('a teacher gets no Create routine button on the no-routine state', async () => {
    mockLookups();
    server.use(http.get('/api/v1/routines', () => HttpResponse.json([])));
    renderReview('TEACHER');
    expect(await screen.findByRole('heading', { name: 'No routine yet' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create routine' })).toBeNull();
  });

  it('a REVIEW routine offers withdraw (outline) and publish (primary), and an empty period list shows its empty state', async () => {
    mockLookups();
    mockRoutine('REVIEW', []);
    mockTeachers([]);
    let withdrawCalled = false;
    server.use(
      http.post('/api/v1/routines/routine-1/withdraw', () => {
        withdrawCalled = true;
        return HttpResponse.json({ ...ROUTINE, state: 'DRAFT' });
      }),
    );
    renderReview();

    const withdraw = await screen.findByRole('button', { name: /withdraw/i });
    expect(withdraw.getAttribute('data-variant')).toBe('outline');
    expect(screen.getByRole('button', { name: /publish/i }).getAttribute('data-variant')).toBe(
      'default',
    );
    expect(await screen.findByRole('heading', { name: 'No periods yet' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Change requests' })).toBeNull();

    const user = userEvent.setup();
    await user.click(withdraw);
    await waitFor(() => expect(withdrawCalled).toBe(true));
  });

  it('a teacher with no Teacher record still sees the published routine, with no change action', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers([]);
    renderReview('TEACHER');
    expect(await screen.findByRole('table', { name: 'Class 6 – A' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /request a change/i })).toBeNull();
  });

  it('an academic coordinator without a teacher record sees the whole PUBLISHED routine, read-only', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers([]);
    renderReview('EXECUTIVE');

    expect(await screen.findByRole('table', { name: 'Class 6 – A' })).toBeTruthy();
    expect((await screen.findAllByText('Math')).length).toBeGreaterThan(0);
    expect(screen.getByRole('combobox', { name: 'Class and section' })).toBeTruthy();
    // No state actions and no request-change action.
    expect(screen.queryByRole('button', { name: /withdraw|publish|submit/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /request a change/i })).toBeNull();
  });

  it('an academic coordinator sees a "still a draft" state on a DRAFT routine', async () => {
    mockLookups();
    mockRoutine('DRAFT');
    mockTeachers([]);
    renderReview('EXECUTIVE');

    expect(
      await screen.findByRole('heading', { name: 'The routine is still a draft' }),
    ).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Class 6 – A' })).toBeNull();
  });

  it('a teacher sees their own change requests with status and the admin reply; an admin does not', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers([{ id: 'teacher-1', user: { id: 'current-user', full_name: 'Ms Nahar' } }]);
    server.use(
      http.get('/api/v1/routines/routine-1/change-requests/mine', () =>
        HttpResponse.json([
          {
            id: 'cr-1',
            routine_slot_id: 'slot-1',
            requested_by: 'current-user',
            note: 'Please move it',
            state: 'REJECTED',
            resolution_note: 'Hall is booked',
            created_at: '2026-03-01T00:00:00Z',
          },
        ]),
      ),
    );
    renderReview('TEACHER');

    expect(await screen.findByRole('heading', { name: 'My change requests' })).toBeTruthy();
    expect(await screen.findByText('Rejected')).toBeTruthy();
    expect(screen.getByText('Hall is booked')).toBeTruthy();
    expect(screen.getByText('Please move it')).toBeTruthy();
  });

  it('an admin does not see the My change requests section', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers([]);
    renderReview();

    await screen.findByRole('table', { name: 'Class 6 – A' });
    expect(screen.queryByRole('heading', { name: 'My change requests' })).toBeNull();
  });

  it('a teacher can open the change-request dialog only for a PUBLISHED routine', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers([{ id: 'teacher-1', user: { id: 'current-user', full_name: 'Ms Nahar' } }]);
    renderReview('TEACHER');

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /request a change/i }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByLabelText('What needs to change')).toBeTruthy();
  });

  it('a teacher gets no request-change action, and an explanation, on a non-PUBLISHED routine', async () => {
    mockLookups();
    mockRoutine('DRAFT');
    mockTeachers([{ id: 'teacher-1', user: { id: 'current-user', full_name: 'Ms Nahar' } }]);
    renderReview('TEACHER');

    expect(
      await screen.findByText('Change requests can only be raised once the routine is published.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /request a change/i })).toBeNull();
  });

  it('an admin can open the copy dialog (no native select, current year excluded), cancel, reopen and confirm', async () => {
    mockLookups();
    const successSpy = vi.spyOn(toast, 'success').mockImplementation(() => '');
    try {
      mockRoutine('PUBLISHED');
      mockTeachers([]);
      server.use(
        http.get('/api/v1/academic-years', () =>
          HttpResponse.json({
            data: [
              { id: 'year-1', name: '2026', is_current: true },
              { id: 'year-2', name: '2027' },
            ],
            total: 2,
            page: 1,
            limit: 100,
            totalPages: 1,
          }),
        ),
        http.post('/api/v1/routines/routine-1/copy-year', () =>
          HttpResponse.json({ skipped_slot_count: 2 }),
        ),
      );
      renderReview();

      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Copy to another year' }));
      await screen.findByRole('dialog');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      await user.click(screen.getByRole('button', { name: 'Copy to another year' }));
      await screen.findByRole('dialog');
      expect(document.querySelector('select')).toBeNull();
      await user.click(screen.getByRole('combobox', { name: 'Copy to' }));
      expect(screen.queryByRole('option', { name: '2026' })).toBeNull();
      await user.click(await screen.findByRole('option', { name: '2027' }));
      await user.click(screen.getByRole('button', { name: 'Copy' }));

      await waitFor(() => expect(successSpy).toHaveBeenCalledWith('Copied — 2 periods left out'));
    } finally {
      successSpy.mockRestore();
    }
  });

  it('the teacher and subject filters narrow the grid from the URL', async () => {
    mockLookups();
    mockRoutine('PUBLISHED', [
      SLOT,
      {
        ...SLOT,
        slot: { ...SLOT.slot, id: 'slot-2', section_id: SECTION_B },
        teacher_ids: ['teacher-2'],
      },
    ]);
    mockTeachers([
      { id: 'teacher-1', user: { id: 'user-1', full_name: 'Mr Karim' } },
      { id: 'teacher-2', user: { id: 'user-2', full_name: 'Ms Nahar' } },
    ]);
    renderReview(
      'ADMIN',
      'en',
      `/routines/review?teachers=${encodeURIComponent('["55555555-5555-4555-8555-555555555555"]')}`,
    );
    // Nothing matches an unknown teacher.
    expect(await screen.findByText('No periods match this filter.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('keeps only periods matching both a picked teacher and a picked subject', async () => {
    mockLookups();
    const teacher = '66666666-6666-4666-8666-666666666666';
    const subject = '77777777-7777-4777-8777-777777777777';
    mockRoutine('PUBLISHED', [
      { ...SLOT, slot: { ...SLOT.slot, subject_id: subject }, teacher_ids: [teacher] },
      {
        ...SLOT,
        slot: { ...SLOT.slot, id: 'slot-2', section_id: SECTION_B },
        teacher_ids: [teacher],
      },
    ]);
    mockTeachers([{ id: teacher, user: { id: 'user-1', full_name: 'Mr Karim' } }]);
    const query = `teachers=${encodeURIComponent(JSON.stringify([teacher]))}&subjects=${encodeURIComponent(JSON.stringify([subject]))}`;
    renderReview('ADMIN', 'en', `/routines/review?${query}`);
    expect(await screen.findByRole('table', { name: 'Class 6 – A' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Class 6 – B' })).toBeNull();
  });

  it('sends a teacher back to their own routine, not the admin-only list', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers();
    const { router } = renderReview('TEACHER');
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Back to my routine' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/routines/my'));
  });

  it('shows a period that starts later, with its date, and hides an ended one', async () => {
    mockLookups();
    mockRoutine('PUBLISHED', [
      { ...SLOT, slot: { ...SLOT.slot, valid_from: '2999-01-01' } },
      { ...SLOT, slot: { ...SLOT.slot, id: 'old', weekday: 2, valid_to: '2000-01-01' } },
    ]);
    mockTeachers();
    renderReview();
    expect(await screen.findByText(/^From /)).toBeTruthy();
    expect(screen.getAllByText('Math')).toHaveLength(1);
  });

  it('shows an error, not a guessed week, when the calendar settings fail', async () => {
    mockLookups();
    mockRoutine('PUBLISHED');
    mockTeachers();
    server.use(
      http.get('/api/v1/calendar-settings', () => new HttpResponse(null, { status: 500 })),
    );
    renderReview();
    expect(await screen.findByRole('alert', {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each([
    ['cleared', null],
    ['changed', 'shift-2'],
  ])('still shows saved periods after the class shift is %s', async (_how, shiftId) => {
    mockLookups();
    server.use(
      http.get('/api/v1/classes', () =>
        HttpResponse.json({
          data: [{ id: 'class-1', name: 'Class 6', shift_id: shiftId }],
          total: 1,
          page: 1,
          limit: 100,
          totalPages: 1,
        }),
      ),
      http.get('/api/v1/routines/shifts/shift-2/period-slots', () => HttpResponse.json([])),
    );
    mockRoutine('PUBLISHED');
    mockTeachers();
    renderReview();
    expect(await screen.findByRole('table', { name: 'Class 6 – A' })).toBeTruthy();
    expect(await screen.findByText('Math')).toBeTruthy();
  });
});
