import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditAction, DEFAULT_HOMEWORK_SETTINGS, HomeworkGradingMode } from '@biddaloy/shared';
import type { HomeworkSectionOverrides } from '@biddaloy/shared';
import { ClassSection } from '../academics/entities/class-section.entity';
import { TeacherScopeService } from '../classes/teacher-scope.service';
import { SchoolsService } from '../schools/schools.service';
import { AuditService } from '../audit/audit.service';
import { assertYearOpen } from '../../common/utils/year-open.guard';
import type { RequestContext } from '../../common/request-context.util';
import { HomeworkAccessService } from './homework-access.service';
import {
  HomeworkOverridesDto,
  HomeworkSectionSettingsResponseDto,
  normalizeHomeworkOverrides,
} from './dto/homework-overrides.dto';

interface CallerContext {
  role: string;
  userId: string;
  tenantId: string;
}

/** [103.6] One section's homework settings: its class teacher (or assistant) and admins only. */
@Injectable()
export class HomeworkOverridesService {
  constructor(
    @InjectRepository(ClassSection)
    private readonly sectionRepo: Repository<ClassSection>,
    private readonly access: HomeworkAccessService,
    private readonly teacherScope: TeacherScopeService,
    private readonly schoolsService: SchoolsService,
    private readonly audit: AuditService,
  ) {}

  async get(sectionId: string, ctx: CallerContext): Promise<HomeworkSectionSettingsResponseDto> {
    const section = await this.findManageable(sectionId, ctx);
    return this.view(section.homework_overrides, ctx.tenantId);
  }

  async set(
    sectionId: string,
    dto: HomeworkOverridesDto,
    ctx: CallerContext,
    context: RequestContext,
  ): Promise<HomeworkSectionSettingsResponseDto> {
    await this.findManageable(sectionId, ctx);
    const next = normalizeHomeworkOverrides(dto);
    await this.sectionRepo.manager.transaction(async (manager) => {
      await this.assertSectionYearOpen(manager, sectionId, ctx.tenantId);
      const section = await manager.findOne(ClassSection, {
        where: { id: sectionId, tenant_id: ctx.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!section) throw new NotFoundException('Section not found');
      const previous = normalizeHomeworkOverrides(section.homework_overrides);
      if (JSON.stringify(previous) === JSON.stringify(next)) return;
      await manager.update(
        ClassSection,
        { id: sectionId, tenant_id: ctx.tenantId },
        { homework_overrides: next },
      );
      await this.audit.record(
        {
          action: AuditAction.UPDATE,
          entity_type: 'ClassSection',
          entity_id: sectionId,
          tenant_id: ctx.tenantId,
          performed_by_user_id: ctx.userId,
          ip_address: context.ip,
          user_agent: context.userAgent,
          old_values: { homework_overrides: previous },
          new_values: { homework_overrides: next },
        },
        manager,
      );
    });
    return this.view(next, ctx.tenantId);
  }

  /** 404 for another tenant's section and for a teacher who is not its class teacher.
   * `assertCanManageSection` is not enough: it also admits subject teachers. */
  private async findManageable(sectionId: string, ctx: CallerContext): Promise<ClassSection> {
    const section = await this.sectionRepo.findOne({
      where: { id: sectionId, tenant_id: ctx.tenantId },
    });
    const allowed =
      section &&
      (this.access.canManageTenantWide(ctx.role) ||
        (await this.teacherScope.rolesInSection({ ...ctx, sectionId })).homeroom !== null);
    if (!section || !allowed) throw new NotFoundException('Section not found');
    return section;
  }

  private async assertSectionYearOpen(
    manager: EntityManager,
    sectionId: string,
    tenantId: string,
  ): Promise<void> {
    const [row]: { academic_year_id: string }[] = await manager.query(
      `SELECT c.academic_year_id FROM class_sections cs
         JOIN classes c ON c.id = cs.class_id AND c.tenant_id = $2
        WHERE cs.id = $1 AND cs.tenant_id = $2`,
      [sectionId, tenantId],
    );
    if (!row) throw new NotFoundException('Section not found');
    await assertYearOpen(manager, tenantId, row.academic_year_id);
  }

  private async view(
    stored: HomeworkSectionOverrides | null,
    tenantId: string,
  ): Promise<HomeworkSectionSettingsResponseDto> {
    const school = (await this.schoolsService.getResolvedSettings(tenantId)).homework;
    const overrides = normalizeHomeworkOverrides(stored);
    return {
      overrides,
      effective: {
        notifyOnAssign: school?.notifyOnAssign === true && overrides?.notifyOnAssign !== false,
        notifyDefaulters:
          school?.notifyDefaulters === true && overrides?.notifyDefaulters !== false,
        defaultDueDays:
          overrides?.defaultDueDays ??
          school?.defaultDueDays ??
          DEFAULT_HOMEWORK_SETTINGS.defaultDueDays,
        defaultGradingMode:
          overrides?.defaultGradingMode ??
          school?.defaultGradingMode ??
          (DEFAULT_HOMEWORK_SETTINGS.defaultGradingMode as HomeworkGradingMode),
      },
    };
  }
}
