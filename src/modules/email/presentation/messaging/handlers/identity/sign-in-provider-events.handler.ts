import {
  eventSchemas,
  USER_SIGN_IN_PROVIDER_LINKED_V1,
  USER_SIGN_IN_PROVIDER_UNLINKED_V1,
} from '@cadenway/contracts/events/identity-service';
import type {
  UserSignInProviderLinkedV1,
  UserSignInProviderUnlinkedV1,
} from '@cadenway/contracts/events/identity-service';
import { EventConsumers } from '@cadenway/nest-messaging';
import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { RequestSecurityEmail } from '../../../../application/use-cases/commands/security-email/request-security-email/request-security-email.use-case.js';
import type { RequestSecurityEmailInput } from '../../../../application/use-cases/commands/security-email/request-security-email/request-security-email.input.js';
import type { RequestSecurityEmailOutput } from '../../../../application/use-cases/commands/security-email/request-security-email/request-security-email.output.js';

/**
 * Type ProviderTemplate
 *
 * @description
 * The e-mails of a link made or removed, as the input of `RequestSecurityEmail` names them.
 *
 * @type {Extract<RequestSecurityEmailInput['request'], { readonly provider: string }>['template']}
 */
type ProviderTemplate = Extract<
  RequestSecurityEmailInput['request'],
  { readonly provider: string }
>['template'];

/**
 * Constant HANDLERS
 *
 * @description
 * Names of the handlers, hence of their durable consumers `notification-service__<name>`, one per
 * event, named after the e-mail they request and granted by these exact names in cadenway-ops.
 * Renaming one creates a new consumer, which needs its grant first.
 *
 * @type {Readonly<Record<'linked' | 'unlinked', string>>}
 */
const HANDLERS: Readonly<Record<'linked' | 'unlinked', string>> = {
  linked: 'request-sign-in-provider-linked-email',
  unlinked: 'request-sign-in-provider-unlinked-email',
};

/**
 * Class SignInProviderEventsHandler
 *
 * @description
 * Consumes the two events of identity-service that report a link of a sign-in provider made or
 * removed, each asking for one security e-mail ("Sécurité · toujours envoyé"), one durable consumer
 * per event, read from `EVENTS` on `evt.<name>`:
 *
 * - `user.sign-in-provider-linked.v1`, consumer
 *   `notification-service__request-sign-in-provider-linked-email`;
 * - `user.sign-in-provider-unlinked.v1`, consumer
 *   `notification-service__request-sign-in-provider-unlinked-email`.
 *
 * The consumers exist only when `SIGN_IN_PROVIDER_EMAILS_ENABLED` is set, once cadenway-ops grants
 * them. The kit validates each payload with `eventSchemas` of `@cadenway/contracts` (an invalid one
 * is a dead letter at once) and records its id with the PostgreSQL deduplicator, in the system
 * transaction the use case joins: a redelivery of a handled event is skipped, and the unique event
 * id of the send log catches one the deduplicator would not. `deliverPolicy: 'new'`, as for every
 * security e-mail: a new consumer does not replay the seven days of events its stream keeps.
 *
 * Each event maps to `RequestSecurityEmail`, and the outcome is logged at `info` with ids only:
 * never the address, the name, the device, the IP address nor the label of the provider account.
 */
@Injectable()
export class SignInProviderEventsHandler implements OnApplicationBootstrap {
  // #region Properties
  /**
   * Property logger
   *
   * @description
   * Logger of the handler, routed to the JSON logs of the kit.
   *
   * @type {Logger}
   * @readonly
   */
  private readonly logger: Logger = new Logger(SignInProviderEventsHandler.name);

  /**
   * Property consumers
   *
   * @description
   * The event consumers of `MessagingModule`.
   *
   * @type {EventConsumers}
   * @readonly
   */
  private readonly consumers: EventConsumers;

  /**
   * Property requestSecurityEmail
   *
   * @description
   * The use case every event triggers.
   *
   * @type {RequestSecurityEmail}
   * @readonly
   */
  private readonly requestSecurityEmail: RequestSecurityEmail;

  /**
   * Property enabled
   *
   * @description
   * `SIGN_IN_PROVIDER_EMAILS_ENABLED`: whether the two consumers are registered.
   *
   * @type {boolean}
   * @readonly
   */
  private readonly enabled: boolean;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Receives the event consumers, the use case and the switch of the consumers.
   *
   * @param {EventConsumers} consumers - The event consumers of the kit.
   * @param {RequestSecurityEmail} requestSecurityEmail - The use case.
   * @param {boolean} enabled - Whether to register the consumers.
   * @constructor
   */
  public constructor(
    consumers: EventConsumers,
    requestSecurityEmail: RequestSecurityEmail,
    enabled: boolean,
  ) {
    this.consumers = consumers;
    this.requestSecurityEmail = requestSecurityEmail;
    this.enabled = enabled;
  }
  // #endregion

  // #region Methods
  /**
   * Method onApplicationBootstrap
   *
   * @description
   * Registers the two handlers once the application has started, when the switch is on; registers
   * nothing otherwise, so no consumer the broker does not grant yet is asked for.
   *
   * @returns {Promise<void>} Settles once the durable consumers exist, or at once when off.
   */
  public async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    await this.consumers.subscribe({
      handler: HANDLERS.linked,
      schemas: eventSchemas,
      event: USER_SIGN_IN_PROVIDER_LINKED_V1,
      deliverPolicy: 'new',
      handle: (payload: UserSignInProviderLinkedV1): Promise<void> =>
        this.request('sign-in-provider-linked', payload),
    });
    await this.consumers.subscribe({
      handler: HANDLERS.unlinked,
      schemas: eventSchemas,
      event: USER_SIGN_IN_PROVIDER_UNLINKED_V1,
      deliverPolicy: 'new',
      handle: (payload: UserSignInProviderUnlinkedV1): Promise<void> =>
        this.request('sign-in-provider-unlinked', payload),
    });
  }

  /**
   * Method request
   *
   * @description
   * Asks for the e-mail of a link made or removed, sent to the address of the account whatever the
   * address of the provider account, and logs its outcome with ids only. A rejection makes the kit
   * redeliver the event, up to five deliveries, then copy it as a dead letter.
   *
   * @param {ProviderTemplate} template - The e-mail of the event.
   * @param {UserSignInProviderLinkedV1 | UserSignInProviderUnlinkedV1} payload - The validated
   * event.
   * @returns {Promise<void>} Settles once the delivery and its job are committed.
   */
  private async request(
    template: ProviderTemplate,
    payload: UserSignInProviderLinkedV1 | UserSignInProviderUnlinkedV1,
  ): Promise<void> {
    const result: RequestSecurityEmailOutput = await this.requestSecurityEmail.execute({
      eventId: payload.id,
      userId: payload.userId,
      occurredAt: new Date(payload.occurredAt),
      recipient: { email: payload.recipient.email, name: payload.recipient.name },
      language: payload.language,
      timeZone: payload.timeZone,
      request: {
        template,
        provider: payload.provider,
        accountLabel: payload.accountLabel,
        client: payload.client,
      },
    });
    const fields: Readonly<Record<string, string>> = {
      eventId: payload.id,
      userId: payload.userId,
      template,
    };
    switch (result.outcome) {
      case 'queued':
        this.logger.log({ ...fields, deliveryId: result.deliveryId }, 'security e-mail queued');
        break;
      case 'skipped':
        this.logger.log(
          { ...fields, deliveryId: result.deliveryId, reason: result.reason },
          'security e-mail skipped',
        );
        break;
      case 'duplicate':
        this.logger.log(fields, 'security e-mail already recorded for this event');
        break;
    }
  }
  // #endregion
}
