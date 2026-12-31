import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditAction } from '@biddaloy/shared';
import { Designation } from './entities/designation.entity';
import { AuditService } from '../audit/audit.service';
import { assertNoLiveDependents } from '../../common/utils/live-dependents';
import { CreateDesignationDto, UpdateDesignationDto } from './dto/designation.dto';

/** True when `err` is a Postgres unique-violation (SQLSTATE 23505) — the
 * partial unique index on `(tenant_id, title_en) WHERE deleted_at IS NULL`. */
function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  return (err as { code?: unknown }).code === '23505';
}

/** An emptied Bangla title is stored as null, so screens fall back to the English one. */
function withNullTitleBn<T extends { title_bn?: string | null }>(dto: T) {
  return dto.title_bn == null ? dto : { ...dto, title_bn: dto.title_bn.trim() || null };
}

/** CRUD for the tenant-editable designation (job title) list. 23.2.1. */
@Injectable()
export class DesignationService {
  constructor(
    @InjectRepository(Designation)
    private readonly repo: Repository<Designation>,
    private readonly auditService: AuditService,
  ) {}

  async findAll(tenantId: string): Promise<Designation[]> {
    return this.repo.find({ where: { tenant_id: tenantId }, order: { title_en: 'ASC' } });
  }

  async findOne(id: string, tenantId: string): Promise<Designation> {
    const designation = await this.repo.findOne({ where: { id, tenant_id: tenantId } });
    if (!designation) throw new NotFoundException('Designation not found');
    return designation;
  }

  async create(
    dto: CreateDesignationDto,
    tenantId: string,
    actorUserId: string,
  ): Promise<Designation> {
    let created: Designation;
    try {
      created = await this.repo.save(
        this.repo.create({ ...withNullTitleBn(dto), tenant_id: tenantId }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('A designation with this title already exists');
      }
      throw err;
    }
    await this.auditService.record({
      action: AuditAction.CREATE,
      entity_type: 'Designation',
      entity_id: created.id,
      tenant_id: tenantId,
      performed_by_user_id: actorUserId,
      new_values: { ...dto },
    });
    return created;
  }

  async update(
    id: string,
    dto: UpdateDesignationDto,
    tenantId: string,
    actorUserId: string,
  ): Promise<Designation> {
    const existing = await this.findOne(id, tenantId);
    if (Object.keys(dto).length === 0) return existing;
    try {
      await this.repo.update({ id, tenant_id: tenantId }, withNullTitleBn(dto));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('A designation with this title already exists');
      }
      throw err;
    }
    await this.auditService.record({
      action: AuditAction.UPDATE,
      entity_type: 'Designation',
      entity_id: id,
      tenant_id: tenantId,
      performed_by_user_id: actorUserId,
      old_values: { ...existing },
      new_values: { ...dto },
    });
    return this.findOne(id, tenantId);
  }

  /** Refused (409 `DESIGNATION_IN_USE`) while any staff history row, open or closed, names it. */
  async remove(id: string, tenantId: string, actorUserId: string): Promise<void> {
    await this.repo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Designation);
      // `StaffHrService.promote` share-locks this row, so no history row slips in after the count.
      const existing = await repo.findOne({
        where: { id, tenant_id: tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!existing) throw new NotFoundException('Designation not found');
      await assertNoLiveDependents(manager, Designation, id, {
        code: 'DESIGNATION_IN_USE',
        message: 'Staff have or had this designation. It cannot be deleted.',
      });
      await repo.softDelete({ id, tenant_id: tenantId });
      await this.auditService.record(
        {
          action: AuditAction.DELETE,
          entity_type: 'Designation',
          entity_id: id,
          tenant_id: tenantId,
          performed_by_user_id: actorUserId,
          old_values: { ...existing },
        },
        manager,
      );
    });
  }
}
