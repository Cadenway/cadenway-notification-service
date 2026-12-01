import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';

import type { SalesRequestRetentionStore } from '../../../../../application/ports/outbound/persistence/retention/sales-request-retention-store.port.js';

/** Rows one statement of the sweep changes at most, so its transaction stays short. */
const SWEEP_BATCH: number = 500;

/**
 * `SalesRequestRetentionStore` on `sales_request_emails`, in system transactions across
 * organizations: the bounded exception recorded in the module's `MODULE.md`. Each statement takes
 * one batch through its partial index and skips the rows another transaction holds.
 */
export class DrizzleSalesRequestRetentionRepository implements SalesRequestRetentionStore {
  // #region Constructor
  /** Uses the system runner of the kit. */
  public constructor(private readonly system: SystemTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Settles `failed` the pending rows recorded more than the given hours ago. */
  public failPendingOlderThan(hours: number): Promise<number> {
    return this.system.run(async ({ db }) => {
      const result = await db.execute(sql`
        update sales_request_emails
           set status = 'failed',
               settled_at = clock_timestamp(),
               updated_at = clock_timestamp(),
               version = version + 1
         where id in (
           select id
             from sales_request_emails
            where status = 'pending'
              and created_at < statement_timestamp() - ${hours} * interval '1 hour'
            order by created_at, id
            limit ${SWEEP_BATCH}
              for update skip locked
         )`);
      return result.rowCount ?? 0;
    });
  }

  /** Deletes the rows settled more than the given days ago. */
  public eraseSettledOlderThan(days: number): Promise<number> {
    return this.system.run(async ({ db }) => {
      const result = await db.execute(sql`
        delete from sales_request_emails
         where id in (
           select id
             from sales_request_emails
            where status in ('sent', 'failed')
              and settled_at < statement_timestamp() - ${days} * interval '1 day'
            order by settled_at, id
            limit ${SWEEP_BATCH}
              for update skip locked
         )`);
      return result.rowCount ?? 0;
    });
  }
  // #endregion
}
