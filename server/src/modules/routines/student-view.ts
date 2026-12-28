import { EntityManager } from 'typeorm';
import { ProgramEnrollmentStatus } from '@biddaloy/shared';

export interface StudentPicks {
  /** Subjects the student chose (elective, religion, fourth subject). */
  chosenSubjectIds: ReadonlySet<string>;
  /** Programs the student is actively enrolled in. */
  programIds: ReadonlySet<string>;
}

/**
 * What one student sees of a timetable where a period can hold several
 * classes: a program entry only if enrolled, and within one period only the
 * chosen subject when there is a recorded choice among them. No choice → all.
 */
export function filterForStudent<T extends { subject_id: string }>(
  entries: T[],
  periodKey: (entry: T) => string,
  programOfSubject: ReadonlyMap<string, string>,
  picks: StudentPicks,
  /** Do two entries of a cell ever meet on a date? An ended version never hides its successor. */
  together: (a: T, b: T) => boolean = () => true,
): T[] {
  const enrolled = entries.filter((e) => {
    const program = programOfSubject.get(e.subject_id);
    return !program || picks.programIds.has(program);
  });
  const chosen = enrolled.filter((e) => picks.chosenSubjectIds.has(e.subject_id));
  return enrolled.filter(
    (e) =>
      !chosen.some((c) => periodKey(c) === periodKey(e) && together(c, e)) ||
      picks.chosenSubjectIds.has(e.subject_id) ||
      programOfSubject.has(e.subject_id),
  );
}

/** The picks of one or more students (a guardian's children together). */
export async function loadStudentPicks(
  manager: EntityManager,
  tenantId: string,
  studentIds: string[],
  academicYearId: string,
): Promise<StudentPicks> {
  const [chosen, programs] = await Promise.all([
    manager.query(
      `SELECT cs.subject_id FROM student_subject_choices c
         JOIN class_subjects cs ON cs.id = c.class_subject_id AND cs.tenant_id = c.tenant_id
              AND cs.deleted_at IS NULL
        WHERE c.tenant_id = $1 AND c.student_id = ANY($2::uuid[])
          AND cs.academic_year_id = $3`,
      [tenantId, studentIds, academicYearId],
    ) as Promise<{ subject_id: string }[]>,
    manager.query(
      `SELECT program_id FROM program_enrollments
        WHERE tenant_id = $1 AND student_id = ANY($2::uuid[]) AND status = $3`,
      [tenantId, studentIds, ProgramEnrollmentStatus.ACTIVE],
    ) as Promise<{ program_id: string }[]>,
  ]);
  return {
    chosenSubjectIds: new Set(chosen.map((r) => r.subject_id)),
    programIds: new Set(programs.map((r) => r.program_id)),
  };
}
