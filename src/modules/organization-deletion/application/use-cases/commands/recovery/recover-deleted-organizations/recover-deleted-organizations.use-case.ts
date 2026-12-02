import type { ErasureQueue } from '../../../../ports/outbound/jobs/erasure/erasure-queue.port.js';
import type { ErasureProgress } from '../../../../ports/outbound/lifecycle/erasure/erasure-progress.port.js';
import type { DeletedOrganizationsReader } from '../../../../ports/outbound/organization/recovery/deleted-organizations-reader.port.js';
import type { RecoveryCursorStore } from '../../../../ports/outbound/persistence/recovery/recovery-cursor-store.port.js';
import type { TombstoneRecorder } from '../../../../ports/outbound/transactions/recovery/tombstone-recorder.port.js';
import type { RecoverDeletedOrganizationsInput } from './recover-deleted-organizations.input.js';
import type { RecoverDeletedOrganizationsOutput } from './recover-deleted-organizations.output.js';

/** Pages one run reads at most; the next run continues from the kept cursor. */
const MAX_PAGES = 20;

/** How long an erasure may stay unfinished before the sweep enqueues it again. */
const ERASURE_GRACE_MS = 60 * 60_000;

/** Unfinished erasures one run resumes at most. */
const MAX_RESUMED = 100;

/**
 * Recovers the deletions this service missed (`openapi/internal/organization-service.yaml`,
 * `listDeletedOrganizationsInternal`): it pages the tombstone export from the cursor it keeps,
 * applies each tombstone as `organization.deleted.v1` (the last e-mail to the owner and the
 * erasure, nothing when the deletion was already applied), and keeps the cursor of the next page
 * once a page is applied. At the end of the export (`nextCursor: null`) it keeps the cursor of the
 * last page, which the next run reads again, so a tombstone committed meanwhile is not missed. The
 * consumer of `organization.deleted.v1` is subscribed before the first run. It then enqueues again
 * the erasures that did not finish within an hour.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Binds the export, the cursor, the tombstone recorder, the erasure jobs and the clock. */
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
  /** Runs at most `MAX_PAGES` pages, then the erasure sweep. */
  public async execute(
    input: RecoverDeletedOrganizationsInput,
  ): Promise<RecoverDeletedOrganizationsOutput> {
    let cursor = await this.cursors.read();
    let pages = 0;
    let recovered = 0;
    while (pages < MAX_PAGES) {
      input.signal.throwIfAborted();
      const page = await this.exported.readPage(cursor, input.signal);
      pages += 1;
      for (const tombstone of page.items) {
        input.signal.throwIfAborted();
        if ((await this.recorder.record(tombstone)) === 'applied') recovered += 1;
      }
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
      await this.cursors.save(cursor);
    }
    const now = this.now();
    const unerased = await this.progress.listUnerased(now - ERASURE_GRACE_MS, MAX_RESUMED);
    // One resumption per organization and hour, whatever the number of runs.
    const hour = String(Math.floor(now / ERASURE_GRACE_MS));
    for (const organizationId of unerased) {
      await this.queue.resumeErasure(organizationId, `resume:${hour}`);
    }
    return { pages, recovered, resumed: unerased.length };
  }
  // #endregion
}
