/**
 * [29.0] Rendered directly, not through a routed page — same precedent
 * `-schedule-form-dialog.test.tsx` documents for a modal with no route of
 * its own to mount through.
 */
import {
  apiErrorBody,
  classFactory,
  classSectionFactory,
  cleanupTestState,
  renderWithProviders,
  server,
  subjectFactory,
  teacherFactory,
  userEvent,
} from '@biddaloy/ui/test';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssignTeacherDialog } from './-assign-teacher-dialog';

const TEACHER = teacherFactory({ id: 'teacher-1', employee_id: 'EMP-00001' });
const SUBJECT = subjectFactory({ id: 'subject-1', name_en: 'Mathematics', code: 'MATH' });
const CLASS = classFactory({ id: 'class-1', name: 'Class One' });
const SECTION = classSectionFactory({ id: 'section-1', section_name: 'Section A' });
const classSubject = (subject: unknown, group: string | null = null) => ({
  id: `cs-${(subject as { id: string }).id}`,
  group_name: group,
  subject,
});

function paginated<T>(rows: T[]) {
  return { data: rows, total: rows.length, page: 1, limit: 100, totalPages: 1 };
}

function referenceHandlers() {
  return [
    http.get('/api/v1/teachers', () => HttpResponse.json(paginated([TEACHER]))),
    http.get('/api/v1/classes/:classId/subjects', () => HttpResponse.json([classSubject(SUBJECT)])),
    http.get('/api/v1/classes', () => HttpResponse.json(paginated([CLASS]))),
    http.get('/api/v1/classes/:classId/sections', () => HttpResponse.json([SECTION])),
  ];
}

async function renderDialog(props: Partial<React.ComponentProps<typeof AssignTeacherDialog>> = {}) {
  const onOpenChange = vi.fn();
  const onAssigned = vi.fn();
  const view = renderWithProviders(
    <AssignTeacherDialog
      open
      onOpenChange={onOpenChange}
      classId="class-1"
      sectionId="section-1"
      onAssigned={onAssigned}
      {...props}
    />,
    { tenantId: 'tenant-1', role: 'ADMIN', locale: 'en' },
  );
  await view.localeReady;
  return { ...view, onOpenChange, onAssigned };
}

describe('AssignTeacherDialog', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  it('submits a class-teacher assignment with no subject_id', async () => {
    server.use(...referenceHandlers());
    let submittedBody: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/v1/classes/:classId/sections/:sectionId/teachers', async ({ request }) => {
        submittedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { id: 'assignment-1', teacher_id: 'teacher-1', section_id: 'section-1' },
          { status: 201 },
        );
      }),
    );

    const { onAssigned } = await renderDialog();
    const user = userEvent.setup();

    const combo = await screen.findByRole('combobox', { name: 'Teacher' });
    combo.focus();
    await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    await waitFor(() => expect(onAssigned).toHaveBeenCalled());
    expect(submittedBody).toEqual({ teacher_id: 'teacher-1', assignment_type: 'CLASS_TEACHER' });
  });

  it('submits a subject-teacher assignment with the chosen subject_id', async () => {
    server.use(...referenceHandlers());
    let submittedBody: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/v1/classes/:classId/sections/:sectionId/teachers', async ({ request }) => {
        submittedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { id: 'assignment-1', teacher_id: 'teacher-1', section_id: 'section-1' },
          { status: 201 },
        );
      }),
    );

    const { onAssigned } = await renderDialog();
    const user = userEvent.setup();

    const teacherCombo = await screen.findByRole('combobox', { name: 'Teacher' });
    teacherCombo.focus();
    await waitFor(() => expect(teacherCombo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    await user.click(screen.getByRole('radio', { name: 'Subject teacher' }));
    const subjectCombo = await screen.findByRole('combobox', { name: 'Subject' });
    subjectCombo.focus();
    await waitFor(() => expect(subjectCombo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /MATH/ }));
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    await waitFor(() => expect(onAssigned).toHaveBeenCalled());
    expect(submittedBody).toEqual({
      teacher_id: 'teacher-1',
      assignment_type: 'SUBJECT_TEACHER',
      subject_id: 'subject-1',
    });
  });

  it("offers only the section's own subjects, not another group's", async () => {
    const other = subjectFactory({ id: 'subject-2', name_en: 'Physics', code: 'PHY' });
    server.use(...referenceHandlers());
    server.use(
      http.get('/api/v1/classes/:classId/sections', () =>
        HttpResponse.json([{ ...SECTION, group_name: 'Arts' }]),
      ),
      http.get('/api/v1/classes/:classId/subjects', () =>
        HttpResponse.json([classSubject(SUBJECT), classSubject(other, 'Science')]),
      ),
    );
    await renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: 'Subject teacher' }));
    const combo = await screen.findByRole('combobox', { name: 'Subject' });
    combo.focus();
    expect(await screen.findByRole('option', { name: /MATH/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /PHY/ })).toBeNull();
  });

  it('does not call a filtered-out list an empty class', async () => {
    server.use(...referenceHandlers());
    server.use(
      http.get('/api/v1/classes/:classId/sections', () =>
        HttpResponse.json([{ ...SECTION, group_name: 'Arts' }]),
      ),
      http.get('/api/v1/classes/:classId/subjects', () =>
        HttpResponse.json([classSubject(SUBJECT, 'Science')]),
      ),
    );
    await renderDialog();
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Subject teacher' }));
    expect(await screen.findByText('No eligible subjects for this section.')).toBeTruthy();
  });

  it('clears the picked subject when the section changes', async () => {
    server.use(...referenceHandlers());
    server.use(
      http.get('/api/v1/classes/:classId/sections', () =>
        HttpResponse.json([SECTION, { ...SECTION, id: 'section-2', section_name: 'Section B' }]),
      ),
    );
    await renderDialog({ classId: undefined, sectionId: undefined });
    const user = userEvent.setup();
    async function pick(name: string, option: RegExp) {
      const combo = await screen.findByRole('combobox', { name });
      combo.focus();
      await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
      await user.click(await screen.findByRole('option', { name: option }));
      return combo;
    }

    await user.click(screen.getByRole('radio', { name: 'Subject teacher' }));
    await pick('Class', /Class One/);
    await pick('Section', /Section A/);
    const subject = await pick('Subject', /MATH/);
    expect(subject.getAttribute('value') ?? subject.textContent).toContain('MATH');
    await pick('Section', /Section B/);
    expect(subject.getAttribute('value') ?? subject.textContent).not.toContain('MATH');
  });

  it('shows the 409 duplicate-assignment error inline, not as a toast', async () => {
    server.use(...referenceHandlers());
    server.use(
      http.post('/api/v1/classes/:classId/sections/:sectionId/teachers', () =>
        HttpResponse.json(
          apiErrorBody(
            409,
            'Teacher already assigned to this section for this subject',
            '/api/v1/classes/class-1/sections/section-1/teachers',
          ),
          { status: 409 },
        ),
      ),
    );

    const { onAssigned } = await renderDialog();
    const user = userEvent.setup();

    const combo = await screen.findByRole('combobox', { name: 'Teacher' });
    combo.focus();
    await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    expect(
      await screen.findByText('This teacher is already assigned to this section for this subject'),
    ).toBeTruthy();
    expect(onAssigned).not.toHaveBeenCalled();
  });

  it('submits an ASSISTANT_CLASS_TEACHER assignment and hides the subject picker', async () => {
    server.use(...referenceHandlers());
    let submittedBody: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/v1/classes/:classId/sections/:sectionId/teachers', async ({ request }) => {
        submittedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 'a-1' }, { status: 201 });
      }),
    );
    const { onAssigned } = await renderDialog();
    const user = userEvent.setup();

    const combo = await screen.findByRole('combobox', { name: 'Teacher' });
    combo.focus();
    await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    await user.click(screen.getByRole('radio', { name: 'Assistant class teacher' }));
    expect(screen.queryByRole('combobox', { name: 'Subject' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    await waitFor(() => expect(onAssigned).toHaveBeenCalled());
    expect(submittedBody).toEqual({
      teacher_id: 'teacher-1',
      assignment_type: 'ASSISTANT_CLASS_TEACHER',
    });
  });

  it('warns that the current class teacher is replaced, only for CLASS_TEACHER', async () => {
    server.use(...referenceHandlers());
    await renderDialog({ currentClassTeacher: { teacherId: 'teacher-9', name: 'Rahim Uddin' } });
    const user = userEvent.setup();

    const combo = await screen.findByRole('combobox', { name: 'Teacher' });
    combo.focus();
    await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    expect(screen.getByText('Rahim Uddin will be replaced as class teacher')).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: 'Assistant class teacher' }));
    expect(screen.queryByText(/will be replaced/)).toBeNull();
  });

  it('the role group has a visible legend and three radios; the replace warning sits in the polite live region', async () => {
    server.use(...referenceHandlers());
    await renderDialog({ currentClassTeacher: { teacherId: 'teacher-9', name: 'Rahim Uddin' } });
    const user = userEvent.setup();

    const legend = await screen.findByText('Assignment type', { selector: 'legend' });
    expect(legend).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Class teacher' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Assistant class teacher' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Subject teacher' })).toBeTruthy();

    const combo = await screen.findByRole('combobox', { name: 'Teacher' });
    combo.focus();
    await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    const warning = screen.getByText('Rahim Uddin will be replaced as class teacher');
    expect(warning.closest('[aria-live="polite"]')).not.toBeNull();
  });

  it('shows no replace warning when the picked teacher already is the class teacher', async () => {
    server.use(...referenceHandlers());
    await renderDialog({ currentClassTeacher: { teacherId: 'teacher-1', name: 'Same Person' } });
    const user = userEvent.setup();

    const combo = await screen.findByRole('combobox', { name: 'Teacher' });
    combo.focus();
    await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    expect(screen.queryByText(/will be replaced/)).toBeNull();
  });

  it('shows the translated message for TEACHER_ALREADY_HOMEROOM, not the server text', async () => {
    server.use(...referenceHandlers());
    server.use(
      http.post('/api/v1/classes/:classId/sections/:sectionId/teachers', () =>
        HttpResponse.json(
          {
            ...apiErrorBody(
              409,
              'Teacher already holds a class-teacher role in this section',
              '/x',
            ),
            details: { code: 'TEACHER_ALREADY_HOMEROOM' },
          },
          { status: 409 },
        ),
      ),
    );
    await renderDialog();
    const user = userEvent.setup();

    const combo = await screen.findByRole('combobox', { name: 'Teacher' });
    combo.focus();
    await waitFor(() => expect(combo.getAttribute('aria-expanded')).toBe('true'));
    await user.click(await screen.findByRole('option', { name: /EMP-00001/ }));
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    expect(
      await screen.findByText(
        'This teacher is already a class teacher or assistant class teacher of this section',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText('Teacher already holds a class-teacher role in this section'),
    ).toBeNull();
  });

  // [#1026 gap fix] Teacher-centric mode: no classId/sectionId props ->
  // an inline class->section picker, and a teacherId prop prefills/hides
  // the teacher picker.
  describe('teacher-centric mode (no classId/sectionId)', () => {
    it('hides the teacher picker when teacherId is given, and posts to the picked class/section', async () => {
      server.use(...referenceHandlers());
      let capturedUrl: string | undefined;
      let submittedBody: Record<string, unknown> | undefined;
      server.use(
        http.post(
          '/api/v1/classes/:classId/sections/:sectionId/teachers',
          async ({ request, params }) => {
            capturedUrl = `${params.classId as string}/${params.sectionId as string}`;
            submittedBody = (await request.json()) as Record<string, unknown>;
            return HttpResponse.json(
              { id: 'assignment-1', teacher_id: 'teacher-1', section_id: 'section-1' },
              { status: 201 },
            );
          },
        ),
      );

      const { onAssigned } = await renderDialog({
        classId: undefined,
        sectionId: undefined,
        teacherId: 'teacher-1',
      });
      const user = userEvent.setup();

      // No teacher combobox rendered — it's prefilled/hidden.
      expect(screen.queryByRole('combobox', { name: 'Teacher' })).toBeNull();

      const classCombo = await screen.findByRole('combobox', { name: 'Class' });
      classCombo.focus();
      await waitFor(() => expect(classCombo.getAttribute('aria-expanded')).toBe('true'));
      await user.click(await screen.findByRole('option', { name: 'Class One' }));

      const sectionCombo = await screen.findByRole('combobox', { name: 'Section' });
      sectionCombo.focus();
      await waitFor(() => expect(sectionCombo.getAttribute('aria-expanded')).toBe('true'));
      await user.click(await screen.findByRole('option', { name: 'Section A' }));

      await user.click(screen.getByRole('button', { name: 'Assign' }));

      await waitFor(() => expect(onAssigned).toHaveBeenCalled());
      expect(capturedUrl).toBe('class-1/section-1');
      expect(submittedBody).toEqual({ teacher_id: 'teacher-1', assignment_type: 'CLASS_TEACHER' });
    });

    it('shows a class-required validation error when no class is picked', async () => {
      server.use(...referenceHandlers());

      await renderDialog({ classId: undefined, sectionId: undefined, teacherId: 'teacher-1' });
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'Assign' }));

      expect(await screen.findByText('Class is required')).toBeTruthy();
    });
  });
});
