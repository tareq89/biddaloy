import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DataSource } from 'typeorm';
import { getDataSourceToken } from '@nestjs/typeorm';
import { createTestModule } from '@test/helpers/module.helper';
import { ALL_ENTITIES } from '@test/all-entities';
import { School } from '../schools/entities/school.entity';
import { AcademicYear } from '../academics/entities/academic-year.entity';
import { Class } from '../academics/entities/class.entity';
import { ClassSection } from '../academics/entities/class-section.entity';
import { Subject } from '../academics/entities/subject.entity';
import { Teacher } from '../academics/entities/teacher.entity';
import { User } from '../users/entities/user.entity';
import { UserTenant } from '../auth/entities/user-tenant.entity';
import { Shift } from './entities/shift.entity';
import { PeriodSlot } from './entities/period-slot.entity';
import { Routine } from './entities/routine.entity';
import { RoutineSlotsService } from './routine-slots.service';
import { GreedyFillService } from './greedy-fill.service';
import { ClassSubject } from '../academics/entities/class-subject.entity';
import { TeacherClassSection } from '../academics/entities/teacher-class-section.entity';
import { SchoolSettingsReader } from '../schools/settings/school-settings-reader.service';
import { AuditService } from '../audit/audit.service';
import { SchoolsService } from '../schools/schools.service';
import { PeriodSlotKind, RoutineState, SlotRecurrence, UserRole } from '@biddaloy/shared';

/** Auto-fill against real rows: class subjects, duties and the cross-branch query. */
describe('GreedyFillService (database)', () => {
  let dataSource: DataSource;
  let service: RoutineSlotsService;
  let fill: GreedyFillService;
  let TENANT_A = '';
  let TENANT_B = '';

  beforeAll(async () => {
    const module = await createTestModule(
      ALL_ENTITIES,
      [
        RoutineSlotsService,
        GreedyFillService,
        AuditService,
        {
          provide: SchoolsService,
          useValue: {
            getResolvedSettings: async () => ({}),
            todayFor: async () => '2026-03-16',
          },
        },
        { provide: SchoolSettingsReader, useValue: { routineSettings: async () => ({}) } },
      ],
      [],
      { synchronize: true, dropSchema: true },
    );
    dataSource = module.get<DataSource>(getDataSourceToken());
    service = module.get(RoutineSlotsService);
    fill = module.get(GreedyFillService);
  }, 60000);

  afterAll(async () => {
    await dataSource.destroy();
  });

  let n = 0;
  async function makeUser(label: string) {
    n += 1;
    return dataSource
      .getRepository(User)
      .save({ full_name: label, email: `${label}-${n}@test.local` });
  }

  /** One branch: a year (2026 unless given), one section, a period
   * (08:00-08:40 unless given), a draft routine. */
  async function seedBranch(
    tenantId: string,
    teacherUserId: string,
    opts: { start?: string; end?: string; isCurrent?: boolean; year?: number } = {},
  ) {
    n += 1;
    const y = opts.year ?? 2026;
    const year = await dataSource.getRepository(AcademicYear).save({
      tenant_id: tenantId,
      name: `Y-${n}`,
      start_date: `${y}-01-01`,
      end_date: `${y}-12-31`,
      is_current: opts.isCurrent ?? true,
    });
    const shift = await dataSource.getRepository(Shift).save({
      tenant_id: tenantId,
      name: `Shift-${n}`,
      day_starts_at: '07:00:00',
      day_ends_at: '15:00:00',
      sequence: n,
    });
    const periodSlot = await dataSource.getRepository(PeriodSlot).save({
      tenant_id: tenantId,
      shift_id: shift.id,
      sequence: 0,
      kind: PeriodSlotKind.CLASS,
      name: 'Period 3',
      starts_at: opts.start ?? '08:00:00',
      ends_at: opts.end ?? '08:40:00',
    });
    const klass = await dataSource.getRepository(Class).save({
      tenant_id: tenantId,
      academic_year_id: year.id,
      name: `Class-${n}`,
      shift_id: shift.id,
    });
    const section = await dataSource
      .getRepository(ClassSection)
      .save({ tenant_id: tenantId, class_id: klass.id, section_name: 'A' });
    const subject = await dataSource
      .getRepository(Subject)
      .save({ tenant_id: tenantId, name_en: `Sub-${n}`, code: `S-${n}` });
    const teacher = await dataSource
      .getRepository(Teacher)
      .save({ tenant_id: tenantId, user_id: teacherUserId, employee_id: `E-${n}` });
    const routine = await dataSource.getRepository(Routine).save({
      tenant_id: tenantId,
      academic_year_id: year.id,
      name: `R-${n}`,
      state: RoutineState.DRAFT,
      published_at: null,
    });
    return { year, routine, periodSlot, section, subject, teacher };
  }

  const dto = (b: Awaited<ReturnType<typeof seedBranch>>, over: Record<string, unknown> = {}) =>
    ({
      section_id: b.section.id,
      period_slot_id: b.periodSlot.id,
      weekday: 0,
      subject_id: b.subject.id,
      room_id: null,
      recurrence: SlotRecurrence.WEEKLY,
      recurrence_offset: 0,
      valid_from: `${b.year.start_date}`.slice(0, 10),
      valid_to: null,
      teacher_ids: [b.teacher.id],
      ...over,
    }) as any;

  async function member(userId: string, tenantId: string, role = UserRole.ADMIN) {
    return dataSource
      .getRepository(UserTenant)
      .save({ user_id: userId, tenant_id: tenantId, role });
  }

  /** T teaches Sunday 08:00-08:40 in branch A (its slot's `valid_to` NULL
   * unless given). Returns both branches. */
  async function scenario(
    bTimes: { start?: string; end?: string; year?: number } = {},
    aCurrent = true,
    aOpts: { year?: number; validTo?: string } = {},
  ) {
    const schools = dataSource.getRepository(School);
    const [sa, sb] = await Promise.all([
      schools.save({ name: 'North Branch', slug: `north-${++n}` }),
      schools.save({ name: 'South Branch', slug: `south-${++n}` }),
    ]);
    TENANT_A = sa.id;
    TENANT_B = sb.id;
    const teacherUser = await makeUser('teacher');
    const actor = await makeUser('actor');
    const a = await seedBranch(TENANT_A, teacherUser.id, { isCurrent: aCurrent, year: aOpts.year });
    const b = await seedBranch(TENANT_B, teacherUser.id, bTimes);
    // Branch A's own save has no foreign branch to compare with.
    await service.create(
      a.routine.id,
      dto(a, { valid_to: aOpts.validTo ?? null }),
      TENANT_A,
      actor.id,
    );
    return { actor, a, b };
  }

  it('fills a blank section: one of a subject a day, evenly, never Friday, never a busy teacher', async () => {
    const { actor, b } = await scenario({ start: '08:00:00', end: '08:40:00' });
    await member(actor.id, TENANT_A);
    await member(actor.id, TENANT_B);

    // Branch B: three offered subjects. `b.teacher` is busy in branch A on Sunday at this time.
    const subjects = [b.subject];
    const teachers = [b.teacher];
    for (const label of ['two', 'three']) {
      // Fixed ids, so the busy teacher's subject sorts second and is next in line on Sunday.
      subjects.push(
        await dataSource.getRepository(Subject).save({
          id: label === 'two' ? '00000000-0000-4000-8000-000000000001' : undefined,
          tenant_id: TENANT_B,
          name_en: label,
          code: `${label}-${++n}`,
        }),
      );
      const user = await makeUser(label);
      teachers.push(
        await dataSource
          .getRepository(Teacher)
          .save({ tenant_id: TENANT_B, user_id: user.id, employee_id: `E-${++n}` }),
      );
    }
    for (const [i, subject] of subjects.entries()) {
      await dataSource.getRepository(ClassSubject).save({
        tenant_id: TENANT_B,
        class_id: b.section.class_id,
        subject_id: subject.id,
        academic_year_id: b.year.id,
      });
      await dataSource.getRepository(TeacherClassSection).save({
        tenant_id: TENANT_B,
        section_id: b.section.id,
        subject_id: subject.id,
        teacher_id: teachers[i].id,
      });
    }

    const proposals = await fill.fill(
      b.routine.id,
      { section_id: b.section.id },
      TENANT_B,
      actor.id,
    );

    // One period a day in this shift, six working days.
    expect(proposals.map((p) => p.weekday)).toEqual([6, 0, 1, 2, 3, 4]);
    for (const subject of subjects) {
      expect(proposals.filter((p) => p.subject_id === subject.id)).toHaveLength(2);
    }
    expect(proposals.find((p) => p.weekday === 0)?.subject_id).not.toBe(b.subject.id);
  });
});
