import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';

import type { SalesRequestClaim } from '../../../../../application/models/sales/sales-request-claim.model.js';
import type { SalesRequestDeliveries } from '../../../../../application/ports/outbound/persistence/sales/sales-request-deliveries.port.js';
import { salesRequestFromRow } from '../../mappers/sales/sales-request-row.mapper.js';
import { salesRequestEmails } from '../../schemas/sales/sales-request-emails.schema.js';

/** The organization of a tenant transaction, which owns every row this repository reads. */
function organizationOf(scope: TransactionScope): string {
  if (scope.organizationId === null) {
    throw new Error('A sales request is read in a tenant transaction of its organization.');
  }
  return scope.organizationId;
}

/**
 * `SalesRequestDeliveries` on `sales_request_emails`: each call is a short tenant transaction of
 * the organization of the current context, filtered on that organization and on the delivery id,
 * and each transition is an update conditional on the state it leaves.
 */
export class DrizzleSalesRequestDeliveryRepository implements SalesRequestDeliveries {
  // #region Constructor
  /** Uses the tenant runner of the kit. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Moves the delivery from `pending` to `sending`, or reads why it cannot. */
  public claim(deliveryId: string): Promise<SalesRequestClaim> {
    return this.tenant.run(async (scope): Promise<SalesRequestClaim> => {
      const organizationId = organizationOf(scope);
      const [claimed] = await scope.db
        .update(salesRequestEmails)
        .set({
          status: 'sending',
          sendingAt: sql`clock_timestamp()`,
          updatedAt: sql`clock_timestamp()`,
          version: sql`${salesRequestEmails.version} + 1`,
        })
        .where(
          and(
            eq(salesRequestEmails.organizationId, organizationId),
            eq(salesRequestEmails.id, deliveryId),
            eq(salesRequestEmails.status, 'pending'),
          ),
        )
        .returning();
      if (claimed !== undefined)
        return { status: 'claimed', request: salesRequestFromRow(claimed) };

      const [current] = await scope.db
        .select({ status: salesRequestEmails.status })
        .from(salesRequestEmails)
        .where(
          and(
            eq(salesRequestEmails.organizationId, organizationId),
            eq(salesRequestEmails.id, deliveryId),
          ),
        )
        .limit(1);
      return current?.status === 'sending' ? { status: 'in-doubt' } : { status: 'settled' };
    });
  }

  /** Records an accepted e-mail, also after a retry declared it unconfirmed. */
  public settleSent(deliveryId: string): Promise<boolean> {
    return this.transition(deliveryId, ['sending', 'unconfirmed'], {
      status: 'sent',
      sendingAt: null,
      settledAt: sql`clock_timestamp()`,
    });
  }

  /** Gives a claimed delivery back, or fails it, with the sanitized code of the failure. */
  public release(
    deliveryId: string,
    failureCode: string,
    outcome: 'pending' | 'failed',
  ): Promise<boolean> {
    return this.transition(deliveryId, ['sending'], {
      status: outcome,
      sendingAt: null,
      failureCode,
      settledAt: outcome === 'failed' ? sql`clock_timestamp()` : null,
    });
  }

  /** Settles a claimed delivery whose attempt ended without telling whether SMTP took it. */
  public settleUnconfirmed(deliveryId: string, failureCode: string): Promise<boolean> {
    return this.transition(deliveryId, ['sending'], {
      status: 'unconfirmed',
      sendingAt: null,
      failureCode,
      settledAt: sql`clock_timestamp()`,
    });
  }

  /**
   * Applies one transition to the delivery while it is in one of the given states, and resolves
   * whether it changed it.
   */
  private transition(
    deliveryId: string,
    from: readonly string[],
    values: PgUpdateSetSource<typeof salesRequestEmails>,
  ): Promise<boolean> {
    return this.tenant.run(async (scope) => {
      const changed = await scope.db
        .update(salesRequestEmails)
        .set({
          ...values,
          updatedAt: sql`clock_timestamp()`,
          version: sql`${salesRequestEmails.version} + 1`,
        })
        .where(
          and(
            eq(salesRequestEmails.organizationId, organizationOf(scope)),
            eq(salesRequestEmails.id, deliveryId),
            inArray(salesRequestEmails.status, [...from]),
          ),
        )
        .returning({ id: salesRequestEmails.id });
      return changed.length > 0;
    });
  }
  // #endregion
}
