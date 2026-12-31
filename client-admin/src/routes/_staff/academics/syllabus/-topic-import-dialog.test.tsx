import { cleanupTestState, renderWithProviders, server } from '@biddaloy/ui/test';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TopicImportDialog } from './-topic-import-dialog';

function mockValidate(errors: object[]) {
  server.use(
    http.post('/api/v1/syllabus-topics/bulk/validate', () =>
      HttpResponse.json({
        staging_id: 'stg1',
        expires_at: new Date(Date.now() + 600_000).toISOString(),
        rows_to_create: errors.length ? 0 : 1,
        preview: errors.length
          ? []
          : [{ row: 2, class: 'Class 6', subject: 'Mathematics', name: 'Fractions' }],
        errors,
        hard_error_count: errors.length,
      }),
    ),
  );
}

async function upload() {
  const view = renderWithProviders(<TopicImportDialog onClose={vi.fn()} />, {
    tenantId: 'tenant-1',
    role: 'ADMIN',
    locale: 'en',
  });
  await view.user.upload(
    await screen.findByLabelText('Choose file'),
    new File(['class,subject,name'], 'topics.csv', { type: 'text/csv' }),
  );
  return view;
}

describe('TopicImportDialog', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  it('checks a good file, then saves only after Confirm', async () => {
    const committed: unknown[] = [];
    mockValidate([]);
    server.use(
      http.post('/api/v1/syllabus-topics/bulk/commit', async ({ request }) => {
        committed.push(await request.json());
        return HttpResponse.json({ total_rows: 1, success_count: 1, created_topic_ids: ['t1'] });
      }),
    );
    const { user } = await upload();

    expect(await screen.findByText('Fractions')).toBeTruthy();
    expect(committed).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(committed).toEqual([{ staging_id: 'stg1' }]));
    expect(await screen.findByText(/topic added/)).toBeTruthy();
  });

  it('shows row errors with their row numbers and blocks saving', async () => {
    mockValidate([
      { row: 3, column: 'name', severity: 'error', code: 'DUPLICATE_TOPIC', message: 'x' },
    ]);
    await upload();

    expect(await screen.findAllByText(/already there for this class/)).toBeTruthy();
    expect(screen.getAllByText('3').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
