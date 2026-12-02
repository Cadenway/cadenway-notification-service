import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import type { JobsService } from '@cadenway/nest-jobs';

import type { QuotaAlert } from '../../../../application/models/alerts/quota-alert.model.js';
import type { QuotaAlertQueue } from '../../../../application/ports/outbound/jobs/alerts/quota-alert-queue.port.js';

/**
 * Inserts one recipient job per event and account while the retained operation exists, on the
 * queue of the event version. The `v1` queue (`quota.alert`) keeps the payload and the occurrence
 * keys of the releases before v2, so an earlier release can still work its jobs after a rollback:
 * its alert carries the event id, metric, threshold, usage and limit only. The `v2` queue
 * (`quota.alert.v2`) adds the measured month of a monthly allowance.
 */
export class JobsQuotaAlertQueue implements QuotaAlertQueue {
  // #region Constructor
  /** Uses the kit to join the event receipt or commit a planned recipient page. */
  public constructor(
    private readonly tenant: TenantTransactionRunner,
    private readonly jobs: Pick<JobsService, 'enqueue'>,
    private readonly queue: string,
    private readonly shape: 'v1' | 'v2',
  ) {}
  // #endregion

  // #region Methods
  /** Stages the first discovery page in the caller's tenant transaction. */
  public async enqueueFirstPage(scope: TransactionScope, alert: QuotaAlert): Promise<void> {
    await this.enqueuePage(scope, alert, null);
  }

  /** Persists the whole bounded page and the next fetch together. */
  public stagePage(
    organizationId: string,
    alert: QuotaAlert,
    userIds: readonly string[],
    nextCursor: string | null,
  ): Promise<void> {
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('Quota alert jobs require their organization transaction.');
      }
      for (const userId of userIds) {
        await this.jobs.enqueue(
          scope,
          this.queue,
          { kind: 'deliver', alert: this.payloadOf(alert), userId },
          { occurrenceKey: `${alert.eventId}:recipient:${userId}` },
        );
        await this.jobs.enqueue(
          scope,
          this.queue,
          { kind: 'in-app', sourceEventId: alert.eventId, userId },
          { occurrenceKey: `${alert.eventId}:in-app:${userId}` },
        );
      }
      if (nextCursor !== null) await this.enqueuePage(scope, alert, nextCursor);
    });
  }

  /** The alert as the queue's payload stores it. */
  private payloadOf(alert: QuotaAlert): Readonly<Record<string, unknown>> {
    const { eventId, metric, thresholdPercent, used, limit, periodStart } = alert;
    return this.shape === 'v1'
      ? { eventId, metric, thresholdPercent, used, limit }
      : { eventId, metric, thresholdPercent, used, limit, periodStart };
  }

  private async enqueuePage(
    scope: TransactionScope,
    alert: QuotaAlert,
    cursor: string | null,
  ): Promise<void> {
    await this.jobs.enqueue(
      scope,
      this.queue,
      { kind: 'page', alert: this.payloadOf(alert), cursor },
      { occurrenceKey: `${alert.eventId}:page:${cursor ?? ''}` },
    );
  }
  // #endregion
}
