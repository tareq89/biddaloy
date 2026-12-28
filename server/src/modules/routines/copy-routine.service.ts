import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { Routine } from './entities/routine.entity';
import { RoutineSlot } from './entities/routine-slot.entity';
import { RoutineSlotTeacher } from './entities/routine-slot-teacher.entity';
import { AcademicYear } from '../academics/entities/academic-year.entity';
import { ClassSection } from '../academics/entities/class-section.entity';
import { Class } from '../academics/entities/class.entity';
import { Subject } from '../academics/entities/subject.entity';
import { TeacherClassSection } from '../academics/entities/teacher-class-section.entity';
import { CopyRoutineDto } from './dto/workflow.dto';
import { RoutineState } from '@biddaloy/shared';
import { SchoolsService } from '../schools/schools.service';
import { weeklyOffDays } from './weekly-off-days';

export interface UnmappedSection {
  source_section_id: string;
  class_name: string;
  section_name: string;
}

export interface UnmappedSubject {
  source_subject_id: string;
  code: string;
}

/** `dateStr` mapped onto `targetYear`, preserving how many days into
 * `sourceYear` it fell — the raw result, un-clamped, un-bounds-checked. */
function mapOffset(dateStr: string, sourceYear: AcademicYear, targetYear: AcademicYear): Date {
  const source = new Date(`${dateStr}T00:00:00Z`);
  const sourceStart = new Date(sourceYear.start_date);
  const targetStart = new Date(targetYear.start_date);
  const offsetDays = Math.round((source.getTime() - sourceStart.getTime()) / 86_400_000);
  return new Date(targetStart.getTime() + offsetDays * 86_400_000);
}

/** Maps `dateStr` (a `YYYY-MM-DD` string falling within `sourceYear`) onto
 * the equivalent day of `targetYear`, preserving how far into the source
 * year it fell (in days). Returns `null` if the mapped date would fall
 * outside `targetYear`'s own boundaries — the caller skips that slot
 * rather than saving a date-resolution-breaking out-of-range row. Used
 * for `valid_from`, which must always land inside the target year;
 * `valid_to` uses `remapValidTo` below instead, which clamps rather than
 * nulling out on overrun. */
function remapDate(
  dateStr: string,
  sourceYear: AcademicYear,
  targetYear: AcademicYear,
): string | null {
  const targetStart = new Date(targetYear.start_date);
  const targetEnd = new Date(targetYear.end_date);
  const mapped = mapOffset(dateStr, sourceYear, targetYear);
  if (mapped.getTime() < targetStart.getTime() || mapped.getTime() > targetEnd.getTime()) {
    return null;
  }
  return mapped.toISOString().slice(0, 10);
}

/** Same mapping as `remapDate`, but for `valid_to`: a mapped date past
 * `targetYear.end_date` is clamped to `end_date` rather than nulled out
 * (the source year can be longer than the target year — e.g. 366 vs 365
 * days — and that alone shouldn't drop the slot). A mapped date before
 * `targetYear.start_date` still returns `null` — that would mean an
 * already-invalid range (`valid_to` before the year even starts). */
function remapValidTo(
  dateStr: string,
  sourceYear: AcademicYear,
  targetYear: AcademicYear,
): string | null {
  const targetStart = new Date(targetYear.start_date);
  const targetEnd = new Date(targetYear.end_date);
  const mapped = mapOffset(dateStr, sourceYear, targetYear);
  if (mapped.getTime() < targetStart.getTime()) {
    return null;
  }
  if (mapped.getTime() > targetEnd.getTime()) {
    return targetEnd.toISOString().slice(0, 10);
  }
  return mapped.toISOString().slice(0, 10);
}

export interface CopyRoutineResult {
  routine: Routine;
  unmapped_sections: UnmappedSection[];
  unmapped_subjects: UnmappedSubject[];
  skipped_slot_count: number;
}

/**
 * D19: copies every slot from a source routine into a brand-new routine
 * for the target academic year. `section_id` is remapped by matching
 * class name + section name across the two years (`ClassSection`/`Class`
 * carry no cross-year identity of their own — a new year means new row
 * ids); `subject_id` is remapped by matching `Subject.code` only when the
 * source id no longer resolves (Subject is tenant-scoped, not
 * year-scoped, so normally the id itself still works).
 *
 * Anything that can't be mapped is *reported*, never silently dropped —
 * the slot that needed it is skipped and the caller sees exactly why.
 *
 * The copy always lands in `DRAFT`. Teacher assignments
 * (`routine_slot_teachers`) are copied only when that teacher still holds
 * the matching `TeacherClassSection` assignment in the target year;
 * otherwise that teacher's row is left out of the new slot (not dropped
 * silently and not defaulted to someone else).
 */
@Injectable()
export class CopyRoutineService {
  constructor(
    @InjectRepository(Routine) private readonly routineRepo: Repository<Routine>,
    @InjectRepository(RoutineSlot) private readonly slotRepo: Repository<RoutineSlot>,
    @InjectRepository(RoutineSlotTeacher)
    private readonly slotTeacherRepo: Repository<RoutineSlotTeacher>,
    @InjectRepository(AcademicYear) private readonly yearRepo: Repository<AcademicYear>,
    @InjectRepository(ClassSection) private readonly sectionRepo: Repository<ClassSection>,
    @InjectRepository(Class) private readonly classRepo: Repository<Class>,
    @InjectRepository(Subject) private readonly subjectRepo: Repository<Subject>,
    @InjectRepository(TeacherClassSection)
    private readonly tcsRepo: Repository<TeacherClassSection>,
    private readonly dataSource: DataSource,
    private readonly schoolsService: SchoolsService,
  ) {}

  async copyToYear(
    sourceRoutineId: string,
    dto: CopyRoutineDto,
    tenantId: string,
  ): Promise<CopyRoutineResult> {
    const source = await this.routineRepo.findOne({
      where: { id: sourceRoutineId, tenant_id: tenantId, deleted_at: IsNull() },
    });
    if (!source) {
      throw new NotFoundException('Routine not found');
    }

    const sourceYear = await this.yearRepo.findOne({
      where: { id: source.academic_year_id, tenant_id: tenantId },
      withDeleted: true,
    });
    if (!sourceYear) {
      throw new NotFoundException('Academic year not found');
    }

    const targetYear = await this.yearRepo.findOne({
      where: { id: dto.target_academic_year_id, tenant_id: tenantId, deleted_at: IsNull() },
    });
    if (!targetYear) {
      throw new NotFoundException('Academic year not found');
    }

    const existingTarget = await this.routineRepo.findOne({
      where: { tenant_id: tenantId, academic_year_id: targetYear.id, deleted_at: IsNull() },
    });
    if (existingTarget) {
      throw new ConflictException('A routine already exists for this academic year');
    }

    const sourceSlots = await this.slotRepo.find({
      where: { routine_id: source.id, tenant_id: tenantId },
    });

    const { sectionMap, unmapped_sections } = await this.buildSectionMap(
      sourceSlots.map((s) => s.section_id),
      targetYear.id,
      tenantId,
    );
    const { subjectMap, unmapped_subjects } = await this.buildSubjectMap(
      sourceSlots.map((s) => s.subject_id),
      tenantId,
    );

    const teacherRows = await this.slotTeacherRepo.find({
      where: { routine_slot_id: In(sourceSlots.map((s) => s.id)), tenant_id: tenantId },
    });
    const teachersBySlot = new Map<string, string[]>();
    for (const row of teacherRows) {
      const list = teachersBySlot.get(row.routine_slot_id) ?? [];
      list.push(row.teacher_id);
      teachersBySlot.set(row.routine_slot_id, list);
    }

    // Whole copy — the new routine, every slot, every teacher row — in
    // one transaction. A failure partway through (a bad section/subject
    // map, a save that throws) would otherwise leave a partial routine
    // committed, and the `(tenant_id, academic_year_id)` unique index
    // then blocks any retry for that year.
    let skippedSlotCount = 0;
    const offDays = await weeklyOffDays(this.schoolsService, tenantId);
    const newRoutine = await this.dataSource.transaction(async (manager) => {
      const routineRepo = manager.getRepository(Routine);
      const slotRepo = manager.getRepository(RoutineSlot);
      const slotTeacherRepo = manager.getRepository(RoutineSlotTeacher);
      const tcsRepo = manager.getRepository(TeacherClassSection);

      const newRoutine = await routineRepo.save(
        routineRepo.create({
          tenant_id: tenantId,
          academic_year_id: targetYear.id,
          name: source.name,
          state: RoutineState.DRAFT,
          published_at: null,
        }),
      );

      for (const slot of sourceSlots) {
        const mappedSectionId = sectionMap.get(slot.section_id);
        const mappedSubjectId = subjectMap.get(slot.subject_id);
        if (!mappedSectionId || !mappedSubjectId || offDays.includes(slot.weekday)) {
          skippedSlotCount += 1;
          continue;
        }

        // The source dates were valid within `sourceYear`'s boundaries —
        // remapping them means preserving how far into the source year
        // they fell, applied to the target year's boundaries. Only
        // `valid_from` falling outside the target year is reason to skip
        // the slot; a `valid_to` that overruns the target year's end
        // (source year longer than target, e.g. 366 vs 365 days) is
        // clamped to `targetYear.end_date` instead, as long as
        // `valid_from` is still within it.
        const remappedFrom = remapDate(slot.valid_from, sourceYear, targetYear);
        if (remappedFrom === null) {
          skippedSlotCount += 1;
          continue;
        }
        let remappedTo: string | null = null;
        if (slot.valid_to) {
          remappedTo = remapValidTo(slot.valid_to, sourceYear, targetYear);
          if (remappedTo === null) {
            skippedSlotCount += 1;
            continue;
          }
        }

        const newSlot = await slotRepo.save(
          slotRepo.create({
            tenant_id: tenantId,
            routine_id: newRoutine.id,
            section_id: mappedSectionId,
            period_slot_id: slot.period_slot_id,
            weekday: slot.weekday,
            subject_id: mappedSubjectId,
            room_id: slot.room_id,
            recurrence: slot.recurrence,
            recurrence_offset: slot.recurrence_offset,
            valid_from: remappedFrom,
            valid_to: remappedTo,
          }),
        );

        const sourceTeacherIds = teachersBySlot.get(slot.id) ?? [];
        if (sourceTeacherIds.length === 0) continue;

        const stillAssigned = await tcsRepo.find({
          where: {
            teacher_id: In(sourceTeacherIds),
            section_id: mappedSectionId,
            tenant_id: tenantId,
          },
        });
        const assignedTeacherIds = new Set(
          stillAssigned
            .filter((r) => r.subject_id === null || r.subject_id === mappedSubjectId)
            .map((r) => r.teacher_id),
        );
        const keptTeacherIds = sourceTeacherIds.filter((id) => assignedTeacherIds.has(id));
        if (keptTeacherIds.length > 0) {
          await slotTeacherRepo.save(
            keptTeacherIds.map((teacherId) =>
              slotTeacherRepo.create({
                tenant_id: tenantId,
                routine_slot_id: newSlot.id,
                teacher_id: teacherId,
              }),
            ),
          );
        }
      }

      return newRoutine;
    });

    return {
      routine: newRoutine,
      unmapped_sections,
      unmapped_subjects,
      skipped_slot_count: skippedSlotCount,
    };
  }

  private async buildSectionMap(
    sourceSectionIds: string[],
    targetYearId: string,
    tenantId: string,
  ): Promise<{ sectionMap: Map<string, string>; unmapped_sections: UnmappedSection[] }> {
    const sectionMap = new Map<string, string>();
    const unmapped_sections: UnmappedSection[] = [];
    const uniqueIds = Array.from(new Set(sourceSectionIds));
    if (uniqueIds.length === 0) return { sectionMap, unmapped_sections };

    const sourceSections = await this.sectionRepo.find({
      where: { id: In(uniqueIds), tenant_id: tenantId },
    });
    const sourceClasses = await this.classRepo.find({
      where: { id: In(sourceSections.map((s) => s.class_id)), tenant_id: tenantId },
    });
    const classById = new Map(sourceClasses.map((c) => [c.id, c]));

    const targetClasses = await this.classRepo.find({
      where: { tenant_id: tenantId, academic_year_id: targetYearId },
    });
    if (targetClasses.length === 0) {
      for (const section of sourceSections) {
        const cls = classById.get(section.class_id);
        unmapped_sections.push({
          source_section_id: section.id,
          class_name: cls?.name ?? section.class_id,
          section_name: section.section_name,
        });
      }
      return { sectionMap, unmapped_sections };
    }

    const targetSections = await this.sectionRepo.find({
      where: { class_id: In(targetClasses.map((c) => c.id)), tenant_id: tenantId },
    });
    // [33.0] Same-named classes can coexist in one academic year when
    // `shift`/`version` differ — the key must include them too, or
    // distinct classes collapse onto the same map entry and a slot maps
    // to the wrong section.
    const targetSectionByKey = new Map<string, string>(
      targetSections.map((s) => {
        const targetClass = targetClasses.find((c) => c.id === s.class_id);
        return [
          `${targetClass?.name}|${targetClass?.shift ?? ''}|${targetClass?.version ?? ''}|${s.section_name}`,
          s.id,
        ];
      }),
    );

    for (const section of sourceSections) {
      const cls = classById.get(section.class_id);
      const key = `${cls?.name}|${cls?.shift ?? ''}|${cls?.version ?? ''}|${section.section_name}`;
      const targetSectionId = targetSectionByKey.get(key);
      if (targetSectionId) {
        sectionMap.set(section.id, targetSectionId);
      } else {
        unmapped_sections.push({
          source_section_id: section.id,
          class_name: cls?.name ?? section.class_id,
          section_name: section.section_name,
        });
      }
    }

    return { sectionMap, unmapped_sections };
  }

  private async buildSubjectMap(
    sourceSubjectIds: string[],
    tenantId: string,
  ): Promise<{ subjectMap: Map<string, string>; unmapped_subjects: UnmappedSubject[] }> {
    const subjectMap = new Map<string, string>();
    const unmapped_subjects: UnmappedSubject[] = [];
    const uniqueIds = Array.from(new Set(sourceSubjectIds));
    if (uniqueIds.length === 0) return { subjectMap, unmapped_subjects };

    // Includes soft-deleted rows so a deleted-then-recreated subject's
    // historic code is still available for the fallback match below.
    const subjectsWithDeleted = await this.subjectRepo.find({
      where: { id: In(uniqueIds), tenant_id: tenantId },
      withDeleted: true,
    });
    const subjectById = new Map(subjectsWithDeleted.map((s) => [s.id, s]));

    // A recreated subject gets a new id, so it can never appear in
    // `subjectsWithDeleted` (loaded by the *old* ids). Look up active
    // subjects by their codes instead, so the fallback below can
    // actually find it.
    const codes = Array.from(new Set(subjectsWithDeleted.map((s) => s.code)));
    const activeSubjectsByCode =
      codes.length > 0
        ? await this.subjectRepo.find({ where: { code: In(codes), tenant_id: tenantId } })
        : [];
    const activeByCode = new Map(activeSubjectsByCode.map((s) => [s.code, s]));

    for (const id of uniqueIds) {
      const subject = subjectById.get(id);
      // Subject is tenant-scoped, not year-scoped — the id itself almost
      // always still resolves. If it doesn't resolve to an active row,
      // fall back to matching the historic code before giving up.
      if (subject && !subject.deleted_at) {
        subjectMap.set(id, subject.id);
        continue;
      }
      const byCode = subject ? activeByCode.get(subject.code) : undefined;
      if (byCode) {
        subjectMap.set(id, byCode.id);
      } else {
        unmapped_subjects.push({ source_subject_id: id, code: subject?.code ?? id });
      }
    }

    return { subjectMap, unmapped_subjects };
  }
}
