import { File as NodeFile } from 'node:buffer';

import { cleanupTestState, renderWithRouter, server } from '@biddaloy/ui/test';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../../routeTree.gen';

const checked = {
  staging_id: 'stage-1',
  expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  rows_to_create: 2,
  preview: [
    { row: 2, name_en: 'Arabic', name_bn: 'আরবি', code: 'ARA' },
    { row: 3, name_en: 'Civics', name_bn: null, code: 'CIV' },
  ],
  errors: [],
  hard_error_count: 0,
};

const render = (role = 'ADMIN') =>
  renderWithRouter(routeTree, {
    initialEntries: ['/subjects/import'],
    tenantId: 'tenant-1',
    role,
    locale: 'en',
  });

async function upload() {
  const user = userEvent.setup({ applyAccept: false });
  await user.click(await screen.findByRole('button', { name: 'Choose file' }));
  // node:buffer's File: jsdom's Blob hangs MSW's body serialization.
  const file = new NodeFile(['a,b'], 'subjects.csv', { type: 'text/csv' }) as File;
  await user.upload(screen.getByLabelText('Choose file'), file);
  return user;
}

describe('/subjects/import', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  it('shows the rows first and saves only on confirm', async () => {
    let body: unknown;
    server.use(
      http.post('/api/v1/subjects/import/validate', () =>
        HttpResponse.json(checked, { status: 201 }),
      ),
      http.post('/api/v1/subjects/import/commit', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ success_count: 2 }, { status: 201 });
      }),
    );
    render();
    const user = await upload();
    await screen.findByText('2 subjects will be added.');
    expect(screen.getByText('Arabic')).toBeTruthy();
    expect(body).toBeUndefined();

    await user.click(screen.getByRole('button', { name: 'Add 2 subjects' }));
    await screen.findByText('2 subjects added.');
    expect(body).toEqual({ staging_id: 'stage-1' });
  });

  it('names the problem and blocks saving when a row is wrong', async () => {
    server.use(
      http.post('/api/v1/subjects/import/validate', () =>
        HttpResponse.json(
          {
            ...checked,
            rows_to_create: 1,
            preview: [checked.preview[0]],
            errors: [
              {
                row: 3,
                column: 'code',
                value: 'MATH',
                severity: 'error',
                code: 'SUBJECT_CODE_TAKEN',
                message: 'server text',
              },
            ],
            hard_error_count: 1,
          },
          { status: 201 },
        ),
      ),
    );
    render();
    await upload();
    expect(
      (await screen.findAllByText('A subject with this code already exists.')).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add 1 subject' }).disabled).toBe(
      true,
    );
  });

  it('refuses a teacher', async () => {
    render('TEACHER');
    expect(await screen.findByText("You don't have access to this page.")).toBeTruthy();
  });
});
