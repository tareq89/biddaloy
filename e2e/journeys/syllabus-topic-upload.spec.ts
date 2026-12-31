import { adminApiSession, createStudyPlanScene, detachOfferedSubjects } from '../api';
import { expect, loggedIn, test } from '../fixtures/test';
import { t } from '../i18n';

/** [103.8/#4482] Upload three topics from the Topics tab and see them in file order. */
test.use(loggedIn('admin'));
test.setTimeout(120_000);

/** Subject offered to the seeded class by the test (see `detachOfferedSubjects`). */
let offered: { classId: string; academicYearId: string; subjectIds: string[] } | null = null;

test.afterEach(async ({ request }) => {
  if (!offered) return;
  const admin = await adminApiSession(request);
  await detachOfferedSubjects(request, admin, offered, offered.subjectIds);
  offered = null;
});

test('uploads three topics and lists them in order', async ({ page, request }) => {
  const admin = await adminApiSession(request);
  const scene = await createStudyPlanScene(
    request,
    admin,
    `Upload ${crypto.randomUUID().slice(0, 6)}`,
  );
  offered = { ...scene, subjectIds: [scene.subject.id] };
  const names = ['Upload first', 'Upload second', 'Upload third'];
  const csv = [
    'class,subject,name,description',
    ...names.map((name) => `${scene.className},${scene.subject.nameEn},${name},`),
  ].join('\n');

  await page.goto(`/academics/syllabus?class_id=${scene.classId}&subject_id=${scene.subject.id}`);
  await page.getByRole('button', { name: t('syllabus.import.open') }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .locator('input[type="file"]')
    .setInputFiles({ name: 'topics.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await dialog.getByRole('button', { name: t('bulkImport.confirm') }).click();
  // The header's Close exists from the start: wait for the import to finish first.
  await expect(dialog.getByRole('status')).toBeVisible();
  await dialog
    .getByRole('button', { name: t('common.actions.close') })
    .last()
    .click();

  const rows = page.getByRole('main').getByRole('row');
  for (const [i, name] of names.entries()) {
    await expect(rows.nth(i + 1)).toContainText(name);
  }
});
