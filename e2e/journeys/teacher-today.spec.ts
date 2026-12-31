import {
  addRoutineSlot,
  adminApiSession,
  createStudyPlan,
  createStudyPlanScene,
  detachOfferedSubjects,
  loginAsFreshUser,
  rawRequest,
  removeRoutineSlots,
  schoolCalendar,
} from '../api';
import { expect, test } from '../fixtures/test';
import { t } from '../i18n';

/**
 * [103.7] The teacher's three phone tasks on Today: mark a lesson taught, give homework, open
 * work to check. A fresh scene, with the browser clock at 10:00 Asia/Dhaka today.
 *
 * Known gap: only a guardian or student can send a submission, and a fresh section has neither,
 * so the to-check response is filled in by a route handler with the homework just created.
 */
test.setTimeout(120_000);

let slotIds: string[] = [];
let planIds: string[] = [];
let offered: { classId: string; academicYearId: string; subjectIds: string[] } | null = null;

test.afterEach(async ({ request }) => {
  if (!offered) return;
  const admin = await adminApiSession(request);
  for (const id of planIds) await rawRequest(request, admin, 'DELETE', `/study-plans/${id}`);
  await removeRoutineSlots(request, admin, slotIds);
  await detachOfferedSubjects(request, admin, offered, offered.subjectIds);
  offered = null;
  slotIds = [];
  planIds = [];
});

test('phone: mark taught, give homework, open work to check', async ({
  browser,
  playwright,
  baseURL,
}) => {
  const ctx = await playwright.request.newContext({ baseURL: baseURL ?? '' });
  const admin = await adminApiSession(ctx);
  const cal = await schoolCalendar(ctx, admin);
  test.skip(!cal.isSchoolDay(cal.today), 'no periods on a day off');

  const suffix = crypto.randomUUID().slice(0, 6);
  const scene = await createStudyPlanScene(ctx, admin, `Today ${suffix}`);
  offered = { ...scene, subjectIds: [scene.subject.id] };
  const weekday = new Date(`${cal.today}T00:00:00Z`).getUTCDay();
  slotIds.push(
    await addRoutineSlot(ctx, admin, scene, {
      sectionId: scene.sectionAId,
      weekday,
      period: 1,
    }),
  );
  const plan = await createStudyPlan(ctx, admin, {
    section_id: scene.sectionAId,
    subject_id: scene.subject.id,
    academic_term_id: null,
    lessons: [{ title: 'Today lesson', periods: 1 }],
  });
  planIds.push(plan.id);

  const storageState = await loginAsFreshUser(
    ctx,
    baseURL ?? '',
    scene.teacher.email,
    scene.teacher.password,
  );
  // No Service Worker, so `page.route()` sees the `/api` requests.
  const context = await browser.newContext({
    storageState,
    baseURL: baseURL ?? '',
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(`${cal.today}T10:00:00+06:00`));
  const main = page.getByRole('main');
  const title = `Today homework ${suffix}`;
  let homeworkId = '';
  let assignmentId = '';
  await page.route(/\/dashboard\/widgets\/homework-to-check/, async (route) => {
    const items = homeworkId
      ? [
          {
            homework_id: homeworkId,
            assignment_id: assignmentId,
            title,
            class_name: scene.className,
            section_name: scene.sectionAName,
            subject_name_en: scene.subject.nameEn,
            subject_name_bn: null,
            due_date: cal.today,
            submitted_count: 1,
          },
        ]
      : [];
    await route.fulfill({
      json: { total_submitted: items.length, assignment_count: items.length, items },
    });
  });

  try {
    await page.goto('/routines/my');

    await test.step('mark the lesson taught', async () => {
      const taught = main.getByRole('radio', { name: t('routines.marking.status.taught') });
      await taught.click({ timeout: 60_000 });
      await expect(taught).toBeChecked();
    });

    await test.step('give homework from the period card', async () => {
      await main.getByRole('link', { name: t('routines.marking.giveHomework') }).click();
      await expect(page).toHaveURL(/homework\/new\?.*class_id=.*section_id=.*subject_id=/);
      await page.getByLabel(t('homework.form.titleLabel')).fill(title);
      const assignments = page.waitForResponse((r) =>
        /\/homework\/[^/]+\/assignments$/.test(r.url()),
      );
      await page.getByRole('button', { name: t('homework.form.submitCreate') }).click();
      await expect(page).toHaveURL(/\/academics\/homework\/(?!new)[^/?]+$/);
      homeworkId = new URL(page.url()).pathname.split('/').pop()!;
      assignmentId = ((await (await assignments).json()) as { id: string }[])[0]!.id;
    });

    await test.step('open the work to check', async () => {
      await page.goto('/routines/my');
      const submissions = page.waitForResponse((r) => r.url().includes(assignmentId));
      await main
        .getByRole('link', { name: t('routines.toCheck.viewLabel').replace('{{title}}', title) })
        .click();
      await expect(page).toHaveURL(new RegExp(`/academics/homework/${homeworkId}`));
      expect((await submissions).ok()).toBe(true);
    });
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
    await ctx.dispose();
  }
});
