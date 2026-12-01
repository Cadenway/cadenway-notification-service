import type { SystemTransactionRunner } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';

import type { SalesRequestRetentionStore } from '../../../../../application/ports/outbound/persistence/retention/sales-request-retention-store.port.js';

/** Rows one statement of the sweep changes at most, so its transaction stays short. */
const SWEEP_BATCH: number = 500;

/**
 * `SalesRequestRetentionStore` on `sales_request_emails`, in system transactions across
 * organizations: the bounded exception recorded in the module's `MODULE.md`. Each statement takes
 * one batch through its partial index and skips the rows another transaction holds.
 *
 * Whether a delivery's job can still run is read from the job table of pg-boss (`pgboss.job`, by
 * the queue and the `job_id` stored with the row, its primary key): `@cadenway/nest-jobs` exposes
 * no job state yet. A job waiting (`created`), waiting for a retry (`retry`) or running (`active`)
 * may still settle its row; a job completed, failed, cancelled or deleted by retention cannot.
 */
export class DrizzleSalesRequestRetentionRepository implements SalesRequestRetentionStore {
  // #region Constructor
  /** Uses the system runner of the kit and the queue of the delivery jobs. */
  public constructor(
    private readonly system: SystemTransactionRunner,
    private readonly sendQueue: string,
  ) {}
  // #endregion

  // #region Methods
  /** Settles the open rows whose job can no longer run: `pending` fails, `sending` is unconfirmed. */
  public settleStranded(): Promise<{ readonly failed: number; readonly unconfirmed: number }> {
    return this.system.run(async ({ db }) => {
      const result = await db.execute<{ readonly status: string }>(sql`
        update sales_request_emails as r
           set status = case r.status when 'pending' then 'failed' else 'unconfirmed' end,
               failure_code = case r.status when 'pending' then 'job-ended' else 'unconfirmed' end,
               sending_at = null,
               settled_at = clock_timestamp(),
               updated_at = clock_timestamp(),
               version = r.version + 1
         where r.id in (
           select s.id
             from sales_request_emails s
            where s.status in ('pending', 'sending')
              and not exists (
                select 1
                  from pgboss.job j
                 where j.name = ${this.sendQueue}
                   and j.id = s.job_id
                   and j.state in ('created', 'retry', 'active')
              )
            order by s.created_at, s.id
            limit ${SWEEP_BATCH}
              for update of s skip locked
         )
        returning r.status`);
      const statuses = result.rows.map((row) => row.status);
      return {
        failed: statuses.filter((status) => status === 'failed').length,
        unconfirmed: statuses.filter((status) => status === 'unconfirmed').length,
      };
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
            where status in ('sent', 'failed', 'unconfirmed')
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
