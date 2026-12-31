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
    const res = await request.get('/api/v1/homework', {
      headers: { Authorization: `Bearer ${admin.token}`, 'X-Tenant-ID': admin.tenantId },
    });
    const list = (await res.json()) as { id: string; title: string }[];
    // One homework per seeded class shares the title: open the one the guardian sent to.
    let sentId: string | undefined;
    for (const h of list.filter((h) => h.title === SEED_DASHBOARD_GROUP_C.familyHomework)) {
      const detail = await request.get(`/api/v1/homework/${h.id}`, {
        headers: { Authorization: `Bearer ${admin.token}`, 'X-Tenant-ID': admin.tenantId },
      });
      if (((await detail.json()) as { submitted_count: number }).submitted_count > 0) sentId = h.id;
    }
    expect(sentId).toBeTruthy();
    await page.goto(`/academics/homework/${sentId}`);
    await page
      .getByRole('button', { name: new RegExp(t('homework.detail.submissions.openShort')) })
      .first()
      .click();
    await page
      .getByRole('button', { name: /PDF|পিডিএফ/ })
      .first()
      .click();
    await expect(page.getByRole('link', { name: t('homework.grid.openPdf') })).toBeVisible();
  });
});
