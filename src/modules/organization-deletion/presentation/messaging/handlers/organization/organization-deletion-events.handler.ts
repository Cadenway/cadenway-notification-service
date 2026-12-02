import {
  eventSchemas,
  ORGANIZATION_DELETED_V1,
  ORGANIZATION_DELETION_CANCELLED_V1,
  ORGANIZATION_DELETION_SCHEDULED_V1,
} from '@cadenway/contracts/events/organization-service';
import type {
  OrganizationDeletedV1,
  OrganizationDeletionCancelledV1,
  OrganizationDeletionScheduledV1,
} from '@cadenway/contracts/events/organization-service';
import type { EventConsumers } from '@cadenway/nest-messaging';
import { Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { ApplyOrganizationDeletionFact } from '../../../../application/use-cases/commands/deletion/apply-organization-deletion-fact/apply-organization-deletion-fact.use-case.js';
import type { ApplyOrganizationDeletionFactOutput } from '../../../../application/use-cases/commands/deletion/apply-organization-deletion-fact/apply-organization-deletion-fact.output.js';

/**
 * Durable handler names, hence the consumers `notification-service__<name>` on `EVENTS`, each
 * filtered on the subject of its event. Renaming one creates a new consumer.
 */
const HANDLERS = {
  scheduled: 'apply-organization-deletion-scheduled',
  cancelled: 'apply-organization-deletion-cancelled',
  deleted: 'apply-organization-deleted',
} as const;

/** The owner's account of a user actor, the recipient of the e-mail of the step. */
function userOf(actor: { readonly type: string; readonly id: string | null }): string | null {
  return actor.type === 'user' && actor.id !== null ? actor.id : null;
}

/**
 * Consumes the three deletion events of organization-service (`asyncapi/organization-service.yaml`)
 * on their own durables, from the whole retained stream (`deliverPolicy: 'all'`), since none may
 * be missed and organization-service enables the scheduling only once these consumers run. The kit
 * validates each payload against the contract and handles it in the tenant transaction of its
 * organization, deduplicated on the event id; the use case applies it by `deletionSequence`, with
 * `organization.deleted.v1` final. Logs carry ids, the step and the outcome only, never the name.
 */
export class OrganizationDeletionEventsHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Logger of the handler, routed to the JSON logs of the kit. */
  private readonly logger: Logger = new Logger(OrganizationDeletionEventsHandler.name);
  // #endregion

  // #region Constructor
  /** Binds the consumers of the kit and the use case. */
  public constructor(
    private readonly consumers: Pick<EventConsumers, 'subscribe'>,
    private readonly apply: Pick<ApplyOrganizationDeletionFact, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** Registers the three durable consumers; the final deletion first. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.consumers.subscribe({
      handler: HANDLERS.deleted,
      schemas: eventSchemas,
      event: ORGANIZATION_DELETED_V1,
      deliverPolicy: 'all',
      handle: async (payload, { signal }) => {
        signal.throwIfAborted();
        await this.deleted(payload);
      },
    });
    await this.consumers.subscribe({
      handler: HANDLERS.scheduled,
      schemas: eventSchemas,
      event: ORGANIZATION_DELETION_SCHEDULED_V1,
      deliverPolicy: 'all',
      handle: async (payload, { signal }) => {
        signal.throwIfAborted();
        await this.scheduled(payload);
      },
    });
    await this.consumers.subscribe({
      handler: HANDLERS.cancelled,
      schemas: eventSchemas,
      event: ORGANIZATION_DELETION_CANCELLED_V1,
      deliverPolicy: 'all',
      handle: async (payload, { signal }) => {
        signal.throwIfAborted();
        await this.cancelled(payload);
      },
    });
  }

  /** Applies a scheduling; its e-mail goes to the owner who scheduled it. */
  public async scheduled(event: OrganizationDeletionScheduledV1): Promise<void> {
    const outcome = await this.apply.execute({
      organizationId: event.organizationId,
      fact: {
        kind: 'scheduled',
        deletionSequence: event.deletionSequence,
        deletionId: event.deletionId,
        organizationName: event.organization.name,
        deleteAt: Date.parse(event.deleteAt),
      },
      occurredAt: Date.parse(event.occurredAt),
      recipientUserId: userOf(event.actor),
      deletedOrganizationName: null,
    });
    this.log(event, 'scheduled', outcome);
  }

  /** Applies a cancellation; its e-mail goes to the owner who cancelled. */
  public async cancelled(event: OrganizationDeletionCancelledV1): Promise<void> {
    const outcome = await this.apply.execute({
      organizationId: event.organizationId,
      fact: {
        kind: 'cancelled',
        deletionSequence: event.deletionSequence,
        deletionId: event.deletionId,
      },
      occurredAt: Date.parse(event.occurredAt),
      recipientUserId: userOf(event.actor),
      deletedOrganizationName: null,
    });
    this.log(event, 'cancelled', outcome);
  }

  /** Applies the final deletion; its e-mail goes to `ownerUserId`, with the name of the event. */
  public async deleted(event: OrganizationDeletedV1): Promise<void> {
    const outcome = await this.apply.execute({
      organizationId: event.organizationId,
      fact: {
        kind: 'deleted',
        deletionSequence: event.deletionSequence,
        deletionId: event.deletionId,
        deletedAt: Date.parse(event.occurredAt),
      },
      occurredAt: Date.parse(event.occurredAt),
      recipientUserId: event.ownerUserId,
      deletedOrganizationName: event.organization.name,
    });
    this.log(event, 'deleted', outcome);
  }

  /** Logs the outcome with ids only. */
  private log(
    event: {
      readonly id: string;
      readonly organizationId: string;
      readonly deletionSequence: number;
    },
    step: 'scheduled' | 'cancelled' | 'deleted',
    outcome: ApplyOrganizationDeletionFactOutput,
  ): void {
    this.logger.log(
      {
        eventId: event.id,
        organizationId: event.organizationId,
        deletionSequence: event.deletionSequence,
        step,
        outcome,
      },
      'organization deletion event handled',
    );
  }
  // #endregion
}
