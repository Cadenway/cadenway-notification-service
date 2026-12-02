import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';

import type { QuotaAlert } from '../../../../../application/models/alerts/quota-alert.model.js';
import type { QuotaAlertIntakeStore } from '../../../../../application/ports/outbound/transactions/alerts/quota-alert-intake-store.port.js';
import type { QuotaAlertIntakeUnitOfWork } from '../../../../../application/ports/outbound/transactions/alerts/quota-alert-intake-unit-of-work.port.js';
import { quotaAlertCrossings } from '../../schemas/alerts/quota-alert-crossings.schema.js';

/** Stages the first discovery job of an alert in the given tenant transaction. */
type StageFirstQuotaAlertPage = (scope: TransactionScope, alert: QuotaAlert) => Promise<void>;

/**
 * `QuotaAlertIntakeUnitOfWork` in a tenant transaction of the event's organization. Called from an
 * event handler, it joins the transaction of the kit's deduplicator, so the processed event id,
 * the crossing receipt and the first job commit together. Each event version binds its own job
 * queue; both share `quota_alert_crossings`.
 */
export class TenantQuotaAlertIntakeUnitOfWork implements QuotaAlertIntakeUnitOfWork {
  // #region Constructor
  /** Binds the tenant runner and the job producer of one event version. */
  public constructor(
    private readonly tenant: TenantTransactionRunner,
    private readonly stageFirstPage: StageFirstQuotaAlertPage,
  ) {}
  // #endregion

  // #region Methods
  /** Runs the work with a store bound to the organization's transaction. */
  public run<TResult>(
    organizationId: string,
    work: (store: QuotaAlertIntakeStore) => Promise<TResult>,
  ): Promise<TResult> {
    return this.tenant.run((scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('A quota crossing is staged in its organization transaction.');
      }
      return work(new TenantQuotaAlertIntakeStore(scope, organizationId, this.stageFirstPage));
    });
  }
  // #endregion
}

/** The writes of one intake, in its tenant transaction. */
class TenantQuotaAlertIntakeStore implements QuotaAlertIntakeStore {
  // #region Constructor
  /** Binds the transaction, its organization and the job producer. */
  public constructor(
    private readonly scope: TransactionScope,
    private readonly organizationId: string,
    private readonly stage: StageFirstQuotaAlertPage,
  ) {}
  // #endregion

  // #region Methods
  /** Inserts the receipt once per organization, metric and quota version. */
  public async claimCrossing(alert: QuotaAlert, quotaVersion: number): Promise<boolean> {
    const rows = await this.scope.db
      .insert(quotaAlertCrossings)
      .values({
        organizationId: this.organizationId,
        metric: alert.metric,
        quotaVersion,
        sourceEventId: alert.eventId,
      })
      .onConflictDoNothing()
      .returning({ sourceEventId: quotaAlertCrossings.sourceEventId });
    return rows.length === 1;
  }

  /** Stages the first discovery page on the queue of the event version. */
  public stageFirstPage(alert: QuotaAlert): Promise<void> {
    return this.stage(this.scope, alert);
  }
  // #endregion
}
