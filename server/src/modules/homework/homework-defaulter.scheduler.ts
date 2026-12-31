import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Repository, IsNull } from 'typeorm';
import {
  EnrollmentStatus,
  HomeworkAssignmentStatus,
  HomeworkSubmissionStatus,
  ModuleKey,
} from '@biddaloy/shared';
import { HomeworkAssignment } from './entities/homework-assignment.entity';
import { HomeworkSubmission } from './entities/homework-submission.entity';
import { Student } from '../students/entities/student.entity';
import { HomeworkNoticeService } from './homework-notice.service';
import { ModuleStateReader } from '../auth/guards/module-state.reader';
import { isModuleOnForSchool } from '../schools/settings/school-modules.util';
import { SchoolsService } from '../schools/schools.service';
import { localToday } from '../attendance/attendance-policy.util';

export const HOMEWORK_DEFAULTER_SWEEP_QUEUE = 'homework-defaulter-sweep';
export const HOMEWORK_DEFAULTER_SWEEP_JOB_ID = 'homework-defaulter-sweep';
export const HOMEWORK_DEFAULTER_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000; // once a day

/** Yesterday's date (`YYYY-MM-DD`) in `timezone`, comparable against
 * `HomeworkAssignment.due_date` the same way `localToday` already is. */
function localYesterday(timezone: string): string {
  const today = new Date(`${localToday(timezone)}T00:00:00Z`);
  today.setUTCDate(today.getUTCDate() - 1);
  return today.toISOString().slice(0, 10);
}

/**
 * [22.3.3] Daily sweep: every `ACTIVE` `HomeworkAssignment` whose
 * `due_date` was yesterday, notify the guardians of every student whose
 * `HomeworkSubmission` is still `NOT_SUBMITTED`. Clones
 * `AbsenceNoticeScheduler`'s `OnModuleInit` + `upsertJobScheduler` +
 * per-tenant try/catch shape (one slow/broken tenant must not block the
 * rest of the sweep), but on a daily interval rather than 15 minutes since
 * `due_date` only changes once a day.
 */
@Injectable()
@Processor(HOMEWORK_DEFAULTER_SWEEP_QUEUE)
export class HomeworkDefaulterScheduler extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(HomeworkDefaulterScheduler.name);

  constructor(
    @InjectQueue(HOMEWORK_DEFAULTER_SWEEP_QUEUE) private readonly queue: Queue,
    @InjectRepository(HomeworkAssignment)
    private readonly assignmentRepo: Repository<HomeworkAssignment>,
    @InjectRepository(HomeworkSubmission)
    private readonly submissionRepo: Repository<HomeworkSubmission>,
    @InjectRepository(Student)
    private readonly studentRepo: Repository<Student>,
    private readonly schoolsService: SchoolsService,
    private readonly homeworkNoticeService: HomeworkNoticeService,
    private readonly moduleState: ModuleStateReader,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      HOMEWORK_DEFAULTER_SWEEP_JOB_ID,
      { every: HOMEWORK_DEFAULTER_SWEEP_INTERVAL_MS },
      {
        opts: {
          removeOnComplete: true,
          removeOnFail: 100,
        },
      },
    );
    this.logger.log(
      `Scheduled homework-defaulter sweep every ${HOMEWORK_DEFAULTER_SWEEP_INTERVAL_MS}ms`,
    );
  }

  async process(): Promise<void> {
    const tenants = await this.schoolsService.findAllActive();
    for (const tenant of tenants) {
      try {
        await this.sweepTenant(tenant.id);
      } catch (error) {
        this.logger.error(
          `Homework-defaulter sweep failed for tenant ${tenant.id}: ${String(error)}`,
        );
      }
    }
  }

  private async sweepTenant(tenantId: string): Promise<void> {
    // [77.2.10] D9: module off -> skip the school. A read failure throws into process()'s per-tenant catch.
    if (!(await isModuleOnForSchool(this.moduleState, tenantId, ModuleKey.homework))) return;
    const settings = await this.schoolsService.getResolvedSettings(tenantId);
    // [TIME-11] Switched off: no per-assignment queries at all.
    if (settings.homework?.notifyDefaulters !== true) return;
    const timezone = settings.region?.timezone ?? 'UTC';
    const dueDate = localYesterday(timezone);

    const assignments = await this.assignmentRepo.find({
      where: {
        tenant_id: tenantId,
        due_date: dueDate,
        status: HomeworkAssignmentStatus.ACTIVE,
        homework: { deleted_at: IsNull() },
      },
      relations: ['homework'],
    });
    if (assignments.length === 0) return;

    for (const assignment of assignments) {
      try {
        // No submission row means the student never uploaded: that is a
        // defaulter too. Targets minus anyone whose row is not NOT_SUBMITTED.
        const targets = await this.studentRepo.find({
          where: {
            tenant_id: tenantId,
            enrollment_status: EnrollmentStatus.ACTIVE,
            ...(assignment.section_id
              ? { class_section_id: assignment.section_id }
              : { id: assignment.student_id as string }),
          },
          relations: ['guardians'],
        });
        const rows = await this.submissionRepo.find({
          where: { tenant_id: tenantId, assignment_id: assignment.id },
        });
        const handled = new Set(
          rows
            .filter((r) => r.status !== HomeworkSubmissionStatus.NOT_SUBMITTED)
            .map((r) => r.student_id),
        );
        const defaulters = targets.filter((st) => !handled.has(st.id));
        if (defaulters.length === 0) continue;

        await this.homeworkNoticeService.notifyDefaulters(
          assignment,
          assignment.homework,
          defaulters,
        );
      } catch (error) {
        this.logger.error(
          `Homework-defaulter notice failed for assignment ${assignment.id} (tenant ${tenantId}): ${String(error)}`,
        );
      }
    }
  }
}
