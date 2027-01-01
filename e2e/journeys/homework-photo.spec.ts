import { adminApiSession } from '../api';
import { expect, loggedIn, test } from '../fixtures/test';
import { t } from '../i18n';
import { SEED_DASHBOARD_GROUP_C } from '../seed-contract';

// [103.1] A guardian sends a file for the seeded family homework; an admin then opens it from
// Check work.
test.describe.configure({ mode: 'serial' });

test.describe('portal homework photo', () => {
  test.use(loggedIn('parent'));

  test('guardian sends a photo and sees it listed', async ({ page }) => {
    await page.goto('/portal/homework');
    // Other specs add children to this parent and one may sort first: pick a seeded child.
    await page.getByRole('link', { name: /Imran Kabir/ }).click();
    // Scoped to the item: the other seeded one (due today) sorts first and its title extends this one.
    await page
      .getByRole('listitem')
      .filter({ has: page.getByText(SEED_DASHBOARD_GROUP_C.familyHomework, { exact: true }) })
      .getByRole('button', {
        name: new RegExp(`${t('portal.homework.sendPhoto')}|${t('portal.homework.changePhoto')}`),
      })
      .click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'page.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF'),
    });
    await page.getByRole('button', { name: t('portal.homework.send'), exact: true }).click();
    // Success goes to the notification list, not a toast: assert what the page itself shows.
    await expect(page.getByRole('dialog')).toBeHidden();
    const list = t('portal.homework.pdfNumber').replace('{{n}}', '১');
    await expect(page.getByText(t('portal.homework.sent').replace('{{list}}', list))).toBeVisible();
  });
});

test.describe('teacher opens the sent file', () => {
  test.use(loggedIn('admin'));

  test('Check work lists the file and opens it', async ({ page, request }) => {
    const admin = await adminApiSession(request);
    const get = async <T>(path: string) =>
      (await (
        await request.get(`/api/v1${path}`, {
          headers: { Authorization: `Bearer ${admin.token}`, 'X-Tenant-ID': admin.tenantId },
        })
      ).json()) as T;
    // One homework per seeded class shares the title, each assigned per section: find the exact
    // assignment that holds the sent file. "First row" depends on section order.
    const list = await get<{ id: string; title: string }[]>('/homework');
    let sent: { homework: string; assignment: string } | undefined;
    for (const h of list.filter((h) => h.title === SEED_DASHBOARD_GROUP_C.familyHomework)) {
      for (const row of await get<{ id: string }[]>(`/homework/${h.id}/assignments`)) {
        const roster = await get<{ attachment_count: number }[]>(
          `/homework-assignments/${row.id}/submissions`,
        );
        if (roster.some((r) => r.attachment_count > 0)) {
          sent = { homework: h.id, assignment: row.id };
        }
      }
    }
    expect(sent).toBeTruthy();

    await page.goto(`/academics/homework/${sent!.homework}`);
    await page.locator(`[data-focus-anchor="${sent!.assignment}"]`).first().click();
    await page
      .getByRole('button', { name: /PDF|পিডিএফ/ })
      .first()
      .click();
    await expect(page.getByRole('link', { name: t('homework.grid.openPdf') })).toBeVisible();
  });
});
