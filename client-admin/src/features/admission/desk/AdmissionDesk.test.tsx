import { apiErrorBody, cleanupTestState, renderWithRouter, server } from '@biddaloy/ui/test';
import { createRootRoute, createRoute } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { AdmissionDesk } from './AdmissionDesk';

afterEach(async () => {
  await cleanupTestState();
});

const root = createRootRoute();
const desk = createRoute({
  getParentRoute: () => root,
  path: '/_staff/admissions/rounds/$roundId',
  validateSearch: (s: Record<string, unknown>) => ({
    step: typeof s.step === 'string' ? s.step : undefined,
  }),
  component: AdmissionDesk,
});
const tree = root.addChildren([desk]);

const page = (n: number) => ({ data: [], total: n, page: 1, limit: 1, totalPages: 1 });
function api(o: { applicants: number; feePending: number }) {
  server.use(
    http.get('/api/v1/admission-intakes/r1', () =>
      HttpResponse.json({
        id: 'r1',
        title: 'Class 1 admission 2027',
        status: 'OPEN',
        seat_count: 40,
      }),
    ),
    http.get('/api/v1/admission-intakes/r1/stages', () =>
      HttpResponse.json([{ id: 's1', kind: 'WRITTEN', title: null, position: 1 }]),
    ),
    http.get('/api/v1/admission/applicants', () => HttpResponse.json(page(o.applicants))),
    http.get('/api/v1/admission/fee-proofs', () => HttpResponse.json(page(o.feePending))),
    http.get('/api/v1/admission/intakes/r1/lists', () =>
      HttpResponse.json({ seat_count: 40, seats_left: 40, lists: [] }),
    ),
  );
}
const render = (search = '') =>
  renderWithRouter(tree, {
    initialEntries: [`/_staff/admissions/rounds/r1${search}`],
    tenantId: 'tenant-1',
    role: 'ADMIN',
    locale: 'en',
  });

describe('AdmissionDesk', () => {
  it('shows counts, the fee card first, and the applicants panel', async () => {
    api({ applicants: 12, feePending: 3 });
    render();
    expect(await screen.findByText(/[3৩] fee checks pending/)).toBeTruthy();
    expect(screen.getByText(/^(12|১২)$/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Applicants' })).toBeTruthy();
  });

  it('?step= selects the panel', async () => {
    api({ applicants: 12, feePending: 3 });
    render('?step=merit');
    expect(await screen.findByRole('heading', { name: 'Merit list' })).toBeTruthy();
  });

  it('empty round says no application yet', async () => {
    api({ applicants: 0, feePending: 0 });
    render();
    expect(await screen.findByText('No application yet')).toBeTruthy();
  });

  it('arrow keys move between steps', async () => {
    api({ applicants: 12, feePending: 0 });
    render();
    const first = (await screen.findAllByRole('button', { name: /Applications/ }))[0];
    first?.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(
      (await screen.findAllByRole('button', { name: /Written test/ }))[0]?.getAttribute(
        'aria-current',
      ),
    ).toBe('step');
  });

  const written = {
    id: 's1',
    kind: 'WRITTEN',
    title: null,
    position: 1,
    max_score: 100,
    config: { total_marks: 100, date: '2027-01-10', venue: 'Hall', list_order: 'MERIT' },
  };
  const stages = (...rows: object[]) =>
    server.use(http.get('/api/v1/admission-intakes/r1/stages', () => HttpResponse.json(rows)));

  it('adds a step after the last test', async () => {
    api({ applicants: 0, feePending: 0 });
    stages(written);
    let body: unknown;
    server.use(
      http.post('/api/v1/admission-intakes/r1/stages', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...written, id: 's2', kind: 'VIVA' }, { status: 201 });
      }),
    );
    render();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add a step' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a step' });
    await user.click(within(dialog).getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'Viva' }));
    const marks = within(dialog).getByLabelText(/^Full marks/);
    await user.clear(marks);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText(/Full marks must be more than 0/)).toBeTruthy();
    expect(body).toBeUndefined();
    await user.type(marks, '20');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body).toEqual({
      kind: 'VIVA',
      title: null,
      config: { list_order: 'MERIT', total_marks: 20 },
    });
  });

  it('editing the full marks sends the date and venue back, so they are not lost', async () => {
    api({ applicants: 0, feePending: 0 });
    stages(written);
    let body: unknown;
    server.use(
      http.patch('/api/v1/admission-intakes/r1/stages/s1', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(written);
      }),
    );
    render('?step=s1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit step' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit step' });
    const marks = within(dialog).getByLabelText(/^Full marks/);
    await user.clear(marks);
    await user.type(marks, '50');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body).toEqual({ title: null, config: { ...written.config, total_marks: 50 } });
  });

  it('renames a step whose stored marks have 3 decimals, sending them back unchanged', async () => {
    api({ applicants: 0, feePending: 0 });
    const old = {
      ...written,
      max_score: 10.001,
      config: { ...written.config, total_marks: 10.001 },
    };
    stages(old);
    let body: unknown;
    server.use(
      http.patch('/api/v1/admission-intakes/r1/stages/s1', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(old);
      }),
    );
    render('?step=s1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit step' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit step' });
    await user.type(within(dialog).getByLabelText(/^Name/), 'Paper');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body).toEqual({ title: 'Paper', config: old.config });
  });

  it('says why a step with results cannot be removed', async () => {
    api({ applicants: 0, feePending: 0 });
    stages(written);
    server.use(
      http.delete('/api/v1/admission-intakes/r1/stages/s1', () =>
        HttpResponse.json(
          { ...apiErrorBody(409, 'x', '/x'), details: { code: 'ADMISSION_STAGE_HAS_RESULTS' } },
          { status: 409 },
        ),
      ),
    );
    render('?step=s1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Remove step' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove step' }));
    expect(await within(dialog).findByText(/already has marks or results/)).toBeTruthy();
  });

  it('offers no step after a lottery, and no add or remove once a list exists', async () => {
    api({ applicants: 0, feePending: 0 });
    stages({ ...written, kind: 'LOTTERY' });
    const first = render('?step=s1');
    expect(await screen.findByRole('button', { name: 'Remove step' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a step' })).toBeNull();
    first.unmount();

    stages(written);
    server.use(
      http.get('/api/v1/admission/intakes/r1/lists', () =>
        HttpResponse.json({
          seat_count: 40,
          seats_left: 40,
          lists: [{ id: 'l1', kind: 'MERIT', sequence: 0, act_by_date: null, activated_at: null }],
        }),
      ),
    );
    render('?step=s1');
    expect(await screen.findByRole('button', { name: 'Edit step' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove step' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add a step' })).toBeNull();
  });
});
