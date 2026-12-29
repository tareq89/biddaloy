/**
 * [20.3.1] scale editor route — save blocked while the server's preview
 * reports coverage problems, and proceeds to the recompute preview dialog
 * once the preview is valid. Same `renderWithRouter` + real route tree
 * pattern as `classes/$classId.test.tsx`.
 */
import { REGION_BD_BN } from '@biddaloy/ui/i18n';
import { apiErrorBody, cleanupTestState, renderWithRouter, server } from '@biddaloy/ui/test';
import { formatNumber } from '@biddaloy/ui/utils';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../../routeTree.gen';

const SCALE = {
  id: 'scale-1',
  academic_year_id: 'ay-1',
  class_id: null,
  name: 'Class 6 Scale',
  revision: 1,
  bands: [
    {
      id: 'band-1',
      percent_from: 80,
      percent_to: 100,
      grade: 'A+',
      gpa: 5,
      is_fail: false,
      sequence: 1,
      comment: null,
    },
    {
      id: 'band-2',
      percent_from: 0,
      percent_to: 79,
      grade: 'F',
      gpa: 0,
      is_fail: true,
      sequence: 2,
      comment: null,
    },
  ],
};

describe('/grading-scales/$scaleId', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  const renderScale = () =>
    renderWithRouter(routeTree, {
      initialEntries: ['/grading-scales/scale-1'],
      tenantId: 'tenant-1',
      role: 'ADMIN',
      locale: 'en',
    });

  const mockLookups = () =>
    server.use(
      http.get('/api/v1/academic-years', () =>
        HttpResponse.json({
          data: [{ id: 'ay-1', name: '2026' }],
          total: 1,
          page: 1,
          limit: 100,
          totalPages: 1,
        }),
      ),
      http.get('/api/v1/classes', () =>
        HttpResponse.json({ data: [], total: 0, page: 1, limit: 100, totalPages: 1 }),
      ),
    );

  const previewWith = (problems: unknown[], valid = false) =>
    http.post('/api/v1/grading/scales/:id/bands/preview', () =>
      HttpResponse.json({
        valid,
        problems,
        bands_changed: true,
        affected_result_count: 0,
      }),
    );

  /** Make one edit so the Save button enables. */
  async function makeEdit(user: ReturnType<typeof userEvent.setup>) {
    const grade = (await screen.findAllByLabelText(/— Grade$/))[0]!;
    await user.type(grade, 'x');
  }

  it('names the academic year and class as facts in the header', async () => {
    mockLookups();
    server.use(http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)));
    renderScale();

    // First test of the file: the route chunk is imported cold, which can pass the 5 s default under CI load.
    await screen.findByText('2026', {}, { timeout: 15000 });
    expect(screen.getByText('All classes')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Class 6 Scale' })).toBeTruthy();
  });

  it('keeps Save disabled until something changed', async () => {
    const user = userEvent.setup();
    mockLookups();
    server.use(http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)));
    renderScale();

    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save.hasAttribute('disabled')).toBe(true);
    await makeEdit(user);
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(false);
  });

  it('save stays blocked and renders a translated sentence, not the server message', async () => {
    const user = userEvent.setup();
    mockLookups();
    server.use(
      http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)),
      previewWith([
        { type: 'gap', message: 'Gap between 80% and 100%' },
        { type: 'inverted', message: 'Band 2 inverted', index: 2 },
      ]),
    );
    renderScale();

    await makeEdit(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Some marks have no grade — see the red part of the bar.'),
    ).toBeTruthy();
    expect(
      screen.getByText(`Row ${formatNumber(3, REGION_BD_BN)}: “from” is larger than “to”.`),
    ).toBeTruthy();
    expect(screen.queryByText(/Gap between/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a scale used by published results shows the translated refusal and no dialog', async () => {
    const user = userEvent.setup();
    mockLookups();
    server.use(
      http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)),
      previewWith([
        {
          type: 'SCALE_IN_PUBLISHED_RESULTS',
          message: 'Published results use this grading scale: Final. Reopen them first.',
        },
      ]),
    );
    renderScale();

    await makeEdit(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText(
        'Published results already use this scale. Reopen them before you change the grades.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Published results use this grading scale/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a failed preview shows our own line, and editing clears stale problems', async () => {
    const user = userEvent.setup();
    mockLookups();
    server.use(
      http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)),
      http.post('/api/v1/grading/scales/:id/bands/preview', () =>
        HttpResponse.json({ message: 'raw server text' }, { status: 500 }),
      ),
    );
    renderScale();

    await makeEdit(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText("Couldn't check the grades. Please try again.")).toBeTruthy();
    expect(screen.queryByText(/raw server text/)).toBeNull();

    await makeEdit(user);
    expect(screen.queryByText("Couldn't check the grades. Please try again.")).toBeNull();
  });

  it('save proceeds to the recompute preview dialog once the preview is valid', async () => {
    const user = userEvent.setup();
    mockLookups();
    server.use(
      http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)),
      http.post('/api/v1/grading/scales/:id/bands/preview', () =>
        HttpResponse.json({
          valid: true,
          problems: [],
          bands_changed: true,
          affected_result_count: 3,
        }),
      ),
    );
    renderScale();

    await makeEdit(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
    expect(
      screen.getByText(
        `${formatNumber(3, REGION_BD_BN)} students' results will be recalculated against the new grades.`,
      ),
    ).toBeTruthy();
  });

  it('after a confirmed save, takes the bands the server stored, so nothing looks unsaved', async () => {
    const user = userEvent.setup();
    mockLookups();
    let saved = false;
    // The server keeps the edit but returns the bands in its own order.
    const stored = {
      ...SCALE,
      revision: 2,
      bands: [
        { ...SCALE.bands[1]!, sequence: 1 },
        { ...SCALE.bands[0]!, grade: 'A+x', sequence: 2 },
      ],
    };
    server.use(
      http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(saved ? stored : SCALE)),
      http.post('/api/v1/grading/scales/:id/bands/preview', () =>
        HttpResponse.json({
          valid: true,
          problems: [],
          bands_changed: true,
          affected_result_count: 0,
        }),
      ),
      http.post('/api/v1/grading/scales/:id/bands/confirm', () => {
        saved = true;
        return HttpResponse.json({});
      }),
    );
    renderScale();

    await makeEdit(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true),
    );
  });

  it('an empty scale offers the NCTB grades, which fill seven rows', async () => {
    const user = userEvent.setup();
    mockLookups();
    server.use(
      http.get('/api/v1/grading/scales/:id', () => HttpResponse.json({ ...SCALE, bands: [] })),
    );
    renderScale();

    await screen.findByText('No grades yet');
    await user.click(screen.getByRole('button', { name: 'Use NCTB grades' }));
    expect(await screen.findAllByLabelText(/— Grade$/)).toHaveLength(7);
  });

  it('asks before leaving with unsaved rows', async () => {
    const user = userEvent.setup();
    mockLookups();
    server.use(http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)));
    renderScale();

    await makeEdit(user);
    await user.click(screen.getAllByRole('link', { name: 'Grading scales' })[0]!);

    await screen.findByRole('heading', { name: 'Leave without saving?' });
    await user.click(screen.getByRole('button', { name: 'Stay' }));
    expect(screen.queryByRole('heading', { name: 'Leave without saving?' })).toBeNull();
  });

  it('a scale deleted under unsaved rows: the 404 page Go back leaves without a stuck prompt [2703]', async () => {
    const user = userEvent.setup();
    mockLookups();
    let gone = false;
    server.use(
      http.get('/api/v1/grading/scales/:id', () =>
        gone
          ? HttpResponse.json(apiErrorBody(404, 'Not found', '/api/v1/grading/scales/scale-1'), {
              status: 404,
            })
          : HttpResponse.json(SCALE),
      ),
    );
    const { queryClient, router } = renderScale();

    await makeEdit(user);
    gone = true;
    await queryClient.invalidateQueries();
    await user.click(await screen.findByRole('button', { name: 'Go back' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/grading-scales'));
  });

  describe('preset warning banner [35.5.2]', () => {
    function mount(role: string, state: 'APPLIED' | 'AVAILABLE') {
      let statusCalls = 0;
      server.use(
        http.get('/api/v1/grading/scales/:id', () => HttpResponse.json(SCALE)),
        http.get('/api/v1/presets/status', () => {
          statusCalls += 1;
          return HttpResponse.json({ state });
        }),
      );
      renderWithRouter(routeTree, {
        initialEntries: ['/grading-scales/scale-1'],
        tenantId: 'tenant-1',
        role,
        locale: 'en',
      });
      return () => statusCalls;
    }

    it('shows with APPLIED for a viewer holding CURRICULUM_PRESET_APPLY', async () => {
      mount('ADMIN', 'APPLIED');
      expect(await screen.findByText(/This comes from your ready-made curriculum/)).toBeTruthy();
    });

    it('is absent with AVAILABLE', async () => {
      const calls = mount('ADMIN', 'AVAILABLE');
      // [77.3.1] the module gate shows a skeleton until the school profile loads, so wait for the page too.
      await waitFor(() => expect(screen.getAllByText('Class 6 Scale')).toHaveLength(2));
      await waitFor(() => expect(calls()).toBe(1));
      expect(screen.queryByText(/This comes from your ready-made curriculum/)).toBeNull();
    });
  });

  it('renames the scale', async () => {
    let body: unknown;
    mockLookups();
    server.use(
      http.get('/api/v1/grading/scales/scale-1', () => HttpResponse.json(SCALE)),
      http.patch('/api/v1/grading/scales/scale-1', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(SCALE);
      }),
    );
    renderScale();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename grading scale' });
    const name = within(dialog).getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, ' Class 6 new ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body).toEqual({ name: 'Class 6 new' });
  });
});
