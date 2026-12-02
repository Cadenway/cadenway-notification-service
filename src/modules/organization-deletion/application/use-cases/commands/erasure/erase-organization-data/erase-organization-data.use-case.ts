import type { OrganizationDataEraser } from '../../../../ports/outbound/erasure/erasure/organization-data-eraser.port.js';
import type { ErasureQueue } from '../../../../ports/outbound/jobs/erasure/erasure-queue.port.js';
import type { ErasureProgress } from '../../../../ports/outbound/lifecycle/erasure/erasure-progress.port.js';
import type { EraseOrganizationDataInput } from './erase-organization-data.input.js';
import type { EraseOrganizationDataOutput } from './erase-organization-data.output.js';

/** Rows one batch deletes, each in its own short tenant transaction. */
const BATCH_SIZE = 500;

/** Batches one round runs before it hands over to the next round. */
const BATCHES_PER_ROUND = 100;

/**
 * Erases, after the tombstone, the data every module keeps of an organization deleted for good
 * (`asyncapi/organization-service.yaml`: inbox items, reminders, activity e-mail state, send logs,
 * quota receipts and sales requests), module after module, in bounded batches that emit no event.
 * Idempotent and resumable: a round that fails is retried, a round that runs out of its budget
 * enqueues the next one, and a crashed erasure is resumed by the recovery sweep; once nothing is
 * left, the tombstone records the end of the erasure. The tombstone itself, read by every handler
 * first, keeps a late fact from writing again.
 */
export class EraseOrganizationData {
  // #region Constructor
  /** Binds the erasers in order, the tombstone and the erasure jobs. */
  public constructor(
    private readonly erasers: readonly OrganizationDataEraser[],
    private readonly progress: Pick<ErasureProgress, 'markErased'>,
    private readonly queue: Pick<ErasureQueue, 'continueErasure'>,
  ) {}
  // #endregion

  // #region Methods
  /** Runs one round. */
  public async execute(input: EraseOrganizationDataInput): Promise<EraseOrganizationDataOutput> {
    let erased = 0;
    let batches = 0;
    for (const eraser of this.erasers) {
      for (;;) {
        if (batches === BATCHES_PER_ROUND) {
          await this.queue.continueErasure(input.organizationId, input.chain, input.round + 1);
          return { erased, finished: false };
        }
        input.signal.throwIfAborted();
        const deleted = await eraser.eraseBatch(input.organizationId, BATCH_SIZE);
        erased += deleted;
        batches += 1;
        if (deleted < BATCH_SIZE) break;
      }
    }
    await this.progress.markErased(input.organizationId);
    return { erased, finished: true };
  }
  // #endregion
}
