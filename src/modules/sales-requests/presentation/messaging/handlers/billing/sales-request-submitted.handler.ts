import {
  eventSchemas,
  SALES_REQUEST_SUBMITTED_V1,
} from '@cadenway/contracts/events/billing-service';
import type { SalesRequestSubmittedV1 } from '@cadenway/contracts/events/billing-service';
import type { EventConsumers } from '@cadenway/nest-messaging';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { ReadOrganizationActivity } from '../../../../application/use-cases/queries/lifecycle/read-organization-activity/read-organization-activity.use-case.js';
import type { RecordSalesRequest } from '../../../../application/use-cases/commands/sales/record-sales-request/record-sales-request.use-case.js';

/**
 * Name of the handler, hence of its durable consumer `notification-service__email-sales-request`
 * on `EVENTS_RESTRICTED`, filtered on `restricted.sales-request.submitted.v1`. Renaming it creates
 * a new consumer, which cadenway-ops must grant first.
 */
const HANDLER: string = 'email-sales-request';

/**
 * Consumes `sales-request.submitted.v1`, the restricted event of billing-service that carries an
 * Enterprise sales request with the requester's addresses and message. The event is listed in the
 * `restrictedEvents` of `MessagingModule` (`RESTRICTED_EVENT_NAMES` of the billing contracts), so
 * its consumer reads `EVENTS_RESTRICTED`, the stream only this service may read.
 *
 * The kit validates the payload with `eventSchemas` (an invalid one is terminated at once and its
 * dead letter keeps no body) and records its id with the PostgreSQL deduplicator, in the tenant
 * transaction of the event's organization the use case joins: a redelivery of a handled event is
 * skipped. `deliverPolicy: 'all'`: a new consumer still sends the requests the stream retains (one
 * hour), which the per-event idempotency keeps to one e-mail each.
 *
 * A request of an organization deleted for good is dropped. It logs the outcome with ids only:
 * never an address nor the message.
 */
export class SalesRequestSubmittedHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(SalesRequestSubmittedHandler.name);
  // #endregion

  // #region Constructor
  /** Receives the consumers of the kit and the use case. */
  public constructor(
    private readonly consumers: Pick<EventConsumers, 'subscribe'>,
    private readonly record: Pick<RecordSalesRequest, 'execute'>,
    private readonly organizations: Pick<ReadOrganizationActivity, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** Registers the durable consumer once the application has started. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.consumers.subscribe({
      handler: HANDLER,
      schemas: eventSchemas,
      event: SALES_REQUEST_SUBMITTED_V1,
      deliverPolicy: 'all',
      handle: async (payload: SalesRequestSubmittedV1, { signal }) => {
        signal.throwIfAborted();
        await this.handle(payload);
      },
    });
  }

  /**
   * Hands one validated event to the use case. A rejection makes the kit redeliver it, up to five
   * deliveries, then copy it as a dead letter without its body.
   */
  public async handle(payload: SalesRequestSubmittedV1): Promise<void> {
    if (
      (await this.organizations.execute({ organizationId: payload.organizationId })) === 'deleted'
    ) {
      this.logger.log(
        { eventId: payload.id, organizationId: payload.organizationId },
        'sales request of a deleted organization dropped',
      );
      return;
    }
    const result = await this.record.execute({
      request: {
        eventId: payload.id,
        eventVersion: payload.version,
        salesRequestId: payload.salesRequestId,
        requesterType: payload.actor.type,
        requesterId: payload.actor.id,
        submittedAt: new Date(payload.occurredAt),
        plan: payload.plan,
        currentPlan: payload.currentPlan,
        seatQuantity: payload.seatQuantity,
        seatsInUse: payload.seatsInUse,
        teamSize: payload.teamSize,
        message: payload.message,
        contactEmail: payload.contactEmail,
        requesterEmail: payload.requesterEmail,
      },
    });
    const fields = {
      eventId: payload.id,
      organizationId: payload.organizationId,
      salesRequestId: payload.salesRequestId,
    };
    if (result.outcome === 'queued') {
      this.logger.log({ ...fields, deliveryId: result.deliveryId }, 'sales request e-mail queued');
    } else {
      this.logger.log(fields, 'sales request already recorded for this event');
    }
  }
  // #endregion
}
