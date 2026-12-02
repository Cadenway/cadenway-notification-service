import type { ErasureQueue } from '../../../../ports/outbound/jobs/erasure/erasure-queue.port.js';
import type { ErasureProgress } from '../../../../ports/outbound/lifecycle/erasure/erasure-progress.port.js';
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

/** Where one scan of the export stopped. */
interface ScanResult {
  // #region Properties
  /** Pages read. */
  readonly pages: number;

  /** Deletions applied for the first time. */
  readonly recovered: number;

  /** Whether the scan started from the first page and reached the end of the export. */
  readonly complete: boolean;
  // #endregion
}

/**
 * Recovers the deletions this service missed (`openapi/internal/organization-service.yaml`,
 * `listDeletedOrganizationsInternal`), each run:
 *
 * 1. first, whatever the export answers, it enqueues again the erasures recorded on a tombstone and
 *    not finished an hour after the deletion;
 * 2. it pages the export from the incremental cursor it keeps, applies each tombstone as
 *    `organization.deleted.v1` (the last e-mail to the owner and the erasure, nothing when the
 *    deletion was already applied) and keeps the cursor of the next page; at the end of the export
 *    it keeps the cursor of the last page, read again by the next run;
 * 3. once a day it reads the whole export again from its first page, on a cursor of its own, since
 *    a tombstone committed during a scan can sort behind the kept cursor.
 *
 * A cursor organization-service refuses starts that scan again from the first page. The consumer
 * of `organization.deleted.v1` is subscribed before the first run. A failure of the export fails the
 * run, which the job retries, after the erasures were resumed.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Binds the export, the cursors, the tombstone recorder, the erasure jobs and the clock. */
  public constructor(
    private readonly exported: DeletedOrganizationsReader,
    private readonly cursors: RecoveryCursorStore,
    private readonly recorder: TombstoneRecorder,
    private readonly progress: Pick<ErasureProgress, 'listUnerased'>,
    private readonly queue: Pick<ErasureQueue, 'resumeErasure'>,
    private readonly now: () => number,
  ) {}
  // #endregion

  // #region Methods
  /** Resumes the erasures, then runs the incremental scan and, when due, the full rescan. */
  public async execute(
    input: RecoverDeletedOrganizationsInput,
  ): Promise<RecoverDeletedOrganizationsOutput> {
    const resumed = await this.resumeErasures();
    const state = await this.cursors.read();
    const incremental = await this.scan(state.cursor, MAX_PAGES, input.signal, (cursor) =>
      this.cursors.saveCursor(cursor),
    );
    let pages = incremental.pages;
    let recovered = incremental.recovered;
    if (incremental.complete) {
      await this.cursors.saveScan(null, this.now());
    } else if (
      (state.scannedAt === null || this.now() - state.scannedAt >= FULL_SCAN_INTERVAL_MS) &&
      pages < MAX_PAGES
    ) {
      const rescan = await this.scan(
        state.scanCursor,
        MAX_PAGES - pages,
        input.signal,
        (cursor) => this.cursors.saveScan(cursor, state.scannedAt),
        true,
      );
      pages += rescan.pages;
      recovered += rescan.recovered;
      if (rescan.complete) await this.cursors.saveScan(null, this.now());
    }
    return { pages, recovered, resumed };
  }

  /** Enqueues again, once per organization and hour, the erasures not finished within an hour. */
  private async resumeErasures(): Promise<number> {
    const now = this.now();
    const unerased = await this.progress.listUnerased(now - ERASURE_GRACE_MS, MAX_RESUMED);
    const hour = String(Math.floor(now / ERASURE_GRACE_MS));
    for (const organizationId of unerased) {
      await this.queue.resumeErasure(organizationId, `resume:${hour}`);
    }
    return unerased.length;
  }

  /**
   * Reads pages from a cursor, applies their tombstones and keeps the cursor of each next page. A
   * refused cursor starts again from the first page. A rescan always began at the first page, in
   * this run or an earlier one, so reaching the end of the export completes it.
   */
  private async scan(
    start: string | null,
    budget: number,
    signal: AbortSignal,
    keep: (cursor: string | null) => Promise<void>,
    rescan = false,
  ): Promise<ScanResult> {
    let cursor = start;
    let fromFirstPage = start === null;
    let pages = 0;
    let recovered = 0;
    while (pages < budget) {
      signal.throwIfAborted();
      const page = await this.exported.readPage(cursor, signal);
      pages += 1;
      if (page.kind === 'cursor-rejected') {
        if (cursor === null) throw new Error('Organization refused the first page of the export.');
        cursor = null;
        fromFirstPage = true;
        await keep(null);
        continue;
      }
      for (const tombstone of page.items) {
        signal.throwIfAborted();
        if ((await this.recorder.record(tombstone)) === 'applied') recovered += 1;
      }
      if (page.nextCursor === null) {
        return { pages, recovered, complete: fromFirstPage || rescan };
      }
      cursor = page.nextCursor;
      await keep(cursor);
    }
    return { pages, recovered, complete: false };
  }
  // #endregion
}
