import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SyllabusService } from './syllabus.service';
import { StudyPlan } from '../study-plans/entities/study-plan.entity';
import { PlanScheduleService } from '../study-plans/plan-schedule.service';
import { StudyPlanDashboardService } from '../study-plans/study-plan-dashboard.service';
import { SchoolsService } from '../schools/schools.service';
import { SyllabusTopic } from './entities/syllabus-topic.entity';
import { Class } from '../academics/entities/class.entity';
import { Subject } from '../academics/entities/subject.entity';
import { TeacherScopeService } from '../classes/teacher-scope.service';
import { AuditService } from '../audit/audit.service';
import { SyllabusTopicStatus, UserRole } from '@biddaloy/shared';
import { toSyllabusTopicResponseDto } from './dto/syllabus.dto';

/**
 * Unit tests for [22.3.4]'s `SyllabusService`: create, reorder, edit
 * status, delete — plus the tenant IDOR guard on class_id/subject_id.
 */

const TENANT_ID = 'tenant-1';
const ADMIN = 'ADMIN';
const USER = 'user-1';

function topic(overrides: Partial<SyllabusTopic> = {}): SyllabusTopic {
  return {
    id: 'topic-1',
    tenant_id: TENANT_ID,
    class_id: 'class-1',
    subject_id: 'subj-1',
    name: 'Algebra basics',
    description: null,
    sequence: 1,
    status: SyllabusTopicStatus.PLANNED,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  } as SyllabusTopic;
}

function createRepoStub(existing: SyllabusTopic[] = []) {
  const repo: any = {
    create: vi.fn((v: any) => v),
    save: vi.fn(async (v: any) => ({ id: `id-${Math.random()}`, ...v })),
    update: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
    find: vi.fn(async () => existing),
    findOne: vi.fn(async ({ where }: any) => existing.find((t) => t.id === where.id) ?? null),
    createQueryBuilder: vi.fn(() => {
      const qb: any = {
        where: vi.fn(() => qb),
        andWhere: vi.fn(() => qb),
        orderBy: vi.fn(() => qb),
        getMany: vi.fn(async () => existing),
      };
      return qb;
    }),
  };
  const manager = { getRepository: () => repo, query: vi.fn(async () => [] as unknown[]) };
  repo.manager = { ...manager, transaction: vi.fn(async (cb: any) => cb(manager)) };
  return repo;
}

async function buildService(existing: SyllabusTopic[] = []) {
  const topicRepo = createRepoStub(existing);
  const classRepo: any = {
    findOne: vi.fn(async ({ where }: any) => ({ id: where.id, tenant_id: where.tenant_id })),
  };
  const subjectRepo: any = {
    findOne: vi.fn(async ({ where }: any) => ({ id: where.id, tenant_id: where.tenant_id })),
  };
  const auditService = { record: vi.fn(async () => undefined) };

  const moduleRef = await Test.createTestingModule({
    providers: [
      SyllabusService,
      { provide: getRepositoryToken(SyllabusTopic), useValue: topicRepo },
      { provide: getRepositoryToken(Class), useValue: classRepo },
      { provide: getRepositoryToken(Subject), useValue: subjectRepo },
      { provide: getRepositoryToken(StudyPlan), useValue: {} },
      { provide: PlanScheduleService, useValue: {} },
      { provide: StudyPlanDashboardService, useValue: { expectedByClass: async () => new Map() } },
      {
        provide: SchoolsService,
        useValue: { getResolvedSettings: async () => ({ region: { timezone: 'UTC' } }) },
      },
      { provide: AuditService, useValue: auditService },
      { provide: TeacherScopeService, useValue: { teachesSubjectInClass: vi.fn() } },
    ],
  }).compile();

  return {
    service: moduleRef.get(SyllabusService),
    topicRepo,
    classRepo,
    subjectRepo,
    auditService,
  };
}

describe('SyllabusService', () => {
  it('findAll loads the subject, scoped to the tenant, and the mapper emits its names', async () => {
    const withSubject = topic({
      subject: { tenant_id: TENANT_ID, name_en: 'Mathematics', name_bn: 'গণিত' },
    } as Partial<SyllabusTopic>);
    const { service, topicRepo } = await buildService([withSubject]);

    const rows = await service.findAll(TENANT_ID, 'class-1');

    const arg = topicRepo.find.mock.calls[0][0];
    expect(arg.where.tenant_id).toBe(TENANT_ID);
    expect(arg.where.subject.tenant_id).toBe(TENANT_ID);
    expect(arg.relations.subject).toBe(true);
    expect(toSyllabusTopicResponseDto(rows[0]!)).toMatchObject({
      subject_name_en: 'Mathematics',
      subject_name_bn: 'গণিত',
    });
  });

  it('the mapper gives null names when the subject relation was not loaded', () => {
    expect(toSyllabusTopicResponseDto(topic())).toMatchObject({
      subject_name_en: null,
      subject_name_bn: null,
    });
  });

  it('creates a topic with default status PLANNED', async () => {
    const { service, topicRepo } = await buildService([]);

    const created = await service.create(
      { class_id: 'class-1', subject_id: 'subj-1', name: 'Algebra basics', sequence: 1 } as any,
      TENANT_ID,
      ADMIN,
      USER,
    );

    expect(created).toMatchObject({
      name: 'Algebra basics',
      tenant_id: TENANT_ID,
      status: SyllabusTopicStatus.PLANNED,
    });
    expect(topicRepo.save).toHaveBeenCalled();
  });

  it('rejects a create when class does not belong to this tenant', async () => {
    const { service, classRepo } = await buildService([]);
    classRepo.findOne.mockResolvedValueOnce(null);

    await expect(
      service.create(
        { class_id: 'class-x', subject_id: 'subj-1', name: 'X', sequence: 1 } as any,
        TENANT_ID,
        ADMIN,
        USER,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('edits a topic status', async () => {
    const existing = topic();
    const { service, topicRepo } = await buildService([existing]);

    await service.update(
      existing.id,
      { status: SyllabusTopicStatus.DONE } as any,
      TENANT_ID,
      ADMIN,
      USER,
    );

    expect(topicRepo.update).toHaveBeenCalledWith(
      { id: existing.id, tenant_id: TENANT_ID },
      { status: SyllabusTopicStatus.DONE },
    );
  });

  it('throws NotFoundException editing a topic that does not exist', async () => {
    const { service } = await buildService([]);

    await expect(
      service.update(
        'missing',
        { status: SyllabusTopicStatus.DONE } as any,
        TENANT_ID,
        ADMIN,
        USER,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('deletes a topic', async () => {
    const existing = topic();
    const { service, topicRepo } = await buildService([existing]);

    await service.remove(existing.id, TENANT_ID, ADMIN, USER);

    expect(topicRepo.delete).toHaveBeenCalledWith({ id: existing.id, tenant_id: TENANT_ID });
  });

  it('409s without deleting or auditing when a lesson plan uses the topic', async () => {
    const existing = topic();
    const { service, topicRepo, auditService } = await buildService([existing]);
    topicRepo.manager.query.mockResolvedValue([{ id: 'plan-1' }]);

    const err = await service.remove(existing.id, TENANT_ID, UserRole.ADMIN, USER).catch((e) => e);

    expect(err.getStatus()).toBe(409);
    expect(err.getResponse().details).toEqual({
      code: 'SYLLABUS_TOPIC_IN_USE',
      plans: [{ id: 'plan-1' }],
    });
    expect(topicRepo.delete).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('reorders a set of topics by bulk-updating sequence', async () => {
    const a = topic({ id: 'a', sequence: 1 });
    const b = topic({ id: 'b', sequence: 2 });
    const { service, topicRepo } = await buildService([a, b]);

    await service.reorder(
      [
        { id: 'a', sequence: 2 },
        { id: 'b', sequence: 1 },
      ],
      TENANT_ID,
      ADMIN,
      USER,
    );

    expect(topicRepo.update).toHaveBeenCalledWith(
      { id: 'a', tenant_id: TENANT_ID },
      { sequence: 2 },
    );
    expect(topicRepo.update).toHaveBeenCalledWith(
      { id: 'b', tenant_id: TENANT_ID },
      { sequence: 1 },
    );
  });

  it('rejects reorder with a duplicate id', async () => {
    const { service } = await buildService([]);

    await expect(
      service.reorder(
        [
          { id: 'a', sequence: 1 },
          { id: 'a', sequence: 2 },
        ],
        TENANT_ID,
        ADMIN,
        USER,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects reorder referencing an id outside this tenant', async () => {
    const a = topic({ id: 'a' });
    const { service } = await buildService([a]);

    const err = await service
      .reorder([{ id: 'not-mine', sequence: 1 }], TENANT_ID, ADMIN, USER)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotFoundException);
    expect((err as Error).message).toBe('Syllabus topic not found');
    expect((err as Error).message).not.toContain('not-mine');
  });
});
