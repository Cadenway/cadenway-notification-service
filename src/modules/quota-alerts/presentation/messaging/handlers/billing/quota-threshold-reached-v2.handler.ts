import {
  eventSchemas,
  QUOTA_THRESHOLD_REACHED_V2,
} from '@cadenway/contracts/events/billing-service';
import type { EventConsumers } from '@cadenway/nest-messaging';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';

import { isQuotaAlertMetric } from '../../../../application/models/alerts/quota-alert-metric.model.js';
import type { ReadOrganizationActivity } from '../../../../application/use-cases/queries/lifecycle/read-organization-activity/read-organization-activity.use-case.js';
import type { RequestQuotaAlert } from '../../../../application/use-cases/commands/alerts/request-quota-alert/request-quota-alert.use-case.js';

/** Longest metric value written to a log line: the contract leaves the value unbounded. */
const LOGGED_METRIC_LENGTH = 64;

/**
 * Persists a threshold alert from `quota.threshold-reached.v2`, which adds the monthly allowances
 * of API calls and automation runs to seats and storage. Billing publishes the seat and storage
 * crossings in v1 too, with the same `version`: both consumers claim the crossing by organization,
 * metric and quota version, so the twins alert once. Seat and storage crossings are staged on
 * `quota.alert`, monthly allowances on `quota.alert.v2`. A metric this release cannot describe is logged and acknowledged without an alert, as the
 * extensible contract value asks.
 */
export class QuotaThresholdReachedV2Handler implements OnApplicationBootstrap {
  // #region Properties
  /** Logs the acknowledged crossings of unknown metrics, without a payload. */
  private readonly logger: Logger = new Logger(QuotaThresholdReachedV2Handler.name);
  // #endregion

  // #region Constructor
  /** Binds the tenant-aware kit consumer to the initial quota command. */
  public constructor(
    private readonly consumers: Pick<EventConsumers, 'subscribe'>,
    private readonly request: Pick<RequestQuotaAlert, 'execute'>,
    private readonly organizations: Pick<ReadOrganizationActivity, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** Subscribes on first start, from new events, and relies on the durable position afterwards. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.consumers.subscribe({
      handler: 'notify-quota-threshold-v2',
      schemas: eventSchemas,
      event: QUOTA_THRESHOLD_REACHED_V2,
      deliverPolicy: 'new',
      handle: async (event, { signal }) => {
        signal.throwIfAborted();
        if (event.actor.type !== 'system' || event.actor.id !== 'billing-service') return;
        // A crossing of an organization deleted for good is dropped.
        if (
          (await this.organizations.execute({ organizationId: event.organizationId })) === 'deleted'
        )
          return;
        const { metric } = event;
        if (!isQuotaAlertMetric(metric)) {
          this.logger.warn(
            { eventId: event.id, metric: metric.slice(0, LOGGED_METRIC_LENGTH) },
            'quota threshold of an unknown metric acknowledged without an alert',
          );
          return;
        }
        await this.request.execute({
          organizationId: event.organizationId,
          quotaVersion: event.version,
          alert: {
            eventId: event.id,
            metric,
            thresholdPercent: event.thresholdPercent,
            used: event.used,
            limit: event.limit,
            periodStart: event.periodStart,
          },
        });
        signal.throwIfAborted();
      },
    });
  }
  // #endregion
}
