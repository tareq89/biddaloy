import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource, QueryRunner } from 'typeorm';
import { randomUUID } from 'crypto';
import { createTestModule } from '@test/helpers/module.helper';
import { ALL_ENTITIES } from '@test/all-entities';
import { SEED_ACADEMIC_YEAR_ID, SEED_TENANT_ID } from '@test/constants';
import {
  EnrollmentStatus,
  HomeworkAssignmentStatus,
  HomeworkGradingMode,
  HomeworkSubmissionStatus,
  TeacherAssignmentType,
  UserRole,
} from '@biddaloy/shared';
import { HomeworkService } from './homework.service';
import { HomeworkSubmissionService } from './homework-submission.service';
import { HomeworkAccessService } from './homework-access.service';
import { HomeworkNoticeService } from './homework-notice.service';
import { AuditService } from '../audit/audit.service';
import { FamilyAccessService } from '../students/family-access.service';
import { StorageService } from '../storage/storage.service';
import { VirusScanService } from '../storage/virus-scan.service';
import { SchoolsService } from '../schools/schools.service';
import { School } from '../schools/entities/school.entity';
import { Class } from '../academics/entities/class.entity';
import { ClassSection } from '../academics/entities/class-section.entity';
import { Subject } from '../academics/entities/subject.entity';
import { Teacher } from '../academics/entities/teacher.entity';
import { TeacherClassSection } from '../academics/entities/teacher-class-section.entity';
import { User } from '../users/entities/user.entity';
import { Student } from '../students/entities/student.entity';
import { Homework } from './entities/homework.entity';
import { HomeworkAssignment } from './entities/homework-assignment.entity';
import { HomeworkSubmission } from './entities/homework-submission.entity';

/** #4463: edit / delete rights, the grading lock, audit values and the lock order, on a real DB. */
describe('Homework edit and delete (integration)', () => {
  let service: HomeworkService;
  let submissions: HomeworkSubmissionService;
  let dataSource: DataSource;

  const TENANT = SEED_TENANT_ID;
  const NOT_EVERY_SECTION =
    'This homework is shared with sections you do not teach. You can only remove it from your own section.';

  let subjectId: string;
  let sectionA: string;
  let sectionB: string;
  let studentA: string;
  let studentB: string;
  let homeworkId: string;
  let teacherA: { role: string; userId: string; tenantId: string };
  let teacherB: { role: string; userId: string; tenantId: string };
  let admin: { role: string; userId: string; tenantId: string };
  let teacherAId: string;

  beforeAll(async () => {
    const module = await createTestModule(ALL_ENTITIES, [
      HomeworkService,
      HomeworkSubmissionService,
      HomeworkAccessService,
      AuditService,
      {
        provide: HomeworkNoticeService,
        useValue: { notifyAssignment: vi.fn(), notifyChange: vi.fn() },
      },
      { provide: FamilyAccessService, useValue: {} },
      { provide: StorageService, useValue: {} },
      { provide: SchoolsService, useValue: {} },
      { provide: VirusScanService, useValue: {} },
    ]);
    service = module.get(HomeworkService);
    submissions = module.get(HomeworkSubmissionService);
    dataSource = module.get<DataSource>(getDataSourceToken());
  }, 60000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  const mkTeacher = async (sectionId: string) => {
    const user = await dataSource.getRepository(User).save({
      email: `hw-${randomUUID()}@example.test`,
      full_name: 'HW Teacher',
    });
    const teacher = await dataSource.getRepository(Teacher).save({
      user_id: user.id,
      employee_id: `HW-${randomUUID().slice(0, 8)}`,
      designations: [],
      tenant_id: TENANT,
    });
    await dataSource.getRepository(TeacherClassSection).save({
      teacher_id: teacher.id,
      section_id: sectionId,
      tenant_id: TENANT,
      assignment_type: TeacherAssignmentType.CLASS_TEACHER,
    });
    return {
      teacherId: teacher.id,
      ctx: { role: UserRole.TEACHER, userId: user.id, tenantId: TENANT },
    };
  };

  const mkStudent = async (sectionId: string, roll: number) =>
    (
      await dataSource.getRepository(Student).save({
        full_name: 'Kid',
        registration_number: `HWE-${randomUUID().slice(0, 8)}`,
        roll_number: roll,
        class_section_id: sectionId,
        tenant_id: TENANT,
        enrollment_status: EnrollmentStatus.ACTIVE,
      })
    ).id;

  beforeEach(async () => {
    const schools = dataSource.getRepository(School);
    if (!(await schools.findOne({ where: { id: TENANT } }))) {
      await schools.save({ id: TENANT, name: TENANT, slug: 'school-hw-edit' });
    }
    const klass = await dataSource.getRepository(Class).save({
      name: `HWE ${randomUUID().slice(0, 8)}`,
      academic_year_id: SEED_ACADEMIC_YEAR_ID,
      tenant_id: TENANT,
    });
    const mkSection = async (name: string) =>
      (
        await dataSource
          .getRepository(ClassSection)
          .save({ section_name: name, class_id: klass.id, tenant_id: TENANT })
      ).id;
    sectionA = await mkSection('A');
    sectionB = await mkSection('B');
    subjectId = (
      await dataSource
        .getRepository(Subject)
        .save({ tenant_id: TENANT, name_en: 'Math', code: randomUUID().slice(0, 8) })
    ).id;
    studentA = await mkStudent(sectionA, 1);
    studentB = await mkStudent(sectionB, 2);
    const a = await mkTeacher(sectionA);
    teacherA = a.ctx;
    teacherAId = a.teacherId;
    teacherB = (await mkTeacher(sectionB)).ctx;
    admin = { role: UserRole.ADMIN, userId: teacherA.userId, tenantId: TENANT };
    homeworkId = (
      await dataSource.getRepository(Homework).save({
        tenant_id: TENANT,
        subject_id: subjectId,
        class_id: klass.id,
        title: 'Old title',
        grading_mode: HomeworkGradingMode.MARKS,
      })
    ).id;
  });

  const assign = async (
    target: { section_id?: string; student_id?: string },
    status: HomeworkAssignmentStatus = HomeworkAssignmentStatus.ACTIVE,
  ) =>
    (
      await dataSource.getRepository(HomeworkAssignment).save({
        tenant_id: TENANT,
        homework_id: homeworkId,
        section_id: target.section_id ?? null,
        student_id: target.student_id ?? null,
        assigned_date: '2026-01-01',
        due_date: '2026-01-08',
        status,
      })
    ).id;
  /** Teacher A also teaches this homework's subject in section B. */
  const alsoTeachB = () =>
    dataSource.getRepository(TeacherClassSection).save({
      teacher_id: teacherAId,
      section_id: sectionB,
      subject_id: subjectId,
      tenant_id: TENANT,
      assignment_type: TeacherAssignmentType.SUBJECT_TEACHER,
    });
  const submit = (assignmentId: string, studentId: string, status: HomeworkSubmissionStatus) =>
    dataSource.getRepository(HomeworkSubmission).save({
      tenant_id: TENANT,
      assignment_id: assignmentId,
      student_id: studentId,
      status,
    });
  const homework = () => dataSource.getRepository(Homework).findOneByOrFail({ id: homeworkId });
  const auditRows = (entityId: string) =>
    dataSource.query(
      `SELECT action, entity_type, old_values, new_values FROM audit_logs WHERE entity_id = $1`,
      [entityId],
    );
  const rename = (ctx: typeof admin) => service.update(homeworkId, { title: 'New title' }, ctx);

  it('a teacher of the only assigned section edits it', async () => {
    await assign({ section_id: sectionA });
    await rename(teacherA);
    expect((await homework()).title).toBe('New title');
  });

  it('shared with a section the teacher does not teach: 403 for edit and delete', async () => {
    await assign({ section_id: sectionA });
    await assign({ section_id: sectionB });
    await expect(rename(teacherA)).rejects.toThrow(new ForbiddenException(NOT_EVERY_SECTION));
    await expect(service.remove(homeworkId, teacherB)).rejects.toThrow(NOT_EVERY_SECTION);
    expect((await homework()).deleted_at).toBeNull();
  });

  it('rights on every assigned section allow the edit', async () => {
    await assign({ section_id: sectionA });
    await assign({ section_id: sectionB });
    await alsoTeachB();
    await rename(teacherA);
    expect((await homework()).title).toBe('New title');
  });

  it('a student target counts as the student section', async () => {
    await assign({ section_id: sectionA });
    await assign({ student_id: studentB });
    await expect(rename(teacherA)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a withdrawn row of another section does not block while one is active', async () => {
    await assign({ section_id: sectionA });
    await assign({ section_id: sectionB }, HomeworkAssignmentStatus.DEACTIVATED);
    await rename(teacherA);
    expect((await homework()).title).toBe('New title');
  });

  it('with none active, every withdrawn or superseded section needs rights', async () => {
    await assign({ section_id: sectionA }, HomeworkAssignmentStatus.DEACTIVATED);
    await assign({ section_id: sectionB }, HomeworkAssignmentStatus.SUPERSEDED);
    await expect(service.remove(homeworkId, teacherA)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('never assigned: the class and subject gate is enough', async () => {
    await rename(teacherA);
    expect((await homework()).title).toBe('New title');
  });

  it('wholly out of scope is 404, not 403', async () => {
    await assign({ section_id: sectionB });
    await expect(rename(teacherA)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('detail: partial rights count own sections only; the lock covers all', async () => {
    const a = await assign({ section_id: sectionA });
    const b = await assign({ section_id: sectionB });
    await submit(a, studentA, HomeworkSubmissionStatus.SUBMITTED);
    await submit(b, studentB, HomeworkSubmissionStatus.DONE);
    expect(await service.findDetail(homeworkId, teacherA)).toMatchObject({
      can_edit_all: false,
      submitted_count: 1,
      grading_locked: true,
    });
    expect(await service.findDetail(homeworkId, admin)).toMatchObject({
      can_edit_all: true,
      submitted_count: 2,
      grading_locked: true,
    });
  });

  it('a check on a withdrawn assignment locks the grading mode, not the title', async () => {
    const id = await assign({ section_id: sectionA }, HomeworkAssignmentStatus.DEACTIVATED);
    await submit(id, studentA, HomeworkSubmissionStatus.DONE);
    await expect(
      service.update(homeworkId, { grading_mode: HomeworkGradingMode.TICK }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    await service.update(
      homeworkId,
      { title: 'New title', grading_mode: HomeworkGradingMode.MARKS },
      admin,
    );
    expect((await homework()).title).toBe('New title');
  });

  it('audits only what changed, old and new', async () => {
    await service.update(homeworkId, { title: 'New title', description: null }, admin);
    await service.update(homeworkId, { title: 'New title' }, admin);
    expect(await auditRows(homeworkId)).toEqual([
      {
        action: 'UPDATE',
        entity_type: 'Homework',
        old_values: { title: 'Old title' },
        new_values: { title: 'New title' },
      },
    ]);
  });

  it('delete keeps submissions, audits once, and a second delete is 404', async () => {
    const id = await assign({ section_id: sectionA });
    const submission = await submit(id, studentA, HomeworkSubmissionStatus.SUBMITTED);
    await service.remove(homeworkId, admin);
    await expect(service.remove(homeworkId, admin)).rejects.toBeInstanceOf(NotFoundException);
    expect((await homework()).deleted_at).not.toBeNull();
    expect(await dataSource.getRepository(HomeworkSubmission).countBy({ id: submission.id })).toBe(
      1,
    );
    const rows = await auditRows(homeworkId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'DELETE', old_values: { title: 'Old title' } });
  });

  it('audits an assignment deactivation with old and new status', async () => {
    const id = await assign({ section_id: sectionA });
    await service.updateAssignment(id, { status: HomeworkAssignmentStatus.DEACTIVATED }, admin);
    expect(await auditRows(id)).toEqual([
      {
        action: 'UPDATE',
        entity_type: 'HomeworkAssignment',
        old_values: { status: 'ACTIVE' },
        new_values: { status: 'DEACTIVATED' },
      },
    ]);
  });

  /** Holds `write` uncommitted, starts `second`, commits only once `second` waits on a lock. */
  async function race<T>(
    write: (runner: QueryRunner) => Promise<unknown>,
    second: () => Promise<T>,
    // Wrapped, so `await race()` does not also await (and throw) the second call.
  ): Promise<{ pending: Promise<T> }> {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await write(runner);
      const pending = second();
      pending.catch(() => undefined);
      // The second call runs several queries before it reaches the lock.
      await vi.waitFor(async () => {
        const [{ n }] = await dataSource.query(
          `SELECT COUNT(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        expect(n).toBeGreaterThan(0);
      }, 10_000);
      await runner.commitTransaction();
      return { pending };
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  }

  it('a grade that commits first makes a waiting mode change 409', async () => {
    const id = await assign({ section_id: sectionA });
    const { pending } = await race(
      async (runner) => {
        await runner.query(`SELECT 1 FROM homework WHERE id = $1 FOR SHARE`, [homeworkId]);
        await runner.query(
          `INSERT INTO homework_submissions (id, tenant_id, assignment_id, student_id, status, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, 'DONE', NOW(), NOW())`,
          [TENANT, id, studentA],
        );
      },
      () => service.update(homeworkId, { grading_mode: HomeworkGradingMode.TICK }, admin),
    );
    await expect(pending).rejects.toBeInstanceOf(ConflictException);
    expect((await homework()).grading_mode).toBe(HomeworkGradingMode.MARKS);
  }, 20_000);

  it('a mode change that commits first makes a waiting grade with marks 400', async () => {
    const id = await assign({ section_id: sectionA });
    const { pending } = await race(
      (runner) =>
        runner.query(`UPDATE homework SET grading_mode = 'TICK' WHERE id = $1`, [homeworkId]),
      () => submissions.grade(id, { items: [{ student_id: studentA, marks: 5 }] }, admin),
    );
    await expect(pending).rejects.toBeInstanceOf(BadRequestException);
    expect(await dataSource.getRepository(HomeworkSubmission).countBy({ assignment_id: id })).toBe(
      0,
    );
  }, 20_000);
  const deleteHeld = (runner: QueryRunner) =>
    runner.query(`UPDATE homework SET deleted_at = NOW() WHERE id = $1`, [homeworkId]);
  const assignmentStatuses = async () =>
    (await dataSource.getRepository(HomeworkAssignment).findBy({ homework_id: homeworkId })).map(
      (a) => a.status,
    );
  const dates = { assigned_date: '2026-01-01', due_date: '2026-01-08' };

  it('an assign waiting on a delete is 404 and adds no row', async () => {
    const { pending } = await race(deleteHeld, () =>
      service.assign(homeworkId, { section_id: sectionA, ...dates }, admin),
    );
    await expect(pending).rejects.toBeInstanceOf(NotFoundException);
    expect(await assignmentStatuses()).toEqual([]);
  }, 20_000);

  it('a reassign waiting on a delete is 404 and leaves the old row', async () => {
    const id = await assign({ section_id: sectionA });
    const { pending } = await race(deleteHeld, () =>
      service.reassign(id, { section_id: sectionB, ...dates }, admin),
    );
    await expect(pending).rejects.toBeInstanceOf(NotFoundException);
    expect(await assignmentStatuses()).toEqual(['ACTIVE']);
  }, 20_000);

  it('audits a due date change with old and new date', async () => {
    const id = await assign({ section_id: sectionA });
    await service.updateAssignment(id, { due_date: '2026-01-20' }, admin);
    expect(await auditRows(id)).toEqual([
      {
        action: 'UPDATE',
        entity_type: 'HomeworkAssignment',
        old_values: { due_date: '2026-01-08' },
        new_values: { due_date: '2026-01-20' },
      },
    ]);
  });

  it('a change that loses the race is refused and writes no audit row', async () => {
    const id = await assign({ section_id: sectionA });
    const { pending } = await race(
      async (runner) => {
        await runner.query(`SELECT 1 FROM homework WHERE id = $1 FOR UPDATE`, [homeworkId]);
        await runner.query(`UPDATE homework_assignments SET status = 'SUPERSEDED' WHERE id = $1`, [
          id,
        ]);
      },
      () => service.updateAssignment(id, { due_date: '2026-01-20' }, admin),
    );
    await expect(pending).rejects.toBeInstanceOf(BadRequestException);
    expect(await auditRows(id)).toEqual([]);
  }, 20_000);
});
