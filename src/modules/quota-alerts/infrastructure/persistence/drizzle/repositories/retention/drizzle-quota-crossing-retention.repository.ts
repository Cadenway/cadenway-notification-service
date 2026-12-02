import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';

import type { QuotaCrossingRetentionStore } from '../../../../../application/ports/outbound/persistence/retention/quota-crossing-retention-store.port.js';

/** Rows one statement of the sweep deletes at most, so its transaction stays short. */
const SWEEP_BATCH: number = 500;

/**
 * `QuotaCrossingRetentionStore` on `quota_alert_crossings`, in a system transaction across
 * organizations: the bounded exception recorded in the module's `MODULE.md`. The statement takes
 * one batch through the `created_at` index and skips the rows another transaction holds.
 */
export class DrizzleQuotaCrossingRetentionRepository implements QuotaCrossingRetentionStore {
  // #region Constructor
  /** Uses the system runner of the kit. */
  public constructor(private readonly system: SystemTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Deletes the receipts recorded more than the given days ago. */
  public eraseOlderThan(days: number): Promise<number> {
    return this.system.run(async ({ db }) => {
      const result = await db.execute(sql`
        delete from quota_alert_crossings
         where (organization_id, metric, quota_version) in (
           select organization_id, metric, quota_version
             from quota_alert_crossings
            where created_at < statement_timestamp() - ${days} * interval '1 day'
            order by created_at
            limit ${SWEEP_BATCH}
              for update skip locked
         )`);
      return result.rowCount ?? 0;
    });
  }
  // #endregion
}
