import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { DataSource } from 'typeorm';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import {
  FeeType,
  FeeStatus,
  InvoiceKind,
  InvoiceStatus,
  PaymentMethod,
  PaymentStatus,
  PaymentAllocationType,
  EnrollmentStatus,
  UserRole,
  ExamKind,
  ExamStatus,
  ExamComponentKind,
  ExamComponentSource,
  MarkStatus,
  MarkGridState,
  HomeworkAssignmentStatus,
  HomeworkGradingMode,
  HomeworkSubmissionStatus,
  SyllabusTopicStatus,
  PromotionRunStatus,
  PlacementAlgorithm,
  PromotionOutcome,
  ProgramEnrollmentStatus,
  AttendanceStatus,
  AttendanceSource,
  LeaveType,
  ApplicationType,
  ApplicationStatus,
  ApplicationSource,
  ApplicationEventKind,
  LeaveStatus,
  TeacherAssignmentType,
  StudentLifecycleEventType,
} from '@biddaloy/shared';
import { createTestModule } from '@test/helpers/module.helper';
import { ALL_ENTITIES } from '@test/all-entities';
import { buildResetSql } from '@test/reset-order';
import { normalizeWorkbook, diffNormalized } from './workbook-normalize';
import { AuditService } from '../src/modules/audit/audit.service';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import { School } from '../src/modules/schools/entities/school.entity';
import { AcademicYear } from '../src/modules/academics/entities/academic-year.entity';
import { Class } from '../src/modules/academics/entities/class.entity';
import { ClassSection } from '../src/modules/academics/entities/class-section.entity';
import { Student } from '../src/modules/students/entities/student.entity';
import { Guardian } from '../src/modules/students/entities/guardian.entity';
import { Enrollment } from '../src/modules/students/entities/enrollment.entity';
import { StudentNote } from '../src/modules/students/entities/student-note.entity';
import { StudentLifecycleEvent } from '../src/modules/students/entities/student-lifecycle-event.entity';
import { User } from '../src/modules/users/entities/user.entity';
import { UserTenant } from '../src/modules/auth/entities/user-tenant.entity';
import { FeeStructure } from '../src/modules/fees/entities/fee-structure.entity';
import { StudentFee } from '../src/modules/fees/entities/student-fee.entity';
import { Invoice } from '../src/modules/invoices/entities/invoice.entity';
import { Payment } from '../src/modules/fees/entities/payment.entity';
import { PaymentAllocation } from '../src/modules/fees/entities/payment-allocation.entity';
import { GradingScale } from '../src/modules/grading/entities/grading-scale.entity';
import { GradingBand } from '../src/modules/grading/entities/grading-band.entity';
import { Subject } from '../src/modules/academics/entities/subject.entity';
import { ClassSubject } from '../src/modules/academics/entities/class-subject.entity';
import { Exam } from '../src/modules/exams/entities/exam.entity';
import { ExamTemplate } from '../src/modules/exams/entities/exam-template.entity';
import { ExamTemplateComponent } from '../src/modules/exams/entities/exam-template-component.entity';
import { ExamComponent } from '../src/modules/exams/entities/exam-component.entity';
import { ExamSchedule } from '../src/modules/exams/entities/exam-schedule.entity';
import { Mark } from '../src/modules/exams/entities/mark.entity';
import { MarkGrid } from '../src/modules/exams/entities/mark-grid.entity';
import { Result } from '../src/modules/exams/entities/result.entity';
import { ResultSubject } from '../src/modules/exams/entities/result-subject.entity';
import { StudentSubjectChoice } from '../src/modules/students/entities/student-subject-choice.entity';
import { Homework } from '../src/modules/homework/entities/homework.entity';
import { HomeworkAssignment } from '../src/modules/homework/entities/homework-assignment.entity';
import { HomeworkSubmission } from '../src/modules/homework/entities/homework-submission.entity';
import { SyllabusTopic } from '../src/modules/homework/entities/syllabus-topic.entity';
import { PromotionRun } from '../src/modules/promotions/entities/promotion-run.entity';
import { PromotionEntry } from '../src/modules/promotions/entities/promotion-entry.entity';
import { Program } from '../src/modules/programs/entities/program.entity';
import { ProgramMilestone } from '../src/modules/programs/entities/program-milestone.entity';
import { ProgramEnrollment } from '../src/modules/programs/entities/program-enrollment.entity';
import { MilestoneAchievement } from '../src/modules/programs/entities/milestone-achievement.entity';
import {
  DEMO_ORGANISATION,
  ensureDemoStudents,
  ensureStaffHrDemoSeed,
  SEED_DEVICE_KEY,
} from '../src/scripts/seed.util';
import { Designation } from '../src/modules/staff-hr/entities/designation.entity';
import { StaffHrRecord } from '../src/modules/staff-hr/entities/staff-hr-record.entity';
import { StaffDesignationHistory } from '../src/modules/staff-hr/entities/staff-designation-history.entity';
import { StaffFamilyMember } from '../src/modules/staff-hr/entities/staff-family-member.entity';
import { StaffAddress } from '../src/modules/staff-hr/entities/staff-address.entity';
import { StaffExperience } from '../src/modules/staff-hr/entities/staff-experience.entity';
import { StaffEducation } from '../src/modules/staff-hr/entities/staff-education.entity';
import { StaffTraining } from '../src/modules/staff-hr/entities/staff-training.entity';
import { StaffAchievement } from '../src/modules/staff-hr/entities/staff-achievement.entity';
import { StaffLanguage } from '../src/modules/staff-hr/entities/staff-language.entity';
import { StaffDocument } from '../src/modules/staff-hr/entities/staff-document.entity';
import { PrintAsset } from '../src/modules/print/entities/print-asset.entity';
import { PrinterProfile } from '../src/modules/print/entities/printer-profile.entity';
import { PrintTemplate } from '../src/modules/print/entities/print-template.entity';
import { PrintTemplateVersion } from '../src/modules/print/entities/print-template-version.entity';
import { StaffProfile } from '../src/modules/staff-profiles/entities/staff-profile.entity';
import { StaffAttendanceSession } from '../src/modules/staff-attendance/entities/staff-attendance-session.entity';
import { StaffAttendanceRecord } from '../src/modules/staff-attendance/entities/staff-attendance-record.entity';
import { LeavePolicy } from '../src/modules/leave/entities/leave-policy.entity';
import { Application } from '../src/modules/applications/entities/application.entity';
import { ApplicationEvent } from '../src/modules/applications/entities/application-event.entity';
import { ApplicationTag } from '../src/modules/applications/entities/application-tag.entity';
import { ApplicationAttachment } from '../src/modules/applications/entities/application-attachment.entity';
import { LeaveRecord } from '../src/modules/leave/entities/leave-record.entity';
import { ImportStagingService } from '../src/modules/bulk-import/import-staging.service';
import { ValidationService } from '../src/modules/workbook/import/validation.service';
import { DiffService } from '../src/modules/workbook/import/diff.service';
import { ExportProcessor } from '../src/modules/workbook/export/export.processor';
import { RestoreProcessor } from '../src/modules/workbook/restore/restore.processor';
import {
  readWorkbook,
  type ReadWorkbookResult,
  type SheetData,
} from '../src/modules/workbook/codec/workbook-codec';
import { ALL_TABS } from '../src/modules/workbook/codec/registry';
import { leaveRecordTab } from '../src/modules/workbook/tabs/hr/leave-record.tab';
import { SCHEMA_VERSION } from '../src/modules/workbook/codec/meta';
import type { TabSpec } from '../src/modules/workbook/codec/tab-spec';
import {
  WorkbookJob,
  WorkbookJobKind,
  WorkbookJobSource,
  WorkbookJobStatus,
} from '../src/modules/workbook/jobs/workbook-job.entity';
import { Teacher } from '../src/modules/academics/entities/teacher.entity';
import { TeacherClassSection } from '../src/modules/academics/entities/teacher-class-section.entity';
import { Shift } from '../src/modules/routines/entities/shift.entity';
import { PeriodSlot } from '../src/modules/routines/entities/period-slot.entity';
import { Room } from '../src/modules/routines/entities/room.entity';
import { Routine } from '../src/modules/routines/entities/routine.entity';
import { RoutineSlot } from '../src/modules/routines/entities/routine-slot.entity';
import { RoutineSlotTeacher } from '../src/modules/routines/entities/routine-slot-teacher.entity';
import { RoutineSubstitution } from '../src/modules/routines/entities/routine-substitution.entity';
import { RoutineChangeRequest } from '../src/modules/routines/entities/routine-change-request.entity';
import { AdmissionIntake } from '../src/modules/admission/entities/admission-intake.entity';
import { AdmissionApplicant } from '../src/modules/admission/entities/admission-applicant.entity';
import { AdmissionEvaluation } from '../src/modules/admission/entities/admission-evaluation.entity';
import { AdmissionStage } from '../src/modules/admission/entities/admission-stage.entity';
import { AdmissionStageResult } from '../src/modules/admission/entities/admission-stage-result.entity';
import { AdmissionList } from '../src/modules/admission/entities/admission-list.entity';
import { AdmissionListMember } from '../src/modules/admission/entities/admission-list-member.entity';
import { AdmissionFeeProof } from '../src/modules/admission/entities/admission-fee-proof.entity';
import {
  PeriodSlotKind,
  SlotRecurrence,
  RoutineState,
  ChangeRequestState,
  TeacherDesignation,
  StaffDocumentType,
} from '@biddaloy/shared';

/**
 * The spine test (14.10.4): export a seeded tenant A, tear A's data down,
 * validate/diff that workbook against empty tenant B, restore it in,
 * re-export B, and assert the two exports are the same data once identity
 * noise is normalized away (`workbook-normalize.ts`).
 *
 * ```
 *   seed A ──▶ export A ──▶ bufferA ────────────────────────────┐
 *                              │                                │
 *                         wipe A's data                         │
 *                              │                                ▼
 *                              ▼                    normalize + compare
 *              validate/diff bufferA vs empty B                 ▲
 *                              │                                │
 *                              ▼                                │
 *                   restore into B ──▶ export B ──▶ bufferB ────┘
 * ```
 *
 * **Why A is torn down first:** several workbook natural keys carry *global*
 * unique constraints rather than tenant-scoped ones
 * (`students.registration_number`, `teachers.employee_id`, `users.email`),
 * and the restore tabs deliberately refuse to move such a row between
 * tenants. Restoring A's workbook into a second *live* tenant is therefore
 * not a supported scenario and must not be asserted; what restore does
 * support — and what this models — is disaster recovery, where the source
 * data is gone and the workbook puts it back. See step 1b in the test body.
 *
 * **If you add a new workbook tab and this spec goes red, that is the
 * signal to look at first** — it means the new tab's export/import/diff
 * round trip does not agree with itself, which every other spec in this
 * codebase is too narrow to catch (they each exercise one tab or one
 * processor in isolation). This file intentionally has no per-tab
 * assertions of its own; `normalizeWorkbook`'s uuid-column derivation from
 * `ALL_TABS` means a new tab is covered automatically.
 *
 * Clones the harness from `export/export.integration.spec.ts` (fake
 * storage, fake job) and `restore/restore.integration.spec.ts` (fake
 * Redis staging, direct `RestoreProcessor` construction) rather than
 * inventing a new one — see plan comment on issue #610.
 */

vi.mock('@sentry/node', () => ({
  withScope: (fn: (scope: any) => void) => fn({ setTags: vi.fn() }),
  captureException: vi.fn(),
}));

/** In-memory stand-in for `StorageService` — mirrors both
 * `export.integration.spec.ts` and `restore.integration.spec.ts`. */
class FakeStorageService {
  readonly objects = new Map<string, Buffer>();

  async put(key: string, body: Buffer): Promise<void> {
    this.objects.set(key, body);
  }

  async get(key: string): Promise<{ body: AsyncIterable<Buffer> }> {
    const body = this.objects.get(key);
    if (!body) throw new Error(`FakeStorageService: no object at "${key}"`);
    return {
      body: (async function* () {
        yield body;
      })(),
    };
  }
}

/** Minimal in-memory Redis stand-in for `ImportStagingService` — the same
 * three commands `restore.integration.spec.ts` fakes. */
class FakeRedis {
  private readonly store = new Map<string, string>();

  async set(key: string, value: string): Promise<'OK'> {
    this.store.set(key, value);
    return 'OK';
  }

  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async getdel(key: string): Promise<string | null> {
    const value = this.store.get(key) ?? null;
    this.store.delete(key);
    return value;
  }
}

function fakeExportJob(jobId: string, tenantId: string) {
  return { data: { jobId, tenantId }, opts: { attempts: 2 }, attemptsMade: 0 } as any;
}

function fakeRestoreJob(jobId: string) {
  return { data: { jobId, inviteUsers: false } } as any;
}

/** Builds a hand-crafted `ReadWorkbookResult` for the pure unit tests below
 * — no real .xlsx needed since `normalizeWorkbook` only reads `sheets`. */
function makeResult(sheets: Record<string, SheetData>): ReadWorkbookResult {
  return {
    meta: {
      schema_version: SCHEMA_VERSION,
      kind: 'BACKUP',
      exported_at: '2026-01-01T00:00:00.000Z',
      app_version: 'test',
      source_school_name: 'Unit Test School',
      source_school_slug: 'unit-test-school',
    },
    sheets: new Map(Object.entries(sheets)),
    warnings: [],
  };
}

/** A minimal fake tab, typed loosely — only the fields `normalizeWorkbook`
 * actually reads (`name`, `columns`, `naturalKey`) are meaningful. */
function fakeTab(
  name: string,
  columns: Array<{ key: string; type: string }>,
  naturalKey: string[],
): TabSpec<unknown, unknown> {
  return { name, columns, naturalKey } as unknown as TabSpec<unknown, unknown>;
}

describe('workbook-normalize (unit)', () => {
  const studentsTab = fakeTab(
    'students',
    [
      { key: 'id', type: 'uuid' },
      { key: 'registration_id', type: 'string' },
      { key: 'name', type: 'string' },
    ],
    ['registration_id'],
  );
  const teachersTab = fakeTab(
    'teachers',
    [
      { key: 'id', type: 'uuid' },
      { key: 'employee_id', type: 'string' },
    ],
    ['employee_id'],
  );

  it('drops uuid-typed columns but keeps registration_id/employee_id (C1 regression)', () => {
    const result = makeResult({
      students: {
        header: ['id', 'registration_id', 'name'],
        rows: [{ rowNo: 2, cells: { id: 'uuid-1', registration_id: 'REG-1', name: 'Karim' } }],
      },
      teachers: {
        header: ['id', 'employee_id'],
        rows: [{ rowNo: 2, cells: { id: 'uuid-2', employee_id: 'EMP-1' } }],
      },
    });

    const normalized = normalizeWorkbook(result, [studentsTab, teachersTab]);
    expect(normalized.students).toEqual([{ registration_id: 'REG-1', name: 'Karim' }]);
    expect(normalized.teachers).toEqual([{ employee_id: 'EMP-1' }]);
  });

  it('row order does not affect equality', () => {
    const a = makeResult({
      students: {
        header: ['id', 'registration_id', 'name'],
        rows: [
          { rowNo: 2, cells: { id: 'u1', registration_id: 'REG-1', name: 'A' } },
          { rowNo: 3, cells: { id: 'u2', registration_id: 'REG-2', name: 'B' } },
        ],
      },
    });
    const b = makeResult({
      students: {
        header: ['id', 'registration_id', 'name'],
        rows: [
          { rowNo: 2, cells: { id: 'u9', registration_id: 'REG-2', name: 'B' } },
          { rowNo: 3, cells: { id: 'u8', registration_id: 'REG-1', name: 'A' } },
        ],
      },
    });

    expect(normalizeWorkbook(a, [studentsTab])).toEqual(normalizeWorkbook(b, [studentsTab]));
  });

  it('duplicate natural keys still compare deterministically', () => {
    const build = () =>
      makeResult({
        students: {
          header: ['id', 'registration_id', 'name'],
          rows: [
            { rowNo: 2, cells: { id: 'u1', registration_id: 'DUP', name: 'X' } },
            { rowNo: 3, cells: { id: 'u2', registration_id: 'DUP', name: 'Y' } },
          ],
        },
      });

    const first = normalizeWorkbook(build(), [studentsTab]);
    const second = normalizeWorkbook(build(), [studentsTab]);
    expect(first).toEqual(second);
  });

  it('a missing sheet is not silently equal to an empty sheet', () => {
    const missing = normalizeWorkbook(makeResult({}), [studentsTab]);
    const empty = normalizeWorkbook(
      makeResult({ students: { header: ['id', 'registration_id', 'name'], rows: [] } }),
      [studentsTab],
    );
    expect(missing.students).toBeUndefined();
    expect(empty.students).toEqual([]);
    expect(diffNormalized(missing, empty)).not.toEqual([]);
  });

  it('diffNormalized names the tab and column on a single-cell difference', () => {
    const a = normalizeWorkbook(
      makeResult({
        students: {
          header: ['id', 'registration_id', 'name'],
          rows: [{ rowNo: 2, cells: { id: 'u1', registration_id: 'REG-1', name: 'Karim' } }],
        },
      }),
      [studentsTab],
    );
    const b = normalizeWorkbook(
      makeResult({
        students: {
          header: ['id', 'registration_id', 'name'],
          rows: [{ rowNo: 2, cells: { id: 'u1', registration_id: 'REG-1', name: 'Rahim' } }],
        },
      }),
      [studentsTab],
    );

    const diff = diffNormalized(a, b);
    expect(diff).toHaveLength(1);
    expect(diff[0]).toContain('students');
    expect(diff[0]).toContain('name');
  });
});

const NEW_ROLES = [UserRole.OFFICE_STAFF, UserRole.EXAM_CONTROLLER, UserRole.COMMITTEE];

describe('workbook round trip (integration)', () => {
  let dataSource: DataSource;
  let auditService: AuditService;
  let storage: FakeStorageService;
  let exportProcessor: ExportProcessor;
  let restoreProcessor: RestoreProcessor;
  let validationService: ValidationService;
  let diffService: DiffService;
  let staging: ImportStagingService;

  const TENANT_A = randomUUID();
  const TENANT_B = randomUUID();
  const USER_ID = randomUUID();
  /**
   * Whoever clicks "restore" — deliberately a *different* user from
   * `USER_ID`, and deliberately with no `user_tenants` membership.
   *
   * `workbook_jobs.requested_by_user_id` is a FK onto `users`, and tenant A's
   * member (`USER_ID`) is deleted by the teardown in step 1b, so the restore
   * job cannot be attributed to them. Giving the operator no membership also
   * keeps them out of the `users` tab (which loads tenant members, see
   * `users.tab.ts`), so they cannot perturb the round-trip comparison.
   */
  const OPERATOR_ID = randomUUID();
  const PROVIDER_SECRET = `provider-secret-${randomUUID()}`;
  const SEEDED_PASSWORD_HASH = `seeded-password-hash-${randomUUID()}`;

  beforeAll(async () => {
    const module = await createTestModule(ALL_ENTITIES, []);
    dataSource = module.get(DataSource);
    auditService = new AuditService(dataSource.getRepository(AuditLog));
    storage = new FakeStorageService();
    staging = new ImportStagingService(new FakeRedis() as any);
    validationService = new ValidationService();
    diffService = new DiffService();

    exportProcessor = new ExportProcessor(
      dataSource.getRepository(WorkbookJob),
      dataSource,
      storage as any,
      auditService,
      { emitFinished: vi.fn() } as any,
      { enforce: vi.fn().mockResolvedValue(undefined) } as any,
      { isRestoring: vi.fn().mockResolvedValue(false) } as any,
    );

    const restoreServiceStub = { release: vi.fn().mockResolvedValue(undefined) };
    const invitationsStub = { issueAndSend: vi.fn().mockResolvedValue({ status: 'SENT' }) };
    restoreProcessor = new RestoreProcessor(
      dataSource.getRepository(WorkbookJob),
      dataSource,
      storage as any,
      staging,
      validationService,
      invitationsStub as any,
      auditService,
      { emitFinished: vi.fn() } as any,
      restoreServiceStub as any,
      { isActive: vi.fn().mockResolvedValue(true) } as any,
    );
  }, 60_000);

  /**
   * Builds the whole fixture.
   *
   * **This must run inside the test body, not in `beforeAll`.** `test/setup.ts`
   * registers a global `beforeEach` that runs `buildResetSql()` — a DELETE
   * sweep over all ~26 *transactional* tables (`students`, `guardians`,
   * `enrollments`, the whole `fee_structures` → `payment_allocations` chain,
   * `workbook_jobs`, ...). Global hooks are registered before this file's, so
   * the order is: setup.ts `beforeAll` → this file's `beforeAll` → setup.ts
   * `beforeEach` → the test. Anything transactional seeded in a `beforeAll`
   * is therefore deleted again before the first `it` ever runs, leaving only
   * the *reference* tables (`schools`, `users`, `user_tenants`,
   * `academic_years`, `classes`, `class_sections`, which are reset per file,
   * not per test) standing.
   *
   * That is not a theoretical hazard: it is exactly what this spec did before
   * — 15 of 18 tabs exported zero rows and the round-trip assertion compared
   * four near-empty sheets while appearing to pass. `assertFixtureIsMeaty`
   * below is the guard that makes a silent regression of that shape fail.
   */
  async function seedFixture(): Promise<void> {
    await dataSource.getRepository(School).save([
      dataSource.getRepository(School).create({
        id: TENANT_A,
        name: 'Roundtrip Test School A',
        slug: `roundtrip-a-${TENANT_A.slice(0, 8)}`,
        // Same leak-check pattern as export.integration.spec.ts: the
        // `school` tab redacts known secret paths before export.
        // [33.5.1] `organisation` is a plain (non-secret) settings key —
        // `ensureDemoStudents` below needs it present before it seeds
        // `DEMO_CLASSES`' shift/version/group values (see seed.util.ts).
        settings: {
          communications: { sms: { mimsms: { apiKey: PROVIDER_SECRET } } },
          organisation: DEMO_ORGANISATION,
          // [35.1.5] `preset` is a plain (non-secret) settings key; the school
          // tab exports it and deep-merges it back on restore.
          preset: {
            id: 'bd-national',
            version: '1',
            appliedAt: '2026-03-01T00:00:00.000Z',
            appliedByUserId: USER_ID,
          },
        } as any,
      }),
      dataSource.getRepository(School).create({
        id: TENANT_B,
        name: 'Roundtrip Test School B (empty)',
        slug: `roundtrip-b-${TENANT_B.slice(0, 8)}`,
      }),
    ]);

    // A user whose password hash must never appear in workbook bytes —
    // referenced from the fee chain below (issued_by / received_by) so it
    // is exercised by a real tab, not planted in isolation.
    await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        id: USER_ID,
        email: `roundtrip-610-${USER_ID.slice(0, 8)}@test.com`,
        full_name: 'Roundtrip Test Admin',
        password_hash: SEEDED_PASSWORD_HASH,
      }),
    );

    await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        id: OPERATOR_ID,
        email: `roundtrip-610-op-${OPERATOR_ID.slice(0, 8)}@test.com`,
        full_name: 'Roundtrip Restore Operator',
        password_hash: 'not-the-asserted-hash',
      }),
    );

    // The `users` tab loads tenant members via `user_tenants` (see
    // `users.tab.ts`'s `load`), so without this membership the user exports
    // as zero rows and the password-hash leak assertion below proves
    // nothing — the hash would be absent simply because the user was.
    await dataSource.getRepository(UserTenant).save(
      dataSource.getRepository(UserTenant).create({
        user_id: USER_ID,
        tenant_id: TENANT_A,
        role: UserRole.ADMIN,
      }),
    );

    // [36.4.5] Staff HR record for USER_ID (already a tenant-A ADMIN member
    // above), so the new `staff_profiles` tab is exercised rather than
    // exported empty, plus one attendance day/mark and one leave
    // policy/request built on top of it.
    const staffProfile = await dataSource.getRepository(StaffProfile).save(
      dataSource.getRepository(StaffProfile).create({
        user_id: USER_ID,
        tenant_id: TENANT_A,
        employee_id: 'RT-EMP-0001',
        joining_date: new Date('2024-01-10'),
      }),
    );

    const staffAttendanceSession = await dataSource.getRepository(StaffAttendanceSession).save(
      dataSource.getRepository(StaffAttendanceSession).create({
        tenant_id: TENANT_A,
        date: '2026-03-01',
      }),
    );

    await dataSource.getRepository(StaffAttendanceRecord).save(
      dataSource.getRepository(StaffAttendanceRecord).create({
        tenant_id: TENANT_A,
        session_id: staffAttendanceSession.id,
        staff_profile_id: staffProfile.id,
        status: AttendanceStatus.PRESENT,
        source: AttendanceSource.TEACHER,
      }),
    );

    await dataSource.getRepository(LeavePolicy).save(
      dataSource.getRepository(LeavePolicy).create({
        tenant_id: TENANT_A,
        leave_type: LeaveType.CASUAL,
        annual_quota_days: null, // [52.1.6] NULL = unlimited must survive the round trip as an empty cell
      }),
    );

    // [52.1.6] One application with a SUBMITTED event, a role tag and an
    // attachment; the APPROVED leave record below points at it.
    const application = await dataSource.getRepository(Application).save(
      dataSource.getRepository(Application).create({
        tenant_id: TENANT_A,
        type: ApplicationType.STAFF_LEAVE,
        status: ApplicationStatus.APPROVED,
        source: ApplicationSource.APP,
        serial_year: 2026,
        serial_no: 1,
        subject_staff_profile_id: staffProfile.id,
        applicant_user_id: USER_ID,
        payload: {
          leave_type: 'CASUAL',
          start_date: '2026-03-20',
          end_date: '2026-03-20',
          reason: 'Roundtrip',
        },
        letter_text: 'Roundtrip letter',
        letter_locale: 'en',
      }),
    );
    await dataSource.getRepository(ApplicationEvent).save(
      dataSource.getRepository(ApplicationEvent).create({
        tenant_id: TENANT_A,
        application_id: application.id,
        actor_user_id: USER_ID,
        kind: ApplicationEventKind.SUBMITTED,
        step: 0,
        data: { via: 'roundtrip' },
        created_at: new Date('2026-03-01T09:00:00.000Z'),
      }),
    );
    await dataSource.getRepository(ApplicationTag).save(
      dataSource.getRepository(ApplicationTag).create({
        tenant_id: TENANT_A,
        application_id: application.id,
        role: 'ADMIN',
        created_by_user_id: USER_ID,
      }),
    );
    await dataSource.getRepository(ApplicationAttachment).save(
      dataSource.getRepository(ApplicationAttachment).create({
        tenant_id: TENANT_A,
        application_id: application.id,
        storage_key: `tenants/${TENANT_A}/applications/${randomUUID()}.pdf`,
        file_name: 'proof.pdf',
        mime_type: 'application/pdf',
        size_bytes: 1234,
        uploaded_by_user_id: USER_ID,
      }),
    );

    await dataSource.getRepository(LeaveRecord).save(
      dataSource.getRepository(LeaveRecord).create({
        tenant_id: TENANT_A,
        staff_profile_id: staffProfile.id,
        leave_type: LeaveType.CASUAL,
        start_date: '2026-03-10',
        end_date: '2026-03-11',
        days: 2,
        status: LeaveStatus.APPROVED,
        reason: 'Roundtrip fixture leave request',
        approved_by: USER_ID,
        application_id: application.id,
        decided_at: new Date('2026-03-05'),
      }),
    );
    // D31: an earlier, CANCELLED leave for the very same dates stays in the ledger. The two
    // rows must not collide on the leave_records natural key.
    const cancelledApplication = await dataSource.getRepository(Application).save(
      dataSource.getRepository(Application).create({
        tenant_id: TENANT_A,
        type: ApplicationType.STAFF_LEAVE,
        status: ApplicationStatus.CANCELLED,
        source: ApplicationSource.APP,
        serial_year: 2026,
        serial_no: 2,
        subject_staff_profile_id: staffProfile.id,
        applicant_user_id: USER_ID,
        payload: { leave_type: 'CASUAL', start_date: '2026-03-10', end_date: '2026-03-11' },
        letter_text: 'Roundtrip cancelled letter',
        letter_locale: 'en',
      }),
    );
    await dataSource.getRepository(LeaveRecord).save(
      dataSource.getRepository(LeaveRecord).create({
        tenant_id: TENANT_A,
        staff_profile_id: staffProfile.id,
        leave_type: LeaveType.CASUAL,
        start_date: '2026-03-10',
        end_date: '2026-03-11',
        days: 2,
        status: LeaveStatus.CANCELLED,
        reason: 'Roundtrip fixture cancelled leave',
        approved_by: USER_ID,
        application_id: cancelledApplication.id,
        decided_at: new Date('2026-03-04'),
      }),
    );

    // Small, deterministic student roster (C2: ensureDemoStudents seeds
    // people/academics tabs only — no fee/payment helper exists to reuse).
    await ensureDemoStudents(
      {
        academicYearRepository: dataSource.getRepository(AcademicYear),
        classRepository: dataSource.getRepository(Class),
        classSectionRepository: dataSource.getRepository(ClassSection),
        studentRepository: dataSource.getRepository(Student),
        guardianRepository: dataSource.getRepository(Guardian),
      },
      TENANT_A,
      // Matches the `organisation: DEMO_ORGANISATION` set on TENANT_A's
      // `School.settings` above (:381).
      DEMO_ORGANISATION,
    );

    const year = await dataSource
      .getRepository(AcademicYear)
      .findOneOrFail({ where: { tenant_id: TENANT_A } });
    const klass = await dataSource
      .getRepository(Class)
      .findOneOrFail({ where: { tenant_id: TENANT_A } });
    const section = await dataSource
      .getRepository(ClassSection)
      .findOneOrFail({ where: { tenant_id: TENANT_A, class_id: klass.id } });
    const student = await dataSource
      .getRepository(Student)
      .findOneOrFail({ where: { tenant_id: TENANT_A } });

    // `ensureDemoStudents` already creates an ACTIVE enrollment for this
    // student (unique `IDX_enr_active_student_year`); the `enrollments` tab
    // (which resolves student, class, section and academic year purely by
    // natural key) is exercised through that one, no extra insert needed.

    // Minimal fee chain (C2): one FeeStructure -> one StudentFee -> one
    // Invoice -> one Payment -> one PaymentAllocation, enough to make
    // `fees/*` tabs non-empty (and their `dependsOn` order meaningful)
    // without taxing the 90s CI budget.
    const feeStructure = await dataSource.getRepository(FeeStructure).save(
      dataSource.getRepository(FeeStructure).create({
        fee_type: FeeType.MONTHLY_TUITION,
        name: 'Tuition - January',
        amount: 1500,
        class_id: klass.id,
        academic_year_id: year.id,
        section_id: null,
        tenant_id: TENANT_A,
      }),
    );

    const studentFee = await dataSource.getRepository(StudentFee).save(
      dataSource.getRepository(StudentFee).create({
        student_id: student.id,
        academic_year_id: year.id,
        fee_structure_id: feeStructure.id,
        // 16.1.3: `month`/`year` are generated from `period_start`.
        period_start: new Date(Date.UTC(2026, 0, 1)),
        total_amount: 1500,
        paid_amount: 1500,
        discount_amount: 0,
        status: FeeStatus.PAID,
        due_date: '2026-01-10',
      }),
    );

    // [16.5.1] Payment created before the invoice it backs: `Invoice`
    // now carries `payment_id`, and once an invoice's status leaves DRAFT
    // the D21 trigger blocks any later UPDATE to that column, so it must
    // be set at INSERT time.
    const payment = await dataSource.getRepository(Payment).save(
      dataSource.getRepository(Payment).create({
        student_id: student.id,
        total_amount: 1500,
        payment_method: PaymentMethod.CASH,
        payment_status: PaymentStatus.SUCCESS,
        transaction_reference: null,
        remarks: null,
        received_by_user_id: USER_ID,
        invoice_id: null,
        payment_date: new Date('2026-01-05T00:00:00.000Z'),
        tenant_id: TENANT_A,
      }),
    );

    // [16.5.1] `Invoice.snapshot` replaces `line_items`.
    const invoice = await dataSource.getRepository(Invoice).save(
      dataSource.getRepository(Invoice).create({
        invoice_number: `INV-2026-${TENANT_A.slice(0, 8)}`,
        tenant_id: TENANT_A,
        kind: InvoiceKind.INVOICE,
        student_id: student.id,
        payment_id: payment.id,
        total_amount: 1500,
        tax_amount: 0,
        discount_amount: 0,
        status: InvoiceStatus.PAID,
        issued_date: '2026-01-05',
        due_date: '2026-01-10',
        snapshot: {
          issuer: { name: 'Fixture School', captured_at: '2026-01-05T00:00:00.000Z' },
          students: [
            {
              id: student.id,
              full_name: 'Fixture Student',
              registration_number: 'REG-FIXTURE',
              class_name: null,
              lines: [
                {
                  fee_name: 'Tuition - January',
                  period_label: '2026-01',
                  amount: 1500,
                  discount: 0,
                  paid_this_time: 1500,
                  balance_after: 0,
                },
              ],
            },
          ],
          totals: {
            billed: 1500,
            discount: 0,
            paid: 1500,
            change: 0,
            wallet_used: 0,
            wallet_added: 0,
          },
          payment: {
            method: PaymentMethod.CASH,
            reference: null,
            received_by_name: null,
            payment_date: '2026-01-05',
          },
        },
        issued_by_user_id: USER_ID,
        notes: null,
      }),
    );

    // Back-link the payment to the invoice it produced. `Payment` carries
    // no immutability trigger, so a plain UPDATE is fine here.
    await dataSource.getRepository(Payment).update({ id: payment.id }, { invoice_id: invoice.id });

    await dataSource.getRepository(PaymentAllocation).save(
      dataSource.getRepository(PaymentAllocation).create({
        payment_id: payment.id,
        student_fee_id: studentFee.id,
        allocated_amount: 1500,
        allocation_type: PaymentAllocationType.CURRENT,
        notes: null,
      }),
    );

    // One grading scale carrying `revision` above 1 (D6: restore must
    // preserve it, not reset it to the entity's `default: 1`), plus two
    // bands — one with a real `gpa`, one with `gpa: null` (D4: a letter-only
    // band never computes one) — so both cases hit the round trip.
    const scale = await dataSource.getRepository(GradingScale).save(
      dataSource.getRepository(GradingScale).create({
        tenant_id: TENANT_A,
        academic_year_id: year.id,
        class_id: null,
        name: 'BD NCTB',
        revision: 3,
      }),
    );
    await dataSource.getRepository(GradingBand).save([
      dataSource.getRepository(GradingBand).create({
        tenant_id: TENANT_A,
        scale_id: scale.id,
        percent_from: 80,
        percent_to: 100,
        grade: 'A+',
        gpa: '5.00',
        is_fail: false,
        sequence: 1,
        comment: null,
      }),
      dataSource.getRepository(GradingBand).create({
        tenant_id: TENANT_A,
        scale_id: scale.id,
        percent_from: 0,
        percent_to: 32,
        grade: 'F',
        gpa: null,
        is_fail: true,
        sequence: 2,
        comment: null,
      }),
    ]);
    // --- Epic 21.0 (class routine/timetable): [21.11.1] round-trip
    // coverage. Exercises the naive-codec traps a plain flatten would miss:
    // a biweekly slot (recurrence_offset = 1), a monthly slot on the last
    // occurrence (offset = -1), a co-taught slot (two `routine_slot_teachers`
    // rows), a superseded slot (`valid_to` set), and a cancellation
    // substitution with a null substitute teacher.
    const secondSection = await dataSource
      .getRepository(ClassSection)
      .findOneOrFail({ where: { tenant_id: TENANT_A, class_id: klass.id, section_name: 'B' } });

    const routineSubject = await dataSource.getRepository(Subject).save(
      dataSource.getRepository(Subject).create({
        name_en: 'Mathematics',
        code: 'MATH',
        tenant_id: TENANT_A,
      }),
    );

    const teacherUserOne = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        email: `roundtrip-610-teacher1-${TENANT_A.slice(0, 8)}@test.com`,
        full_name: 'Roundtrip Teacher One',
        password_hash: 'not-the-asserted-hash',
      }),
    );
    const teacherUserTwo = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        email: `roundtrip-610-teacher2-${TENANT_A.slice(0, 8)}@test.com`,
        full_name: 'Roundtrip Teacher Two',
        password_hash: 'not-the-asserted-hash',
      }),
    );
    // `users` tab loads members via `user_tenants` (see users.tab.ts's
    // `load`) — a teacher's User needs the same membership row admin/
    // operator got above, or it exports as zero rows.
    await dataSource
      .getRepository(UserTenant)
      .save([
        dataSource
          .getRepository(UserTenant)
          .create({ user_id: teacherUserOne.id, tenant_id: TENANT_A, role: UserRole.TEACHER }),
        dataSource
          .getRepository(UserTenant)
          .create({ user_id: teacherUserTwo.id, tenant_id: TENANT_A, role: UserRole.TEACHER }),
      ]);

    // [24.4.1] One member per new built-in role: the `users` tab must carry
    // each role through export -> restore (asserted after the re-export).
    for (const role of NEW_ROLES) {
      const u = await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `roundtrip-2441-${role.toLowerCase()}-${TENANT_A.slice(0, 8)}@test.com`,
          full_name: `Roundtrip ${role}`,
          password_hash: 'not-the-asserted-hash',
        }),
      );
      await dataSource
        .getRepository(UserTenant)
        .save(
          dataSource.getRepository(UserTenant).create({ user_id: u.id, tenant_id: TENANT_A, role }),
        );
    }

    const teacherOne = await dataSource.getRepository(Teacher).save(
      dataSource.getRepository(Teacher).create({
        user_id: teacherUserOne.id,
        employee_id: `EMP-610-1-${TENANT_A.slice(0, 6)}`,
        designations: [TeacherDesignation.SUBJECT_TEACHER],
        tenant_id: TENANT_A,
      }),
    );
    const teacherTwo = await dataSource.getRepository(Teacher).save(
      dataSource.getRepository(Teacher).create({
        user_id: teacherUserTwo.id,
        employee_id: `EMP-610-2-${TENANT_A.slice(0, 6)}`,
        designations: [TeacherDesignation.SUBJECT_TEACHER],
        tenant_id: TENANT_A,
      }),
    );

    // [58.0.02] The same person also teaches at tenant B (one Teacher + StaffProfile per
    // school). Tenant A's export must not carry it. (Step 1b's reset wipes it again, so this
    // covers export isolation only, not the restore.)
    await dataSource.getRepository(Teacher).save(
      dataSource.getRepository(Teacher).create({
        user_id: teacherUserOne.id,
        employee_id: `EMP-610-1-${TENANT_A.slice(0, 6)}`,
        designations: [TeacherDesignation.SUBJECT_TEACHER],
        tenant_id: TENANT_B,
      }),
    );

    // [47.x] teacher_assignments with all three roles: a CLASS_TEACHER, an
    // ASSISTANT beside it, a SUBJECT_TEACHER row, and an ASSISTANT on a
    // section that has no class teacher. Before the Role column an assistant
    // came back as CLASS_TEACHER (or failed UQ_tcs_section_class_teacher).
    const firstSection = await dataSource
      .getRepository(ClassSection)
      .findOneOrFail({ where: { tenant_id: TENANT_A, class_id: klass.id, section_name: 'A' } });
    const tcsRepo = dataSource.getRepository(TeacherClassSection);
    await tcsRepo.save([
      tcsRepo.create({
        tenant_id: TENANT_A,
        teacher_id: teacherOne.id,
        section_id: firstSection.id,
        subject_id: null,
        assignment_type: TeacherAssignmentType.CLASS_TEACHER,
      }),
      tcsRepo.create({
        tenant_id: TENANT_A,
        teacher_id: teacherTwo.id,
        section_id: firstSection.id,
        subject_id: null,
        assignment_type: TeacherAssignmentType.ASSISTANT_CLASS_TEACHER,
      }),
      tcsRepo.create({
        tenant_id: TENANT_A,
        teacher_id: teacherOne.id,
        section_id: firstSection.id,
        subject_id: routineSubject.id,
        assignment_type: TeacherAssignmentType.SUBJECT_TEACHER,
      }),
      tcsRepo.create({
        tenant_id: TENANT_A,
        teacher_id: teacherOne.id,
        section_id: secondSection.id,
        subject_id: null,
        assignment_type: TeacherAssignmentType.ASSISTANT_CLASS_TEACHER,
      }),
    ]);

    // [23.5] Wave-1 staff-HR tabs: reuses the real seed helper rather than
    // re-deriving its fixture here, same call `ensureDemoStudents` above
    // already makes for the student roster. Seeds one non-teaching staff
    // member (an accountant) with a full HR record, proving D1 (HR applies
    // to any staff role, not just teachers) round-trips.
    await ensureStaffHrDemoSeed(
      {
        userRepository: dataSource.getRepository(User),
        userTenantRepository: dataSource.getRepository(UserTenant),
        designationRepository: dataSource.getRepository(Designation),
        staffHrRecordRepository: dataSource.getRepository(StaffHrRecord),
        staffDesignationHistoryRepository: dataSource.getRepository(StaffDesignationHistory),
        staffFamilyMemberRepository: dataSource.getRepository(StaffFamilyMember),
        staffAddressRepository: dataSource.getRepository(StaffAddress),
        staffExperienceRepository: dataSource.getRepository(StaffExperience),
        staffEducationRepository: dataSource.getRepository(StaffEducation),
        staffTrainingRepository: dataSource.getRepository(StaffTraining),
        staffAchievementRepository: dataSource.getRepository(StaffAchievement),
        staffLanguageRepository: dataSource.getRepository(StaffLanguage),
      },
      { schoolId: TENANT_A },
    );

    // [23.7] `ensureStaffHrDemoSeed` no longer seeds a document row (a
    // storage_key with no backing object can't be downloaded); insert one
    // directly here instead, purely so `staff_documents` round-trips.
    const staffHrDemoUser = await dataSource
      .getRepository(User)
      .findOneOrFail({ where: { email: 'accounts.officer@demoschool.example' } });
    await dataSource.getRepository(StaffDocument).save(
      dataSource.getRepository(StaffDocument).create({
        tenant_id: TENANT_A,
        staff_user_id: staffHrDemoUser.id,
        document_type: StaffDocumentType.NID,
        storage_key: `tenants/${TENANT_A}/staff-documents/${staffHrDemoUser.id}/nid.pdf`,
        original_filename: 'nid-card.pdf',
        content_type: 'application/pdf',
      }),
    );

    // [32.3.10] Epic 32's print setup: one printer, two assets (artwork + font)
    // and one template with two published versions and a draft. The version
    // definitions and the draft point at the assets by id, which a restore
    // re-mints, so this proves the ids are remapped and not merely copied.
    const printer = await dataSource.getRepository(PrinterProfile).save(
      dataSource.getRepository(PrinterProfile).create({
        tenant_id: TENANT_A,
        name: 'Front office',
        printer_type: 'CARD',
        margin_top_mm: '0',
        margin_right_mm: '0',
        margin_bottom_mm: '0',
        margin_left_mm: '0',
        offset_x_mm: '1.5',
        offset_y_mm: '-0.5',
        scale: '1.005',
        duplex_order: 'INTERLEAVED',
        sheet_gap_mm: '2',
      }),
    );
    expect(printer.id).toBeTruthy();
    const artwork = await dataSource.getRepository(PrintAsset).save(
      dataSource.getRepository(PrintAsset).create({
        tenant_id: TENANT_A,
        asset_kind: 'ARTWORK',
        storage_key: `tenants/${TENANT_A}/print-assets/${randomUUID()}.png`,
        content_type: 'image/png',
        byte_size: 4096,
        width_px: 1011,
        height_px: 638,
        original_name: 'front.png',
      }),
    );
    const font = await dataSource.getRepository(PrintAsset).save(
      dataSource.getRepository(PrintAsset).create({
        tenant_id: TENANT_A,
        asset_kind: 'FONT',
        storage_key: `tenants/${TENANT_A}/print-assets/${randomUUID()}.woff2`,
        content_type: 'font/woff2',
        byte_size: 2048,
        font_family: 'Noto Sans Bengali',
        original_name: 'noto.woff2',
      }),
    );
    const printDefinition = (label: string) =>
      ({
        page: { widthMm: 85.6, heightMm: 54 },
        label,
        front: {
          background: { assetId: artwork.id, print: true },
          elements: [
            { id: 'name', type: 'TEXT', field: 'student.name', fontAssetId: font.id },
            { id: 'logo', type: 'IMAGE', assetId: artwork.id },
          ],
        },
      }) as never;
    const printTemplate = await dataSource.getRepository(PrintTemplate).save(
      dataSource.getRepository(PrintTemplate).create({
        tenant_id: TENANT_A,
        document_kind: 'STUDENT_ID_CARD',
        layout_kind: 'FIXED',
        name: 'Classic',
        is_default: true,
        batch_size: 50,
        draft: printDefinition('draft'),
      }),
    );
    const versionRepo = dataSource.getRepository(PrintTemplateVersion);
    await versionRepo.save(
      versionRepo.create({
        tenant_id: TENANT_A,
        template_id: printTemplate.id,
        version: 1,
        definition: printDefinition('v1'),
      }),
    );
    const secondVersion = await versionRepo.save(
      versionRepo.create({
        tenant_id: TENANT_A,
        template_id: printTemplate.id,
        version: 2,
        definition: printDefinition('v2'),
      }),
    );
    await dataSource
      .getRepository(PrintTemplate)
      .update({ id: printTemplate.id }, { current_version_id: secondVersion.id });

    // [23.0, thread #5] Neither `staff_training` nor `staff_achievements`
    // has a DB unique constraint on its natural key, so real data can carry
    // two rows with the same one (e.g. two trainings with the same title
    // at the same institution). Insert a genuine duplicate of each here,
    // via repo (not `ensureStaffHrDemoSeed`, which de-dupes by title) so
    // this round-trip proves ValidationService's `allowDuplicateKeys` path
    // for real, not just in validation.service.spec.ts's fakes.
    await dataSource.getRepository(StaffTraining).save([
      dataSource.getRepository(StaffTraining).create({
        tenant_id: TENANT_A,
        staff_user_id: staffHrDemoUser.id,
        title: 'First Aid',
        institution: 'Red Crescent',
        from_date: '2024-01-01',
      }),
      dataSource.getRepository(StaffTraining).create({
        tenant_id: TENANT_A,
        staff_user_id: staffHrDemoUser.id,
        title: 'First Aid',
        institution: 'Red Crescent',
        from_date: '2025-01-01',
      }),
    ]);
    await dataSource.getRepository(StaffAchievement).save([
      dataSource.getRepository(StaffAchievement).create({
        tenant_id: TENANT_A,
        staff_user_id: staffHrDemoUser.id,
        title: 'Best Employee',
        date: '2024-06-01',
      }),
      dataSource.getRepository(StaffAchievement).create({
        tenant_id: TENANT_A,
        staff_user_id: staffHrDemoUser.id,
        title: 'Best Employee',
        date: '2025-06-01',
      }),
    ]);

    const shift = await dataSource.getRepository(Shift).save(
      dataSource.getRepository(Shift).create({
        name: 'Morning',
        day_starts_at: '08:00:00',
        day_ends_at: '13:30:00',
        sequence: 1,
        tenant_id: TENANT_A,
      }),
    );

    // Six period slots, including one BREAK ("Lunch") — the seed spec's own
    // shape (D8/D10), reused here for the round-trip fixture.
    const periodDefs: Array<{
      sequence: number;
      kind: PeriodSlotKind;
      name: string | null;
      starts_at: string;
      ends_at: string;
    }> = [
      {
        sequence: 1,
        kind: PeriodSlotKind.CLASS,
        name: null,
        starts_at: '08:00:00',
        ends_at: '08:40:00',
      },
      {
        sequence: 2,
        kind: PeriodSlotKind.CLASS,
        name: null,
        starts_at: '08:40:00',
        ends_at: '09:20:00',
      },
      {
        sequence: 3,
        kind: PeriodSlotKind.CLASS,
        name: null,
        starts_at: '09:20:00',
        ends_at: '10:00:00',
      },
      {
        sequence: 4,
        kind: PeriodSlotKind.BREAK,
        name: 'Lunch',
        starts_at: '10:00:00',
        ends_at: '10:30:00',
      },
      {
        sequence: 5,
        kind: PeriodSlotKind.CLASS,
        name: null,
        starts_at: '10:30:00',
        ends_at: '11:10:00',
      },
      {
        sequence: 6,
        kind: PeriodSlotKind.CLASS,
        name: null,
        starts_at: '11:10:00',
        ends_at: '11:50:00',
      },
    ];
    const periodSlots = await dataSource
      .getRepository(PeriodSlot)
      .save(
        periodDefs.map((p) =>
          dataSource
            .getRepository(PeriodSlot)
            .create({ ...p, shift_id: shift.id, tenant_id: TENANT_A }),
        ),
      );

    const room = await dataSource.getRepository(Room).save(
      dataSource.getRepository(Room).create({
        building: 'Building A',
        room_no: '204',
        capacity: 40,
        tenant_id: TENANT_A,
      }),
    );

    const routine = await dataSource.getRepository(Routine).save(
      dataSource.getRepository(Routine).create({
        academic_year_id: year.id,
        name: 'Main routine',
        state: RoutineState.PUBLISHED,
        published_at: new Date('2026-01-01T00:00:00.000Z'),
        tenant_id: TENANT_A,
      }),
    );

    // A superseded row: this slot ended, and a fresh row (created below)
    // covers the same section/period/weekday from the day after.
    const supersededSlot = await dataSource.getRepository(RoutineSlot).save(
      dataSource.getRepository(RoutineSlot).create({
        routine_id: routine.id,
        section_id: section.id,
        period_slot_id: periodSlots[0]!.id,
        weekday: 1,
        subject_id: routineSubject.id,
        room_id: room.id,
        recurrence: SlotRecurrence.WEEKLY,
        recurrence_offset: 0,
        valid_from: '2026-01-01',
        valid_to: '2026-02-01',
        tenant_id: TENANT_A,
      }),
    );

    const currentSlot = await dataSource.getRepository(RoutineSlot).save(
      dataSource.getRepository(RoutineSlot).create({
        routine_id: routine.id,
        section_id: section.id,
        period_slot_id: periodSlots[0]!.id,
        weekday: 1,
        subject_id: routineSubject.id,
        room_id: room.id,
        recurrence: SlotRecurrence.WEEKLY,
        recurrence_offset: 0,
        valid_from: '2026-02-02',
        valid_to: null,
        tenant_id: TENANT_A,
      }),
    );

    // Biweekly slot, occurring on the second week of the cycle.
    const biweeklySlot = await dataSource.getRepository(RoutineSlot).save(
      dataSource.getRepository(RoutineSlot).create({
        routine_id: routine.id,
        section_id: section.id,
        period_slot_id: periodSlots[1]!.id,
        weekday: 2,
        subject_id: routineSubject.id,
        room_id: null,
        recurrence: SlotRecurrence.BIWEEKLY,
        recurrence_offset: 1,
        valid_from: '2026-01-01',
        valid_to: null,
        tenant_id: TENANT_A,
      }),
    );

    // Monthly slot on the last occurrence of the cycle.
    const monthlySlot = await dataSource.getRepository(RoutineSlot).save(
      dataSource.getRepository(RoutineSlot).create({
        routine_id: routine.id,
        section_id: section.id,
        period_slot_id: periodSlots[2]!.id,
        weekday: 3,
        subject_id: routineSubject.id,
        room_id: null,
        recurrence: SlotRecurrence.MONTHLY,
        recurrence_offset: -1,
        valid_from: '2026-01-01',
        valid_to: null,
        tenant_id: TENANT_A,
      }),
    );

    // Co-taught slot, second section: two teachers on the same slot.
    const coTaughtSlot = await dataSource.getRepository(RoutineSlot).save(
      dataSource.getRepository(RoutineSlot).create({
        routine_id: routine.id,
        section_id: secondSection.id,
        period_slot_id: periodSlots[4]!.id,
        weekday: 1,
        subject_id: routineSubject.id,
        room_id: room.id,
        recurrence: SlotRecurrence.WEEKLY,
        recurrence_offset: 0,
        valid_from: '2026-01-01',
        valid_to: null,
        tenant_id: TENANT_A,
      }),
    );

    await dataSource.getRepository(RoutineSlotTeacher).save([
      dataSource.getRepository(RoutineSlotTeacher).create({
        routine_slot_id: currentSlot.id,
        teacher_id: teacherOne.id,
        tenant_id: TENANT_A,
      }),
      dataSource.getRepository(RoutineSlotTeacher).create({
        routine_slot_id: coTaughtSlot.id,
        teacher_id: teacherOne.id,
        tenant_id: TENANT_A,
      }),
      dataSource.getRepository(RoutineSlotTeacher).create({
        routine_slot_id: coTaughtSlot.id,
        teacher_id: teacherTwo.id,
        tenant_id: TENANT_A,
      }),
      dataSource.getRepository(RoutineSlotTeacher).create({
        routine_slot_id: biweeklySlot.id,
        teacher_id: teacherOne.id,
        tenant_id: TENANT_A,
      }),
      dataSource.getRepository(RoutineSlotTeacher).create({
        routine_slot_id: monthlySlot.id,
        teacher_id: teacherOne.id,
        tenant_id: TENANT_A,
      }),
      dataSource.getRepository(RoutineSlotTeacher).create({
        routine_slot_id: supersededSlot.id,
        teacher_id: teacherOne.id,
        tenant_id: TENANT_A,
      }),
    ]);

    // Cancellation: `is_cancelled = true`, `substitute_teacher_id = null`.
    await dataSource.getRepository(RoutineSubstitution).save(
      dataSource.getRepository(RoutineSubstitution).create({
        routine_slot_id: currentSlot.id,
        date: '2026-02-09',
        substitute_teacher_id: null,
        is_cancelled: true,
        reason: 'Teacher on leave, period cancelled outright',
        created_by: USER_ID,
        tenant_id: TENANT_A,
      }),
    );

    await dataSource.getRepository(RoutineChangeRequest).save(
      dataSource.getRepository(RoutineChangeRequest).create({
        routine_slot_id: currentSlot.id,
        requested_by: USER_ID,
        note: 'Requesting a swap with the next free period',
        state: ChangeRequestState.OPEN,
        resolved_by: null,
        resolved_at: null,
        resolution_note: null,
        tenant_id: TENANT_A,
      }),
    );

    // --- Exams/marks/results spine (19.10.1, #906) -----------------------
    // Two students so `marks` carries two rows against the same component,
    // one PRESENT and one ABSENT (D10).
    const students = await dataSource
      .getRepository(Student)
      .find({ where: { tenant_id: TENANT_A }, take: 2 });
    expect(
      students.length,
      'fixture needs at least 2 students for the marks case',
    ).toBeGreaterThanOrEqual(2);
    const [studentOne, studentTwo] = students;

    const subject = await dataSource.getRepository(Subject).save(
      dataSource.getRepository(Subject).create({
        tenant_id: TENANT_A,
        name_en: 'Mathematics',
        name_bn: 'গণিত',
        code: `MATH-${TENANT_A.slice(0, 8)}`,
      }),
    );

    const classSubject = await dataSource.getRepository(ClassSubject).save(
      dataSource.getRepository(ClassSubject).create({
        tenant_id: TENANT_A,
        class_id: klass.id,
        subject_id: subject.id,
        academic_year_id: year.id,
        group_name: 'Science',
      }),
    );

    // [35.1.10] Two class subjects in choice group 'Religion' + one pick
    // (choice_group on the pick is trigger-filled and must round-trip).
    const religionSubjects = await dataSource.getRepository(Subject).save(
      ['ISL', 'HIN'].map((c) =>
        dataSource.getRepository(Subject).create({
          tenant_id: TENANT_A,
          name_en: `Religion ${c}`,
          name_bn: `ধর্ম ${c}`,
          code: `REL-${c}-${TENANT_A.slice(0, 8)}`,
        }),
      ),
    );
    const religionClassSubjects = await dataSource.getRepository(ClassSubject).save(
      religionSubjects.map((rs) =>
        dataSource.getRepository(ClassSubject).create({
          tenant_id: TENANT_A,
          class_id: klass.id,
          subject_id: rs.id,
          academic_year_id: year.id,
          choice_group: 'Religion',
        }),
      ),
    );
    await dataSource.getRepository(StudentSubjectChoice).save(
      dataSource.getRepository(StudentSubjectChoice).create({
        tenant_id: TENANT_A,
        student_id: studentTwo.id,
        class_subject_id: religionClassSubjects[0].id,
        academic_year_id: year.id,
        is_fourth: false,
      }),
    );

    // [35.1.5] One template with two component lines (different subject
    // codes, same class grade), exercising both new tabs.
    const examTemplate = await dataSource.getRepository(ExamTemplate).save(
      dataSource.getRepository(ExamTemplate).create({
        tenant_id: TENANT_A,
        name: 'Roundtrip Term Template',
        kind: ExamKind.TERM,
      }),
    );
    await dataSource.getRepository(ExamTemplateComponent).save([
      dataSource.getRepository(ExamTemplateComponent).create({
        tenant_id: TENANT_A,
        template_id: examTemplate.id,
        class_grade: 6,
        subject_code: 'MATH',
        sequence: 1,
        name: 'Written',
        kind: ExamComponentKind.WRITTEN,
        full_marks: '70.00',
        pass_marks: '23.00',
      }),
      dataSource.getRepository(ExamTemplateComponent).create({
        tenant_id: TENANT_A,
        template_id: examTemplate.id,
        class_grade: 6,
        subject_code: 'MATH',
        sequence: 2,
        name: 'MCQ',
        kind: ExamComponentKind.MCQ,
        full_marks: '30.00',
        pass_marks: '10.00',
      }),
    ]);
    // A deleted template whose line is still in the table: must be skipped,
    // not crash the export (its template has no natural key to export).
    const deletedTemplate = await dataSource.getRepository(ExamTemplate).save(
      dataSource.getRepository(ExamTemplate).create({
        tenant_id: TENANT_A,
        name: 'Deleted Template',
        kind: ExamKind.TERM,
      }),
    );
    await dataSource.getRepository(ExamTemplateComponent).save(
      dataSource.getRepository(ExamTemplateComponent).create({
        tenant_id: TENANT_A,
        template_id: deletedTemplate.id,
        class_grade: 6,
        subject_code: 'MATH',
        sequence: 1,
        name: 'Written',
        kind: ExamComponentKind.WRITTEN,
        full_marks: '70.00',
        pass_marks: '23.00',
      }),
    );
    await dataSource.getRepository(ExamTemplate).softDelete({ id: deletedTemplate.id });

    const exam = await dataSource.getRepository(Exam).save(
      dataSource.getRepository(Exam).create({
        tenant_id: TENANT_A,
        academic_year_id: year.id,
        class_id: klass.id,
        academic_term_id: null,
        name: 'First Term Exam',
        kind: ExamKind.TERM,
        status: ExamStatus.PROCESSED,
        published_at: null,
        mark_entry_deadline: '2026-10-11',
      }),
    );

    const component = await dataSource.getRepository(ExamComponent).save(
      dataSource.getRepository(ExamComponent).create({
        tenant_id: TENANT_A,
        exam_id: exam.id,
        subject_id: subject.id,
        name: 'Written',
        kind: ExamComponentKind.WRITTEN,
        source: ExamComponentSource.MANUAL,
        full_marks: '100.00',
        pass_marks: '33.00',
        sequence: 1,
      }),
    );

    await dataSource.getRepository(MarkGrid).save(
      dataSource.getRepository(MarkGrid).create({
        tenant_id: TENANT_A,
        exam_id: exam.id,
        section_id: section.id,
        subject_id: subject.id,
        state: MarkGridState.SUBMITTED,
        submitted_by: USER_ID,
        submitted_at: new Date('2026-02-01T00:00:00.000Z'),
      }),
    );

    // D10: a PRESENT mark carries a value; an ABSENT mark's `value` must be
    // (and must round-trip as) `null` — never a coerced zero.
    await dataSource.getRepository(Mark).save([
      dataSource.getRepository(Mark).create({
        tenant_id: TENANT_A,
        exam_id: exam.id,
        student_id: studentOne.id,
        subject_id: subject.id,
        component_id: component.id,
        value: '78.50',
        status: MarkStatus.PRESENT,
        entered_by: USER_ID,
      }),
      dataSource.getRepository(Mark).create({
        tenant_id: TENANT_A,
        exam_id: exam.id,
        student_id: studentTwo.id,
        subject_id: subject.id,
        component_id: component.id,
        value: null,
        status: MarkStatus.ABSENT,
        entered_by: USER_ID,
      }),
    ]);

    // D19: a published result pins the scale's revision and the rule
    // version that produced it — the round trip must preserve both exactly.
    const result = await dataSource.getRepository(Result).save(
      dataSource.getRepository(Result).create({
        tenant_id: TENANT_A,
        exam_id: exam.id,
        student_id: studentOne.id,
        total_marks: '78.50',
        gpa: '4.50',
        grade: 'A',
        position: 1,
        // [788] section snapshot at compute — round-trip coverage for
        // `results.tab.ts`'s new `section`/`section_position` columns.
        section_id: section.id,
        section_position: 1,
        is_fail: false,
        grading_scale_id: scale.id,
        grading_scale_revision: scale.revision,
        rule_version: 'nctb-2026.1',
        computed_at: new Date('2026-02-10T00:00:00.000Z'),
        published_at: new Date('2026-02-11T00:00:00.000Z'),
      }),
    );

    await dataSource.getRepository(ResultSubject).save(
      dataSource.getRepository(ResultSubject).create({
        tenant_id: TENANT_A,
        result_id: result.id,
        subject_id: subject.id,
        obtained: '78.50',
        grade: 'A',
        gpa: '4.50',
        is_fail: false,
        is_fourth_subject: false,
      }),
    );

    await dataSource.getRepository(StudentSubjectChoice).save(
      dataSource.getRepository(StudentSubjectChoice).create({
        tenant_id: TENANT_A,
        student_id: studentOne.id,
        class_subject_id: classSubject.id,
        academic_year_id: year.id,
        is_fourth: true,
      }),
    );

    // [19.11.1] exam_schedules — one row with a venue, one with a null
    // venue, so the round trip covers the nullable column explicitly.
    await dataSource.getRepository(ExamSchedule).save([
      dataSource.getRepository(ExamSchedule).create({
        tenant_id: TENANT_A,
        exam_id: exam.id,
        subject_id: subject.id,
        date: '2026-02-05',
        starts_at: '09:00:00',
        ends_at: '11:00:00',
        venue: 'Main Hall',
      }),
    ]);
    const secondSubject = await dataSource.getRepository(Subject).save(
      dataSource.getRepository(Subject).create({
        tenant_id: TENANT_A,
        name_en: 'English',
        name_bn: 'ইংরেজি',
        code: `ENG-${TENANT_A.slice(0, 8)}`,
      }),
    );
    await dataSource.getRepository(ExamSchedule).save([
      dataSource.getRepository(ExamSchedule).create({
        tenant_id: TENANT_A,
        exam_id: exam.id,
        subject_id: secondSubject.id,
        date: '2026-02-06',
        starts_at: '09:00:00',
        ends_at: '11:00:00',
        venue: null,
      }),
    ]);
    // [22.3.6] Homework/syllabus fixture: one Subject, one Homework, one
    // section-wide HomeworkAssignment, one HomeworkSubmission (DONE) and
    // one SyllabusTopic — enough to make all four new workbook tabs
    // non-empty rather than trivially-equal-because-empty.
    const homeworkSubject = await dataSource.getRepository(Subject).save(
      dataSource.getRepository(Subject).create({
        tenant_id: TENANT_A,
        code: `RT-${TENANT_A.slice(0, 6)}`,
        name_en: 'Roundtrip Math',
        name_bn: 'রাউন্ডট্রিপ গণিত',
      }),
    );

    const homework = await dataSource.getRepository(Homework).save(
      dataSource.getRepository(Homework).create({
        tenant_id: TENANT_A,
        title: 'Roundtrip Homework',
        description: null,
        subject_id: homeworkSubject.id,
        class_id: klass.id,
        grading_mode: HomeworkGradingMode.TICK,
        attachments: [],
      }),
    );

    const homeworkAssignment = await dataSource.getRepository(HomeworkAssignment).save(
      dataSource.getRepository(HomeworkAssignment).create({
        tenant_id: TENANT_A,
        homework_id: homework.id,
        section_id: section.id,
        student_id: null,
        assigned_date: '2026-01-10',
        due_date: '2026-01-20',
        status: HomeworkAssignmentStatus.ACTIVE,
      }),
    );

    await dataSource.getRepository(HomeworkSubmission).save(
      dataSource.getRepository(HomeworkSubmission).create({
        tenant_id: TENANT_A,
        assignment_id: homeworkAssignment.id,
        student_id: student.id,
        status: HomeworkSubmissionStatus.DONE,
        marks: null,
        attachments: [],
      }),
    );

    await dataSource.getRepository(SyllabusTopic).save(
      dataSource.getRepository(SyllabusTopic).create({
        tenant_id: TENANT_A,
        class_id: klass.id,
        subject_id: homeworkSubject.id,
        name: 'Roundtrip Topic',
        description: null,
        sequence: 1,
        status: SyllabusTopicStatus.DONE,
      }),
    );

    // [34.1.4] Programs fixture: one Program with two milestones, one
    // ProgramEnrollment, and one MilestoneAchievement (with `recorded_by`
    // set) — enough to make all four new workbook tabs non-empty.
    const program = await dataSource.getRepository(Program).save(
      dataSource.getRepository(Program).create({
        tenant_id: TENANT_A,
        name: 'Roundtrip Hifz',
        description: null,
        is_active: true,
        show_on_report_card: true,
      }),
    );
    const [milestoneOne, milestoneTwo] = await dataSource.getRepository(ProgramMilestone).save([
      dataSource.getRepository(ProgramMilestone).create({
        tenant_id: TENANT_A,
        program_id: program.id,
        name: 'Para 1',
        description: null,
        sequence: 1,
      }),
      dataSource.getRepository(ProgramMilestone).create({
        tenant_id: TENANT_A,
        program_id: program.id,
        name: 'Para 2',
        description: null,
        sequence: 2,
      }),
    ]);
    const programEnrollment = await dataSource.getRepository(ProgramEnrollment).save(
      dataSource.getRepository(ProgramEnrollment).create({
        tenant_id: TENANT_A,
        program_id: program.id,
        student_id: student.id,
        started_on: '2026-01-05',
        ended_on: null,
        status: ProgramEnrollmentStatus.ACTIVE,
      }),
    );
    await dataSource.getRepository(MilestoneAchievement).save(
      dataSource.getRepository(MilestoneAchievement).create({
        tenant_id: TENANT_A,
        program_id: program.id,
        enrollment_id: programEnrollment.id,
        milestone_id: milestoneOne.id,
        achieved_on: '2026-01-15',
        recorded_by: USER_ID,
        score: '95.00',
        grade: 'A',
        remark: 'Recited from memory',
      }),
    );
    // A second milestone with no achievement recorded exercises the
    // "milestone present, achievement absent" branch of `program_milestones`
    // without also asserting anything about `milestoneTwo` — it just needs
    // to exist so `program_milestones` has more than one row.
    void milestoneTwo;

    // --- [788] Promotion run/entries: one COMMITTED run with one override
    // entry (note preserved through restore) -----------------------------
    const nextYear = await dataSource.getRepository(AcademicYear).save(
      dataSource.getRepository(AcademicYear).create({
        tenant_id: TENANT_A,
        name: '2027-2028',
        start_date: new Date('2027-01-01'),
        end_date: new Date('2027-12-31'),
        is_current: false,
      }),
    );
    const nextClass = await dataSource.getRepository(Class).save(
      dataSource.getRepository(Class).create({
        tenant_id: TENANT_A,
        name: 'Class 7',
        numeric_grade: 7,
        shift: null,
        version: null,
        academic_year_id: nextYear.id,
      }),
    );
    const nextSection = await dataSource.getRepository(ClassSection).save(
      dataSource.getRepository(ClassSection).create({
        tenant_id: TENANT_A,
        class_id: nextClass.id,
        section_name: 'A',
        capacity: 30,
        group_name: null,
      }),
    );

    const promotionRun = await dataSource.getRepository(PromotionRun).save(
      dataSource.getRepository(PromotionRun).create({
        tenant_id: TENANT_A,
        source_class_id: klass.id,
        source_academic_year_id: year.id,
        target_academic_year_id: nextYear.id,
        target_class_id: nextClass.id,
        exam_ids: [exam.id],
        algorithm: PlacementAlgorithm.BLOCK,
        status: PromotionRunStatus.COMMITTED,
        refreshed_at: new Date('2026-03-01T00:00:00.000Z'),
        committed_at: new Date('2026-03-02T00:00:00.000Z'),
        committed_by_user_id: USER_ID,
        approved_by_user_id: USER_ID,
        override_count: 1,
        created_by_user_id: USER_ID,
      }),
    );

    // A second, DRAFT run for the *same* (source_class, target_academic_year)
    // pair — the partial unique index only enforces uniqueness for
    // status='COMMITTED', so this is a legal, realistic sibling of
    // `promotionRun` above. Exercises `promotionRunsTab`'s id-based `keyOf`:
    // the old (source_class, target_academic_year) natural key would have
    // collided between these two rows and broken restore.
    await dataSource.getRepository(PromotionRun).save(
      dataSource.getRepository(PromotionRun).create({
        tenant_id: TENANT_A,
        source_class_id: klass.id,
        source_academic_year_id: year.id,
        target_academic_year_id: nextYear.id,
        target_class_id: nextClass.id,
        exam_ids: [exam.id],
        algorithm: PlacementAlgorithm.BLOCK,
        status: PromotionRunStatus.DRAFT,
        refreshed_at: new Date('2026-03-03T00:00:00.000Z'),
        committed_at: null,
        committed_by_user_id: null,
        approved_by_user_id: null,
        override_count: 0,
        created_by_user_id: USER_ID,
      }),
    );

    const promotionEnrollment = await dataSource
      .getRepository(Enrollment)
      .findOneOrFail({ where: { student_id: student.id, academic_year_id: year.id } });

    // One override entry — note preserved through restore (D6/D11).
    await dataSource.getRepository(PromotionEntry).save(
      dataSource.getRepository(PromotionEntry).create({
        tenant_id: TENANT_A,
        run_id: promotionRun.id,
        student_id: student.id,
        source_enrollment_id: promotionEnrollment.id,
        source_section_id: section.id,
        merit_rank: 1,
        mean_gpa: '4.50',
        total_marks_sum: '167.00',
        passed_all: true,
        suggested_outcome: PromotionOutcome.PROMOTE,
        final_outcome: PromotionOutcome.RETAIN,
        is_override: true,
        override_note: 'Medical absence during annual exam — approved by head teacher',
        overridden_by_user_id: USER_ID,
        group_name: null,
        target_class_id: null,
        target_section_id: null,
        new_roll_number: null,
        placement_error: null,
        target_enrollment_id: null,
      }),
    );

    // A second, non-override entry for `studentTwo` — otherwise the
    // "empty section cell"/"no override" branches of `promotionEntriesTab`
    // never round-trip in this spine test. `ensureDemoStudents` (#1020)
    // already gave every demo student an ACTIVE enrollment, so this looks
    // it up rather than inserting a second one — that would violate
    // `IDX_enr_active_student_year`.
    const studentTwoEnrollment = await dataSource
      .getRepository(Enrollment)
      .findOneOrFail({ where: { student_id: studentTwo.id, academic_year_id: year.id } });
    await dataSource.getRepository(PromotionEntry).save(
      dataSource.getRepository(PromotionEntry).create({
        tenant_id: TENANT_A,
        run_id: promotionRun.id,
        student_id: studentTwo.id,
        source_enrollment_id: studentTwoEnrollment.id,
        source_section_id: section.id,
        merit_rank: 2,
        mean_gpa: '3.80',
        total_marks_sum: '140.00',
        passed_all: true,
        suggested_outcome: PromotionOutcome.PROMOTE,
        final_outcome: PromotionOutcome.PROMOTE,
        is_override: false,
        override_note: null,
        overridden_by_user_id: null,
        group_name: null,
        target_class_id: nextClass.id,
        target_section_id: nextSection.id,
        new_roll_number: 1,
        placement_error: null,
        target_enrollment_id: null,
      }),
    );
  }

  /**
   * Fails loudly if the fixture did not actually reach the workbook.
   *
   * The round-trip equality assertion is vacuous on empty sheets: two
   * workbooks with nothing in them are trivially equal. This guard names the
   * tabs the fixture is *supposed* to populate, so "the seed silently stopped
   * working" fails here with a readable message instead of passing as a green
   * round trip. Tabs the fixture deliberately does not cover
   * (`subjects`, `class_subjects`, `holidays`, `teachers`) are listed as a
   * known gap rather than asserted.
   */
  function assertFixtureIsMeaty(rowCounts: Record<string, number | undefined>): void {
    const mustBeNonEmpty = [
      'school',
      'academic_years',
      'classes',
      'sections',
      'users',
      'guardians',
      'teacher_assignments',
      'students',
      'enrollments',
      'fee_structures',
      'student_fees',
      'invoices',
      'payments',
      'payment_allocations',
      'grading_scales',
      'grading_bands',
      // Epic 21.0 (class routine/timetable), [21.11.1].
      'shifts',
      'period_slots',
      'rooms',
      'routines',
      'routine_slots',
      'routine_slot_teachers',
      'routine_substitutions',
      'routine_change_requests',
      'exams',
      'exam_templates',
      'exam_template_components',
      'exam_components',
      'exam_schedules',
      'mark_grids',
      'marks',
      'results',
      'result_subjects',
      'student_subject_choices',
      'homework',
      'homework_assignments',
      'homework_submissions',
      'syllabus_topics',
      'promotion_runs',
      'promotion_entries',
      'programs',
      'program_milestones',
      'program_enrollments',
      'milestone_achievements',
      // [23.5] Wave-1 staff-HR tabs, seeded by `ensureStaffHrDemoSeed` above.
      'designations',
      'staff_hr_records',
      'staff_designation_history',
      'staff_family_members',
      'staff_addresses',
      'staff_experience',
      'staff_education',
      'staff_training',
      'staff_achievements',
      'staff_languages',
      // [23.7] Wave 2 close.
      'staff_documents',
      'staff_profiles',
      'staff_attendance_sessions',
      'staff_attendance_records',
      'leave_policies',
      'leave_records',
      // [52.1.6] Epic 52's applications.
      'applications',
      'application_events',
      'application_tags',
      'application_attachments',
      // [32.3.10] Epic 32's print setup.
      'printer_profiles',
      'print_assets',
      'print_templates',
      'print_template_versions',
    ];
    const empty = mustBeNonEmpty.filter((tab) => !(rowCounts[tab] ?? 0));
    expect(empty, `fixture produced no rows for: ${empty.join(', ')}`).toEqual([]);
  }

  afterAll(async () => {
    // Order matters, and a hand-written per-repository delete list gets it
    // wrong as soon as the fixture grows: this spec seeds both tenants'
    // transactional tables (students, enrollments, the fee chain), and those
    // rows hold FKs onto the reference tables (`class_sections`, `classes`,
    // `academic_years`) cleaned up below. Deleting a parent first is a
    // foreign-key violation, and several of the child tables
    // (`student_fees`, `invoices`, `payment_allocations`) have no `tenant_id`
    // of their own to delete by anyway.
    //
    // So reuse the suite's own child-first sweep, `buildResetSql()` from
    // `test/reset-order.ts`, which covers every transactional table in
    // dependency order — including `workbook_jobs` and the `TRUNCATE` of
    // append-only `audit_logs`. Truncating `audit_logs` first is also what
    // makes deleting `schools`/`users` below safe: `audit_logs`' FK to
    // `users` is `ON DELETE SET NULL` (an UPDATE the append-only trigger
    // would reject) and its FK to `schools` is `ON DELETE RESTRICT`.
    //
    // Not wrapped in try/catch, deliberately: a failure here is a real
    // schema or ordering problem and must fail the run, not be swallowed.
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.query(buildResetSql());
    } finally {
      await queryRunner.release();
    }

    for (const tenantId of [TENANT_A, TENANT_B]) {
      await dataSource.getRepository(ClassSection).delete({ tenant_id: tenantId });
      await dataSource.getRepository(Class).delete({ tenant_id: tenantId });
      await dataSource.getRepository(AcademicYear).delete({ tenant_id: tenantId });
      await dataSource.getRepository(UserTenant).delete({ tenant_id: tenantId });
      await dataSource.getRepository(School).delete({ id: tenantId });
    }
    await dataSource.getRepository(User).delete({ id: USER_ID });
    await dataSource.getRepository(User).delete({ id: OPERATOR_ID });
  });

  it('export A -> wipe A -> validate/diff against empty B -> restore into B -> export B -> normalized workbooks are equal, and no secret leaks', async () => {
    const start = Date.now();

    // --- 0. Seed tenant A (in the test body, not beforeAll — see
    // `seedFixture`'s docblock) ------------------------------------------
    await seedFixture();

    // --- 1. Export A---------------------------------------------------
    const jobA = await dataSource.getRepository(WorkbookJob).save(
      dataSource.getRepository(WorkbookJob).create({
        tenant_id: TENANT_A,
        kind: WorkbookJobKind.EXPORT,
        source: WorkbookJobSource.MANUAL,
        status: WorkbookJobStatus.QUEUED,
        requested_by_user_id: null,
      }),
    );
    await exportProcessor.process(fakeExportJob(jobA.id, TENANT_A));
    const finishedA = await dataSource
      .getRepository(WorkbookJob)
      .findOneOrFail({ where: { id: jobA.id } });
    expect(finishedA.status).toBe(WorkbookJobStatus.DONE);
    const bufferA = storage.objects.get(finishedA.storage_key as string) as Buffer;
    expect(bufferA).toBeTruthy();
    // Guard first: an empty fixture makes every assertion below vacuous.
    assertFixtureIsMeaty((finishedA.row_counts ?? {}) as Record<string, number>);

    // --- 1a. GAP-10: attribution columns resolve only through this school's
    // users sheet. OPERATOR_ID is a real user with no membership in A, so
    // their email is not in A's `users` sheet — it must fail validation.
    {
      const operatorEmail = `roundtrip-610-op-${OPERATOR_ID.slice(0, 8)}@test.com`;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(bufferA as any);
      const headerOf = (sheet: ExcelJS.Worksheet, key: string): number =>
        (sheet.getRow(1).values as unknown[]).map((v) => String(v ?? '')).indexOf(key);
      const runs = wb.getWorksheet('promotion_runs')!;
      const marks = wb.getWorksheet('marks')!;
      const grids = wb.getWorksheet('mark_grids')!;
      // The exported attribution cell is the user's key, not a uuid.
      const approvedCol = headerOf(runs, 'approved_by');
      expect(String(runs.getRow(2).getCell(approvedCol).value)).toContain('@');
      // Key absent from the users sheet is required for the failure to hold.
      const usersSheet = wb.getWorksheet('users')!;
      const emailCol = headerOf(usersSheet, 'email');
      for (let r = 2; r <= usersSheet.rowCount; r++) {
        expect(String(usersSheet.getRow(r).getCell(emailCol).value)).not.toBe(operatorEmail);
      }
      runs.getRow(2).getCell(approvedCol).value = operatorEmail;
      marks.getRow(2).getCell(headerOf(marks, 'entered_by')).value = operatorEmail;
      grids.getRow(2).getCell(headerOf(grids, 'submitted_by')).value = operatorEmail;
      const tampered = Buffer.from(await wb.xlsx.writeBuffer());
      const verdict = await validationService.validate(tampered, TENANT_A, dataSource.manager);
      const messages = verdict.errors
        .filter((e) => e.severity === 'error')
        .map((e) => `${e.tab}.${e.column}: ${e.message}`);
      expect(messages).toContain(
        `promotion_runs.approved_by: Column "approved_by": no user was found.`,
      );
      expect(messages).toContain(`marks.entered_by: Column "entered_by": no user was found.`);
      expect(messages).toContain(
        `mark_grids.submitted_by: Column "submitted_by": no user was found.`,
      );
    }

    // --- 1b. Tear tenant A down -----------------------------------------
    // Not optional, and not a convenience: `students.registration_number`
    // (`UQ_82946fdb5652b83cacb81e9083e`) and `users.email` are GLOBAL unique
    // keys. (`teachers.employee_id` and the profile `user_id`s are per school
    // since #2153.) The restore tabs check them
    // deliberately (see `students.tab.ts`'s `upsert`) and refuse to move a
    // row between tenants:
    //
    //   Student with registration number "2026-2027-0001" already exists
    //   in tenant "<A>" and cannot be restored into tenant "<B>".
    //
    // So "export A and restore it into a *different* live tenant B" is not
    // a scenario the product supports, and a spine test must not assert it.
    // What restore actually supports — and what this test therefore models
    // — is disaster recovery: the source tenant's data is gone, and the
    // workbook puts it back. Wiping A here is what makes B genuinely empty
    // in the only sense that matters, namely that nothing anywhere still
    // holds A's globally-unique identifiers.
    //
    // `bufferA` is already captured above, so the workbook under test is
    // unaffected by this teardown.
    {
      const runner = dataSource.createQueryRunner();
      await runner.connect();
      try {
        await runner.query(buildResetSql());
      } finally {
        await runner.release();
      }
      await dataSource.getRepository(ClassSection).delete({ tenant_id: TENANT_A });
      await dataSource.getRepository(Class).delete({ tenant_id: TENANT_A });
      await dataSource.getRepository(AcademicYear).delete({ tenant_id: TENANT_A });
      const memberIds = (
        await dataSource.getRepository(UserTenant).find({ where: { tenant_id: TENANT_A } })
      ).map((ut) => ut.user_id);
      await dataSource.getRepository(UserTenant).delete({ tenant_id: TENANT_A });
      // `users.email` is globally unique too, and the `users` tab recreates
      // each member in B from the workbook (without the password hash, which
      // `users.tab.ts` excludes by design). Every A member goes, not just
      // USER_ID: since #2218 a restore never attaches an existing account it
      // finds by email to a school it never belonged to (an unverified one
      // fails the restore, a verified one only gets a join request).
      await dataSource.getRepository(User).delete(memberIds);
    }

    // --- 2. Validate + diff against empty B (C3) ------------------------
    const validated = await validationService.validate(bufferA, TENANT_B, dataSource.manager);
    const hardErrors = validated.errors.filter((e) => e.severity === 'error');
    expect(hardErrors).toEqual([]);
    expect(validated.hardErrorCount).toBe(0);

    const report = await diffService.diff(validated, TENANT_B, dataSource.manager);
    expect(report.isEmptyTenant).toBe(true);
    // Every row in A's export should show up as a create against empty B.
    const expectedCreates = Object.values(finishedA.row_counts ?? {}).reduce(
      (sum, n) => sum + (n ?? 0),
      0,
    );
    expect(report.totals.creates).toBe(expectedCreates);

    // --- 3. Restore bufferA into B --------------------------------------
    const stagingKey = `staging/${randomUUID()}.xlsx`;
    await storage.put(stagingKey, bufferA);
    const { stagingId } = await staging.stage(TENANT_B, OPERATOR_ID, {
      workbook_storage_key: stagingKey,
      meta: {},
      tabs: [],
      totals: { creates: 0, updates: 0, unchanged: 0, deletes: 0 },
      hardErrorCount: 0,
      isEmptyTenant: true,
      errors: [],
      warnings: [],
    });

    const snapshotJob = await dataSource.getRepository(WorkbookJob).save(
      dataSource.getRepository(WorkbookJob).create({
        tenant_id: TENANT_B,
        kind: WorkbookJobKind.SNAPSHOT,
        source: WorkbookJobSource.SNAPSHOT,
        status: WorkbookJobStatus.DONE,
        requested_by_user_id: OPERATOR_ID,
      }),
    );
    const restoreJob = await dataSource.getRepository(WorkbookJob).save(
      dataSource.getRepository(WorkbookJob).create({
        tenant_id: TENANT_B,
        kind: WorkbookJobKind.RESTORE,
        source: WorkbookJobSource.MANUAL,
        status: WorkbookJobStatus.QUEUED,
        requested_by_user_id: OPERATOR_ID,
        staging_id: stagingId,
        snapshot_job_id: snapshotJob.id,
      }),
    );

    await restoreProcessor.process(fakeRestoreJob(restoreJob.id));

    const finishedRestore = await dataSource
      .getRepository(WorkbookJob)
      .findOneOrFail({ where: { id: restoreJob.id } });
    expect(finishedRestore.status).toBe(WorkbookJobStatus.DONE);
    expect(finishedRestore.failed_tab).toBeNull();

    // --- 4. Export B -----------------------------------------------------
    const jobB = await dataSource.getRepository(WorkbookJob).save(
      dataSource.getRepository(WorkbookJob).create({
        tenant_id: TENANT_B,
        kind: WorkbookJobKind.EXPORT,
        source: WorkbookJobSource.MANUAL,
        status: WorkbookJobStatus.QUEUED,
        requested_by_user_id: null,
      }),
    );
    await exportProcessor.process(fakeExportJob(jobB.id, TENANT_B));
    const finishedB = await dataSource
      .getRepository(WorkbookJob)
      .findOneOrFail({ where: { id: jobB.id } });
    expect(finishedB.status).toBe(WorkbookJobStatus.DONE);
    const bufferB = storage.objects.get(finishedB.storage_key as string) as Buffer;
    expect(bufferB).toBeTruthy();

    // --- 5. Compare, normalized -------------------------------------------
    const resultA = await readWorkbook(bufferA);
    const resultB = await readWorkbook(bufferB);
    const normalizedA = normalizeWorkbook(resultA, ALL_TABS);
    const normalizedB = normalizeWorkbook(resultB, ALL_TABS);

    // `school.name` is the one legitimate exception to "the two exports
    // must match": it is the destination tenant's own identity, which a
    // restore must never overwrite (see `school.tab.ts`'s `upsert`).
    // A's export genuinely says "Roundtrip Test School A"; B's re-export
    // genuinely still says B's own name. Assert that divergence explicitly
    // — the same way `_meta` is handled below — then drop just that one
    // cell before the general equality check, so a real regression in any
    // other column still fails loudly.
    expect(normalizedA.school?.[0]?.name).toBe('Roundtrip Test School A');
    expect(normalizedB.school?.[0]?.name).toBe('Roundtrip Test School B (empty)');

    // [33.5.1] `settings.organisation` is folded into the generic equality
    // check below like any other column, but assert it explicitly too: it
    // is the one settings key this fixture actually varies, so a passing
    // generic diff would otherwise prove nothing about `stripSecretPaths` /
    // `deepMergePresent` (school.tab.ts) actually preserving it intact
    // through export → strip → re-import → merge.
    const organisationA = JSON.parse(normalizedA.school?.[0]?.settings ?? '{}').organisation;
    const organisationB = JSON.parse(normalizedB.school?.[0]?.settings ?? '{}').organisation;
    expect(organisationA).toEqual(DEMO_ORGANISATION);
    expect(organisationB).toEqual(DEMO_ORGANISATION);

    // [35.1.5] `settings.preset` (D37) survives export -> strip -> merge into
    // the clean tenant, and Wave 1's new data round-trips losslessly.
    const presetOf = (w: typeof normalizedA) => JSON.parse(w.school?.[0]?.settings ?? '{}').preset;
    expect(presetOf(normalizedA)).toMatchObject({ id: 'bd-national', version: '1' });
    expect(presetOf(normalizedB)).toEqual(presetOf(normalizedA));
    // [24.4.1] the three new built-in roles survive backup/restore.
    for (const role of NEW_ROLES) {
      expect(normalizedB.users?.filter((r) => r.role === role)).toHaveLength(1);
    }
    // [47.x] every role survives; none is silently promoted to CLASS_TEACHER.
    expect(normalizedB.teacher_assignments?.map((r) => r.role).sort()).toEqual([
      'ASSISTANT_CLASS_TEACHER',
      'ASSISTANT_CLASS_TEACHER',
      'CLASS_TEACHER',
      'SUBJECT_TEACHER',
    ]);
    expect(normalizedB.exam_templates).toHaveLength(1);
    expect(normalizedB.exam_template_components).toHaveLength(2);
    expect(normalizedB.class_subjects?.some((r) => r.group_name === 'Science')).toBe(true);
    // [35.1.10] choice groups + trigger-filled pick group round-trip.
    expect(normalizedB.class_subjects?.filter((r) => r.choice_group === 'Religion')).toHaveLength(
      2,
    );
    expect(normalizedB.student_subject_choices).toHaveLength(2);

    // [32.3.10] `print_assets.storage_key` is the second deliberate exception.
    // A restore into a DIFFERENT school must never keep the source school's
    // `tenants/<id>/` prefix (it would let the new row stream the source
    // school's file), so it rewrites the prefix to the destination. Assert
    // that explicitly, then compare the keys with the school id removed.
    const assetKeys = (w: typeof normalizedA, tenant: string) =>
      (w.print_assets ?? []).map((row) => {
        expect(row.storage_key).toMatch(new RegExp(`^tenants/${tenant}/print-assets/`));
        return {
          ...row,
          storage_key: row.storage_key?.replace(`tenants/${tenant}/`, 'tenants/<school>/'),
        };
      });
    const printAssetsA = assetKeys(normalizedA, TENANT_A);
    const printAssetsB = assetKeys(normalizedB, TENANT_B);

    // [52.1.6] Same rule for `application_attachments.storage_key`: B's key
    // must carry B's school id, never A's.
    const attachmentKeys = (w: typeof normalizedA, tenant: string) =>
      (w.application_attachments ?? []).map((row) => {
        expect(row.storage_key).toMatch(new RegExp(`^tenants/${tenant}/applications/`));
        return {
          ...row,
          storage_key: row.storage_key?.replace(`tenants/${tenant}/`, 'tenants/<school>/'),
        };
      });

    // [68.1.2211] `staff_documents.storage_key` follows the same rule (DATA-02).
    const staffDocKeys = (w: typeof normalizedA, tenant: string) =>
      (w.staff_documents ?? []).map((row) => {
        expect(row.storage_key).toMatch(new RegExp(`^tenants/${tenant}/staff-documents/`));
        return {
          ...row,
          storage_key: row.storage_key?.replace(`tenants/${tenant}/`, 'tenants/<school>/'),
        };
      });

    const normalizedANoName = {
      ...normalizedA,
      school: normalizedA.school?.map(({ name: _name, ...rest }) => rest),
      print_assets: printAssetsA,
      application_attachments: attachmentKeys(normalizedA, TENANT_A),
      staff_documents: staffDocKeys(normalizedA, TENANT_A),
    };
    const normalizedBNoName = {
      ...normalizedB,
      school: normalizedB.school?.map(({ name: _name, ...rest }) => rest),
      print_assets: printAssetsB,
      application_attachments: attachmentKeys(normalizedB, TENANT_B),
      staff_documents: staffDocKeys(normalizedB, TENANT_B),
    };

    const diffLines = diffNormalized(normalizedANoName, normalizedBNoName);
    expect(diffLines).toEqual([]);
    expect(normalizedBNoName).toEqual(normalizedANoName);

    // [32.3.10] Beyond the generic diff: the restored template opens on the same
    // current version, and every asset id inside it is a row of THIS school (B).
    const restoredTemplate = await dataSource
      .getRepository(PrintTemplate)
      .findOneOrFail({ where: { tenant_id: TENANT_B, name: 'Classic' } });
    expect(restoredTemplate.is_default).toBe(true);
    const restoredVersions = await dataSource.getRepository(PrintTemplateVersion).find({
      where: { tenant_id: TENANT_B, template_id: restoredTemplate.id },
      order: { version: 'ASC' },
    });
    expect(restoredVersions.map((v) => v.version)).toEqual([1, 2]);
    expect(restoredTemplate.current_version_id).toBe(restoredVersions[1]?.id);
    const restoredAssetIds = new Set(
      (await dataSource.getRepository(PrintAsset).find({ where: { tenant_id: TENANT_B } })).map(
        (a) => a.id,
      ),
    );
    const idsInJson = JSON.stringify([
      restoredTemplate.draft,
      ...restoredVersions.map((v) => v.definition),
    ]).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g);
    expect(idsInJson?.length).toBeGreaterThan(0);
    for (const id of idsInJson ?? [])
      expect(restoredAssetIds.has(id), `asset ${id} is not in tenant B`).toBe(true);

    // (D6) explicit, beyond the generic diff above: restoring a scale whose
    // `revision` sat above the entity's `default: 1` must not silently reset
    // it — a fresh `GradingScale()` created by restore defaults to 1, and
    // only `gradingScalesTab.upsert` writing the restored value back
    // prevents that from winning.
    const restoredScale = await dataSource
      .getRepository(GradingScale)
      .findOneOrFail({ where: { tenant_id: TENANT_B, name: 'BD NCTB' } });
    expect(restoredScale.revision).toBe(3);

    // (D4) explicit: a letter-only band's `gpa` must restore as `null`, not
    // fall back to `0.00` or any other placeholder.
    const restoredFailBand = await dataSource
      .getRepository(GradingBand)
      .findOneOrFail({ where: { scale_id: restoredScale.id, grade: 'F' } });
    expect(restoredFailBand.gpa).toBeNull();

    // (D10) explicit, beyond the generic diff above: an ABSENT mark's
    // `value` must restore as `null`, never a coerced zero — a real
    // data-integrity bug the ticket calls out by name.
    const restoredAbsentMark = await dataSource
      .getRepository(Mark)
      .findOneOrFail({ where: { tenant_id: TENANT_B, status: MarkStatus.ABSENT } });
    expect(restoredAbsentMark.value).toBeNull();
    const restoredPresentMark = await dataSource
      .getRepository(Mark)
      .findOneOrFail({ where: { tenant_id: TENANT_B, status: MarkStatus.PRESENT } });
    expect(restoredPresentMark.value).toBe('78.50');

    // (D19) explicit: a published result's pinned `grading_scale_revision`
    // and `rule_version` must restore exactly, not re-derive from the
    // referenced scale's current row — losing the pin would let a later
    // grading-scale edit silently re-grade an already-printed result.
    const restoredResult = await dataSource
      .getRepository(Result)
      .findOneOrFail({ where: { tenant_id: TENANT_B } });
    expect(restoredResult.grading_scale_revision).toBe(3);
    expect(restoredResult.rule_version).toBe('nctb-2026.1');
    expect(restoredResult.published_at).not.toBeNull();

    // `_meta` is *expected* to differ — assert that explicitly rather
    // than ignoring it.
    expect(resultA.meta.schema_version).toBe(SCHEMA_VERSION);
    expect(resultB.meta.schema_version).toBe(SCHEMA_VERSION);
    expect(resultB.meta.source_school_name).toBe('Roundtrip Test School B (empty)');
    expect(resultA.meta.source_school_name).not.toBe(resultB.meta.source_school_name);

    // --- 6. Leak scan (C5) -------------------------------------------------
    // An .xlsx is a DEFLATE zip, so scanning `buffer.toString('latin1')`
    // finds nothing — not even strings that are definitely in the workbook.
    // A `not.toContain` over the compressed bytes therefore passes
    // unconditionally and proves nothing. Unzip and scan the decompressed
    // entries (sheet XML + the shared-string table, where cell text
    // actually lives), exactly as the issue body's step 3 specifies.
    for (const [label, buffer] of [
      ['A', bufferA],
      ['B', bufferB],
    ] as const) {
      const zip = await JSZip.loadAsync(buffer);
      const parts = await Promise.all(
        Object.values(zip.files)
          .filter((f) => !f.dir)
          .map((f) => f.async('string')),
      );
      const plain = parts.join('\n');

      // Positive control: this string *is* in the workbook, so if the scan
      // can't find it the scan itself is broken and the three assertions
      // below would be worthless. Without this, a future change to the
      // archive format silently turns the leak check back into a no-op.
      expect(plain, `${label}: leak scan is not reading workbook text`).toContain(
        label === 'A' ? 'Roundtrip Test School A' : 'Roundtrip Test School B (empty)',
      );

      expect(plain, `${label}: provider secret leaked`).not.toContain(PROVIDER_SECRET);
      expect(plain, `${label}: seeded password leaked`).not.toContain(SEEDED_PASSWORD_HASH);
      expect(plain, `${label}: SEED_DEVICE_KEY leaked`).not.toContain(SEED_DEVICE_KEY);
    }

    // eslint-disable-next-line no-console
    console.log(`workbook round trip took ${Date.now() - start}ms`);
  }, 90_000);

  // [68.1.fix F6] The spine test above deletes A's users first, because the
  // clone-a-school / disaster-recovery shape (A's user rows still exist) does
  // not work yet. Pinned here so the fix lands with a test waiting.
  it.todo(
    "#2344: restoring into B while A's users still exist completes: verified users get join requests, rows that reference them are skipped (not failed), and B keeps its own admin",
  );

  // ---- [2625] departed recorders -----------------------------------------
  //
  // A payment received by a member who has left, a lifecycle event recorded
  // by someone who was never a member (SUPER_ADMIN), and a note by a departed
  // author. None of them is in the `users` tab, so the strict lookup used to
  // fail the whole export. D10: blank cell on export; restore into the same
  // school keeps the stored actor; a NOT NULL actor left blank on a new row
  // is a validation error.
  describe('departed recorders (#2625)', () => {
    const T = randomUUID();

    async function exportA(tenant: string = T): Promise<Buffer> {
      const job = await dataSource.getRepository(WorkbookJob).save(
        dataSource.getRepository(WorkbookJob).create({
          tenant_id: tenant,
          kind: WorkbookJobKind.EXPORT,
          source: WorkbookJobSource.MANUAL,
          status: WorkbookJobStatus.QUEUED,
          requested_by_user_id: null,
        }),
      );
      await exportProcessor.process(fakeExportJob(job.id, tenant));
      const done = await dataSource
        .getRepository(WorkbookJob)
        .findOneOrFail({ where: { id: job.id } });
      // The bug: the job failed (and used to stay RUNNING) instead of reaching DONE.
      expect(done.status).toBe(WorkbookJobStatus.DONE);
      return storage.objects.get(done.storage_key as string) as Buffer;
    }

    /** Seeds school `T` with one admin, a student and the departed-actor rows. A global
     * `beforeEach` wipes the database, so every test seeds its own. */
    async function seedT(T: string) {
      // A small school of its own (the big fixture can only be seeded once per file).
      const tag = T.slice(0, 8);
      await dataSource
        .getRepository(School)
        .save(
          dataSource
            .getRepository(School)
            .create({ id: T, name: `Departed Recorders ${tag}`, slug: `departed-${tag}` }),
        );
      const year = await dataSource.getRepository(AcademicYear).save(
        dataSource.getRepository(AcademicYear).create({
          name: `2026-${tag}`,
          start_date: new Date('2026-01-01'),
          end_date: new Date('2026-12-31'),
          is_current: true,
          tenant_id: T,
        }),
      );
      const klass = await dataSource.getRepository(Class).save(
        dataSource.getRepository(Class).create({
          name: `Six-${tag}`,
          numeric_grade: 6,
          academic_year_id: year.id,
          tenant_id: T,
        }),
      );
      const section = await dataSource.getRepository(ClassSection).save(
        dataSource.getRepository(ClassSection).create({
          class_id: klass.id,
          section_name: 'A',
          capacity: null,
          tenant_id: T,
        }),
      );
      // The one current member, so the `users` tab is not empty.
      const admin = await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `rt2625-admin-${tag}@test.com`,
          full_name: 'Rt2625 admin',
          password_hash: 'not-the-asserted-hash',
        }),
      );
      await dataSource
        .getRepository(UserTenant)
        .save(
          dataSource
            .getRepository(UserTenant)
            .create({ user_id: admin.id, tenant_id: T, role: UserRole.ADMIN }),
        );
      const student = await dataSource.getRepository(Student).save(
        dataSource.getRepository(Student).create({
          full_name: 'Rt2625 Student',
          registration_number: `REG-${tag}`,
          roll_number: 1,
          class_section_id: section.id,
          tenant_id: T,
        }),
      );
      const enrollment = await dataSource.getRepository(Enrollment).save(
        dataSource.getRepository(Enrollment).create({
          student_id: student.id,
          class_id: klass.id,
          section_id: section.id,
          academic_year_id: year.id,
          tenant_id: T,
        }),
      );
      await dataSource.getRepository(Payment).save(
        dataSource.getRepository(Payment).create({
          student_id: student.id,
          total_amount: 100,
          payment_method: PaymentMethod.CASH,
          payment_status: PaymentStatus.SUCCESS,
          payment_date: new Date('2026-01-05T00:00:00.000Z'),
          tenant_id: T,
        }),
      );
      // Users with no membership in this school: one "left", one SUPER_ADMIN-like.
      const [departed, platformAdmin] = await dataSource.getRepository(User).save(
        ['departed', 'platform'].map((n) =>
          dataSource.getRepository(User).create({
            email: `rt2625-${n}-${tag}@test.com`,
            full_name: `Rt2625 ${n}`,
            password_hash: 'not-the-asserted-hash',
          }),
        ),
      );
      await dataSource
        .getRepository(Payment)
        .update({ tenant_id: T }, { received_by_user_id: departed.id });
      const note = await dataSource.getRepository(StudentNote).save(
        dataSource.getRepository(StudentNote).create({
          tenant_id: T,
          student_id: student.id,
          author_user_id: departed.id,
          body: 'Left-author note',
          rating: null,
        }),
      );
      const event = await dataSource.getRepository(StudentLifecycleEvent).save(
        dataSource.getRepository(StudentLifecycleEvent).create({
          tenant_id: T,
          student_id: student.id,
          enrollment_id: enrollment.id,
          academic_year_id: enrollment.academic_year_id,
          event_type: StudentLifecycleEventType.WITHDRAWN,
          occurred_on: '2026-02-01',
          reason: 'Rt2625',
          recorded_by_user_id: platformAdmin.id,
        }),
      );
      // Two user tags on one application, both naming people who are not
      // members any more: both export with a blank user and a blank role.
      const application = await dataSource.getRepository(Application).save(
        dataSource.getRepository(Application).create({
          tenant_id: T,
          type: ApplicationType.ID_CARD_REPRINT,
          status: ApplicationStatus.PENDING,
          source: ApplicationSource.APP,
          serial_year: 2026,
          serial_no: 1,
          subject_student_id: student.id,
          applicant_user_id: admin.id,
          payload: {},
          letter_text: 'Rt2625 letter',
          letter_locale: 'en',
        }),
      );
      await dataSource.getRepository(ApplicationTag).save(
        [departed, platformAdmin].map((u) =>
          dataSource.getRepository(ApplicationTag).create({
            tenant_id: T,
            application_id: application.id,
            user_id: u.id,
            role: null,
            created_by_user_id: admin.id,
          }),
        ),
      );

      return { year, klass, section, admin, student, departed, platformAdmin, note, event };
    }

    it('exports with blank actor cells, restore keeps the stored actors, and a new note row needs an author', async () => {
      const { note, event, departed, platformAdmin } = await seedT(T);

      const buffer = await exportA();

      // Restore into the SAME school: nothing to create, delete or rewrite
      // for these tabs, and no validation error.
      const same = await validationService.validate(buffer, T, dataSource.manager);
      const touched = ['payments', 'student_notes', 'student_lifecycle_events', 'application_tags'];
      expect(same.errors.filter((e) => e.severity === 'error' && touched.includes(e.tab))).toEqual(
        [],
      );
      const staged = await dataSource.getRepository(StudentNote).findOneByOrFail({ id: note.id });
      expect(staged.author_user_id).toBe(departed.id);
      expect(
        (await dataSource.getRepository(StudentLifecycleEvent).findOneByOrFail({ id: event.id }))
          .recorded_by_user_id,
      ).toBe(platformAdmin.id);

      // Into an empty school: the NOT NULL author is blank on a new row. The
      // restore records the restoring user instead (#2687), so it is a
      // warning with fixed text, not an error.
      const empty = await validationService.validate(buffer, TENANT_B, dataSource.manager);
      expect(
        empty.errors.filter(
          (e) => e.severity === 'error' && e.tab === 'student_notes' && e.column === 'author',
        ),
      ).toEqual([]);
      const noteWarnings = empty.warnings.filter(
        (w) => w.tab === 'student_notes' && w.column === 'author',
      );
      expect(noteWarnings.map((w) => w.message)).toEqual([
        "This row's staff member has left the school; the restore will record you instead.",
      ]);
      // A new tag with neither user nor role cannot be created either.
      const tagErrors = empty.errors.filter(
        (e) => e.severity === 'error' && e.tab === 'application_tags',
      );
      expect(tagErrors.length).toBeGreaterThan(0);
      expect(tagErrors.some((e) => e.column === 'user')).toBe(true);
    }, 90_000);

    it('[#4471] leaves deleted homework out of the export, and restore keeps its rows', async () => {
      const tenant = randomUUID();
      const { admin, klass, section, student } = await seedT(tenant);
      const subject = await dataSource
        .getRepository(Subject)
        .save({ tenant_id: tenant, code: `HW-${tenant.slice(0, 6)}`, name_en: 'Math' });
      // Same natural key twice: the live one must not overwrite the deleted one on restore.
      const mk = async (deleted_at: Date | null) => {
        const hw = await dataSource.getRepository(Homework).save({
          tenant_id: tenant,
          title: 'Twin HW',
          subject_id: subject.id,
          class_id: klass.id,
          grading_mode: HomeworkGradingMode.TICK,
          deleted_at,
        });
        const asg = await dataSource.getRepository(HomeworkAssignment).save({
          tenant_id: tenant,
          homework_id: hw.id,
          section_id: section.id,
          assigned_date: '2026-01-10',
          due_date: '2026-01-20',
        });
        await dataSource.getRepository(HomeworkSubmission).save({
          tenant_id: tenant,
          assignment_id: asg.id,
          student_id: student.id,
          status: HomeworkSubmissionStatus.DONE,
        });
        return hw.id;
      };
      await mk(null);
      const deletedId = await mk(new Date());

      const buffer = await exportA(tenant);
      const sheets = (await readWorkbook(buffer)).sheets;
      for (const tab of ['homework', 'homework_assignments', 'homework_submissions']) {
        expect(sheets.get(tab)?.rows, tab).toHaveLength(1);
      }

      expect((await restoreInto(tenant, buffer, admin.id)).status).toBe(WorkbookJobStatus.DONE);

      const kept = await dataSource.query(
        `SELECT h.id FROM homework h
           JOIN homework_assignments a ON a.homework_id = h.id
           JOIN homework_submissions s ON s.assignment_id = a.id
          WHERE h.id = $1 AND h.deleted_at IS NOT NULL`,
        [deletedId],
      );
      expect(kept).toHaveLength(1);

      // A backup taken before a delete brings the same row back, not a twin.
      const [live] = await dataSource.query(
        `SELECT id FROM homework WHERE tenant_id = $1 AND deleted_at IS NULL`,
        [tenant],
      );
      await dataSource.query(`UPDATE homework SET deleted_at = now() WHERE id = $1`, [live.id]);
      // The preview counts the retained assignment and submission as rows that already exist.
      const checked = await validationService.validate(buffer, tenant, dataSource.manager);
      const preview = await diffService.diff(checked, tenant, dataSource.manager);
      for (const name of ['homework_assignments', 'homework_submissions']) {
        expect(preview.tabs.find((t) => t.name === name)?.creates, name).toBe(0);
      }
      expect((await restoreInto(tenant, buffer, admin.id)).status).toBe(WorkbookJobStatus.DONE);
      const after = await dataSource.query(
        `SELECT id FROM homework WHERE tenant_id = $1 AND deleted_at IS NULL`,
        [tenant],
      );
      expect(after).toEqual([{ id: live.id }]);

      // With a newer live twin under the same key, the restore lands on the twin and finishes.
      await dataSource.query(`UPDATE homework SET deleted_at = now() WHERE id = $1`, [live.id]);
      await mk(null);
      expect((await restoreInto(tenant, buffer, admin.id)).status).toBe(WorkbookJobStatus.DONE);
    }, 90_000);

    // ---- #2687. Each test below seeds a school of its own with `seedT(tenant)`
    // (the global `beforeEach` wipes the transactional tables).

    async function editWorkbook(
      buffer: Buffer,
      fn: (wb: ExcelJS.Workbook) => void,
    ): Promise<Buffer> {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as any);
      fn(wb);
      return Buffer.from(await wb.xlsx.writeBuffer());
    }

    function colOf(sheet: ExcelJS.Worksheet, key: string): number {
      const c = (sheet.getRow(1).values as unknown[]).map((v) => String(v ?? '')).indexOf(key);
      expect(c, `column ${key}`).toBeGreaterThan(0);
      return c;
    }

    /** Row number of the first data row whose `key` cell equals `value`. */
    function rowWhere(sheet: ExcelJS.Worksheet, key: string, value: string): number {
      const c = colOf(sheet, key);
      for (let r = 2; r <= sheet.rowCount; r++) {
        if (String(sheet.getRow(r).getCell(c).value ?? '') === value) return r;
      }
      throw new Error(`no row with ${key}=${value}`);
    }

    /** Tags with neither user nor role stay an error in a new school (#2668); drop them. */
    function withoutTags(buffer: Buffer): Promise<Buffer> {
      return editWorkbook(buffer, (wb) => {
        const tags = wb.getWorksheet('application_tags')!;
        for (let r = tags.rowCount; r >= 2; r--) tags.spliceRows(r, 1);
      });
    }

    /** A new school whose only member is the restoring admin (a fresh school always has one). */
    async function newEmptySchool(admin: User): Promise<string> {
      const id = randomUUID();
      await dataSource
        .getRepository(School)
        .save(
          dataSource
            .getRepository(School)
            .create({ id, name: `Fresh ${id.slice(0, 8)}`, slug: `fresh-${id.slice(0, 8)}` }),
        );
      await dataSource
        .getRepository(UserTenant)
        .save(
          dataSource
            .getRepository(UserTenant)
            .create({ user_id: admin.id, tenant_id: id, role: UserRole.ADMIN }),
        );
      return id;
    }

    async function restoreInto(
      tenantId: string,
      buffer: Buffer,
      actorId: string = OPERATOR_ID,
    ): Promise<WorkbookJob> {
      const stagingKey = `staging/${randomUUID()}.xlsx`;
      await storage.put(stagingKey, buffer);
      const { stagingId } = await staging.stage(tenantId, actorId, {
        workbook_storage_key: stagingKey,
        meta: {},
        tabs: [],
        totals: { creates: 0, updates: 0, unchanged: 0, deletes: 0 },
        hardErrorCount: 0,
        isEmptyTenant: false,
        errors: [],
        warnings: [],
      });
      const snapshot = await dataSource.getRepository(WorkbookJob).save(
        dataSource.getRepository(WorkbookJob).create({
          tenant_id: tenantId,
          kind: WorkbookJobKind.SNAPSHOT,
          source: WorkbookJobSource.SNAPSHOT,
          status: WorkbookJobStatus.DONE,
          requested_by_user_id: actorId,
        }),
      );
      const job = await dataSource.getRepository(WorkbookJob).save(
        dataSource.getRepository(WorkbookJob).create({
          tenant_id: tenantId,
          kind: WorkbookJobKind.RESTORE,
          source: WorkbookJobSource.MANUAL,
          status: WorkbookJobStatus.QUEUED,
          requested_by_user_id: actorId,
          staging_id: stagingId,
          snapshot_job_id: snapshot.id,
        }),
      );
      await restoreProcessor.process(fakeRestoreJob(job.id));
      return dataSource.getRepository(WorkbookJob).findOneOrFail({ where: { id: job.id } });
    }

    /** One routine slot in the school (shift, period, subject and routine included). */
    async function slotIn(tenant: string, yearId: string, sectionId: string): Promise<string> {
      const tag = tenant.slice(0, 8);
      const shift = await dataSource.getRepository(Shift).save(
        dataSource.getRepository(Shift).create({
          name: `Morning-${tag}`,
          day_starts_at: '08:00:00',
          day_ends_at: '13:30:00',
          sequence: 1,
          tenant_id: tenant,
        }),
      );
      const period = await dataSource.getRepository(PeriodSlot).save(
        dataSource.getRepository(PeriodSlot).create({
          sequence: 1,
          kind: PeriodSlotKind.CLASS,
          name: null,
          starts_at: '08:00:00',
          ends_at: '08:40:00',
          shift_id: shift.id,
          tenant_id: tenant,
        }),
      );
      const subject = await dataSource
        .getRepository(Subject)
        .save(
          dataSource
            .getRepository(Subject)
            .create({ name_en: `Maths-${tag}`, code: `M${tag}`, tenant_id: tenant }),
        );
      const routine = await dataSource.getRepository(Routine).save(
        dataSource.getRepository(Routine).create({
          academic_year_id: yearId,
          name: `Routine-${tag}`,
          state: RoutineState.PUBLISHED,
          published_at: new Date('2026-01-01T00:00:00.000Z'),
          tenant_id: tenant,
        }),
      );
      const slot = await dataSource.getRepository(RoutineSlot).save(
        dataSource.getRepository(RoutineSlot).create({
          routine_id: routine.id,
          section_id: sectionId,
          period_slot_id: period.id,
          weekday: 1,
          subject_id: subject.id,
          room_id: null,
          recurrence: SlotRecurrence.WEEKLY,
          recurrence_offset: 0,
          valid_from: '2026-01-01',
          valid_to: null,
          tenant_id: tenant,
        }),
      );
      return slot.id;
    }

    /** A user with no membership in the school: the export cannot name them. */
    function ghostUser(label: string): Promise<User> {
      return dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `rt2687-${label}-${randomUUID().slice(0, 8)}@test.com`,
          full_name: `Rt2687 ${label}`,
          password_hash: 'not-the-asserted-hash',
        }),
      );
    }

    // Item 1: blank clears a CURRENT actor, keeps a DEPARTED one.
    it('a blank resolver cell clears a current member and keeps a departed one (#2687)', async () => {
      const t = randomUUID();
      const { admin, year, section } = await seedT(t);
      const slot = await slotIn(t, year.id, section.id);
      const departed = await ghostUser('resolver');
      const repo = dataSource.getRepository(RoutineChangeRequest);
      const make = (note: string, resolvedBy: string) =>
        repo.save(
          repo.create({
            tenant_id: t,
            routine_slot_id: slot,
            requested_by: admin.id,
            note,
            state: ChangeRequestState.ACCEPTED,
            resolved_by: resolvedBy,
            resolved_at: new Date('2026-02-01T00:00:00.000Z'),
            resolution_note: 'ok',
          }),
        );
      const current = await make('clear-me', admin.id);
      const gone = await make('keep-me', departed.id);

      const buffer = await editWorkbook(await exportA(t), (wb) => {
        const sheet = wb.getWorksheet('routine_change_requests')!;
        const cell = (note: string) =>
          sheet.getRow(rowWhere(sheet, 'note', note)).getCell(colOf(sheet, 'resolved_by'));
        // The departed resolver already exports blank; blank the current one too.
        expect(String(cell('keep-me').value ?? '')).toBe('');
        cell('clear-me').value = null;
      });

      const validated = await validationService.validate(buffer, t, dataSource.manager);
      expect(validated.errors.filter((e) => e.severity === 'error')).toEqual([]);
      const report = await diffService.diff(validated, t, dataSource.manager);
      const tab = report.tabs.find((x) => x.name === 'routine_change_requests')!;
      // Only the current member's row is an update; the departed one is unchanged.
      expect(tab.changedFields).toEqual({ resolved_by: 1 });

      const job = await restoreInto(t, buffer);
      expect(job.status).toBe(WorkbookJobStatus.DONE);
      expect((await repo.findOneByOrFail({ id: current.id })).resolved_by).toBeNull();
      expect((await repo.findOneByOrFail({ id: gone.id })).resolved_by).toBe(departed.id);
    }, 120_000);

    // Item 2: a school with no staff yet restores the departed author's rows as the restorer.
    it('restores a departed author into an empty school as the restoring admin (#2687)', async () => {
      const t = randomUUID();
      const { admin } = await seedT(t);
      const fresh = await newEmptySchool(admin);
      const buffer = await withoutTags(await exportA(t));

      const validated = await validationService.validate(buffer, fresh, dataSource.manager);
      expect(validated.errors.filter((e) => e.severity === 'error')).toEqual([]);
      expect(
        validated.warnings.filter((w) => w.tab === 'student_notes').map((w) => w.message),
      ).toEqual([
        "This row's staff member has left the school; the restore will record you instead.",
      ]);

      const job = await restoreInto(fresh, buffer);
      expect(job.status).toBe(WorkbookJobStatus.DONE);
      const notes = await dataSource
        .getRepository(StudentNote)
        .find({ where: { tenant_id: fresh } });
      expect(notes.map((n) => [n.body, n.author_user_id])).toEqual([
        ['Left-author note', OPERATOR_ID],
      ]);
    }, 120_000);

    // Item 3: two departed actors must not share a natural key.
    it('keeps two otherwise identical departed-actor rows as two rows (#2687)', async () => {
      const t = randomUUID();
      const { admin, year, section } = await seedT(t);
      const slot = await slotIn(t, year.id, section.id);
      const requests = dataSource.getRepository(RoutineChangeRequest);
      for (const u of [await ghostUser('req1'), await ghostUser('req2')]) {
        await requests.save(
          requests.create({
            tenant_id: t,
            routine_slot_id: slot,
            requested_by: u.id,
            note: 'twin request',
            state: ChangeRequestState.OPEN,
            resolved_by: null,
            resolved_at: null,
            resolution_note: null,
          }),
        );
      }
      const intake = await dataSource.getRepository(AdmissionIntake).save(
        dataSource.getRepository(AdmissionIntake).create({
          tenant_id: t,
          class_section_id: section.id,
          title: 'Rt2687 intake',
          seat_count: 10,
          open_date: '2026-01-01',
          close_date: '2026-12-31',
          required_document_types: [],
        }),
      );
      const applicant = await dataSource.getRepository(AdmissionApplicant).save(
        dataSource.getRepository(AdmissionApplicant).create({
          tenant_id: t,
          intake_id: intake.id,
          reference_number: 'RT2687-1',
          applicant_name: 'Rt2687 Applicant',
          date_of_birth: '2015-01-01',
          gender: 'MALE',
          guardian_name: 'Rt2687 Guardian',
          guardian_phone: '01700000000',
        }),
      );
      // The reviewer is a plain uuid with no FK, so a random one is a "departed" reviewer.
      const evals = dataSource.getRepository(AdmissionEvaluation);
      for (const reviewer of [randomUUID(), randomUUID()]) {
        await evals.save(
          evals.create({
            tenant_id: t,
            applicant_id: applicant.id,
            reviewer_user_id: reviewer,
            notes: 'twin evaluation',
            decision: null,
          }),
        );
      }

      const buffer = await exportA(t);
      const countTwins = async (tenant: string) => ({
        requests: await requests.countBy({ tenant_id: tenant, note: 'twin request' }),
        evals: await evals.countBy({ tenant_id: tenant, notes: 'twin evaluation' }),
      });

      // Same school: no duplicate-key error, and a restore keeps both of each.
      const same = await validationService.validate(buffer, t, dataSource.manager);
      expect(same.errors.filter((e) => e.severity === 'error')).toEqual([]);
      expect((await restoreInto(t, buffer)).status).toBe(WorkbookJobStatus.DONE);
      expect(await countTwins(t)).toEqual({ requests: 2, evals: 2 });

      // Empty school, restored by a member admin: both of each are created, and
      // the new school's own export (twins now keyed by the admin) validates clean.
      // Ids are global, so the source school lets go of its rows first, as a real
      // restore into a new school after the old one is gone would see it.
      for (const e of [StudentNote, AdmissionEvaluation, RoutineChangeRequest]) {
        await dataSource.getRepository(e).delete({ tenant_id: t });
      }
      const fresh = await newEmptySchool(admin);
      const file = await withoutTags(buffer);
      expect((await restoreInto(fresh, file, admin.id)).status).toBe(WorkbookJobStatus.DONE);
      expect(await countTwins(fresh)).toEqual({ requests: 2, evals: 2 });
      const reExport = await exportA(fresh);
      const again = await validationService.validate(reExport, fresh, dataSource.manager);
      expect(again.errors.filter((e) => e.severity === 'error')).toEqual([]);

      // Restoring the same file a second time recreates nothing in these tabs.
      const second = await diffService.diff(
        await validationService.validate(file, fresh, dataSource.manager),
        fresh,
        dataSource.manager,
      );
      for (const name of ['student_notes', 'admission_evaluations', 'routine_change_requests']) {
        const tab = second.tabs.find((x) => x.name === name);
        expect([name, tab?.creates, tab?.deletes]).toEqual([name, 0, 0]);
      }
    }, 180_000);

    // [71.1.05] One admission round with every new table populated: backup, restore
    // into an empty school, and every row of the seven admission tabs comes back.
    it('round-trips an admission round with stages, scores, lists and a fee proof', async () => {
      const t = randomUUID();
      const { admin, klass, year, student } = await seedT(t);
      const intake = await dataSource.getRepository(AdmissionIntake).save(
        dataSource.getRepository(AdmissionIntake).create({
          tenant_id: t,
          class_section_id: null,
          class_id: klass.id,
          academic_year_id: year.id,
          template_key: 'WRITTEN_VIVA',
          roll_prefix: 'R71',
          roll_counter: 3,
          fee_amount_paisa: 25000,
          fee_pay_methods: ['BKASH', 'BANK'],
          form_fields: ['applicant_name', 'guardian_phone'],
          publish_channels: ['SITE'],
          tie_break: ['SCORE', 'DOB'],
          show_names_publicly: true,
          widget_always_show: false,
          auto_activate_lists: true,
          title: 'Rt71 round',
          seat_count: 2,
          open_date: '2026-01-01',
          close_date: '2026-03-01',
          required_document_types: [],
        }),
      );
      const applicants = dataSource.getRepository(AdmissionApplicant);
      const mk = (n: number, extra: Partial<AdmissionApplicant> = {}) =>
        applicants.save(
          applicants.create({
            tenant_id: t,
            intake_id: intake.id,
            reference_number: `RT71-${n}`,
            applicant_name: `Rt71 Applicant ${n}`,
            date_of_birth: '2015-01-01',
            gender: 'MALE',
            guardian_name: 'Rt71 Guardian',
            guardian_phone: `0170000000${n}`,
            ...extra,
          }),
        );
      const a1 = await mk(1, {
        source: 'CLERK',
        quota_tags: ['FREEDOM_FIGHTER'],
        extra_fields: { previous_school: 'Rt71 School' },
        fee_state: 'AWAITING',
        merit_rank: 1,
        sibling_student_id: student.id,
      });
      const a2 = await mk(2, { merit_rank: 2 });
      const stages = dataSource.getRepository(AdmissionStage);
      const written = await stages.save(
        stages.create({
          tenant_id: t,
          intake_id: intake.id,
          position: 1,
          kind: 'WRITTEN',
          title: 'Written test',
          config: { pass_mark: 40, full_mark: 100 },
        }),
      );
      const viva = await stages.save(
        stages.create({
          tenant_id: t,
          intake_id: intake.id,
          position: 2,
          kind: 'VIVA',
          title: null,
          config: {},
        }),
      );
      const results = dataSource.getRepository(AdmissionStageResult);
      for (const [stage, applicant, score, passed] of [
        [written, a1, '78.50', true],
        [written, a2, '31.00', false],
        [viva, a1, null, null],
      ] as const) {
        await results.save(
          results.create({
            tenant_id: t,
            stage_id: stage.id,
            applicant_id: applicant.id,
            score,
            passed,
            remarks: score ? null : 'Not marked yet',
          }),
        );
      }
      const lists = dataSource.getRepository(AdmissionList);
      const merit = await lists.save(
        lists.create({
          tenant_id: t,
          intake_id: intake.id,
          kind: 'MERIT',
          sequence: 1,
          order_by: 'MERIT',
          active: true,
          published_at: new Date('2026-03-02T04:00:00.000Z'),
          capacity: 30,
          act_by_date: '2026-03-12',
          activated_at: new Date('2026-03-02T04:00:00.000Z'),
          filter: { gender: 'FEMALE' },
        }),
      );
      const waiting = await lists.save(
        lists.create({
          tenant_id: t,
          intake_id: intake.id,
          kind: 'WAITING',
          sequence: 1,
          order_by: 'MANUAL',
          active: false,
          published_at: null,
          capacity: 5,
          act_by_date: '2026-03-20',
        }),
      );
      const members = dataSource.getRepository(AdmissionListMember);
      for (const [list, applicant, position] of [
        [merit, a1, 1],
        [waiting, a2, 1],
      ] as const) {
        await members.save(
          members.create({ tenant_id: t, list_id: list.id, applicant_id: applicant.id, position }),
        );
      }
      await dataSource.getRepository(AdmissionFeeProof).save(
        dataSource.getRepository(AdmissionFeeProof).create({
          tenant_id: t,
          applicant_id: a1.id,
          attachment_key: `tenants/${t}/admission-documents/${randomUUID()}.jpg`,
          method: 'BKASH',
          reference: 'TX-71',
          state: 'CONFIRMED',
          verified_by_user_id: admin.id,
          reason: null,
        }),
      );

      const snapshot = async (tenant: string) => {
        const strip = (rows: object[]) =>
          rows.map(
            ({ id: _i, tenant_id: _t, created_at: _c, updated_at: _u, ...rest }: any) => rest,
          );
        const ordered = async (e: any, order: object) =>
          strip(await dataSource.getRepository(e).find({ where: { tenant_id: tenant }, order }));
        return {
          intakes: strip(
            await dataSource.getRepository(AdmissionIntake).find({ where: { tenant_id: tenant } }),
          ).map(({ class_id: _c, academic_year_id: _y, ...r }: any) => r),
          applicants: (await ordered(AdmissionApplicant, { reference_number: 'ASC' })).map(
            ({ intake_id: _i, sibling_student_id: sib, ...r }: any) => ({ ...r, sib: !!sib }),
          ),
          stages: (await ordered(AdmissionStage, { position: 'ASC' })).map(
            ({ intake_id: _i, ...r }: any) => r,
          ),
          lists: (await ordered(AdmissionList, { kind: 'ASC' })).map(
            ({ intake_id: _i, ...r }: any) => r,
          ),
          proofs: (await ordered(AdmissionFeeProof, { reference: 'ASC' })).map(
            ({ applicant_id: _a, verified_by_user_id: _v, attachment_key: k, ...r }: any) => ({
              ...r,
              k: k.replace(tenant, 'T'),
            }),
          ),
          results: await dataSource
            .getRepository(AdmissionStageResult)
            .countBy({ tenant_id: tenant }),
          members: await dataSource
            .getRepository(AdmissionListMember)
            .countBy({ tenant_id: tenant }),
        };
      };
      const before = await snapshot(t);

      // Same school: the file validates clean and a second restore changes nothing.
      const buffer = await withoutTags(await exportA(t));
      const same = await validationService.validate(buffer, t, dataSource.manager);
      expect(same.errors.filter((e) => e.severity === 'error')).toEqual([]);

      // Empty school (old rows let go first: ids are global): every row comes back.
      for (const e of [
        AdmissionFeeProof,
        AdmissionListMember,
        AdmissionStageResult,
        AdmissionList,
        AdmissionStage,
        AdmissionEvaluation,
        AdmissionApplicant,
        AdmissionIntake,
      ]) {
        await dataSource.getRepository(e).delete({ tenant_id: t });
      }
      const fresh = await newEmptySchool(admin);
      const job = await restoreInto(fresh, buffer, admin.id);
      expect(job.status).toBe(WorkbookJobStatus.DONE);
      const after = await snapshot(fresh);
      expect(after.results).toBe(3);
      expect(after.members).toBe(2);
      expect(after).toEqual(before);
    }, 180_000);
  });

  // ---- [47.x] teacher_assignments Role column: restore semantics ----------
  //
  // A small one-tenant fixture, restored back into the SAME tenant, so the
  // restore runs through the update / delete-by-absence paths that the
  // empty-tenant spine test above never reaches.
  describe('teacher_assignments Role column', () => {
    interface Fx {
      tenantId: string;
      sectionId: string;
      teacherA: Teacher;
      teacherB: Teacher;
      subjectId: string;
    }
    const CLASS = TeacherAssignmentType.CLASS_TEACHER;
    const ASSISTANT = TeacherAssignmentType.ASSISTANT_CLASS_TEACHER;
    const SUBJECT = TeacherAssignmentType.SUBJECT_TEACHER;

    async function seedSmall(): Promise<Fx> {
      const tenantId = randomUUID();
      const tag = tenantId.slice(0, 8);
      await dataSource.getRepository(School).save(
        dataSource.getRepository(School).create({
          id: tenantId,
          name: `Role Test School ${tag}`,
          slug: `role-${tag}`,
        }),
      );
      const year = await dataSource.getRepository(AcademicYear).save(
        dataSource.getRepository(AcademicYear).create({
          name: `2026-${tag}`,
          start_date: new Date('2026-01-01'),
          end_date: new Date('2026-12-31'),
          is_current: true,
          tenant_id: tenantId,
        }),
      );
      const klass = await dataSource.getRepository(Class).save(
        dataSource.getRepository(Class).create({
          name: `Six-${tag}`,
          numeric_grade: 6,
          academic_year_id: year.id,
          tenant_id: tenantId,
        }),
      );
      const section = await dataSource.getRepository(ClassSection).save(
        dataSource.getRepository(ClassSection).create({
          class_id: klass.id,
          section_name: 'A',
          capacity: null,
          tenant_id: tenantId,
        }),
      );
      const subject = await dataSource.getRepository(Subject).save(
        dataSource.getRepository(Subject).create({
          name_en: 'Mathematics',
          code: `MATH-${tag}`,
          tenant_id: tenantId,
        }),
      );
      const teachers: Teacher[] = [];
      for (const n of ['a', 'b']) {
        const user = await dataSource.getRepository(User).save(
          dataSource.getRepository(User).create({
            email: `role-${n}-${tag}@test.com`,
            full_name: `Role Teacher ${n}`,
            password_hash: 'not-the-asserted-hash',
          }),
        );
        await dataSource
          .getRepository(UserTenant)
          .save(
            dataSource
              .getRepository(UserTenant)
              .create({ user_id: user.id, tenant_id: tenantId, role: UserRole.TEACHER }),
          );
        teachers.push(
          await dataSource.getRepository(Teacher).save(
            dataSource.getRepository(Teacher).create({
              user_id: user.id,
              employee_id: `EMP-ROLE-${n}-${tag}`,
              designations: [TeacherDesignation.SUBJECT_TEACHER],
              tenant_id: tenantId,
            }),
          ),
        );
      }
      return {
        tenantId,
        sectionId: section.id,
        teacherA: teachers[0],
        teacherB: teachers[1],
        subjectId: subject.id,
      };
    }

    async function setAssignments(
      fx: Fx,
      rows: Array<{ teacher: Teacher; type: TeacherAssignmentType; subject?: boolean }>,
    ): Promise<void> {
      const repo = dataSource.getRepository(TeacherClassSection);
      await repo.delete({ tenant_id: fx.tenantId });
      await repo.save(
        rows.map((r) =>
          repo.create({
            tenant_id: fx.tenantId,
            teacher_id: r.teacher.id,
            section_id: fx.sectionId,
            subject_id: r.subject ? fx.subjectId : null,
            assignment_type: r.type,
          }),
        ),
      );
    }

    async function exportOf(tenantId: string): Promise<Buffer> {
      const job = await dataSource.getRepository(WorkbookJob).save(
        dataSource.getRepository(WorkbookJob).create({
          tenant_id: tenantId,
          kind: WorkbookJobKind.EXPORT,
          source: WorkbookJobSource.MANUAL,
          status: WorkbookJobStatus.QUEUED,
          requested_by_user_id: null,
        }),
      );
      await exportProcessor.process(fakeExportJob(job.id, tenantId));
      const done = await dataSource
        .getRepository(WorkbookJob)
        .findOneOrFail({ where: { id: job.id } });
      expect(done.status).toBe(WorkbookJobStatus.DONE);
      return storage.objects.get(done.storage_key as string) as Buffer;
    }

    async function restoreInto(tenantId: string, buffer: Buffer): Promise<WorkbookJob> {
      const stagingKey = `staging/${randomUUID()}.xlsx`;
      await storage.put(stagingKey, buffer);
      const { stagingId } = await staging.stage(tenantId, OPERATOR_ID, {
        workbook_storage_key: stagingKey,
        meta: {},
        tabs: [],
        totals: { creates: 0, updates: 0, unchanged: 0, deletes: 0 },
        hardErrorCount: 0,
        isEmptyTenant: false,
        errors: [],
        warnings: [],
      });
      const snapshot = await dataSource.getRepository(WorkbookJob).save(
        dataSource.getRepository(WorkbookJob).create({
          tenant_id: tenantId,
          kind: WorkbookJobKind.SNAPSHOT,
          source: WorkbookJobSource.SNAPSHOT,
          status: WorkbookJobStatus.DONE,
          requested_by_user_id: OPERATOR_ID,
        }),
      );
      const job = await dataSource.getRepository(WorkbookJob).save(
        dataSource.getRepository(WorkbookJob).create({
          tenant_id: tenantId,
          kind: WorkbookJobKind.RESTORE,
          source: WorkbookJobSource.MANUAL,
          status: WorkbookJobStatus.QUEUED,
          requested_by_user_id: OPERATOR_ID,
          staging_id: stagingId,
          snapshot_job_id: snapshot.id,
        }),
      );
      await restoreProcessor.process(fakeRestoreJob(job.id));
      return dataSource.getRepository(WorkbookJob).findOneOrFail({ where: { id: job.id } });
    }

    async function rolesIn(fx: Fx): Promise<string[]> {
      const rows = await dataSource
        .getRepository(TeacherClassSection)
        .find({ where: { tenant_id: fx.tenantId } });
      const name = (id: string) => (id === fx.teacherA.id ? 'A' : 'B');
      return rows.map((r) => `${name(r.teacher_id)}:${r.assignment_type}`).sort();
    }

    /** Drops the `role` column from the teacher_assignments sheet, i.e. what a pre-47 backup looks like. */
    async function stripRoleColumn(buffer: Buffer): Promise<Buffer> {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as any);
      const sheet = wb.getWorksheet('teacher_assignments')!;
      const header = (sheet.getRow(1).values as unknown[]).map((v) => String(v ?? ''));
      const col = header.indexOf('role');
      expect(col, 'export must carry the role column').toBeGreaterThan(0);
      sheet.spliceColumns(col, 1);
      return Buffer.from(await wb.xlsx.writeBuffer());
    }

    it('restores a pre-47 file (no Role column) with roles inferred', async () => {
      const fx = await seedSmall();
      await setAssignments(fx, [
        { teacher: fx.teacherA, type: CLASS },
        { teacher: fx.teacherA, type: SUBJECT, subject: true },
      ]);
      const old = await stripRoleColumn(await exportOf(fx.tenantId));
      await dataSource.getRepository(TeacherClassSection).delete({ tenant_id: fx.tenantId });

      const job = await restoreInto(fx.tenantId, old);

      expect(job.status).toBe(WorkbookJobStatus.DONE);
      expect(await rolesIn(fx)).toEqual(['A:CLASS_TEACHER', 'A:SUBJECT_TEACHER']);
    }, 60_000);

    it('class-teacher swap A -> B on restore succeeds (#1048): DB has A as CLASS, file has B', async () => {
      const fx = await seedSmall();
      await setAssignments(fx, [{ teacher: fx.teacherB, type: CLASS }]);
      const file = await exportOf(fx.tenantId);
      await setAssignments(fx, [{ teacher: fx.teacherA, type: CLASS }]);

      const job = await restoreInto(fx.tenantId, file);

      expect(job.status).toBe(WorkbookJobStatus.DONE);
      expect(job.failed_tab).toBeNull();
      // B is the class teacher, A has no homeroom row left.
      expect(await rolesIn(fx)).toEqual(['B:CLASS_TEACHER']);
    }, 60_000);

    it('swap with the old class teacher kept as ASSISTANT: DB A=CLASS,B=ASSISTANT; file A=ASSISTANT,B=CLASS', async () => {
      const fx = await seedSmall();
      await setAssignments(fx, [
        { teacher: fx.teacherA, type: ASSISTANT },
        { teacher: fx.teacherB, type: CLASS },
      ]);
      const file = await exportOf(fx.tenantId);
      await setAssignments(fx, [
        { teacher: fx.teacherA, type: CLASS },
        { teacher: fx.teacherB, type: ASSISTANT },
      ]);

      const job = await restoreInto(fx.tenantId, file);

      expect(job.status).toBe(WorkbookJobStatus.DONE);
      expect(await rolesIn(fx)).toEqual(['A:ASSISTANT_CLASS_TEACHER', 'B:CLASS_TEACHER']);
    }, 60_000);

    async function editWorkbook(
      buffer: Buffer,
      fn: (wb: ExcelJS.Workbook) => void,
    ): Promise<Buffer> {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as any);
      fn(wb);
      return Buffer.from(await wb.xlsx.writeBuffer());
    }

    /** Column number (1-based) of a header in row 1 of a sheet. */
    function colOf(sheet: ExcelJS.Worksheet, key: string): number {
      const c = (sheet.getRow(1).values as unknown[]).map((v) => String(v ?? '')).indexOf(key);
      expect(c, `column ${key}`).toBeGreaterThan(0);
      return c;
    }

    async function hardErrors(tenantId: string, buffer: Buffer): Promise<string[]> {
      const v = await validationService.validate(buffer, tenantId, dataSource.manager);
      return v.errors.filter((e) => e.severity === 'error').map((e) => e.message);
    }

    it('id-matched swap on restore: teacher cell changed A -> B, id kept; B is CLASS, A has none', async () => {
      const fx = await seedSmall();
      await setAssignments(fx, [{ teacher: fx.teacherA, type: CLASS }]);
      const file = await editWorkbook(await exportOf(fx.tenantId), (wb) => {
        const sheet = wb.getWorksheet('teacher_assignments')!;
        sheet.getRow(2).getCell(colOf(sheet, 'teacher')).value = fx.teacherB.employee_id;
      });

      const job = await restoreInto(fx.tenantId, file);

      expect(job.status).toBe(WorkbookJobStatus.DONE);
      expect(await rolesIn(fx)).toEqual(['B:CLASS_TEACHER']);
    }, 60_000);

    it('validation rejects two different teachers as CLASS for one section in one file', async () => {
      const fx = await seedSmall();
      await setAssignments(fx, [{ teacher: fx.teacherA, type: CLASS }]);
      const file = await editWorkbook(await exportOf(fx.tenantId), (wb) => {
        const sheet = wb.getWorksheet('teacher_assignments')!;
        const copy = sheet.getRow(2).values as unknown[];
        const row = [...copy];
        row[colOf(sheet, 'id')] = randomUUID();
        row[colOf(sheet, 'teacher')] = fx.teacherB.employee_id;
        sheet.addRow(row.slice(1));
      });

      const errors = await hardErrors(fx.tenantId, file);

      expect(errors.some((m) => m.includes('conflict'))).toBe(true);
    }, 60_000);

    it('validation rejects CLASS and ASSISTANT for the same teacher and section', async () => {
      const fx = await seedSmall();
      await setAssignments(fx, [{ teacher: fx.teacherA, type: CLASS }]);
      const file = await editWorkbook(await exportOf(fx.tenantId), (wb) => {
        const sheet = wb.getWorksheet('teacher_assignments')!;
        const row = [...(sheet.getRow(2).values as unknown[])];
        row[colOf(sheet, 'id')] = randomUUID();
        row[colOf(sheet, 'role')] = 'ASSISTANT_CLASS_TEACHER';
        sheet.addRow(row.slice(1));
      });

      const errors = await hardErrors(fx.tenantId, file);

      expect(errors.some((m) => m.includes('Duplicate key'))).toBe(true);
    }, 60_000);

    it("a TEMPLATE workbook cannot displace the section's current class teacher", async () => {
      const fx = await seedSmall();
      await setAssignments(fx, [{ teacher: fx.teacherB, type: CLASS }]);
      const file = await editWorkbook(await exportOf(fx.tenantId), (wb) => {
        const meta = wb.getWorksheet('_meta')!;
        meta.eachRow((row) => {
          if (String(row.getCell(1).value) === 'kind') row.getCell(2).value = 'TEMPLATE';
        });
      });
      await setAssignments(fx, [{ teacher: fx.teacherA, type: CLASS }]);

      const errors = await hardErrors(fx.tenantId, file);

      expect(errors.some((m) => m.includes('never deletes'))).toBe(true);
      // Control: the same swap as a BACKUP is accepted (covered by the swap test above).
    }, 60_000);
  });

  describe('leave_records upsert on an id-matched row', () => {
    // Regression: `load()` eager-loads `application`, and a loaded relation beats the FK
    // column on save. A restore matching the row by id must still apply a cleared cell.
    it('clearing the application cell unlinks the leave, even though load() fetched the relation', async () => {
      const tenantId = randomUUID();
      const tag = tenantId.slice(0, 8);
      await dataSource.getRepository(School).save(
        dataSource.getRepository(School).create({
          id: tenantId,
          name: `Leave Upsert ${tag}`,
          slug: `leave-upsert-${tag}`,
        }),
      );
      const user = await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `leave-upsert-${tag}@test.com`,
          full_name: 'Leave Upsert Staff',
        }),
      );
      const profile = await dataSource.getRepository(StaffProfile).save(
        dataSource.getRepository(StaffProfile).create({
          tenant_id: tenantId,
          user_id: user.id,
          employee_id: `EMP-${tag}`,
        }),
      );
      const application = await dataSource.getRepository(Application).save(
        dataSource.getRepository(Application).create({
          tenant_id: tenantId,
          type: ApplicationType.STAFF_LEAVE,
          status: ApplicationStatus.APPROVED,
          source: ApplicationSource.APP,
          serial_year: 2026,
          serial_no: 1,
          subject_staff_profile_id: profile.id,
          applicant_user_id: user.id,
          payload: {},
          letter_text: 'x',
          letter_locale: 'en',
        }),
      );
      const leave = await dataSource.getRepository(LeaveRecord).save(
        dataSource.getRepository(LeaveRecord).create({
          tenant_id: tenantId,
          staff_profile_id: profile.id,
          leave_type: LeaveType.CASUAL,
          start_date: '2026-03-10',
          end_date: '2026-03-11',
          days: 2,
          status: LeaveStatus.APPROVED,
          reason: null,
          application_id: application.id,
        }),
      );

      const [existing] = await leaveRecordTab.load(tenantId, dataSource.manager);
      expect(existing.application?.id).toBe(application.id);
      await leaveRecordTab.upsert(
        {
          id: leave.id,
          staff_profile_id: profile.id,
          leave_type: LeaveType.CASUAL,
          start_date: '2026-03-10',
          end_date: '2026-03-11',
          days: 2,
          status: LeaveStatus.APPROVED,
          reason: null,
          approved_by: null,
          application_id: null,
          decided_at: null,
          staff_profile_key: profile.employee_id,
          approved_by_key: null,
          application_key: null,
        },
        existing,
        tenantId,
        dataSource.manager,
      );

      const after = await dataSource.getRepository(LeaveRecord).findOneByOrFail({ id: leave.id });
      expect(after.application_id).toBeNull();
    }, 60_000);
  });
});
