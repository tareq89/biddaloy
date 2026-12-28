import { filterForStudent, loadStudentPicks } from './student-view';
import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, Repository } from 'typeorm';
import { Routine } from './entities/routine.entity';
import { RoutineSlot } from './entities/routine-slot.entity';
import { RoutineSlotTeacher } from './entities/routine-slot-teacher.entity';
import { RoutineSubstitution } from './entities/routine-substitution.entity';
import { PeriodSlot } from './entities/period-slot.entity';
import { AcademicYear } from '../academics/entities/academic-year.entity';
import { Enrollment } from '../students/entities/enrollment.entity';
import { Teacher } from '../academics/entities/teacher.entity';
import { Subject } from '../academics/entities/subject.entity';
import { ClassSection } from '../academics/entities/class-section.entity';
import { SchoolCalendarService, assertWorkingDaysRange } from '../calendar/school-calendar.service';
import { occursOn } from './recurrence';
import { SchoolsService } from '../schools/schools.service';
import { periodTimesOn, resolveAttendancePolicy } from '../attendance/attendance-policy.util';
import { ResolveRoutineQueryDto, ResolvedSlot } from './dto/resolve.dto';
import { EnrollmentStatus, PeriodSlotKind, RoutineState } from '@biddaloy/shared';
import { routineSlotScope } from './routine-visibility';

/** Who is asking, for the DRAFT/REVIEW visibility rule below (D11 step 2). */
export interface ResolveRoutineCaller {
  role: string;
  userId: string;
}

/**
 * [21.5.1] D14: the **only** resolver of "what is on, for whom, between
 * these dates" — recurrence, effective dating, weekly-off/holiday
 * exclusion and substitutions are all interpreted here and nowhere else.
 * Every consumer (grid, agenda, portal, Epic 41.0 attendance, Epic 37.0
 * online classes) calls this rather than re-querying `routine_slots`.
 */
@Injectable()
export class ResolveRoutineService {
  constructor(
    @InjectRepository(Routine) private readonly routineRepo: Repository<Routine>,
    @InjectRepository(RoutineSlot) private readonly slotRepo: Repository<RoutineSlot>,
    @InjectRepository(RoutineSlotTeacher)
    private readonly slotTeacherRepo: Repository<RoutineSlotTeacher>,
    @InjectRepository(RoutineSubstitution)
    private readonly substitutionRepo: Repository<RoutineSubstitution>,
    @InjectRepository(PeriodSlot) private readonly periodSlotRepo: Repository<PeriodSlot>,
    @InjectRepository(AcademicYear) private readonly yearRepo: Repository<AcademicYear>,
    @InjectRepository(Enrollment) private readonly enrollmentRepo: Repository<Enrollment>,
    @InjectRepository(Teacher) private readonly teacherRepo: Repository<Teacher>,
    @InjectRepository(Subject) private readonly subjectRepo: Repository<Subject>,
    private readonly calendarService: SchoolCalendarService,
    private readonly schoolsService: SchoolsService,
    @InjectRepository(ClassSection) private readonly sectionRepo: Repository<ClassSection>,
  ) {}

  async resolveRoutine(
    query: ResolveRoutineQueryDto,
    tenantId: string,
    caller: ResolveRoutineCaller,
  ): Promise<ResolvedSlot[]> {
    const identifiers = [query.section_id, query.teacher_id, query.student_id].filter(Boolean);
    if (identifiers.length !== 1) {
      throw new BadRequestException(
        'Exactly one of section_id, teacher_id or student_id is required',
      );
    }

    // Before any early return, so a bad range is a 422 whether or not slots exist.
    assertWorkingDaysRange(query.from, query.to);

    let sectionId = query.section_id ?? (await this.resolveStudentSection(query, tenantId));
    if (query.student_id && !sectionId) {
      return [];
    }

    // D14: the published routine for the academic year covering `from`
    // (tenant is always taken from request context, never a parameter — D16).
    // A fluent `where` can't express "date column between two variables it
    // straddles", so this is a raw range query rather than `Between`.
    const academicYear = await this.yearRepo
      .createQueryBuilder('y')
      .where('y.tenant_id = :tenantId', { tenantId })
      .andWhere('y.deleted_at IS NULL')
      .andWhere('y.start_date <= :from AND y.end_date >= :from', { from: query.from })
      // Overlapping years are normal after a rollover: an open year beats a closed one, then the
      // current year, then the year that started last, then the newest row (D21, #1169, #2774).
      .orderBy('y.closed_at', 'ASC', 'NULLS FIRST')
      .addOrderBy('y.is_current', 'DESC')
      .addOrderBy('y.start_date', 'DESC')
      .addOrderBy('y.created_at', 'DESC')
      .getOne();
    if (!academicYear) return [];

    // D11 step 2: state governs visibility, decided here — the one
    // place D14 says all visibility rules must live, rather than each
    // consumer re-deriving it. tenant is always taken from request
    // context above, never a caller-supplied parameter.
    const routine = await this.routineRepo.findOne({
      where: { tenant_id: tenantId, academic_year_id: academicYear.id, deleted_at: IsNull() },
    });
    if (!routine) return [];

    // Draft is builder-only; in review a teacher sees only their own slots.
    const scope = await routineSlotScope(this.teacherRepo, routine, caller, tenantId);
    if (scope === 'none') return [];
    let effectiveQuery = query;
    if (scope !== 'all') {
      // Force to the caller's own teacher id — never trust a
      // caller-supplied teacher_id/section_id/student_id for this
      // restriction, even if the request asked for a section or
      // another student's section.
      effectiveQuery = { ...query, teacher_id: scope.teacherId };
      if (!query.student_id) sectionId = null;
    }
    // PUBLISHED: any ROUTINE_READ holder may read; family callers are
    // linkage-checked in `ResolveRoutineController` before reaching here.

    const resolved = await this.expandSlots(
      tenantId,
      academicYear,
      routine,
      query.from,
      query.to,
      sectionId,
      effectiveQuery.teacher_id,
      !!query.include_breaks,
    );
    return query.student_id && scope === 'all'
      ? this.forStudent(resolved, tenantId, query.student_id, academicYear.id)
      : resolved;
  }

  /** Narrows a section's dated periods to what this student attends. */
  async forStudent(
    slots: ResolvedSlot[],
    tenantId: string,
    studentId: string,
    academicYearId: string,
  ): Promise<ResolvedSlot[]> {
    if (slots.length === 0) return slots;
    const periodKey = (s: ResolvedSlot) => `${s.date}|${s.period_slot_id}`;
    const subjects = await this.subjectRepo.find({
      where: { id: In([...new Set(slots.map((s) => s.subject_id))]), tenant_id: tenantId },
      withDeleted: true,
      select: { id: true, program_id: true },
    });
    const programOf = new Map(
      subjects.flatMap((s) => (s.program_id ? [[s.id, s.program_id] as const] : [])),
    );
    // Nothing to filter in an ordinary timetable.
    if (programOf.size === 0 && new Set(slots.map(periodKey)).size === slots.length) return slots;
    const picks = await loadStudentPicks(
      this.slotRepo.manager,
      tenantId,
      [studentId],
      academicYearId,
    );
    return filterForStudent(slots, periodKey, programOf, picks);
  }

  /**
   * D14: still the only resolver; this is the whole-school form for
   * background jobs (Epic 67). PUBLISHED routine only, every section,
   * breaks excluded, substitutions and cancellations applied, deleted
   * sections left out.
   */
  async resolveTenantDay(tenantId: string, date: string): Promise<ResolvedSlot[]> {
    const academicYear = await this.yearRepo
      .createQueryBuilder('y')
      .where('y.tenant_id = :tenantId', { tenantId })
      .andWhere('y.deleted_at IS NULL')
      .andWhere('y.start_date <= :date AND y.end_date >= :date', { date })
      // Overlapping years are normal after a rollover: an open year beats a closed one, then the
      // current year, then the year that started last, then the newest row (D21, #1169, #2774).
      .orderBy('y.closed_at', 'ASC', 'NULLS FIRST')
      .addOrderBy('y.is_current', 'DESC')
      .addOrderBy('y.start_date', 'DESC')
      .addOrderBy('y.created_at', 'DESC')
      .getOne();
    if (!academicYear) return [];
    const routine = await this.routineRepo.findOne({
      where: { tenant_id: tenantId, academic_year_id: academicYear.id, deleted_at: IsNull() },
    });
    if (!routine || routine.state !== RoutineState.PUBLISHED) return [];
    const slots = await this.expandSlots(
      tenantId,
      academicYear,
      routine,
      date,
      date,
      null,
      undefined,
      false,
    );
    if (!slots.length) return [];
    // A deleted section keeps its routine slots; a background job must not see them.
    const live = await this.sectionRepo.find({
      where: { id: In([...new Set(slots.map((s) => s.section_id))]), tenant_id: tenantId },
      select: { id: true },
    });
    const liveIds = new Set(live.map((s) => s.id));
    return slots.filter((s) => liveIds.has(s.section_id));
  }

  private async expandSlots(
    tenantId: string,
    academicYear: AcademicYear,
    routine: Routine,
    from: string,
    to: string,
    sectionId: string | null,
    teacherId: string | undefined,
    includeBreaks: boolean,
  ): Promise<ResolvedSlot[]> {
    const allSlots = await this.slotRepo.find({
      where: {
        routine_id: routine.id,
        tenant_id: tenantId,
        ...(sectionId ? { section_id: sectionId } : {}),
      },
      order: { created_at: 'ASC', id: 'ASC' },
    });
    if (allSlots.length === 0) return [];

    const allSlotIds = allSlots.map((s) => s.id);
    const [teacherRows, substitutions] = await Promise.all([
      this.slotTeacherRepo.find({
        where: { routine_slot_id: In(allSlotIds), tenant_id: tenantId },
      }),
      this.substitutionRepo.find({
        where: {
          routine_slot_id: In(allSlotIds),
          tenant_id: tenantId,
          date: Between(from, to),
        },
      }),
    ]);
    const teachersBySlot = new Map<string, string[]>();
    for (const row of teacherRows) {
      const list = teachersBySlot.get(row.routine_slot_id) ?? [];
      list.push(row.teacher_id);
      teachersBySlot.set(row.routine_slot_id, list);
    }

    // A teacher query keeps only slots the teacher owns or covers in range,
    // so the per-class working-day lookups below stay at the teacher's classes.
    const coveredSlotIds = new Set(
      substitutions
        .filter((sub) => teacherId && sub.substitute_teacher_id === teacherId)
        .map((sub) => sub.routine_slot_id),
    );
    const slots = teacherId
      ? allSlots.filter(
          (s) => (teachersBySlot.get(s.id) ?? []).includes(teacherId) || coveredSlotIds.has(s.id),
        )
      : allSlots;
    if (slots.length === 0) return [];

    // A holiday can be scoped to one class, so working days are asked per
    // distinct class of the slots found (D17), in parallel.
    const sectionIds = Array.from(new Set(slots.map((s) => s.section_id)));
    const sections = await this.sectionRepo.find({
      where: { id: In(sectionIds), tenant_id: tenantId },
      withDeleted: true,
      select: { id: true, class_id: true },
    });
    const classBySection = new Map(sections.map((c) => [c.id, c.class_id as string | null]));
    const classKeys = Array.from(
      new Set<string | null>(sectionIds.map((id) => classBySection.get(id) ?? null)),
    );
    const workingDays = await Promise.all(
      classKeys.map((classId) =>
        this.calendarService.getWorkingDays({
          tenantId,
          from,
          to,
          academicYearId: academicYear.id,
          ...(classId ? { classId } : {}),
        }),
      ),
    );
    const datesByClass = new Map(classKeys.map((classId, i) => [classId, workingDays[i]!.dates]));
    if (Array.from(datesByClass.values()).every((d) => d.length === 0)) return [];

    const periodSlotIds = Array.from(new Set(slots.map((s) => s.period_slot_id)));

    const subjectIds = Array.from(new Set(slots.map((s) => s.subject_id)));

    const [periodSlots, subjects] = await Promise.all([
      this.periodSlotRepo.find({ where: { id: In(periodSlotIds), tenant_id: tenantId } }),
      // Families cannot call `GET /subjects`, so the names ride on the slot.
      this.subjectRepo.find({
        where: { id: In(subjectIds), tenant_id: tenantId },
        withDeleted: true, // a slot of a since-deleted subject still names it
        select: { id: true, name_en: true, name_bn: true },
      }),
    ]);

    const policy = resolveAttendancePolicy(await this.schoolsService.getResolvedSettings(tenantId));
    const periodById = new Map(periodSlots.map((p) => [p.id, p]));
    const subjectById = new Map(subjects.map((sub) => [sub.id, sub]));
    const kindBySlot = new Map(periodSlots.map((p) => [p.id, p.kind]));
    const substitutionByKey = new Map(
      substitutions.map((s) => [`${s.routine_slot_id}|${s.date}`, s]),
    );

    const results: ResolvedSlot[] = [];
    for (const slot of slots) {
      const kind = kindBySlot.get(slot.period_slot_id) ?? PeriodSlotKind.CLASS;
      if (kind === PeriodSlotKind.BREAK && !includeBreaks) continue;

      const ownTeacherIds = teachersBySlot.get(slot.id) ?? [];
      const validTo = slot.valid_to ?? '9999-12-31';

      const dates = datesByClass.get(classBySection.get(slot.section_id) ?? null) ?? [];
      for (const date of dates) {
        if (date < slot.valid_from || date > validTo) continue;
        if (!occursOn(slot, date, academicYear.start_date as unknown as string)) continue;

        const sub = substitutionByKey.get(`${slot.id}|${date}`);
        const cancelled = sub?.is_cancelled ?? false;
        const substituted = !!sub?.substitute_teacher_id;

        if (teacherId) {
          const isOwn = ownTeacherIds.includes(teacherId) && !substituted;
          const isCovering = substituted && sub!.substitute_teacher_id === teacherId;
          if (!isOwn && !isCovering) continue;
        }

        results.push({
          date,
          routine_slot_id: slot.id,
          section_id: slot.section_id,
          period_slot_id: slot.period_slot_id,
          ...(periodById.has(slot.period_slot_id)
            ? periodTimesOn(policy, periodById.get(slot.period_slot_id)!, date)
            : { starts_at: '00:00:00', ends_at: '00:00:00' }),
          weekday: slot.weekday,
          subject_id: slot.subject_id,
          subject_name_en: subjectById.get(slot.subject_id)?.name_en ?? null,
          subject_name_bn: subjectById.get(slot.subject_id)?.name_bn ?? null,
          room_id: slot.room_id,
          kind,
          teacher_ids: substituted ? [sub!.substitute_teacher_id as string] : ownTeacherIds,
          substituted,
          cancelled,
          ...(substituted ? { substitute_teacher_id: sub!.substitute_teacher_id as string } : {}),
          ...(substituted ? { covering_for_teacher_ids: ownTeacherIds } : {}),
        });
      }
    }

    return results.sort((a, b) => a.date.localeCompare(b.date) || a.weekday - b.weekday);
  }

  private async resolveStudentSection(
    query: ResolveRoutineQueryDto,
    tenantId: string,
  ): Promise<string | null> {
    if (!query.student_id) return null;
    const enrollment = await this.enrollmentRepo.findOne({
      where: {
        student_id: query.student_id,
        tenant_id: tenantId,
        enrollment_status: EnrollmentStatus.ACTIVE,
      },
      order: { enrolled_at: 'DESC' },
    });
    return enrollment?.section_id ?? null;
  }
}
