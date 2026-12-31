import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Logger } from '@nestjs/common';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { Job } from 'bullmq';
import * as Sentry from '@sentry/node';
import { AuditAction } from '@biddaloy/shared';
import { AuditService } from '../../audit/audit.service';
import { StorageService } from '../../storage/storage.service';
import { ImportStagingService } from '../../bulk-import/import-staging.service';
import { TenantStatusService } from '../../schools/tenant-status.service';
import { InvitationService } from '../../account-access/invitation.service';
import { ALL_TABS } from '../codec/registry';
import { dropStaleRelations } from '../codec/stale-relations';
import { reviveRows, softDeletedRowIds } from '../codec/soft-deleted';
import { INSERT_ONLY_TABS } from '../codec/insert-only-tabs';
import { joinRequestedUsers } from '../tabs/people/users.tab';
import { assertRevivedSeats } from '../tabs/people/students.tab';
import type { User } from '../../users/entities/user.entity';
import { KeyIndex } from '../codec/key-index';
import { ValidationService } from '../import/validation.service';
import type { StagedValidation } from '../import/import.controller';
import {
  WorkbookJob,
  WorkbookJobProgress,
  WorkbookJobStatus,
  WorkbookRowCounts,
} from '../jobs/workbook-job.entity';
import { WorkbookJobEventsService } from '../export/workbook-job-events.service';
import { WORKBOOK_RESTORE_QUEUE, RestoreJobData } from './restore.constants';
import { RestoreService } from './restore.service';

/** How often to poll the snapshot job row while waiting for it to finish. */
const SNAPSHOT_POLL_INTERVAL_MS = 2000;

/** Give up waiting for the snapshot after this long — a stuck snapshot must
 * not hang the restore job forever. */
const SNAPSHOT_MAX_WAIT_MS = 10 * 60 * 1000;

/** How often to refresh the per-tenant restore lock's TTL while `process()`
 * is running. A fraction of RESTORE_LOCK_TTL_SEC (3600s) so a missed
 * renewal or two never lets the lock lapse mid-restore. */
const LOCK_RENEW_INTERVAL_MS = 5 * 60 * 1000;

/** Thrown by the lock-renewal timer when it discovers the lock is gone —
 * another restore could now be running concurrently for this tenant, so
 * this run must stop touching data immediately. */
class RestoreLockLostError extends Error {
  constructor() {
    super('Restore lock expired or was taken over mid-run.');
    this.name = 'RestoreLockLostError';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Matches the `pending:<tab>:<key>` placeholder `ValidationService.validate`
 * writes into a row's ref field when the referenced row does not exist yet
 * in the destination (see `validation.service.ts`'s `ctx.ref`) — it cannot
 * be a real id at validate time because nothing has been inserted yet.
 * The tab name is never itself a colon, so a non-greedy split on the first
 * two colons is exact. */
const PENDING_REF_PATTERN = /^pending:([^:]+):([\s\S]*)$/;

/** A row refers to a row this restore skipped on purpose; the row is skipped with a warning. */
class RowSkipped extends Error {
  constructor(
    readonly refTab: string,
    readonly refKey: string,
  ) {
    super(`waiting for ${refTab} row "${refKey}"`);
  }
}

/**
 * Walks a validated row (a plain object of primitives/arrays — never a live
 * entity) and replaces every `pending:<tab>:<key>` placeholder with the real
 * id that tab's row now has, using the live per-tab `KeyIndex`es this
 * processor built as it applied earlier tabs. `ALL_TABS` order guarantees a
 * tab is only ever applied after every tab it can reference (registry.ts's
 * `assertRegistryValid`), so the target tab's index is always populated by
 * the time a later tab needs it — a self-reference within the same tab is
 * covered too, since the current tab's own index is updated after each row.
 *
 * Generic (not per-tab-specific) because the placeholder already carries the
 * target tab name — no column metadata is needed to know which tab a
 * reference targets.
 */
function resolvePendingRefs(
  value: unknown,
  indexes: Map<string, KeyIndex>,
  skipped: ReadonlySet<string>,
): unknown {
  if (typeof value === 'string') {
    const match = PENDING_REF_PATTERN.exec(value);
    if (!match) return value;
    const [, refTab, key] = match;
    const resolved = indexes.get(refTab)?.get(key);
    // The target row was skipped on purpose (#2344), e.g. a person who still has to accept the
    // join request: this row waits too, the rest of the restore carries on.
    if (resolved === undefined && skipped.has(`${refTab}:${key}`))
      throw new RowSkipped(refTab, key);
    if (resolved === undefined) {
      // Failing open here would write the literal placeholder string into a
      // real column (silently, if the column is text/jsonb) — never do that.
      throw new Error(`Unresolved reference to "${refTab}": "${key}" not found.`);
    }
    return resolved;
  }
  if (Array.isArray(value)) {
    return value.map((v) => resolvePendingRefs(v, indexes, skipped));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolvePendingRefs(v, indexes, skipped);
    }
    return out;
  }
  return value;
}

/**
 * Worker half of the restore flow: waits for the pre-restore snapshot
 * (`RestoreService.request`, #607), then re-validates the originally
 * uploaded workbook (the #693 seam) and applies it tab by tab, one DB
 * transaction per tab, in `ALL_TABS` order.
 *
 * Deliberately one transaction *per tab*, not one for the whole restore:
 * D8 says an error partway through must leave earlier tabs' writes
 * committed, because the safety net for a bad restore is the snapshot
 * taken before it started, not a giant rollback.
 */
@Processor(WORKBOOK_RESTORE_QUEUE, { concurrency: 1 })
export class RestoreProcessor extends WorkerHost {
  private readonly logger = new Logger(RestoreProcessor.name);

  constructor(
    @InjectRepository(WorkbookJob) private readonly jobs: Repository<WorkbookJob>,
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly staging: ImportStagingService,
    private readonly validationService: ValidationService,
    private readonly invitations: InvitationService,
    private readonly audit: AuditService,
    private readonly events: WorkbookJobEventsService,
    private readonly restoreService: RestoreService,
    private readonly tenantStatus: TenantStatusService,
  ) {
    super();
  }

  async process(job: Job<RestoreJobData>): Promise<void> {
    const { jobId, inviteUsers } = job.data;

    const row = await this.jobs.findOne({ where: { id: jobId } });
    if (!row) {
      this.logger.warn(`RestoreProcessor: job row ${jobId} not found.`);
      return;
    }
    if (row.status === WorkbookJobStatus.DONE || row.status === WorkbookJobStatus.FAILED) {
      // Idempotent replay — a stalled-job recovery or a redelivered event
      // must not re-apply an already-terminal restore.
      return;
    }

    const tenantId = row.tenant_id;
    let currentTab: string | null = null;
    const rowCounts: WorkbookRowCounts = {};
    const deletedCounts: Record<string, number> = {};
    const createdUserIds: string[] = [];

    // Everything from here on lives inside the try: the per-tenant restore
    // lock is released only by `terminate` (or the success path), so any
    // throw that escapes `process()` — a DB blip on the RUNNING update, or
    // on one of the snapshot poll reads, which run for up to ten minutes —
    // would strand the lock until its TTL and leave the job row stuck at
    // RUNNING forever, with no FAILED status, no audit row and no email.
    // Refreshes the per-tenant lock's TTL while this restore runs, so a
    // long snapshot wait plus a large workbook never outlives
    // RESTORE_LOCK_TTL_SEC and lets a second restore start for the same
    // tenant. `lockLost` is checked at each safe checkpoint below rather
    // than aborting mid-flight, since a renewal failure races with work
    // already in progress.
    let lockLost = false;
    const lockRenewTimer = setInterval(() => {
      this.restoreService
        .renewLock(tenantId, row.id)
        .then((ok) => {
          if (!ok) lockLost = true;
        })
        .catch((err) => {
          this.logger.warn(
            `RestoreProcessor: lock renewal failed for job ${row.id}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
    }, LOCK_RENEW_INTERVAL_MS);

    try {
      await this.jobs.update(row.id, { status: WorkbookJobStatus.RUNNING, progress: null });

      const snapshotOk = await this.waitForSnapshot(row);
      if (!snapshotOk) {
        await this.terminate(row, tenantId, {
          status: WorkbookJobStatus.FAILED,
          error: 'SNAPSHOT_FAILED',
          failedTab: null,
        });
        return;
      }

      if (!row.staging_id) {
        throw new Error('Restore job has no staging_id.');
      }
      const staged = await this.staging.consume<StagedValidation>(
        tenantId,
        row.requested_by_user_id ?? '',
        row.staging_id,
      );
      if (!staged) {
        throw new Error('Staged import not found or already consumed.');
      }

      const stored = await this.storage.get(staged.workbook_storage_key);
      const chunks: Buffer[] = [];
      for await (const chunk of stored.body) {
        chunks.push(chunk as Buffer);
      }
      const buffer = Buffer.concat(chunks);

      // Re-validate fresh rather than trusting the staged preview: the
      // preview is only a summary (StagedValidation), never the typed rows
      // — see its own doc comment. This also guarantees the destination
      // data used to resolve natural-key refs is the tenant's *current*
      // state, not whatever it was at preview time.
      const validated = await this.validationService.validate(
        buffer,
        tenantId,
        this.dataSource.manager,
        undefined,
        { waitIfBusy: true },
      );

      if (validated.hardErrorCount > 0) {
        // A row that failed to re-parse is simply missing from `rows` — if
        // we proceeded, `deleteByAbsence` (true on 16/18 tabs, including
        // payments/invoices/student_fees/users) would read that absence as
        // "the user deleted this row" and delete it for real. Never apply a
        // partially-broken re-validation.
        throw new Error(
          `Re-validation found ${validated.hardErrorCount} error(s); aborting before any tab is touched.`,
        );
      }

      // Natural-key -> real id, one per tab, built up as tabs are applied so
      // a later tab (or a self-reference within the same tab) can resolve a
      // row created earlier in this same restore.
      const indexes = new Map<string, KeyIndex>();
      // `<tab>:<key>` of rows skipped on purpose (join-requested users and rows that wait on them).
      const skippedRefs = new Set<string>();

      for (const tab of ALL_TABS) {
        if (lockLost) throw new RestoreLockLostError();

        const tabResult = validated.tabs[tab.name];
        if (!tabResult?.present) continue;
        currentTab = tab.name;

        await this.dataSource.transaction(async (m) => {
          // [#688] Rows an earlier restore removed by soft delete come back when the file names
          // them again, so they match as existing below instead of inserting a duplicate.
          const revivable = await softDeletedRowIds(tab, tabResult.rows, tenantId, m);
          if (tab.name === 'students') {
            await assertRevivedSeats(m, tenantId, revivable, tabResult.rows);
          }
          await reviveRows(tab, revivable, tenantId, m);
          const existingEntities = await tab.load(tenantId, m);
          const index = KeyIndex.fromEntities(tab, existingEntities);
          indexes.set(tab.name, index);

          // Two indexes, matched id-first then by natural key — the exact
          // rule `DiffService.diff` uses to build the preview the admin
          // approved. Key-only matching here made the two disagree: a row
          // whose `id` survived the export but whose natural key was edited
          // in the workbook previews as an *update* (matched by id) and
          // then applies as a *create*, because the changed key misses this
          // map and `upsert` receives `existing: null`. The old row, never
          // matched, is then removed by `deleteByAbsence` — so a confirmed
          // "1 update" silently becomes "1 create + 1 delete".
          const existingById = new Map<string, (typeof existingEntities)[number]>();
          const existingByKey = new Map<string, (typeof existingEntities)[number]>();
          for (const entity of existingEntities) {
            const entityId: unknown = (entity as { id?: unknown }).id;
            if (typeof entityId === 'string') existingById.set(entityId, entity);
            existingByKey.set(tab.keyOf(entity), entity);
          }
          const matchedIds = new Set<string>();

          const insertOnly = INSERT_ONLY_TABS.has(tab.name);
          let applied = 0;
          let deleted = 0;
          for (const rawRow of tabResult.rows) {
            // Replace any `pending:<tab>:<key>` placeholder left by
            // ValidationService with the real id, now that earlier tabs'
            // rows are actually persisted — see `resolvePendingRefs`.
            let typedRow: never;
            try {
              typedRow = resolvePendingRefs(rawRow, indexes, skippedRefs) as never;
            } catch (err) {
              if (!(err instanceof RowSkipped)) throw err;
              // A person with only a pending join request is not a member yet: skip every row
              // that refers to them, so one shared person does not fail the whole restore.
              const skippedKey = tab.keyOf(rawRow as never);
              skippedRefs.add(`${tab.name}:${skippedKey}`);
              // The skipped row's existing record is still named in the file, so removal by
              // absence must not take it (it would be soft-deleted for a row we only skipped).
              const skippedId: unknown = (rawRow as { id?: unknown }).id;
              const skippedExisting =
                (typeof skippedId === 'string' ? existingById.get(skippedId) : undefined) ??
                existingByKey.get(skippedKey);
              const skippedExistingId = (skippedExisting as { id?: unknown } | undefined)?.id;
              if (typeof skippedExistingId === 'string') matchedIds.add(skippedExistingId);
              this.logger.warn(
                `RestoreProcessor: restore ${row.id} skipped a "${tab.name}" row (${skippedKey}): ${err.message}`,
              );
              continue;
            }
            const key = tab.keyOf(typedRow);
            const rowId: unknown = (typedRow as { id?: unknown }).id;
            const existing =
              (typeof rowId === 'string' ? existingById.get(rowId) : undefined) ??
              existingByKey.get(key) ??
              null;
            // D13: insert-only tabs never update an existing row. A kept row
            // is not a write, so only real upserts count as applied.
            const kept = insertOnly && existing !== null;
            // [#2761] A loaded relation must not beat the FK the file changed (every tab).
            if (!kept && existing !== null) dropStaleRelations(tab, typedRow, existing, m);
            const entity = kept
              ? existing
              : await tab.upsert(typedRow, existing, tenantId, m, row.requested_by_user_id);
            if (!kept) applied += 1;
            // Not a member here yet (a join request was filed): never index it,
            // never invite it. A later tab's ref to it then fails as unresolved.
            if (joinRequestedUsers.has(entity as User)) {
              skippedRefs.add(`${tab.name}:${key}`);
              continue;
            }
            const entityId = (entity as { id: string }).id;
            // Index by the key we already computed from the validated row,
            // not `tab.keyOf(entity)` — several tabs derive their key from
            // relations (`classes.tab.ts`, `sections.tab.ts`, ...) that
            // `upsert()`'s returned entity does not have populated, so
            // re-deriving from the entity degrades the key and can collide
            // across unrelated rows.
            index.add(key, entityId);
            matchedIds.add(entityId);

            if (tab.name === 'users' && existing === null) {
              createdUserIds.push(entityId);
            }
          }

          // Same guard as `DiffService`: a TEMPLATE workbook must never be
          // able to delete rows, no matter what the preview said.
          if (tab.deleteByAbsence && !insertOnly && validated.meta.kind !== 'TEMPLATE') {
            for (const entity of existingEntities) {
              const id = (entity as { id: string }).id;
              if (!matchedIds.has(id) && !tab.keeps?.(entity)) {
                await tab.remove(entity, m);
                deleted += 1;
              }
            }
          }

          rowCounts[tab.name] = applied;
          if (deleted > 0) deletedCounts[tab.name] = deleted;
        });

        await this.writeProgress(row.id, {
          tab: tab.name,
          done: tabResult.rows.length,
          total: tabResult.rows.length,
        });
      }

      // The terminal status write and its audit row must land together: a
      // crash or a swallowed audit failure between two separate writes
      // would leave a completed restore with no audit trail. Per-tab
      // transactions above stay untouched (D8) — this is a single
      // additional write, not a rollback of anything already applied.
      //
      // The lock goes first (#2210): every tab is applied, so writes are safe again, and a client
      // that polls DONE and writes at once must never get the freeze's 423. If the DONE write then
      // fails, `terminate` below releases again, which is a no-op.
      await this.restoreService.release(tenantId, row.id).catch(() => undefined);
      const finishedAt = new Date();
      const landed = await this.dataSource.transaction(async (m) => {
        // Only a still-RUNNING job may become DONE (#4091): the owner's lock release may have
        // failed it meanwhile, and a late DONE must not hide a half-applied restore.
        const written = await m.getRepository(WorkbookJob).update(
          { id: row.id, status: WorkbookJobStatus.RUNNING },
          {
            status: WorkbookJobStatus.DONE,
            row_counts: rowCounts,
            finished_at: finishedAt,
            error: null,
            failed_tab: null,
          },
        );
        if (!written.affected) return false;
        await this.audit.record(
          {
            action: AuditAction.CREATE,
            entity_type: 'School',
            entity_id: row.id,
            tenant_id: tenantId,
            performed_by_user_id: row.requested_by_user_id,
            new_values: {
              event: 'RESTORE_COMPLETED',
              workbook_job_id: row.id,
              snapshot_job_id: row.snapshot_job_id,
              row_counts: rowCounts,
              deleted_counts: deletedCounts,
            },
          },
          m,
        );
        return true;
      });
      if (!landed) {
        this.logger.warn(
          `RestoreProcessor: job ${row.id} left RUNNING before it finished, DONE not written`,
        );
        return;
      }

      this.safeEmit({
        jobId: row.id,
        tenantId,
        kind: row.kind,
        source: row.source,
        status: WorkbookJobStatus.DONE,
        requestedByUserId: row.requested_by_user_id,
        storageKey: row.storage_key,
        sizeBytes: row.size_bytes,
        rowCounts,
        error: null,
      });

      if (inviteUsers && !(await this.tenantStatus.isActive(tenantId))) {
        this.logger.log(`RestoreProcessor: tenant ${tenantId} is suspended, skipping invites`);
      } else if (inviteUsers) {
        for (const userId of createdUserIds) {
          try {
            await this.invitations.issueAndSend({
              userId,
              tenantId,
              actorUserId: row.requested_by_user_id,
            });
          } catch (err) {
            this.logger.warn(
              `RestoreProcessor: invite failed for user ${userId} created by restore ${row.id}: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        }
      }
    } catch (err) {
      const message = this.mapError(err);
      await this.terminate(row, tenantId, {
        status: WorkbookJobStatus.FAILED,
        error: message,
        failedTab: currentTab,
        cause: err,
      });
    } finally {
      clearInterval(lockRenewTimer);
    }
  }

  /**
   * Polls the snapshot job every `SNAPSHOT_POLL_INTERVAL_MS` until it
   * reaches `DONE` (returns true), or `FAILED`/missing/timeout (returns
   * false). Never touches any tab while this is pending.
   */
  private async waitForSnapshot(row: WorkbookJob): Promise<boolean> {
    if (!row.snapshot_job_id) return false;

    const deadline = Date.now() + SNAPSHOT_MAX_WAIT_MS;
    for (;;) {
      const snapshot = await this.jobs.findOne({ where: { id: row.snapshot_job_id } });
      if (snapshot?.status === WorkbookJobStatus.DONE) return true;
      if (!snapshot || snapshot.status === WorkbookJobStatus.FAILED) return false;

      if (Date.now() >= deadline) return false;
      await sleep(SNAPSHOT_POLL_INTERVAL_MS);
    }
  }

  /** Postgres error mapping — reuses the ad hoc idiom used everywhere else
   * in this codebase (see `attendance.service.ts`, `bulk-upload.service.ts`,
   * `users.service.ts`) rather than a new shared helper. Some tabs
   * (`student-fees.tab.ts`, `payment-allocations.tab.ts`) already catch
   * `23503` themselves and rethrow a clearer plain `Error`, so this is not
   * always the first thing to see the raw driver error — that is fine,
   * `err.message` below already carries their clearer text. */
  private mapError(err: unknown): string {
    if (err instanceof QueryFailedError) {
      const code = (err as unknown as { code?: string }).code;
      const constraint = (err as unknown as { constraint?: string }).constraint;
      if (code === '23505') {
        return `already exists: ${constraint ?? 'unique constraint'}`;
      }
      // Postgres 18+ reports a DELETE blocked by an ON DELETE RESTRICT key as
      // 23001 (restrict_violation); NO ACTION keys still report 23503.
      if (code === '23503' || code === '23001') {
        return `related record missing or still referenced: ${constraint ?? 'foreign key constraint'}`;
      }
    }
    return err instanceof Error ? err.message : String(err);
  }

  private async writeProgress(jobId: string, progress: WorkbookJobProgress): Promise<void> {
    try {
      await this.jobs.update(jobId, { progress });
    } catch (err) {
      // Progress is a UX nicety, not correctness — never let a progress
      // write failure abort or fail the restore.
      this.logger.warn(
        `RestoreProcessor: failed to write progress for job ${jobId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async terminate(
    row: WorkbookJob,
    tenantId: string,
    outcome: {
      status: WorkbookJobStatus.FAILED;
      error: string;
      failedTab: string | null;
      /** The original thrown error, when available — kept separate from
       * `error` (already reduced to a plain string by `mapError` for the
       * job row and notification email) so Sentry gets the real stack and
       * cause instead of a synthetic error pointing at `terminate`. */
      cause?: unknown;
    },
  ): Promise<void> {
    // Same reasoning as the success path: the FAILED status and its audit
    // row must land together, or a crash between them leaves a failed
    // restore with no audit trail. Unlike the success path, a failure here
    // must never throw further — `terminate` is the last-resort cleanup
    // for an already-failed restore, so this stays a caught, logged
    // best-effort write like the rest of this method.
    try {
      await this.dataSource.transaction(async (m) => {
        await m.getRepository(WorkbookJob).update(row.id, {
          status: outcome.status,
          error: outcome.error,
          failed_tab: outcome.failedTab,
          finished_at: new Date(),
        });
        await this.audit.record(
          {
            action: AuditAction.CREATE,
            entity_type: 'School',
            entity_id: row.id,
            tenant_id: tenantId,
            performed_by_user_id: row.requested_by_user_id,
            new_values: {
              event: 'RESTORE_FAILED',
              workbook_job_id: row.id,
              snapshot_job_id: row.snapshot_job_id,
              failed_tab: outcome.failedTab,
              error: outcome.error,
            },
          },
          m,
        );
      });
    } catch (updateErr) {
      this.logger.error(
        `RestoreProcessor: failed to write FAILED status and audit for job ${row.id}: ${
          updateErr instanceof Error ? updateErr.message : String(updateErr)
        }`,
      );
    }

    await this.restoreService.release(tenantId, row.id).catch(() => undefined);

    this.logger.error(
      `RestoreProcessor: restore job ${row.id} (tenant ${tenantId}) failed at "${
        outcome.failedTab ?? 'n/a'
      }": ${outcome.error}`,
    );
    Sentry.withScope((scope) => {
      scope.setTags({
        queue: WORKBOOK_RESTORE_QUEUE,
        workbook_job_id: row.id,
        tenant_id: tenantId,
      });
      Sentry.captureException(
        outcome.cause instanceof Error ? outcome.cause : new Error(outcome.error),
      );
    });

    this.safeEmit({
      jobId: row.id,
      tenantId,
      kind: row.kind,
      source: row.source,
      status: WorkbookJobStatus.FAILED,
      requestedByUserId: row.requested_by_user_id,
      storageKey: null,
      sizeBytes: null,
      rowCounts: null,
      error: outcome.error,
    });
  }

  /** Never let a listener bug fail an otherwise-successful (or already
   * terminal) restore. */
  private safeEmit(payload: Parameters<WorkbookJobEventsService['emitFinished']>[0]): void {
    try {
      this.events.emitFinished(payload);
    } catch (err) {
      this.logger.error(
        `RestoreProcessor: WORKBOOK_JOB_FINISHED listener threw: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * [#2356] Fires for every failed job, including one whose worker crashed (BullMQ reports it
   * `stalled`) and so never reached `terminate`: that row is still QUEUED/RUNNING and the school
   * is read-only while the lock lives. Close the row and give the lock back now instead of
   * leaving it to the 1 h TTL. A job that already ended through `terminate` only gets the
   * release, which is a compare-and-delete no-op by then.
   */
  @OnWorkerEvent('failed')
  async onFailed(job: Job<RestoreJobData> | undefined, err: Error): Promise<void> {
    if (!job) return;
    this.logger.error({
      msg: 'workbook restore job failed',
      queue: WORKBOOK_RESTORE_QUEUE,
      workbook_job_id: job.data.jobId,
      error: err?.message,
    });
    try {
      const row = await this.jobs.findOne({ where: { id: job.data.jobId } });
      if (!row) return;
      if (row.status === WorkbookJobStatus.QUEUED || row.status === WorkbookJobStatus.RUNNING) {
        await this.terminate(row, row.tenant_id, {
          status: WorkbookJobStatus.FAILED,
          error: 'RESTORE_INTERRUPTED',
          failedTab: row.progress?.tab ?? null,
          cause: err,
        });
      } else {
        await this.restoreService.release(row.tenant_id, row.id).catch(() => undefined);
      }
    } catch (cleanupErr) {
      this.logger.error(
        `RestoreProcessor: cleanup after failed job ${job.data.jobId} failed: ${
          cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)
        }`,
      );
    }
  }
}
