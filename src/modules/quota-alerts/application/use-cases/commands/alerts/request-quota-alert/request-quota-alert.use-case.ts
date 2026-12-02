import type { QuotaAlertIntakeUnitOfWork } from '../../../../ports/outbound/transactions/alerts/quota-alert-intake-unit-of-work.port.js';
import type { RequestQuotaAlertInput } from './request-quota-alert.input.js';
import type { RequestQuotaAlertOutput } from './request-quota-alert.output.js';

/**
 * Persists a retryable delivery plan together with the event receipt, once per crossing: the v1
 * and v2 events of one seat or storage crossing share their organization, metric and quota version,
 * and only the first one stages an alert (`quota.threshold-reached.v2` asks a consumer moving from
 * v1 to v2 to deduplicate them on those three).
 */
export class RequestQuotaAlert {
  // #region Constructor
  /** Binds the transaction of the intake. */
  public constructor(private readonly intake: QuotaAlertIntakeUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Claims the crossing and stages the first page without calling remote authorities. */
  public execute({
    organizationId,
    quotaVersion,
    alert,
  }: RequestQuotaAlertInput): Promise<RequestQuotaAlertOutput> {
    return this.intake.run(organizationId, async (store) => {
      if (!(await store.claimCrossing(alert, quotaVersion))) return 'duplicate';
      await store.stageFirstPage(alert);
      return 'staged';
    });
  }
  // #endregion
}
