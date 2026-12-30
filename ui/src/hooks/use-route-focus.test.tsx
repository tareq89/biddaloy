import { createRootRoute, createRoute, Link, Outlet } from '@tanstack/react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';

import { RouteAnnouncer } from '../components/route-announcer';
import { ROUTE_PENDING_ATTR } from '../components/route-pending';
import { renderWithRouter } from '../test/render-with-router';

import { ROUTE_FOCUS_MAX_PENDING_RETRIES, useRouteFocus } from './use-route-focus';

/**
 * Local route tree, same reasoning as `../routes/router-integration.test.tsx`'s
 * own — a hook whose whole job is reacting to real router navigation
 * needs a real route tree to navigate, not a synthetic prop change.
 */
const MAIN_ID = 'test-main-content';

function RootLayout() {
  const announcement = useRouteFocus({ mainId: MAIN_ID, appName: 'TestApp' });
  return (
    <div>
      <RouteAnnouncer message={announcement} />
      <main id={MAIN_ID} tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}

function ListPage() {
  return (
    <div>
      <h1>List</h1>
      <Link to="/detail" data-focus-anchor="row-1">
        Row one
      </Link>
    </div>
  );
}

function DetailPage() {
  return <h1>Detail</h1>;
}

function BlankPage() {
  return <p>No heading on this route</p>;
}

// A detail route that mounts a headingless skeleton first, then swaps in
// its real <h1> a beat later — reproducing the loading-skeleton paint a
// real detail page renders between old-heading unmount and new-heading
// mount.
function SlowDetailPage() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLoaded(true), 20);
    return () => clearTimeout(id);
  }, []);
  return loaded ? <h1>Slow Detail</h1> : <p>Loading…</p>;
}

// Its <h1> arrives only after the hook has given up and focused the landmark.
function VerySlowPage() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLoaded(true), ROUTE_FOCUS_MAX_PENDING_RETRIES * 100 + 600);
    return () => clearTimeout(id);
  }, []);
  return loaded ? <h1>Very Slow</h1> : <p>Loading…</p>;
}

function OtherListPage() {
  return <h1>List</h1>;
}

// [8.14.5]: a route whose `pendingComponent` never resolves — reproduces
// `RoutePending`'s `[data-route-pending]` marker staying mounted well past
// the old single 100ms deferral window, so the retry-and-cap behaviour in
// `use-route-focus.ts` actually gets exercised rather than the earlier
// "force after one 100ms timer" behaviour it replaced.
function StuckPendingPage() {
  return (
    <div {...{ [ROUTE_PENDING_ATTR]: true }}>
      <p>Stuck loading…</p>
    </div>
  );
}

// A page that puts focus on one of its own fields as it mounts — the same
// state as a user who reached a field before the route's focus move landed.
function FormPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  // Layout effect: focuses in the same commit that mounts the page, before
  // the hook's MutationObserver callback runs.
  useLayoutEffect(() => inputRef.current?.focus(), []);
  return (
    <div>
      <h1>Form</h1>
      <input ref={inputRef} aria-label="Note" />
    </div>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });
const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/list',
  component: ListPage,
});
const otherListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/other-list',
  component: OtherListPage,
});
const detailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/detail',
  component: DetailPage,
});
const blankRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/blank',
  component: BlankPage,
});
const slowDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/slow-detail',
  component: SlowDetailPage,
});
const stuckPendingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/stuck-pending',
  component: StuckPendingPage,
});
const verySlowRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/very-slow',
  component: VerySlowPage,
});
const formRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/form',
  component: FormPage,
});
const routeTree = rootRoute.addChildren([
  formRoute,
  listRoute,
  otherListRoute,
  detailRoute,
  blankRoute,
  slowDetailRoute,
  stuckPendingRoute,
  verySlowRoute,
]);

describe('useRouteFocus', () => {
  it("sets document.title from the route's <h1> on initial mount, without stealing focus", async () => {
    renderWithRouter(routeTree, { initialEntries: ['/list'], tenantId: 'tenant-1' });

    await waitFor(() => expect(document.title).toBe('List · TestApp'));
    expect(document.activeElement).toBe(document.body);
  });

  it("moves focus to the new route's <h1>, updates the title, and announces it, on navigation", async () => {
    const user = userEvent.setup();
    const { container } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });

    await waitFor(() => screen.getByRole('heading', { name: 'List' }));
    await user.click(screen.getByRole('link', { name: 'Row one' }));

    await waitFor(() => expect(document.title).toBe('Detail · TestApp'));
    const heading = await screen.findByRole('heading', { name: 'Detail' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(container.querySelector('[data-slot="route-announcer"]')?.textContent).toBe('Detail');
  });

  it('leaves focus on a field inside the new page instead of pulling it to the <h1>', async () => {
    const { router } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));

    act(() => {
      void router.navigate({ to: '/form' });
    });

    const field = await screen.findByLabelText('Note');
    await waitFor(() => expect(document.title).toBe('Form · TestApp'));
    // Give any deferred focus move time to land before asserting it didn't.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).toBe(field);
  });

  it('falls back to focusing the main landmark when the new route has no <h1>', async () => {
    const { router } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));

    act(() => {
      void router.navigate({ to: '/blank' });
    });

    await waitFor(() => screen.getByText('No heading on this route'));
    await waitFor(() => expect((document.activeElement as HTMLElement | null)?.id).toBe(MAIN_ID));
  });

  it('stays pending through a headingless loading skeleton and focuses the real heading once it mounts', async () => {
    const { router } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));

    act(() => {
      void router.navigate({ to: '/slow-detail' });
    });

    // The skeleton paints with no <h1> at all — focus must not jump to
    // the main landmark here, unlike the permanently-headingless /blank
    // case above.
    await waitFor(() => screen.getByText('Loading…'));
    expect((document.activeElement as HTMLElement | null)?.id).not.toBe(MAIN_ID);

    const heading = await screen.findByRole('heading', { name: 'Slow Detail' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('restores focus to the clicked data-focus-anchor element on BACK navigation, not the heading', async () => {
    const user = userEvent.setup();
    const { router } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));

    await user.click(screen.getByRole('link', { name: 'Row one' }));
    await waitFor(() => screen.getByRole('heading', { name: 'Detail' }));

    act(() => {
      router.history.back();
    });

    const row = await screen.findByRole('link', { name: 'Row one' });
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it("re-announces the route change even when the new route's <h1> repeats the previous route's text", async () => {
    const { container, router } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));
    const announcer = () => container.querySelector('[data-slot="route-announcer"]');

    // First hop to a same-heading route just to get the announcement into
    // its 'List' state via a real (non-cold-load) route change, matching
    // what the second hop below needs to reproduce: a route change whose
    // new heading equals the *already-announced* text, not just the
    // initial (never-announced) state.
    act(() => {
      void router.navigate({ to: '/other-list' });
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));
    // `RouteAnnouncer` is always-mounted (see its own header comment) —
    // scoping `findByText` to it, rather than querying the whole
    // document, is load-bearing here: the route's own `<h1>` says
    // 'List' too, so an unscoped `screen.findByText('List')` would be
    // ambiguous.
    await within(announcer() as HTMLElement).findByText('List');

    // `/list`'s <h1> is the same text as `/other-list`'s — a naive
    // `setAnnouncement(headingText)` would be a no-op React update here,
    // leaving the live region's `textContent` unchanged and silently
    // dropping the announcement. A screen reader only announces a
    // *mutation*, so the fix must actually change `textContent` (e.g.
    // clear it) somewhere in the transition — record every mutation to
    // prove that happens, not just that the text ends up back at 'List'.
    const textMutations: (string | null)[] = [];
    const observer = new MutationObserver(() => {
      textMutations.push(announcer()?.textContent ?? null);
    });
    observer.observe(container, { childList: true, subtree: true, characterData: true });

    act(() => {
      void router.navigate({ to: '/list' });
    });

    await waitFor(() => screen.getByRole('link', { name: 'Row one' }));
    // Same ambiguity reason as above — scope to the announcer, not the document.
    await within(announcer() as HTMLElement).findByText('List');
    observer.disconnect();

    expect(textMutations).toContain('');
  });

  it('keeps deferring focus while a RoutePending marker is still mounted, past the old single 100ms deferral window', async () => {
    const { router } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));

    act(() => {
      void router.navigate({ to: '/stuck-pending' });
    });
    await waitFor(() => screen.getByText('Stuck loading…'));

    // Before [8.14.5], a single 100ms fallback timer force-processed
    // regardless of a still-mounted pending marker, landing focus on the
    // `#main-content` landmark here. The marker check keeps it deferring.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((document.activeElement as HTMLElement | null)?.id).not.toBe(MAIN_ID);
  });

  it(
    'force-processes once ROUTE_FOCUS_MAX_PENDING_RETRIES is exhausted, landing on the main ' +
      'landmark rather than deferring forever',
    async () => {
      const { router } = renderWithRouter(routeTree, {
        initialEntries: ['/list'],
        tenantId: 'tenant-1',
      });
      await waitFor(() => screen.getByRole('heading', { name: 'List' }));

      act(() => {
        void router.navigate({ to: '/stuck-pending' });
      });
      await waitFor(() => screen.getByText('Stuck loading…'));

      // ROUTE_FOCUS_MAX_PENDING_RETRIES retries of the 100ms timer, plus
      // headroom for the MutationObserver callbacks in between.
      await waitFor(
        () => {
          expect((document.activeElement as HTMLElement | null)?.id).toBe(MAIN_ID);
        },
        { timeout: ROUTE_FOCUS_MAX_PENDING_RETRIES * 100 + 2000 },
      );
    },
  );

  it('moves focus from the landmark to an <h1> that mounts after the retries ran out', async () => {
    const { router, container } = renderWithRouter(routeTree, {
      initialEntries: ['/list'],
      tenantId: 'tenant-1',
    });
    await waitFor(() => screen.getByRole('heading', { name: 'List' }));

    act(() => {
      void router.navigate({ to: '/very-slow' });
    });
    const landmark = document.getElementById(MAIN_ID);
    await waitFor(() => expect(document.activeElement).toBe(landmark), {
      timeout: ROUTE_FOCUS_MAX_PENDING_RETRIES * 100 + 500,
    });
    const heading = await screen.findByRole(
      'heading',
      { name: 'Very Slow' },
      { timeout: ROUTE_FOCUS_MAX_PENDING_RETRIES * 100 + 2000 },
    );

    await waitFor(() => expect(document.activeElement).toBe(heading));
    const announcer = container.querySelector('[data-slot="route-announcer"]');
    await within(announcer as HTMLElement).findByText('Very Slow');
  });
});
