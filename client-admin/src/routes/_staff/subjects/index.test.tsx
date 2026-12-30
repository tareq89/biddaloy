import { cleanupTestState, renderWithRouter, server } from '@biddaloy/ui/test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../../routeTree.gen';

const MATH = {
  id: 'sub-1',
  name_en: 'Mathematics',
  name_bn: 'গণিত',
  code: 'MATH',
  is_active: true,
  program_id: null,
};
const HIDDEN = { ...MATH, id: 'sub-2', name_en: 'Reading Club', code: 'P1', program_id: 'prog-1' };

/** The server's error envelope; `ApiError` needs all of its fields. */
const conflict = (details?: Record<string, unknown>) =>
  HttpResponse.json(
    {
      statusCode: 409,
      message: 'server text, never shown',
      timestamp: new Date().toISOString(),
      path: '/api/v1/subjects',
      requestId: 'req-1',
      ...(details ? { details } : {}),
    },
    { status: 409 },
  );

function render(path = '/subjects', role = 'ADMIN') {
  server.use(
    http.get('/api/v1/subjects', () =>
      HttpResponse.json({ data: [MATH, HIDDEN], total: 2, page: 1, limit: 100, totalPages: 1 }),
    ),
  );
  return renderWithRouter(routeTree, {
    initialEntries: [path],
    tenantId: 'tenant-1',
    role,
    locale: 'en',
  });
}

describe('/subjects', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  it('lists the subjects, without the hidden subject of a program', async () => {
    render();
    expect((await screen.findAllByText('Mathematics')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Reading Club')).toBeNull();
  });

  it('refuses a teacher', async () => {
    render('/subjects', 'TEACHER');
    expect(await screen.findByText("You don't have access to this page.")).toBeTruthy();
  });

  it('adds a subject from the palette link', async () => {
    let body: unknown;
    render('/subjects?new=1');
    server.use(
      http.post('/api/v1/subjects', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...MATH, id: 'sub-3' }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'Add subject' });

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('English name is required')).toBeTruthy();
    expect(within(dialog).getByText('Code is required')).toBeTruthy();
    expect(body).toBeUndefined();

    await user.type(within(dialog).getByLabelText(/^Name \(English\)/), ' Deeniyat ');
    await user.type(within(dialog).getByLabelText(/^Code/), 'DEEN');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body).toEqual({ name_en: 'Deeniyat', name_bn: '', code: 'DEEN', is_active: true });
  });

  it('edits a subject and says so when the code is taken', async () => {
    let body: unknown;
    render();
    server.use(
      http.patch('/api/v1/subjects/sub-1', async ({ request }) => {
        body = await request.json();
        return conflict();
      }),
    );
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: /Edit subject/ }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Edit subject' });
    await user.clear(within(dialog).getByLabelText('Name (Bangla)'));
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByText(/Another subject already has this code/)).toBeTruthy();
    expect(body).toEqual({ name_en: 'Mathematics', name_bn: '', code: 'MATH', is_active: false });
  });

  it('names what a subject is linked to when the delete is refused', async () => {
    render();
    server.use(
      http.delete('/api/v1/subjects/sub-1', () =>
        conflict({
          code: 'SUBJECT_IN_USE',
          dependents: { class_subjects: 2, teacher_class_sections: 1 },
        }),
      ),
    );
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: /Delete subject/ }))[0]!);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(
      await within(dialog).findByText(/linked to classes and teacher assignments/),
    ).toBeTruthy();
  });

  it('deletes an unlinked subject', async () => {
    let deleted = false;
    render();
    server.use(
      http.delete('/api/v1/subjects/sub-1', () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: /Delete subject/ }))[0]!);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(deleted).toBe(true);
  });
});
