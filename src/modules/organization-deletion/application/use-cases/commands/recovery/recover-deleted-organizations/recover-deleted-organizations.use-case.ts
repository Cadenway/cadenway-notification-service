import type { OrganizationDeletionStateAnswer } from '../../../../models/recovery/organization-deletion-state-answer.model.js';
import type { OrganizationStopReconciliation } from '../../../../models/recovery/organization-stop-reconciliation.model.js';
import type { StopsReconciliation } from '../../../../models/recovery/stops-reconciliation.model.js';
import type { ErasureQueue } from '../../../../ports/outbound/jobs/erasure/erasure-queue.port.js';
import type { ErasureProgress } from '../../../../ports/outbound/lifecycle/erasure/erasure-progress.port.js';
import type { OrganizationStops } from '../../../../ports/outbound/lifecycle/recovery/organization-stops.port.js';
import type { DeletedOrganizationsReader } from '../../../../ports/outbound/organization/recovery/deleted-organizations-reader.port.js';
import type { OrganizationDeletionStatesReader } from '../../../../ports/outbound/organization/recovery/organization-deletion-states-reader.port.js';
import type { ReconciliationProgressStore } from '../../../../ports/outbound/persistence/recovery/reconciliation-progress-store.port.js';
import type { RecoveryCursorStore } from '../../../../ports/outbound/persistence/recovery/recovery-cursor-store.port.js';
import type { TombstoneRecorder } from '../../../../ports/outbound/transactions/recovery/tombstone-recorder.port.js';
import type { RecoverDeletedOrganizationsInput } from './recover-deleted-organizations.input.js';
import type { RecoverDeletedOrganizationsOutput } from './recover-deleted-organizations.output.js';

/** Pages one run reads at most, both scans together; the next run continues from the kept cursors. */
const MAX_PAGES = 20;

/** How long an erasure may stay unfinished before the sweep enqueues it again. */
const ERASURE_GRACE_MS = 60 * 60_000;

/** Unfinished erasures one run resumes at most. */
const MAX_RESUMED = 100;

/** How often the whole export is read again from its first page. */
const FULL_SCAN_INTERVAL_MS = 24 * 60 * 60_000;

/**
 * Pages one run spends at most on the reconciliation, pages of the pending deletions and pages of
 * local stops (each with at most one lookup) together; the next run continues from the kept
 * progress, so a backlog of stops never starves the later ones within the time of a job.
 */
const MAX_RECONCILIATION_CALLS = 20;

/** Local stops per page, the size of one lookup. */
const STOPS_PER_PAGE = 100;

/** What an answer of the lookup applies to the state of its organization. */
function reconciliationOf(answer: OrganizationDeletionStateAnswer): OrganizationStopReconciliation {
  switch (answer.status) {
    case 'active':
      return { kind: 'released', deletionSequence: answer.deletionSequence };
    case 'pending-deletion':
      return {
        kind: 'scheduled',
        deletionSequence: answer.deletionSequence,
        deletionId: answer.deletionId,
        deleteAt: answer.deleteAt,
      };
    case 'deleted':
      return { kind: 'deleted', deletionSequence: answer.deletionSequence };
  }
}

/** Where one scan of the export stopped. */
interface ScanResult {
  // #region Properties
  /** Pages read. */
  readonly pages: number;

  /** Deletions applied for the first time. */
  readonly recovered: number;

  /** Whether the scan reached the end of the export from its first page. */
  readonly complete: boolean;

  /** When the scan last started from the first page in this run, if it did. */
  readonly startedAt: number | null;
  // #endregion
}

/**
 * Recovers the deletions this service missed (`openapi/internal/organization-service.yaml`,
 * `listDeletedOrganizationsInternal`), each run:
 *
 * 1. first, whatever the export answers, it enqueues again the erasures recorded on a tombstone and
 *    not finished an hour after the deletion; a failure for one does not stop the others;
 * 2. it pages the export from the incremental cursor it keeps, applies each tombstone as
 *    `organization.deleted.v1` (the last e-mail to the owner and the erasure, nothing when the
 *    deletion was already applied) and keeps the cursor of the next page; at the end of the export
 *    it keeps the cursor of the last page, read again by the next run;
 * 3. once a day it reads the whole export again from its first page, on a cursor of its own, since
 *    a tombstone committed during a scan can sort behind the kept cursor;
 * 4. once a full scan reaches the end, it requests a new generation of the reconciliation of the
 *    stops of the reminders and digests (`asyncapi/organization-service.yaml`, "Reconciliation of
 *    the stops"), kept durably until reconciled, or queues it behind the generation in progress;
 *    every run then continues the pending generation, even when its scans of the tombstones fail,
 *    state only, sending no e-mail: step 1 walks `GET /internal/v1/pending-organization-deletions`
 *    to `nextCursor: null`, across runs, and applies each listed deletion newer than the state as a
 *    missed scheduling; step 2, only after that walk ended in the generation, looks up each local
 *    stop it did not list (100 per call) and applies each answer in the transaction of its
 *    organization against the sequence held then: a release, a newer pending deletion, or the
 *    terminal fence of a final deletion. Any other answer keeps the stop; an error or an
 *    unavailable route keeps the generation pending, and the next run tries again.
 *
 * A cursor organization-service refuses starts that scan again from the first page. The consumer
 * of `organization.deleted.v1` is subscribed before the first run. A failure of the export fails the
 * run, which the job retries, after the erasures were resumed; a failure of organization-service
 * in the reconciliation does not, since the stops it could not confirm stay as they are.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Binds the exports, the cursors, the tombstones, the stops, the jobs and the clock. */
  public constructor(
    private readonly exported: DeletedOrganizationsReader,
    private readonly cursors: RecoveryCursorStore,
    private readonly reconciliations: ReconciliationProgressStore,
    private readonly recorder: TombstoneRecorder,
    private readonly progress: Pick<ErasureProgress, 'listUnerased'>,
    private readonly queue: Pick<ErasureQueue, 'resumeErasure'>,
    private readonly states: OrganizationDeletionStatesReader,
    private readonly stops: OrganizationStops,
    private readonly now: () => number,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Resumes the erasures, runs the incremental scan and, when due, the full rescan, then continues
   * the pending reconciliation of the stops.
   */
  public async execute(
    input: RecoverDeletedOrganizationsInput,
  ): Promise<RecoverDeletedOrganizationsOutput> {
    const { resumed, failed: resumeFailures } = await this.resumeErasures();
    let scanned: { readonly pages: number; readonly recovered: number } = {
      pages: 0,
      recovered: 0,
    };
    let failure: { readonly error: unknown } | null = null;
    try {
      scanned = await this.scanTombstones(input.signal);
    } catch (error: unknown) {
      input.signal.throwIfAborted();
      // A generation already due still progresses; the run then fails for the job to retry.
      failure = { error };
    }
    const reconciliation = await this.reconcileStops(input.signal);
    if (failure !== null) throw failure.error;
    return { ...scanned, resumed, resumeFailures, reconciliation };
  }

  /**
   * Runs the incremental scan and, when due, the full rescan; a full scan that reaches the end
   * requests a generation of the reconciliation of the stops, then is recorded.
   */
  private async scanTombstones(
    signal: AbortSignal,
  ): Promise<{ readonly pages: number; readonly recovered: number }> {
    const state = await this.cursors.read();
    const incremental = await this.scan(state.cursor, MAX_PAGES, signal, (cursor) =>
      this.cursors.saveCursor(cursor),
    );
    let pages = incremental.pages;
    let recovered = incremental.recovered;
    if (incremental.complete && incremental.startedAt !== null) {
      await this.reconciliations.request();
      await this.cursors.saveScan({ scanCursor: null, scannedAt: this.now(), scanStartedAt: null });
    } else if (
      (state.scannedAt === null || this.now() - state.scannedAt >= FULL_SCAN_INTERVAL_MS) &&
      pages < MAX_PAGES
    ) {
      let scanStartedAt = state.scanCursor === null ? null : state.scanStartedAt;
      const rescan = await this.scan(state.scanCursor, MAX_PAGES - pages, signal, (cursor) => {
        if (cursor === null) scanStartedAt = null;
        scanStartedAt ??= this.now();
        return this.cursors.saveScan({
          scanCursor: cursor,
          scannedAt: state.scannedAt,
          scanStartedAt,
        });
      });
      pages += rescan.pages;
      recovered += rescan.recovered;
      const startedAt = rescan.startedAt ?? scanStartedAt;
      if (rescan.complete && startedAt !== null) {
        await this.reconciliations.request();
        await this.cursors.saveScan({
          scanCursor: null,
          scannedAt: this.now(),
          scanStartedAt: null,
        });
      }
    }
    return { pages, recovered };
  }

  /**
   * Enqueues again, once per organization and hour, the erasures not finished within an hour. A
   * failure for one organization does not stop the others: it is counted, and the next run, a
   * quarter of an hour later, tries again.
   */
  private async resumeErasures(): Promise<{ readonly resumed: number; readonly failed: number }> {
    const now = this.now();
    const unerased = await this.progress.listUnerased(now - ERASURE_GRACE_MS, MAX_RESUMED);
    const hour = String(Math.floor(now / ERASURE_GRACE_MS));
    let resumed = 0;
    let failed = 0;
    for (const organizationId of unerased) {
      try {
        await this.queue.resumeErasure(organizationId, `resume:${hour}`);
        resumed += 1;
      } catch {
        failed += 1;
      }
    }
    return { resumed, failed };
  }

  /**
   * Continues the pending generation of the reconciliation of the stops, if any, from the
   * progress kept by the previous runs, within a budget of calls to organization-service per run.
   * Step 1 walks the pending deletions page by page, applying each listed one newer than the state
   * in the transaction of its organization, then records the listings and the next cursor; step 2
   * runs only once that walk reached `nextCursor: null` in this generation, and looks up the local
   * stops the walk did not list, page by page from the last one recorded. The generation is marked
   * reconciled only at the end of step 2. A read of organization-service that fails keeps the
   * generation pending at the position reached, for the next run; a position another run moved
   * meanwhile ends this run's part (`superseded`); an aborted run throws; a failure of the local
   * database fails the run, which the job retries.
   */
  private async reconcileStops(signal: AbortSignal): Promise<StopsReconciliation | null> {
    const kept = await this.reconciliations.read();
    if (kept.generation <= kept.reconciledGeneration) return null;
    const generation = kept.generation;
    let scheduled = 0;
    const released: string[] = [];
    const fenced: string[] = [];
    const unknown: string[] = [];
    const result = (status: StopsReconciliation['status']): StopsReconciliation => ({
      generation,
      status,
      scheduled,
      released,
      fenced,
      unknown,
    });
    let calls = 0;

    // Step 1: every listed scheduling newer than the state, each in its own transaction.
    let cursor = kept.pendingCursor;
    let walked = kept.pendingComplete;
    while (!walked) {
      if (calls >= MAX_RECONCILIATION_CALLS) return result('in-progress');
      signal.throwIfAborted();
      calls += 1;
      let page: Awaited<ReturnType<OrganizationDeletionStatesReader['readPendingPage']>>;
      try {
        page = await this.states.readPendingPage(cursor, signal);
      } catch {
        signal.throwIfAborted();
        return result('pending-export-failed');
      }
      if (page.kind === 'cursor-rejected') {
        // The walk starts again from the first page, with the listings of this generation cleared.
        if (cursor === null) return result('pending-export-failed');
        if (!(await this.reconciliations.restartPending(generation, cursor))) {
          return result('superseded');
        }
        cursor = null;
        continue;
      }
      for (const item of page.items) {
        signal.throwIfAborted();
        const outcome = await this.stops.reconcile(item.organizationId, {
          kind: 'scheduled',
          deletionSequence: item.deletionSequence,
          deletionId: item.deletionId,
          deleteAt: item.deleteAt,
        });
        if (outcome === 'applied') scheduled += 1;
      }
      const listed = page.items.map(({ organizationId }) => organizationId);
      if (
        !(await this.reconciliations.advancePending(generation, cursor, listed, page.nextCursor))
      ) {
        return result('superseded');
      }
      cursor = page.nextCursor;
      walked = cursor === null;
    }

    // Step 2: the local stops the complete walk did not list, confirmed by the lookup.
    const listed = await this.reconciliations.listed(generation);
    let after = kept.pendingComplete ? kept.stopsAfter : null;
    for (;;) {
      if (calls >= MAX_RECONCILIATION_CALLS) return result('in-progress');
      signal.throwIfAborted();
      const stops = await this.stops.list(after, STOPS_PER_PAGE);
      const last = stops.at(-1);
      if (last === undefined) break;
      const candidates = stops
        .map(({ organizationId }) => organizationId)
        .filter((organizationId) => !listed.has(organizationId));
      calls += 1;
      if (candidates.length > 0) {
        let answer: Awaited<ReturnType<OrganizationDeletionStatesReader['lookup']>>;
        try {
          answer = await this.states.lookup(candidates, signal);
        } catch {
          signal.throwIfAborted();
          return result('lookup-failed');
        }
        for (const item of answer.items) {
          signal.throwIfAborted();
          const applied =
            (await this.stops.reconcile(item.organizationId, reconciliationOf(item))) === 'applied';
          if (!applied) continue;
          if (item.status === 'active') released.push(item.organizationId);
          else if (item.status === 'deleted') fenced.push(item.organizationId);
          else scheduled += 1;
        }
        unknown.push(...answer.unknown);
      }
      if (!(await this.reconciliations.advanceStops(generation, after, last))) {
        return result('superseded');
      }
      after = last;
      if (stops.length < STOPS_PER_PAGE) break;
    }
    if (!(await this.reconciliations.complete(generation, after))) return result('superseded');
    return result('complete');
  }

  /**
   * Reads pages from a cursor, applies their tombstones and keeps the cursor of each next page. A
   * refused cursor starts again from the first page. A scan that started from the first page, in
   * this run or, for the rescan, an earlier one, is complete when it reaches the end of the export.
   */
  private async scan(
    start: string | null,
    budget: number,
    signal: AbortSignal,
    keep: (cursor: string | null) => Promise<void>,
  ): Promise<ScanResult> {
    let cursor = start;
    let startedAt = start === null ? this.now() : null;
    let pages = 0;
    let recovered = 0;
    while (pages < budget) {
      signal.throwIfAborted();
      const page = await this.exported.readPage(cursor, signal);
      pages += 1;
      if (page.kind === 'cursor-rejected') {
        if (cursor === null) throw new Error('Organization refused the first page of the export.');
        cursor = null;
        startedAt = this.now();
        await keep(null);
        continue;
      }
      for (const tombstone of page.items) {
        signal.throwIfAborted();
        if ((await this.recorder.record(tombstone)) === 'applied') recovered += 1;
      }
      if (page.nextCursor === null) {
        return { pages, recovered, complete: true, startedAt };
      }
      cursor = page.nextCursor;
      await keep(cursor);
    }
    return { pages, recovered, complete: false, startedAt };
  }
  // #endregion
}
