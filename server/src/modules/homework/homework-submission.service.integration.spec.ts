import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestModule } from '@test/helpers/module.helper';
import { ALL_ENTITIES } from '@test/all-entities';
import { SEED_TENANT_ID } from '@test/constants';
import {
  EnrollmentStatus,
  HomeworkAssignmentStatus,
  HomeworkGradingMode,
  HomeworkSubmissionStatus,
  isSubmissionChecked,
  UserRole,
} from '@biddaloy/shared';
import { HomeworkSubmissionService } from './homework-submission.service';
import { HomeworkAccessService } from './homework-access.service';
import { FamilyAccessService } from '../students/family-access.service';
import { StorageService } from '../storage/storage.service';
import { VirusScanService } from '../storage/virus-scan.service';
import { SchoolsService } from '../schools/schools.service';
import { School } from '../schools/entities/school.entity';
import { AcademicYear } from '../academics/entities/academic-year.entity';
import { Class } from '../academics/entities/class.entity';
import { ClassSection } from '../academics/entities/class-section.entity';
import { Subject } from '../academics/entities/subject.entity';
import { Student } from '../students/entities/student.entity';
import { Homework } from './entities/homework.entity';
import { HomeworkAssignment } from './entities/homework-assignment.entity';
import { HomeworkSubmission } from './entities/homework-submission.entity';

/** D17 against a real database: a teacher's check and a family upload racing on one row. */
describe('HomeworkSubmissionService lock (integration)', () => {
  let service: HomeworkSubmissionService;
  let dataSource: DataSource;

  const TENANT = SEED_TENANT_ID;
  const family = { role: UserRole.PARENT, userId: 'p', tenantId: TENANT };
  const teacher = { role: UserRole.ADMIN, userId: 't', tenantId: TENANT };
  const FILE = {
    originalname: 'a.pdf',
    mimetype: 'application/pdf',
    size: 10,
    buffer: Buffer.from('%PDF-1.4 x'),
  } as Express.Multer.File;

  /** Keys that exist in the fake bucket. */
  const bucket = new Set<string>();
  /** Runs once, in the middle of an upload (after the first put) or of an update's scope check. */
  let onPut: (() => Promise<unknown>) | null = null;
  let onScope: (() => Promise<unknown>) | null = null;
  const run = async (hook: (() => Promise<unknown>) | null) => void (await hook?.());

  let assignmentId: string;
  let studentId: string;

  beforeAll(async () => {
    const module = await createTestModule(ALL_ENTITIES, [
      HomeworkSubmissionService,
      {
        provide: HomeworkAccessService,
        useValue: {
          assertCanManageSection: async () => {
            const hook = onScope;
            onScope = null;
            await run(hook);
          },
        },
      },
      { provide: FamilyAccessService, useValue: { assertLinked: async () => undefined } },
      {
        provide: StorageService,
        useValue: {
          put: async (key: string) => {
            bucket.add(key);
            const hook = onPut;
            onPut = null;
            await run(hook);
          },
          deleteForTenant: async (key: string) => void bucket.delete(key),
        },
      },
      { provide: SchoolsService, useValue: { getResolvedSettings: async () => ({}) } },
      { provide: VirusScanService, useValue: { assertClean: async () => undefined } },
    ]);
    service = module.get(HomeworkSubmissionService);
    dataSource = module.get<DataSource>(getDataSourceToken());
  }, 60000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    bucket.clear();
    onPut = onScope = null;
    const schools = dataSource.getRepository(School);
    if (!(await schools.findOne({ where: { id: TENANT } }))) {
      await schools.save({ id: TENANT, name: TENANT, slug: 'school-lock' });
    }
    const year = await dataSource.getRepository(AcademicYear).save({
      name: `Lock ${Math.random()}`,
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      tenant_id: TENANT,
    });
    const klass = await dataSource
      .getRepository(Class)
      .save({ name: 'Lock 6', academic_year_id: year.id, tenant_id: TENANT });
    const section = await dataSource
      .getRepository(ClassSection)
      .save({ section_name: 'A', class_id: klass.id, tenant_id: TENANT });
    const subject = await dataSource
      .getRepository(Subject)
      .save({ tenant_id: TENANT, name_en: 'Math', code: `L${Math.random()}`.slice(0, 8) });
    studentId = (
      await dataSource.getRepository(Student).save({
        full_name: 'Kid',
        registration_number: `LCK-${Math.random()}`.slice(0, 12),
        roll_number: 1,
        class_section_id: section.id,
        tenant_id: TENANT,
        enrollment_status: EnrollmentStatus.ACTIVE,
      })
    ).id;
    const hw = await dataSource.getRepository(Homework).save({
      tenant_id: TENANT,
      subject_id: subject.id,
      class_id: klass.id,
      title: 'HW',
      grading_mode: HomeworkGradingMode.TICK,
    });
    assignmentId = (
      await dataSource.getRepository(HomeworkAssignment).save({
        tenant_id: TENANT,
        homework_id: hw.id,
        section_id: section.id,
        student_id: null,
        assigned_date: '2026-01-01',
        due_date: '2999-01-01',
        status: HomeworkAssignmentStatus.ACTIVE,
      })
    ).id;
  });

  const upload = () => service.upload(assignmentId, studentId, [FILE], family);
  const tick = () =>
    service.grade(
      assignmentId,
      { items: [{ student_id: studentId, status: HomeworkSubmissionStatus.DONE }] },
      teacher,
    );
  const row = () =>
    dataSource
      .getRepository(HomeworkSubmission)
      .findOneByOrFail({ assignment_id: assignmentId, student_id: studentId });
  const keys = async () => ((await row()).attachments as { key: string }[]).map((a) => a.key);

  it('a SUBMITTED row can be replaced; the old object is deleted', async () => {
    await upload();
    const before = await keys();
    await upload();
    const after = await keys();
    expect((await row()).status).toBe(HomeworkSubmissionStatus.SUBMITTED);
    expect(after).not.toEqual(before);
    expect([...bucket]).toEqual(after);
  });

  async function expectCheckedRefusesReplace(checked: {
    status?: HomeworkSubmissionStatus;
    marks?: number;
  }) {
    const { id } = await upload();
    await dataSource.getRepository(HomeworkSubmission).update({ id }, checked);
    const before = await keys();
    await expect(upload()).rejects.toBeInstanceOf(ConflictException);
    expect(await keys()).toEqual(before);
    expect([...bucket]).toEqual(before);
  }

  it('a PARTIAL row refuses a replace with 409 and keeps its files', () =>
    expectCheckedRefusesReplace({ status: HomeworkSubmissionStatus.PARTIAL }));

  it('a DONE row refuses a replace with 409 and keeps its files', () =>
    expectCheckedRefusesReplace({ status: HomeworkSubmissionStatus.DONE }));

  it('a row with marks 0 refuses a replace with 409 and keeps its files', () =>
    expectCheckedRefusesReplace({ marks: 0 }));

  it('a tick landing during a first upload (no row yet): 409, nothing stored', async () => {
    onPut = tick;
    await expect(upload()).rejects.toBeInstanceOf(ConflictException);
    expect((await row()).status).toBe(HomeworkSubmissionStatus.DONE);
    expect(await keys()).toEqual([]);
    expect([...bucket]).toEqual([]);
  });

  it('a tick landing during a replace: 409, the old file stays, the new one is deleted', async () => {
    await upload();
    const before = await keys();
    onPut = tick;
    await expect(upload()).rejects.toBeInstanceOf(ConflictException);
    expect(await keys()).toEqual(before);
    expect([...bucket]).toEqual(before);
  });

  const hwId = async () =>
    (await dataSource.getRepository(HomeworkAssignment).findOneByOrFail({ id: assignmentId }))
      .homework_id;
  const setHomework = async (values: { grading_mode?: HomeworkGradingMode; deleted_at?: Date }) =>
    dataSource.getRepository(Homework).update({ id: await hwId() }, values);

  it('a mode change landing during update(): PARTIAL is re-checked and refused', async () => {
    await setHomework({ grading_mode: HomeworkGradingMode.PARTIAL });
    const { id } = await upload();
    onScope = () => setHomework({ grading_mode: HomeworkGradingMode.TICK });
    await expect(
      service.update(id, { status: HomeworkSubmissionStatus.PARTIAL }, teacher),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await row()).status).toBe(HomeworkSubmissionStatus.SUBMITTED);
  });

  it('a delete landing during upload(): 404, no row, no stored file', async () => {
    onPut = () => setHomework({ deleted_at: new Date() });
    await expect(upload()).rejects.toBeInstanceOf(NotFoundException);
    expect(
      await dataSource.getRepository(HomeworkSubmission).countBy({ assignment_id: assignmentId }),
    ).toBe(0);
    expect([...bucket]).toEqual([]);
  });

  it('a replace landing during update(): the grade keeps the new files, not deleted ones', async () => {
    const { id } = await upload();
    onScope = upload;
    await service.update(id, { status: HomeworkSubmissionStatus.DONE }, teacher);
    expect(isSubmissionChecked(await row())).toBe(true);
    expect(await keys()).toEqual([...bucket]);
    expect(bucket.size).toBe(1);
  });
});
