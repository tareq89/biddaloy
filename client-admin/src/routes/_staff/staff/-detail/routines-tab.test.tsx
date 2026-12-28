import { cleanupTestState, renderWithRouter, server } from '@biddaloy/ui/test';
import { teacherFactory } from '@biddaloy/ui/test';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../../../routeTree.gen';

const page = <T,>(data: T[]) => ({ data, total: data.length, page: 1, limit: 100, totalPages: 1 });
const CLASS_ID = '11111111-1111-4111-8111-111111111111';

describe('staff/$userId Routines tab', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  it("shows the teacher's periods and links each to the section routine, highlighted", async () => {
    const teacher = teacherFactory({ id: 'teacher-1' });
    server.use(
      http.get('/api/v1/users/:id', () => HttpResponse.json(teacher.user)),
      http.get('/api/v1/teachers', () => HttpResponse.json(page([teacher]))),
      http.get('/api/v1/academic-years', () =>
        HttpResponse.json(page([{ id: 'year-1', name: '2026', is_current: true }])),
      ),
      http.get('/api/v1/routines', () =>
        HttpResponse.json([
          { id: 'routine-1', academic_year_id: 'year-1', state: 'PUBLISHED', created_at: 'x' },
        ]),
      ),
      http.get('/api/v1/routines/routine-1/slots', () =>
        HttpResponse.json([
          {
            slot: {
              id: 'slot-1',
              section_id: 'section-1',
              period_slot_id: 'p1',
              weekday: 0,
              subject_id: 'subject-1',
              room_id: 'room-1',
              recurrence: 'WEEKLY',
              valid_from: '2020-01-01',
              valid_to: null,
            },
            teacher_ids: ['teacher-1'],
            warnings: [],
          },
        ]),
      ),
      http.get('/api/v1/classes', () =>
        HttpResponse.json(page([{ id: CLASS_ID, name: 'Class 6', shift_id: 'shift-1' }])),
      ),
      http.get('/api/v1/classes/:classId/sections', () =>
        HttpResponse.json([{ id: 'section-1', section_name: 'A' }]),
      ),
      http.get('/api/v1/routines/shifts', () =>
        HttpResponse.json(page([{ id: 'shift-1', name: 'Morning' }])),
      ),
      http.get('/api/v1/routines/shifts/shift-1/period-slots', () =>
        HttpResponse.json([
          { id: 'p1', sequence: 1, kind: 'CLASS', starts_at: '08:00', ends_at: '08:40' },
        ]),
      ),
      http.get('/api/v1/calendar-settings', () => HttpResponse.json({ weeklyOffDays: [5, 6] })),
      http.get('/api/v1/subjects', () =>
        HttpResponse.json(page([{ id: 'subject-1', name_en: 'Math', name_bn: null }])),
      ),
      http.get('/api/v1/routines/rooms', () =>
        HttpResponse.json(page([{ id: 'room-1', room_no: '101' }])),
      ),
    );

    renderWithRouter(routeTree, {
      initialEntries: [`/staff/${teacher.user.id}?tab=routines`],
      tenantId: 'tenant-1',
      role: 'ADMIN',
      locale: 'en',
    });

    const link = await screen.findByRole('link', { name: /Class 6 A/ });
    expect(link.textContent).toContain('Room 101');
    expect(await screen.findByText('Math')).toBeTruthy();
    const href = link.getAttribute('href') ?? '';
    expect(href).toContain('/routines/section-1');
    expect(href).toContain('highlight=slot-1');
    expect(href).toContain('teacher=teacher-1');
  });

  it('says so and offers a retry when the period times fail to load', async () => {
    const teacher = teacherFactory({ id: 'teacher-1' });
    server.use(
      http.get('/api/v1/users/:id', () => HttpResponse.json(teacher.user)),
      http.get('/api/v1/teachers', () => HttpResponse.json(page([teacher]))),
      http.get('/api/v1/academic-years', () =>
        HttpResponse.json(page([{ id: 'year-1', name: '2026', is_current: true }])),
      ),
      http.get('/api/v1/routines', () =>
        HttpResponse.json([
          { id: 'routine-1', academic_year_id: 'year-1', state: 'PUBLISHED', created_at: 'x' },
        ]),
      ),
      http.get('/api/v1/routines/routine-1/slots', () =>
        HttpResponse.json([
          {
            slot: {
              id: 'slot-1',
              section_id: 'section-1',
              period_slot_id: 'p1',
              weekday: 0,
              subject_id: 'subject-1',
              room_id: 'room-1',
              recurrence: 'WEEKLY',
              valid_from: '2020-01-01',
              valid_to: null,
            },
            teacher_ids: ['teacher-1'],
            warnings: [],
          },
        ]),
      ),
      http.get('/api/v1/classes', () =>
        HttpResponse.json(page([{ id: CLASS_ID, name: 'Class 6', shift_id: 'shift-1' }])),
      ),
      http.get('/api/v1/classes/:classId/sections', () =>
        HttpResponse.json([{ id: 'section-1', section_name: 'A' }]),
      ),
      http.get('/api/v1/routines/shifts', () =>
        HttpResponse.json(page([{ id: 'shift-1', name: 'Morning' }])),
      ),
      http.get('/api/v1/routines/shifts/shift-1/period-slots', () =>
        HttpResponse.json({ statusCode: 400 }, { status: 400 }),
      ),
      http.get('/api/v1/calendar-settings', () => HttpResponse.json({ weeklyOffDays: [5, 6] })),
      http.get('/api/v1/subjects', () =>
        HttpResponse.json(page([{ id: 'subject-1', name_en: 'Math', name_bn: null }])),
      ),
      http.get('/api/v1/routines/rooms', () =>
        HttpResponse.json(page([{ id: 'room-1', room_no: '101' }])),
      ),
    );

    renderWithRouter(routeTree, {
      initialEntries: [`/staff/${teacher.user.id}?tab=routines`],
      tenantId: 'tenant-1',
      role: 'ADMIN',
      locale: 'en',
    });

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
