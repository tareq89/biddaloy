import { apiErrorBody, cleanupTestState, renderWithRouter, server } from '@biddaloy/ui/test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../../routeTree.gen';

const HEAD = { id: 'd1', title_en: 'Head Teacher', title_bn: 'প্রধান শিক্ষক', is_teaching: true };

function render(path = '/staff/designations', role = 'ADMIN') {
  server.use(http.get('/api/v1/designations', () => HttpResponse.json([HEAD])));
  return renderWithRouter(routeTree, {
    initialEntries: [path],
    tenantId: 'tenant-1',
    role,
    locale: 'en',
  });
}
const conflict = (code?: string) =>
  HttpResponse.json(
    {
      ...apiErrorBody(409, 'server text, never shown', '/x'),
      ...(code ? { details: { code } } : {}),
    },
    { status: 409 },
  );

describe('/staff/designations', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  it('refuses a teacher', async () => {
    render('/staff/designations', 'TEACHER');
    expect(await screen.findByText("You don't have access to this page.")).toBeTruthy();
  });

  it('adds a designation from the palette link, and needs an English title', async () => {
    let body: unknown;
    render('/staff/designations?new=1');
    server.use(
      http.post('/api/v1/designations', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...HEAD, id: 'd2' }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'Add designation' });
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Write the English title.')).toBeTruthy();
    expect(body).toBeUndefined();

    await user.type(within(dialog).getByLabelText(/^Title \(English\)/), ' Librarian ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body).toEqual({ title_en: 'Librarian', title_bn: '', is_teaching: false });
  });

  it('edits one, can clear the Bangla title, and says when the title is taken', async () => {
    let body: unknown;
    render();
    server.use(
      http.patch('/api/v1/designations/d1', async ({ request }) => {
        body = await request.json();
        return conflict();
      }),
    );
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: /Edit designation/ }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Edit designation' });
    await user.clear(within(dialog).getByLabelText('Title (Bangla)'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(
      await within(dialog).findByText('Another designation already has this title.'),
    ).toBeTruthy();
    expect(body).toEqual({ title_en: 'Head Teacher', title_bn: '', is_teaching: true });
  });

  it('explains why a designation in use cannot be deleted', async () => {
    render();
    server.use(http.delete('/api/v1/designations/d1', () => conflict('DESIGNATION_IN_USE')));
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: /Delete designation/ }))[0]!);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete designation' }));
    expect(await within(dialog).findByText(/Some staff have this designation/)).toBeTruthy();
  });
});
