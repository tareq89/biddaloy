import { adminApiSession } from '../api';
import { expect, loggedIn, test } from '../fixtures/test';
import { t } from '../i18n';

// [103.2] An admin edits a homework from its detail page, then deletes it.
test.describe('homework edit and delete', () => {
  test.use(loggedIn('admin'));

  test('edit then delete', async ({ page, request }) => {
    const admin = await adminApiSession(request);
    const headers = { Authorization: `Bearer ${admin.token}`, 'X-Tenant-ID': admin.tenantId };
    // Own homework, so the seeded ones stay as other journeys expect them.
    const list = (await (await request.get('/api/v1/homework', { headers })).json()) as {
      class_id: string;
      subject_id: string;
    }[];
    const { class_id, subject_id } = list[0]!;
    const created = await request.post('/api/v1/homework', {
      headers,
      data: { class_id, subject_id, title: `E2E edit ${Date.now()}`, grading_mode: 'TICK' },
    });
    const homework = (await created.json()) as { id: string };

    await page.goto(`/academics/homework/${homework.id}`);
    await page.getByRole('button', { name: t('homework.detail.edit.action'), exact: true }).click();
    const newTitle = `E2E edited ${Date.now()}`;
    await page.locator('#homework-edit-title').fill(newTitle);
    await page.getByRole('button', { name: t('common.actions.save'), exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: newTitle })).toBeVisible();

    await page
      .getByRole('button', { name: t('homework.detail.delete.action'), exact: true })
      .click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t('homework.detail.delete.action'), exact: true })
      .click();
    await expect(page).toHaveURL(/\/academics\/homework$/);
    await expect(page.getByText(newTitle)).toHaveCount(0);
  });
});
