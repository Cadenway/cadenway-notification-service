import type { ErasureQueue } from '../../../../ports/outbound/jobs/erasure/erasure-queue.port.js';
import type { ErasureProgress } from '../../../../ports/outbound/lifecycle/erasure/erasure-progress.port.js';
import type { OverduePendingOrganizations } from '../../../../ports/outbound/lifecycle/recovery/overdue-pending-organizations.port.js';
import type { DeletedOrganizationsReader } from '../../../../ports/outbound/organization/recovery/deleted-organizations-reader.port.js';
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
 * How long after its `deleteAt` a deletion still pending is considered missed: organization-service
 * deletes at `deleteAt`, so a final deletion that a full scan started a day later does not hold was
 * cancelled, and its cancellation event was missed.
 */
const OVERDUE_GRACE_MS = 24 * 60 * 60_000;

/** Overdue organizations one completed scan makes active again at most. */
const MAX_REACTIVATED = 100;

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
 * 4. once a full scan reaches the end, every organization still pending whose `deleteAt` was more
 *    than a day before the start of that scan has no tombstone and was not deleted: its
 *    cancellation was missed, so it becomes active again and its reminders and digests resume.
 *
 * A cursor organization-service refuses starts that scan again from the first page. The consumer
 * of `organization.deleted.v1` is subscribed before the first run. A failure of the export fails the
 * run, which the job retries, after the erasures were resumed.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Binds the export, the cursors, the tombstones, the overdue deletions, the jobs and the clock. */
  public constructor(
    private readonly exported: DeletedOrganizationsReader,
    private readonly cursors: RecoveryCursorStore,
    private readonly recorder: TombstoneRecorder,
    private readonly progress: Pick<ErasureProgress, 'listUnerased'>,
    private readonly queue: Pick<ErasureQueue, 'resumeErasure'>,
    private readonly overdue: OverduePendingOrganizations,
    private readonly now: () => number,
  ) {}
  // #endregion

  // #region Methods
  /** Resumes the erasures, then runs the incremental scan and, when due, the full rescan. */
  public async execute(
    input: RecoverDeletedOrganizationsInput,
  ): Promise<RecoverDeletedOrganizationsOutput> {
    const { resumed, failed: resumeFailures } = await this.resumeErasures();
    const state = await this.cursors.read();
    const incremental = await this.scan(state.cursor, MAX_PAGES, input.signal, (cursor) =>
      this.cursors.saveCursor(cursor),
    );
    let pages = incremental.pages;
    let recovered = incremental.recovered;
    let reactivated: readonly string[] = [];
    if (incremental.complete && incremental.startedAt !== null) {
      reactivated = await this.reactivateOverdue(incremental.startedAt);
      await this.cursors.saveScan({ scanCursor: null, scannedAt: this.now(), scanStartedAt: null });
    } else if (
      (state.scannedAt === null || this.now() - state.scannedAt >= FULL_SCAN_INTERVAL_MS) &&
      pages < MAX_PAGES
    ) {
      let scanStartedAt = state.scanCursor === null ? null : state.scanStartedAt;
      const rescan = await this.scan(
        state.scanCursor,
        MAX_PAGES - pages,
        input.signal,
        (cursor) => {
          if (cursor === null) scanStartedAt = null;
          scanStartedAt ??= this.now();
          return this.cursors.saveScan({
            scanCursor: cursor,
            scannedAt: state.scannedAt,
            scanStartedAt,
          });
        },
      );
      pages += rescan.pages;
      recovered += rescan.recovered;
      const startedAt = rescan.startedAt ?? scanStartedAt;
      if (rescan.complete && startedAt !== null) {
        reactivated = await this.reactivateOverdue(startedAt);
        await this.cursors.saveScan({
          scanCursor: null,
          scannedAt: this.now(),
          scanStartedAt: null,
        });
      }
    }
    return { pages, recovered, resumed, resumeFailures, reactivated };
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
   * Makes active again the organizations still pending whose deletion was due more than a day
   * before a full scan that found no tombstone of them started.
   */
  private async reactivateOverdue(scanStartedAt: number): Promise<readonly string[]> {
    const deleteBefore = scanStartedAt - OVERDUE_GRACE_MS;
    const candidates = await this.overdue.list(deleteBefore, MAX_REACTIVATED);
    const reactivated: string[] = [];
    for (const organizationId of candidates) {
      if (await this.overdue.reactivate(organizationId, deleteBefore)) {
        reactivated.push(organizationId);
      }
    }
    return reactivated;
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
