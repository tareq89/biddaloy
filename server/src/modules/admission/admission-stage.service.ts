import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { AdmissionIntake } from './entities/admission-intake.entity';
import { AdmissionList } from './entities/admission-list.entity';
import { AdmissionStage } from './entities/admission-stage.entity';
import { AdmissionStageResult } from './entities/admission-stage-result.entity';
import {
  AdmissionStageResponseDto,
  CreateStageDto,
  toStageResponse,
  UpdateStageDto,
} from './dto/stage.dto';
import { assertYearOpen } from '../../common/utils/year-open.guard';
import {
  admissionStageHasResults,
  admissionStageKindLocked,
  admissionStageMarksLocked,
  admissionStagesLocked,
} from '../../common/filters/known-errors';
import { toHundredths } from './admission-merit.util';

const MAX_CONFIG_CHARS = 2000;
const MAX_TOTAL_MARKS = 1000;

function assertConfigSize(config: Record<string, unknown> | undefined): void {
  if (config && JSON.stringify(config).length > MAX_CONFIG_CHARS) {
    throw new BadRequestException('Stage config is too large');
  }
}

function assertTotalMarks(total: unknown): void {
  if (total === undefined || total === null) return;
  if (typeof total !== 'number' || !(total > 0) || total > MAX_TOTAL_MARKS) {
    throw new BadRequestException(`total_marks must be more than 0 and at most ${MAX_TOTAL_MARKS}`);
  }
  // Result entry reads marks in hundredths; more decimals would break the score grid.
  if (toHundredths(total) === null) {
    throw new BadRequestException('total_marks can have at most 2 decimals');
  }
}

/** [Epic 71 D1] Create/update/list/delete the stages of one round. Tenant-scoped; a write on a
 * round of a closed year is refused (Rule 28). Rounds from before Epic 71 have no year. */
@Injectable()
export class AdmissionStageService {
  constructor(
    @InjectRepository(AdmissionStage) private readonly stages: Repository<AdmissionStage>,
    private readonly dataSource: DataSource,
  ) {}

  /** Locks the round row for the write; 404 when it is not this tenant's. */
  async lockIntake(
    manager: EntityManager,
    intakeId: string,
    tenantId: string,
  ): Promise<AdmissionIntake> {
    const intake = await manager
      .getRepository(AdmissionIntake)
      .createQueryBuilder('i')
      .setLock('pessimistic_write')
      .where('i.id = :intakeId AND i.tenant_id = :tenantId AND i.deleted_at IS NULL', {
        intakeId,
        tenantId,
      })
      .getOne();
    if (!intake) throw new NotFoundException('Admission intake not found');
    if (intake.academic_year_id) await assertYearOpen(manager, tenantId, intake.academic_year_id);
    return intake;
  }

  private async getStage(
    manager: EntityManager,
    id: string,
    intakeId: string,
    tenantId: string,
  ): Promise<AdmissionStage> {
    const stage = await manager.getRepository(AdmissionStage).findOne({
      where: { id, intake_id: intakeId, tenant_id: tenantId, deleted_at: IsNull() },
    });
    if (!stage) throw new NotFoundException('Admission stage not found');
    return stage;
  }

  /** Results are written under the intake lock the caller holds, so none can slip in after this. */
  private async hasResults(
    manager: EntityManager,
    stageId: string,
    tenantId: string,
  ): Promise<boolean> {
    return manager
      .getRepository(AdmissionStageResult)
      .existsBy({ stage_id: stageId, tenant_id: tenantId });
  }

  /** Lists take the same intake lock, so this holds until the caller commits. */
  private async assertNoLists(
    manager: EntityManager,
    intakeId: string,
    tenantId: string,
  ): Promise<void> {
    const exists = await manager
      .getRepository(AdmissionList)
      .existsBy({ intake_id: intakeId, tenant_id: tenantId, deleted_at: IsNull() });
    if (exists) throw admissionStagesLocked();
  }

  async list(intakeId: string, tenantId: string): Promise<AdmissionStageResponseDto[]> {
    const intake = await this.dataSource
      .getRepository(AdmissionIntake)
      .findOne({ where: { id: intakeId, tenant_id: tenantId, deleted_at: IsNull() } });
    if (!intake) throw new NotFoundException('Admission intake not found');
    const rows = await this.stages.find({
      where: { intake_id: intakeId, tenant_id: tenantId, deleted_at: IsNull() },
      order: { position: 'ASC' },
    });
    return rows.map(toStageResponse);
  }

  async create(
    intakeId: string,
    dto: CreateStageDto,
    tenantId: string,
  ): Promise<AdmissionStageResponseDto> {
    assertConfigSize(dto.config);
    assertTotalMarks(dto.config?.total_marks);
    return this.dataSource.transaction(async (manager) => {
      await this.lockIntake(manager, intakeId, tenantId);
      await this.assertNoLists(manager, intakeId, tenantId);
      const repo = manager.getRepository(AdmissionStage);
      const { max } = (await repo
        .createQueryBuilder('s')
        .select('COALESCE(MAX(s.position), 0)', 'max')
        .where('s.intake_id = :intakeId AND s.tenant_id = :tenantId AND s.deleted_at IS NULL', {
          intakeId,
          tenantId,
        })
        .getRawOne()) as { max: number };
      const saved = await repo.save(
        repo.create({
          tenant_id: tenantId,
          intake_id: intakeId,
          position: Number(max) + 1,
          kind: dto.kind,
          title: dto.title ?? null,
          // Owned by the publish / cut-off routes: a client cannot forge them.
          config: (({ published_at: _p, cutoff_committed_at: _c, ...rest }) => rest)(
            (dto.config ?? {}) as Record<string, unknown>,
          ),
        }),
      );
      return toStageResponse(saved);
    });
  }

  async update(
    intakeId: string,
    id: string,
    dto: UpdateStageDto,
    tenantId: string,
  ): Promise<AdmissionStageResponseDto> {
    // PartialType re-allows null on every field; kind and config columns are NOT NULL.
    if (dto.kind === null || dto.config === null) {
      throw new BadRequestException('kind and config cannot be cleared');
    }
    assertConfigSize(dto.config);
    return this.dataSource.transaction(async (manager) => {
      await this.lockIntake(manager, intakeId, tenantId);
      const stage = await this.getStage(manager, id, intakeId, tenantId);
      if (dto.kind !== undefined && dto.kind !== stage.kind) {
        if (await this.hasResults(manager, stage.id, tenantId)) throw admissionStageKindLocked();
        stage.kind = dto.kind;
      }
      if (dto.title !== undefined) stage.title = dto.title;
      if (dto.config !== undefined) {
        // A stored value from before these limits may go back unchanged.
        if (dto.config.total_marks !== stage.config?.total_marks) {
          assertTotalMarks(dto.config.total_marks);
        }
        const marksChanged =
          Number(dto.config.total_marks ?? 0) !== Number(stage.config?.total_marks ?? 0);
        if (marksChanged && (await this.hasResults(manager, stage.id, tenantId))) {
          throw admissionStageMarksLocked();
        }
        // [#4184] The publish flag is owned by the publish route: keep it as stored.
        const { published_at: _drop, ...rest } = dto.config as Record<string, unknown>;
        const { cutoff_committed_at: _drop2, ...rest2 } = rest;
        const keep = stage.config?.published_at;
        const kept = stage.config?.cutoff_committed_at;
        stage.config = {
          ...rest2,
          ...(keep === undefined ? {} : { published_at: keep }),
          ...(kept === undefined ? {} : { cutoff_committed_at: kept }),
        };
      }
      return toStageResponse(await manager.getRepository(AdmissionStage).save(stage));
    });
  }

  async remove(intakeId: string, id: string, tenantId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockIntake(manager, intakeId, tenantId);
      const stage = await this.getStage(manager, id, intakeId, tenantId);
      if (await this.hasResults(manager, stage.id, tenantId)) throw admissionStageHasResults();
      await this.assertNoLists(manager, intakeId, tenantId);
      await manager.getRepository(AdmissionStage).softDelete({ id: stage.id, tenant_id: tenantId });
    });
  }
}
