import {
  eventSchemas,
  QUOTA_THRESHOLD_REACHED_V1,
} from '@cadenway/contracts/events/billing-service';
import type { EventConsumers } from '@cadenway/nest-messaging';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { ReadOrganizationActivity } from '../../../../application/use-cases/queries/lifecycle/read-organization-activity/read-organization-activity.use-case.js';
import type { RequestQuotaAlert } from '../../../../application/use-cases/commands/alerts/request-quota-alert/request-quota-alert.use-case.js';

/**
 * Persists a seat or storage threshold alert from `quota.threshold-reached.v1` after the installed
 * Billing fact is validated, on the `quota.alert` queue. It keeps running beside the v2 consumer:
 * both claim the crossing by organization, metric and quota version, so the twins of one crossing
 * alert once.
 */
export class QuotaThresholdReachedHandler implements OnApplicationBootstrap {
  // #region Constructor
  /** Binds the tenant-aware kit consumer to the initial quota command. */
  public constructor(
    private readonly consumers: Pick<EventConsumers, 'subscribe'>,
    private readonly request: Pick<RequestQuotaAlert, 'execute'>,
    private readonly organizations: Pick<ReadOrganizationActivity, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** Subscribes on first start and relies on the durable position afterwards. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.consumers.subscribe({
      handler: 'notify-quota-threshold',
      schemas: eventSchemas,
      event: QUOTA_THRESHOLD_REACHED_V1,
      deliverPolicy: 'new',
      handle: async (event, { signal }) => {
        signal.throwIfAborted();
        if (event.actor.type !== 'system' || event.actor.id !== 'billing-service') return;
        // A crossing of an organization deleted for good is dropped.
        if (
          (await this.organizations.execute({ organizationId: event.organizationId })) === 'deleted'
        )
          return;
        await this.request.execute({
          organizationId: event.organizationId,
          quotaVersion: event.version,
          alert: {
            eventId: event.id,
            metric: event.metric,
            thresholdPercent: event.thresholdPercent,
            used: event.used,
            limit: event.limit,
            periodStart: null,
          },
        });
        signal.throwIfAborted();
      },
    });
  }
  // #endregion
}
