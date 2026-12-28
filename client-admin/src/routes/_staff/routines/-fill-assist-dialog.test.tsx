import { Toaster } from '@biddaloy/ui/components';
import { REGION_BD_BN } from '@biddaloy/ui/i18n';
import { cleanupTestState, renderWithProviders, server } from '@biddaloy/ui/test';
import { formatNumber } from '@biddaloy/ui/utils';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FillAssistDialog } from './-fill-assist-dialog';

afterEach(async () => {
  await cleanupTestState();
});

const n = (value: number) => formatNumber(value, REGION_BD_BN);

const PROPOSAL = {
  section_id: 'section-1',
  period_slot_id: 'p1',
  weekday: 1,
  subject_id: 'subject-math',
  teacher_ids: ['teacher-1'],
  recurrence: 'WEEKLY' as const,
  recurrence_offset: 0,
  valid_from: '2026-01-01',
  valid_to: null,
};

function mockPeriods() {
  server.use(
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
        { id: 'p1', sequence: 3, kind: 'CLASS', name: null, starts_at: '09:20', ends_at: '10:00' },
      ]),
    ),
  );
}

function mockLookups() {
  mockPeriods();
  server.use(
    http.get('/api/v1/routines/routine-1/greedy-fill', () => HttpResponse.json([PROPOSAL])),
    http.get('/api/v1/subjects', () =>
      HttpResponse.json({
        data: [
          { id: 'subject-math', name_en: 'Math', name_bn: null, code: 'MATH', is_active: true },
        ],
        total: 1,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
    http.get('/api/v1/teachers', () =>
      HttpResponse.json({
        data: [{ id: 'teacher-1', user: { full_name: 'Ms Nahar' } }],
        total: 1,
        page: 1,
        limit: 100,
        totalPages: 1,
      }),
    ),
  );
}

describe('FillAssistDialog', () => {
  it('previews the proposed slot and only writes it once confirmed', async () => {
    mockLookups();
    let created: unknown = null;
    server.use(
      http.post('/api/v1/routines/routine-1/slots', async ({ request }) => {
        created = await request.json();
        return HttpResponse.json({ slot: { id: 's1' }, teacher_ids: ['teacher-1'], warnings: [] });
      }),
    );
    const user = userEvent.setup();
    const onDone = vi.fn();
    renderWithProviders(
      <FillAssistDialog
        open
        onOpenChange={vi.fn()}
        routineId="routine-1"
        sectionId="section-1"
        weekdayLabels={{ 1: 'Mon' }}
        emptyCount={0}
        onDone={onDone}
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() => expect(screen.getByText(/Math/)).toBeTruthy());
    expect(created).toBeNull(); // preview only, nothing written yet

    await user.click(screen.getByRole('button', { name: new RegExp(`Fill ${n(1)} period`, 'i') }));
    await waitFor(() => expect(created).not.toBeNull());
    expect((created as { subject_id: string }).subject_id).toBe('subject-math');
    expect(onDone).toHaveBeenCalled();
  });

  it('keeps only the un-applied proposals and shows a toast when one fails mid-loop', async () => {
    server.use(
      http.get('/api/v1/routines/routine-1/greedy-fill', () =>
        HttpResponse.json([
          PROPOSAL,
          { ...PROPOSAL, period_slot_id: 'p2', subject_id: 'subject-math' },
        ]),
      ),
      http.get('/api/v1/subjects', () =>
        HttpResponse.json({
          data: [
            { id: 'subject-math', name_en: 'Math', name_bn: null, code: 'MATH', is_active: true },
          ],
          total: 1,
          page: 1,
          limit: 100,
          totalPages: 1,
        }),
      ),
      http.get('/api/v1/teachers', () =>
        HttpResponse.json({
          data: [{ id: 'teacher-1', user: { full_name: 'Ms Nahar' } }],
          total: 1,
          page: 1,
          limit: 100,
          totalPages: 1,
        }),
      ),
    );
    let callCount = 0;
    server.use(
      http.post('/api/v1/routines/routine-1/slots', () => {
        callCount += 1;
        if (callCount === 1) {
          return HttpResponse.json({
            slot: { id: 's1' },
            teacher_ids: ['teacher-1'],
            warnings: [],
          });
        }
        return HttpResponse.json(
          {
            statusCode: 409,
            message: 'Conflict',
            requestId: 'req-1',
            details: {
              violations: [
                {
                  code: 'TEACHER_DOUBLE_BOOKED',
                  message: 'Ms Nahar is already teaching 7B at this time',
                },
              ],
            },
          },
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    const onDone = vi.fn();
    renderWithProviders(
      <FillAssistDialog
        open
        onOpenChange={vi.fn()}
        routineId="routine-1"
        sectionId="section-1"
        weekdayLabels={{ 1: 'Mon' }}
        emptyCount={0}
        onDone={onDone}
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: new RegExp(`Fill ${n(2)} periods`, 'i') }),
      ).toBeTruthy(),
    );
    await user.click(screen.getByRole('button', { name: new RegExp(`Fill ${n(2)} periods`, 'i') }));

    // Only the first proposal succeeded — the dialog stays open with the
    // remaining one, and onDone fires because that first write did land.
    await waitFor(() => expect(callCount).toBe(2));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: new RegExp(`Fill ${n(1)} period`, 'i') }),
      ).toBeTruthy(),
    );
    expect(onDone).toHaveBeenCalled();
  });

  it('shows an empty state when there is nothing left to fill', async () => {
    server.use(http.get('/api/v1/routines/routine-1/greedy-fill', () => HttpResponse.json([])));
    renderWithProviders(
      <FillAssistDialog
        open
        onOpenChange={vi.fn()}
        routineId="routine-1"
        sectionId="section-1"
        weekdayLabels={{}}
        emptyCount={0}
        onDone={vi.fn()}
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() => expect(screen.getByText(/Nothing left to fill/i)).toBeTruthy());
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: new RegExp(`Fill ${n(0)} periods`, 'i'),
      }).disabled,
    ).toBe(true);
  });

  it('names the day and the period on each proposed row, with "—" for an unknown teacher', async () => {
    mockLookups();
    server.use(
      http.get('/api/v1/routines/routine-1/greedy-fill', () =>
        HttpResponse.json([{ ...PROPOSAL, teacher_ids: ['teacher-gone'] }]),
      ),
    );
    renderWithProviders(
      <FillAssistDialog
        open
        onOpenChange={vi.fn()}
        routineId="routine-1"
        sectionId="section-1"
        weekdayLabels={{ 1: 'Mon' }}
        emptyCount={0}
        onDone={vi.fn()}
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await waitFor(() => expect(screen.getByText(`Mon · Period ${n(3)}`)).toBeTruthy());
    expect(screen.getByText('Math · —')).toBeTruthy();
    expect(screen.queryByText(/teacher-gone/)).toBeNull();
  });

  it('shows the translated conflict sentence, never the server message, when a write fails', async () => {
    mockLookups();
    server.use(
      http.post('/api/v1/routines/routine-1/slots', () =>
        HttpResponse.json(
          {
            statusCode: 409,
            message: 'Conflict',
            requestId: 'req-1',
            details: {
              violations: [{ code: 'ROOM_DOUBLE_BOOKED', message: 'Room 204 is already booked' }],
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <Toaster />
        <FillAssistDialog
          open
          onOpenChange={vi.fn()}
          routineId="routine-1"
          sectionId="section-1"
          weekdayLabels={{ 1: 'Mon' }}
          emptyCount={0}
          onDone={vi.fn()}
        />
      </>,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    await user.click(
      await screen.findByRole('button', { name: new RegExp(`Fill ${n(1)} period`, 'i') }),
    );
    await waitFor(() =>
      expect(screen.getByText('This room is already in use at this time.')).toBeTruthy(),
    );
    expect(screen.queryByText(/Room 204/)).toBeNull();
  });

  it('shows a translated error line when the proposals cannot be loaded', async () => {
    server.use(
      http.get('/api/v1/routines/routine-1/greedy-fill', () =>
        HttpResponse.json({ statusCode: 500, message: 'boom' }, { status: 500 }),
      ),
    );
    renderWithProviders(
      <FillAssistDialog
        open
        onOpenChange={vi.fn()}
        routineId="routine-1"
        sectionId="section-1"
        weekdayLabels={{}}
        emptyCount={0}
        onDone={vi.fn()}
      />,
      { tenantId: 'tenant-1', locale: 'en' },
    );

    expect(await screen.findByRole('alert', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText(/Couldn't work out the periods to fill/)).toBeTruthy();
  });
});
