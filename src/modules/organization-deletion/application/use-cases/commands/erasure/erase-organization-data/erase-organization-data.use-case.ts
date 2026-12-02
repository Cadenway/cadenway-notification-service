import type { OrganizationDataEraser } from '../../../../ports/outbound/erasure/erasure/organization-data-eraser.port.js';
import type { ErasureQueue } from '../../../../ports/outbound/jobs/erasure/erasure-queue.port.js';
import type { ErasureProgress } from '../../../../ports/outbound/lifecycle/erasure/erasure-progress.port.js';
import type { OrganizationErasureUnitOfWork } from '../../../../ports/outbound/transactions/erasure/organization-erasure-unit-of-work.port.js';
import type { EraseOrganizationDataInput } from './erase-organization-data.input.js';
import type { EraseOrganizationDataOutput } from './erase-organization-data.output.js';

/** Rows one pass deletes at most per module. */
const BATCH_SIZE = 500;

/** Passes one round runs before it hands over to the next round. */
const PASSES_PER_ROUND = 50;

/**
 * Erases, after the tombstone, the data every module keeps of an organization deleted for good
 * (`asyncapi/organization-service.yaml`: inbox items, reminders, activity e-mail state, send logs,
 * quota receipts and sales requests), in bounded passes that emit no event. Each pass deletes at
 * most a batch per module in one tenant transaction, under the exclusive erasure lock of the
 * organization, so overlapping erasure jobs (a round, its retry, a resumption) run one pass at a
 * time. Only the holder of the lock records the end of the erasure, in a pass that found nothing
 * left, in the same transaction; the tombstone, read by every writer first, keeps anything from
 * being written again. Idempotent and resumable: a failed round is retried, a round that runs out of
 * its budget enqueues the next one, and an unfinished erasure is resumed by the recovery sweep.
 */
export class EraseOrganizationData {
  // #region Constructor
  /** Binds the erasers in order, the locked unit of work, the tombstone and the erasure jobs. */
  public constructor(
    private readonly erasers: readonly OrganizationDataEraser[],
    private readonly work: OrganizationErasureUnitOfWork,
    private readonly progress: Pick<ErasureProgress, 'markErased'>,
    private readonly queue: Pick<ErasureQueue, 'continueErasure'>,
  ) {}
  // #endregion

  // #region Methods
  /** Runs one round. */
  public async execute(input: EraseOrganizationDataInput): Promise<EraseOrganizationDataOutput> {
    const { organizationId } = input;
    let erased = 0;
    for (let pass = 0; pass < PASSES_PER_ROUND; pass += 1) {
      input.signal.throwIfAborted();
      const deleted = await this.work.run(organizationId, async () => {
        let deletedInPass = 0;
        for (const eraser of this.erasers) {
          deletedInPass += await eraser.eraseBatch(organizationId, BATCH_SIZE);
        }
        if (deletedInPass === 0) await this.progress.markErased(organizationId);
        return deletedInPass;
      });
      if (deleted === 0) return { erased, finished: true };
      erased += deleted;
    }
    await this.queue.continueErasure(organizationId, input.chain, input.round + 1);
    return { erased, finished: false };
  }
  // #endregion
}
