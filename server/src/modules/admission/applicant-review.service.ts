import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, ILike, EntityManager, Not, In, Raw } from 'typeorm';
import { normalizeSearchTerm } from '../../common/utils/normalize-search-term.util';
import {
  AdmissionApplicantStatus,
  AdmissionDocumentType,
  PhotoConsent,
  AdmissionEvaluationDecision,
  AuditAction,
  type AdmissionGuardianMatchDto,
} from '@biddaloy/shared';
import { isMissingObjectError } from '../schools/profile/logo.service';
import { AdmissionApplicant } from './entities/admission-applicant.entity';
import { AdmissionEvaluation } from './entities/admission-evaluation.entity';
import { AdmissionIntake } from './entities/admission-intake.entity';
import { AdmissionStage } from './entities/admission-stage.entity';
import { StudentService, GuardianService } from '../students/students.service';
import { Guardian } from '../students/entities/guardian.entity';
import { Student } from '../students/entities/student.entity';
import { EvaluateApplicantDto } from './dto/evaluate-applicant.dto';
import { AdmitApplicantDto } from './dto/admit-applicant.dto';
import { AdmissionNotificationService } from './admission-notification.service';
import { ListApplicantsDto } from './dto/list-applicants.dto';
import { bdPhoneTail } from '../communications/providers/shared/phone-number.util';
import { StorageService, type StoredObject } from '../storage/storage.service';
import { AuditService } from '../audit/audit.service';
import type { RequestContext } from '../../common/request-context.util';
import { assertYearOpen } from '../../common/utils/year-open.guard';

const ADMITTABLE: AdmissionApplicantStatus[] = [
  AdmissionApplicantStatus.PENDING,
  AdmissionApplicantStatus.SHORTLISTED,
  AdmissionApplicantStatus.OFFERED,
  AdmissionApplicantStatus.WAITING,
];

const DECISION_TO_STATUS: Record<AdmissionEvaluationDecision, AdmissionApplicantStatus> = {
  SHORTLIST: AdmissionApplicantStatus.SHORTLISTED,
  ADMIT: AdmissionApplicantStatus.ADMITTED,
  REJECT: AdmissionApplicantStatus.REJECTED,
};

/** [27.5] Staff review of `admission_applicants`: evaluate, admit (converts
 * to a real Student + Guardian via `GuardianService.findByPhoneAnyFormat`/
 * `.create`, see D7), or reject. */
@Injectable()
export class ApplicantReviewService {
  constructor(
    @InjectRepository(AdmissionApplicant)
    private readonly applicants: Repository<AdmissionApplicant>,
    @InjectRepository(AdmissionEvaluation)
    private readonly evaluations: Repository<AdmissionEvaluation>,
    private readonly studentService: StudentService,
    private readonly guardianService: GuardianService,
    private readonly notificationService: AdmissionNotificationService,
    private readonly storage: StorageService,
    private readonly auditService: AuditService,
  ) {}

  /** [PUB-05] The bytes of one uploaded document. 404 across tenants or when absent. */
  async getDocument(
    id: string,
    type: AdmissionDocumentType,
    tenantId: string,
  ): Promise<StoredObject> {
    const applicant = await this.findOne(id, tenantId);
    const doc = applicant.documents.find((d) => d.type === type);
    if (!doc) throw new NotFoundException('Document not found');
    try {
      return await this.storage.getForTenant(doc.storage_key, tenantId);
    } catch (error) {
      // A row can outlive its object (deleted out of band): that is a 404, not a 500.
      if (isMissingObjectError(error)) throw new NotFoundException('Document not found');
      throw error;
    }
  }

  /** [PUB-06] Clear a REJECTED applicant's documents: row, audit, then the storage objects. */
  async deleteDocuments(
    id: string,
    tenantId: string,
    userId: string,
    context: RequestContext,
  ): Promise<void> {
    const keys = await this.applicants.manager.transaction(async (manager: EntityManager) => {
      const repo = manager.getRepository(AdmissionApplicant);
      const applicant = await repo.findOne({
        where: { id, tenant_id: tenantId, deleted_at: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!applicant) throw new NotFoundException('Admission applicant not found');
      if (applicant.status !== AdmissionApplicantStatus.REJECTED) {
        throw new ConflictException({
          message: "Only a rejected applicant's documents can be deleted.",
          details: { code: 'APPLICANT_NOT_REJECTED' },
        });
      }
      await repo.update({ id, tenant_id: tenantId }, { documents: [] });
      // Types only: never keys or file contents in the audit row.
      await this.auditService.record(
        {
          action: AuditAction.DELETE,
          entity_type: 'AdmissionApplicantDocuments',
          entity_id: id,
          tenant_id: tenantId,
          performed_by_user_id: userId,
          ip_address: context.ip,
          user_agent: context.userAgent,
          old_values: { types: applicant.documents.map((d) => d.type) },
          new_values: null,
        },
        manager,
      );
      return applicant.documents.map((d) => d.storage_key);
    });
    // Best-effort after commit: a dangling object is cheaper than a failed delete.
    await Promise.allSettled(keys.map((k) => this.storage.deleteForTenant(k, tenantId)));
  }

  /** [LIFE-09] The guardian (if any) this applicant's phone would attach to on admit. */
  async guardianMatch(id: string, tenantId: string): Promise<AdmissionGuardianMatchDto> {
    const applicant = await this.findOne(id, tenantId);
    const found = await this.guardianService.findByPhoneAnyFormat(
      applicant.guardian_phone,
      tenantId,
    );
    if (!found) return { guardian: null };
    return {
      guardian: {
        id: found.id,
        full_name: found.full_name,
        phone: found.phone ?? applicant.guardian_phone,
        student_names: (found.students ?? []).filter((s) => !s.deleted_at).map((s) => s.full_name),
      },
    };
  }

  private async findOne(id: string, tenantId: string): Promise<AdmissionApplicant> {
    const applicant = await this.applicants.findOne({
      where: { id, tenant_id: tenantId, deleted_at: IsNull() },
    });
    if (!applicant) throw new NotFoundException('Admission applicant not found');
    return applicant;
  }

  private assertMutable(applicant: AdmissionApplicant): void {
    if (applicant.status === AdmissionApplicantStatus.ADMITTED) {
      throw new ConflictException('Applicant is already admitted and cannot be modified');
    }
    if (applicant.status === AdmissionApplicantStatus.REJECTED) {
      throw new ConflictException('Applicant is already rejected and cannot be modified');
    }
    if (applicant.status === AdmissionApplicantStatus.EXPIRED) {
      throw new ConflictException('Applicant offer expired; an admin must re-offer');
    }
  }

  /** Records an evaluation row and, when a decision is given, moves the
   * applicant to SHORTLISTED/REJECTED. `decision: 'ADMIT'` is rejected here
   * — admitting creates student/guardian records and goes through `admit()`. */
  async evaluate(
    id: string,
    dto: EvaluateApplicantDto,
    tenantId: string,
    reviewerUserId: string,
  ): Promise<AdmissionApplicant> {
    const applicant = await this.findOne(id, tenantId);
    this.assertMutable(applicant);

    if (dto.decision === 'ADMIT') {
      throw new BadRequestException(
        'Use POST /admission/applicants/:id/admit to admit an applicant',
      );
    }
    if (dto.decision === 'SHORTLIST' && applicant.status !== AdmissionApplicantStatus.PENDING) {
      // Otherwise a second SHORTLIST decision on an already-SHORTLISTED
      // applicant re-saves and re-notifies the guardian for no real status
      // change.
      throw new ConflictException('Only a pending applicant can be shortlisted');
    }

    if (dto.decision) {
      // Conditioned on the status this method already verified above,
      // rather than trusting that read to still hold — otherwise a
      // concurrent admit() between the read and this write can flip the
      // applicant to ADMITTED while this update still lands, leaving a
      // SHORTLISTED/REJECTED status on an applicant a Student record
      // already exists for.
      const allowedFrom =
        dto.decision === 'SHORTLIST'
          ? AdmissionApplicantStatus.PENDING
          : Not(In([AdmissionApplicantStatus.ADMITTED, AdmissionApplicantStatus.REJECTED]));
      const result = await this.applicants.update(
        { id, tenant_id: tenantId, status: allowedFrom },
        { status: DECISION_TO_STATUS[dto.decision] },
      );
      if (result.affected === 0) {
        throw new ConflictException('Applicant status changed concurrently — please retry');
      }
    }

    await this.evaluations.save(
      this.evaluations.create({
        tenant_id: tenantId,
        applicant_id: id,
        reviewer_user_id: reviewerUserId,
        notes: dto.notes,
        decision: dto.decision ?? null,
      }),
    );

    const updated = await this.findOne(id, tenantId);
    if (dto.decision) await this.notifyStatusChange(updated);
    return updated;
  }

  async reject(
    id: string,
    tenantId: string,
    reviewerUserId: string,
    notes?: string,
  ): Promise<AdmissionApplicant> {
    const applicant = await this.findOne(id, tenantId);
    this.assertMutable(applicant);

    // Conditioned on the status just verified, not trusted to still hold —
    // see the matching comment in evaluate().
    const result = await this.applicants.update(
      {
        id,
        tenant_id: tenantId,
        status: Not(In([AdmissionApplicantStatus.ADMITTED, AdmissionApplicantStatus.REJECTED])),
      },
      { status: AdmissionApplicantStatus.REJECTED },
    );
    if (result.affected === 0) {
      throw new ConflictException('Applicant status changed concurrently — please retry');
    }

    await this.evaluations.save(
      this.evaluations.create({
        tenant_id: tenantId,
        applicant_id: id,
        reviewer_user_id: reviewerUserId,
        notes: notes ?? 'Rejected',
        decision: 'REJECT',
      }),
    );
    const updated = await this.findOne(id, tenantId);
    await this.notifyStatusChange(updated);
    return updated;
  }

  /** Admits from PENDING or SHORTLISTED (D6). Resolves/creates the guardian
   * by phone (same any-format lookup as `guardianMatch()`), creates the Student
   * linked to the intake's class section, records an ADMIT evaluation, and
   * marks the applicant ADMITTED — all inside one transaction. */
  async admit(
    id: string,
    dto: AdmitApplicantDto,
    tenantId: string,
    reviewerUserId: string,
  ): Promise<AdmissionApplicant> {
    const applicant = await this.findOne(id, tenantId);
    this.assertMutable(applicant);
    if (!ADMITTABLE.includes(applicant.status)) {
      throw new ConflictException(`Cannot admit an applicant with status ${applicant.status}`);
    }

    await this.applicants.manager.transaction(async (manager: EntityManager) => {
      // Lock the intake row for the duration of the transaction — same
      // pattern as the public submission path's seat-count check — so two
      // concurrent admit calls can't both read "seats left" and both admit.
      const intake = await manager
        .getRepository(AdmissionIntake)
        .createQueryBuilder('intake')
        .setLock('pessimistic_write')
        .where('intake.id = :id AND intake.tenant_id = :tenantId', {
          id: applicant.intake_id,
          tenantId,
        })
        .getOne();
      if (!intake) throw new NotFoundException('Admission intake not found');

      // An OFFERED applicant already holds a seat, so they are not counted against themselves.
      const heldCount = await manager.getRepository(AdmissionApplicant).count({
        where: {
          tenant_id: tenantId,
          intake_id: intake.id,
          status: In([AdmissionApplicantStatus.ADMITTED, AdmissionApplicantStatus.OFFERED]),
          ...(applicant.status === AdmissionApplicantStatus.OFFERED ? { id: Not(id) } : {}),
        },
      });
      if (heldCount >= intake.seat_count) {
        throw new ConflictException('This intake has no seats left');
      }

      // Re-read status under the intake lock, closing the race a second
      // concurrent admit call on the same applicant could otherwise win.
      const current = await manager
        .getRepository(AdmissionApplicant)
        .findOne({ where: { id, tenant_id: tenantId, deleted_at: IsNull() } });
      if (!current) throw new NotFoundException('Admission applicant not found');
      if (!ADMITTABLE.includes(current.status)) {
        throw new ConflictException(`Cannot admit an applicant with status ${current.status}`);
      }
      if (current.status === AdmissionApplicantStatus.WAITING) {
        const active: unknown[] = await manager.query(
          `SELECT 1 FROM admission_list_members m
             JOIN admission_lists l ON l.id = m.list_id
            WHERE m.applicant_id = $1 AND m.tenant_id = $2 AND m.deleted_at IS NULL
              AND l.deleted_at IS NULL AND l.activated_at IS NOT NULL
            LIMIT 1`,
          [id, tenantId],
        );
        if (active.length === 0) {
          throw new ConflictException('Cannot admit a waiting applicant whose list is not active');
        }
      }

      const existingGuardian = await this.guardianService.findByPhoneAnyFormat(
        applicant.guardian_phone,
        tenantId,
        manager,
      );
      // [LIFE-09] A phone match is never linked silently: staff pick link or create-new.
      if (existingGuardian && !dto.guardian_choice) {
        throw new ConflictException({
          message:
            'This phone number belongs to an existing guardian. Choose whether to link this child to that family or create a new guardian.',
          details: { code: 'GUARDIAN_MATCH_NEEDS_CHOICE', guardian_id: existingGuardian.id },
        });
      }
      // Phones are not unique (CREATE_NEW makes a second guardian on the same
      // phone), so link exactly the guardian staff were shown, never "a" match.
      const candidate =
        dto.guardian_choice === 'LINK_EXISTING' && dto.guardian_id
          ? await manager.getRepository(Guardian).findOne({
              where: { id: dto.guardian_id, tenant_id: tenantId, deleted_at: IsNull() },
            })
          : null;
      const shownGuardian =
        candidate && bdPhoneTail(candidate.phone ?? '') === bdPhoneTail(applicant.guardian_phone)
          ? candidate
          : null;
      if (dto.guardian_choice === 'LINK_EXISTING' && !shownGuardian) {
        throw new ConflictException({
          message: 'The matching guardian changed. Reload and choose again.',
          details: { code: 'GUARDIAN_MATCH_CHANGED' },
        });
      }
      const linked = !!shownGuardian;
      const guardianId = shownGuardian
        ? shownGuardian.id
        : (
            await this.guardianService.create(
              {
                full_name: applicant.guardian_name,
                phone: applicant.guardian_phone,
                email: applicant.guardian_email ?? undefined,
              },
              tenantId,
              manager,
              reviewerUserId,
            )
          ).id;

      if (
        dto.class_section_id &&
        intake.class_section_id &&
        dto.class_section_id !== intake.class_section_id
      ) {
        throw new BadRequestException('This round admits into a fixed section');
      }
      const sectionId = dto.class_section_id ?? intake.class_section_id;
      if (!sectionId) {
        throw new BadRequestException('This round has no section to admit into');
      }
      if (dto.class_section_id) {
        const rows: unknown[] = await manager.query(
          `SELECT 1 FROM class_sections s JOIN classes c ON c.id = s.class_id
            WHERE s.id = $1 AND s.tenant_id = $2 AND s.deleted_at IS NULL AND c.deleted_at IS NULL
              AND ($3::uuid IS NULL OR s.class_id = $3::uuid)
              AND ($4::uuid IS NULL OR c.academic_year_id = $4::uuid)`,
          [sectionId, tenantId, intake.class_id, intake.academic_year_id],
        );
        if (rows.length === 0) {
          throw new BadRequestException('The section does not belong to this round');
        }
      }
      if (intake.academic_year_id) {
        await assertYearOpen(manager, tenantId, intake.academic_year_id);
      }
      const student = await this.studentService.create(
        {
          full_name: applicant.applicant_name,
          class_section_id: sectionId,
          date_of_birth: applicant.date_of_birth,
          gender: applicant.gender,
          home_address: applicant.home_address ?? undefined,
          guardian_ids: [guardianId],
        },
        tenantId,
        manager,
        { userId: reviewerUserId },
      );
      // D25: carry the guardian's choice over (old applicant NULL -> UNKNOWN). The new student
      // has no photo, so nothing to delete or copy.
      await manager.getRepository(Student).update(
        { id: student.id, tenant_id: tenantId },
        {
          photo_consent: current.photo_consent ?? PhotoConsent.UNKNOWN,
          photo_consent_recorded_at: new Date(),
          photo_consent_recorded_by: reviewerUserId,
        },
      );

      await manager.getRepository(AdmissionEvaluation).save(
        manager.getRepository(AdmissionEvaluation).create({
          tenant_id: tenantId,
          applicant_id: id,
          reviewer_user_id: reviewerUserId,
          notes: dto.notes ?? (linked ? 'Admitted (linked to existing guardian)' : 'Admitted'),
          decision: 'ADMIT',
        }),
      );

      await manager
        .getRepository(AdmissionApplicant)
        .update({ id, tenant_id: tenantId }, { status: AdmissionApplicantStatus.ADMITTED });
    });

    const updated = await this.findOne(id, tenantId);
    await this.notifyStatusChange(updated);
    return updated;
  }

  /** OFFERED -> EXPIRED by staff. Not repeatable: a second call is a 409 (Rule 25 state decision). */
  async expire(
    id: string,
    tenantId: string,
    actor: { userId: string; ip?: string | null; userAgent?: string | null },
  ): Promise<AdmissionApplicant> {
    const applicant = await this.findOne(id, tenantId);
    await this.applicants.manager.transaction(async (manager: EntityManager) => {
      // Same intake lock admit() holds, so expiry and admission cannot interleave (intake first).
      await manager
        .getRepository(AdmissionIntake)
        .createQueryBuilder('intake')
        .setLock('pessimistic_write')
        .where('intake.id = :intakeId AND intake.tenant_id = :tenantId', {
          intakeId: applicant.intake_id,
          tenantId,
        })
        .getOne();
      const result = await manager
        .getRepository(AdmissionApplicant)
        .update(
          { id, tenant_id: tenantId, status: AdmissionApplicantStatus.OFFERED },
          { status: AdmissionApplicantStatus.EXPIRED },
        );
      if (result.affected === 0) {
        throw new ConflictException('Only an offered applicant can be expired');
      }
      await this.auditService.record(
        {
          action: AuditAction.UPDATE,
          entity_type: 'AdmissionApplicant',
          entity_id: id,
          tenant_id: tenantId,
          performed_by_user_id: actor.userId,
          ip_address: actor.ip,
          user_agent: actor.userAgent,
          old_values: { status: AdmissionApplicantStatus.OFFERED },
          new_values: { op: 'ADMISSION_OFFER_EXPIRED', status: AdmissionApplicantStatus.EXPIRED },
        },
        manager,
      );
    });
    return this.findOne(id, tenantId);
  }

  /** Best-effort — a notification failure must never fail the review
   * action itself (the status change already committed). */
  private async notifyStatusChange(applicant: AdmissionApplicant): Promise<void> {
    const intake = await this.applicants.manager
      .getRepository(AdmissionIntake)
      .findOne({ where: { id: applicant.intake_id } });
    try {
      await this.notificationService.notifyStatusChange(
        applicant,
        intake?.title ?? 'the admission intake',
      );
    } catch {
      // best-effort: notificationService already logs the failure on the
      // CommunicationLog row; a review action must never fail because a
      // notification could not be sent.
    }
  }

  /** Latest fee proof (method, reference) per applicant, tenant-scoped; plus `has_sibling`. */
  private async withFeeInfo<T extends AdmissionApplicant>(rows: T[], tenantId: string) {
    const latest = new Map<string, { method: string; reference: string | null }>();
    if (rows.length > 0) {
      const proofs = (await this.applicants.manager.query(
        `SELECT DISTINCT ON (applicant_id) applicant_id, method, reference
           FROM admission_fee_proofs
          WHERE tenant_id = $1 AND applicant_id = ANY($2::uuid[]) AND deleted_at IS NULL
          ORDER BY applicant_id, created_at DESC, id ASC`,
        [tenantId, rows.map((r) => r.id)],
      )) as { applicant_id: string; method: string; reference: string | null }[];
      for (const p of proofs) latest.set(p.applicant_id, p);
    }
    return rows.map((r) => ({
      ...r,
      fee_method: latest.get(r.id)?.method ?? null,
      fee_reference: latest.get(r.id)?.reference ?? null,
      has_sibling: r.sibling_student_id !== null && r.sibling_student_id !== undefined,
    }));
  }

  /**
   * [71.4.00b] `stage_id` filter: same rule as the stage's own roster
   * (`AdmissionStageResultService.eligible`): not FEE_PENDING, and passed the nearest earlier real
   * stage. Resolved here as a tenant-scoped `id IN (...)` with bound params.
   */
  private async stageRoster(stageId: string, tenantId: string) {
    const manager = this.applicants.manager;
    const stage = await manager
      .getRepository(AdmissionStage)
      .findOne({ where: { id: stageId, tenant_id: tenantId, deleted_at: IsNull() } });
    if (!stage) throw new NotFoundException('Admission stage not found');
    const [prev] = (await manager.query(
      `SELECT id FROM admission_stages
        WHERE tenant_id = $1 AND intake_id = $2 AND deleted_at IS NULL
          AND position < $3 AND kind NOT IN ('NONE', 'FIRST_COME')
        ORDER BY position DESC LIMIT 1`,
      [tenantId, stage.intake_id, stage.position],
    )) as { id: string }[];
    const params = {
      rosterTenant: tenantId,
      rosterPrev: prev?.id ?? null,
      rosterFeePending: AdmissionApplicantStatus.FEE_PENDING,
    };
    return {
      intakeId: stage.intake_id,
      match: Raw(
        (alias) => `${alias} IN (
          SELECT r.id FROM admission_applicants r
           WHERE r.tenant_id = :rosterTenant AND r.deleted_at IS NULL AND r.status <> :rosterFeePending
             AND (:rosterPrev::uuid IS NULL OR EXISTS (
                   SELECT 1 FROM admission_stage_results p
                    WHERE p.tenant_id = :rosterTenant AND p.stage_id = :rosterPrev
                      AND p.applicant_id = r.id AND p.passed = true AND p.deleted_at IS NULL)))`,
        params,
      ),
    };
  }

  /** [27.10, 71.4.00b] Tenant-scoped applicant list for the staff screen. Every filter is applied
   * in SQL before paging; `sort=roll` orders by roll (unnumbered last), then name. */
  async list(
    tenantId: string,
    filters: ListApplicantsDto,
  ): Promise<{
    data: (AdmissionApplicant & {
      fee_method: string | null;
      fee_reference: string | null;
      has_sibling: boolean;
    })[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 50;
    const roster = filters.stage_id ? await this.stageRoster(filters.stage_id, tenantId) : null;
    if (roster && filters.intakeId && filters.intakeId !== roster.intakeId)
      return { data: [], total: 0, page, limit, totalPages: 0 };
    const base = {
      tenant_id: tenantId,
      deleted_at: IsNull(),
      ...(roster
        ? { intake_id: roster.intakeId, id: roster.match }
        : filters.intakeId
          ? { intake_id: filters.intakeId }
          : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.fee_state ? { fee_state: filters.fee_state } : {}),
      ...(filters.source ? { source: filters.source } : {}),
      ...(filters.quota_tag
        ? {
            quota_tags: Raw((alias) => `${alias} @> :quotaTag::jsonb`, {
              quotaTag: JSON.stringify([filters.quota_tag]),
            }),
          }
        : {}),
    };
    // Rule 4: the term is a bound parameter (ILike value), LIKE wildcards escaped.
    const search = normalizeSearchTerm(filters.search);
    const where = search
      ? [
          { ...base, applicant_name: ILike(`%${search}%`) },
          { ...base, reference_number: ILike(`%${search}%`) },
          { ...base, guardian_phone: ILike(`%${search}%`) },
        ]
      : base;
    const [data, total] = await this.applicants.findAndCount({
      where,
      // `id` breaks ties so a page boundary never repeats or skips a row.
      order:
        filters.sort === 'roll'
          ? { roll_number: { direction: 'ASC', nulls: 'LAST' }, applicant_name: 'ASC', id: 'ASC' }
          : { created_at: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return {
      data: await this.withFeeInfo(data, tenantId),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /** [27.10] One applicant plus its evaluation history, newest first, for
   * the staff detail screen. */
  async findWithHistory(
    id: string,
    tenantId: string,
  ): Promise<{
    applicant: AdmissionApplicant & {
      fee_method: string | null;
      fee_reference: string | null;
      has_sibling: boolean;
    };
    evaluations: AdmissionEvaluation[];
  }> {
    const [applicant] = await this.withFeeInfo([await this.findOne(id, tenantId)], tenantId);
    const evaluations = await this.evaluations.find({
      where: { applicant_id: id, tenant_id: tenantId },
      order: { created_at: 'DESC' },
    });
    return { applicant, evaluations };
  }
}
