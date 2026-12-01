import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import { and, eq, sql } from 'drizzle-orm';

import type { SalesRequest } from '../../../../../application/models/sales/sales-request.model.js';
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
 * the organization of the current context, filtered on that organization and on the delivery id.
 */
export class DrizzleSalesRequestDeliveryRepository implements SalesRequestDeliveries {
  // #region Constructor
  /** Uses the tenant runner of the kit. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Reads the request of a pending delivery of the organization. */
  public loadPending(deliveryId: string): Promise<SalesRequest | null> {
    return this.tenant.run(async (scope) => {
      const [row] = await scope.db
        .select()
        .from(salesRequestEmails)
        .where(
          and(
            eq(salesRequestEmails.organizationId, organizationOf(scope)),
            eq(salesRequestEmails.id, deliveryId),
            eq(salesRequestEmails.status, 'pending'),
          ),
        )
        .limit(1);
      return row === undefined ? null : salesRequestFromRow(row);
    });
  }

  /** Settles the delivery only while it is pending, and starts its retention. */
  public settlePending(deliveryId: string, outcome: 'sent' | 'failed'): Promise<void> {
    return this.tenant.run(async (scope) => {
      await scope.db
        .update(salesRequestEmails)
        .set({
          status: outcome,
          settledAt: sql`clock_timestamp()`,
          updatedAt: sql`clock_timestamp()`,
          version: sql`${salesRequestEmails.version} + 1`,
        })
        .where(
          and(
            eq(salesRequestEmails.organizationId, organizationOf(scope)),
            eq(salesRequestEmails.id, deliveryId),
            eq(salesRequestEmails.status, 'pending'),
          ),
        );
    });
  }
  // #endregion
}
