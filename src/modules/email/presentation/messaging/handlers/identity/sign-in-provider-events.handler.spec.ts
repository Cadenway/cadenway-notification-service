import { eventSchemas } from '@cadenway/contracts/events/identity-service';
import type {
  EventName,
  UserSignInProviderLinkedV1,
  UserSignInProviderUnlinkedV1,
} from '@cadenway/contracts/events/identity-service';
import type { EventConsumers, EventContext } from '@cadenway/nest-messaging';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  FixedClock,
  ImmediateUnitOfWork,
  RecordingEmailSender,
} from '../../../../application/ports/outbound/persistence/code-email/code-email-deliveries.port.fixture.js';
import {
  InMemorySecurityEmailDeliveries,
  InMemorySecurityEmailQueue,
} from '../../../../application/ports/outbound/persistence/security-email/security-email-deliveries.port.fixture.js';
import { RequestSecurityEmail } from '../../../../application/use-cases/commands/security-email/request-security-email/request-security-email.use-case.js';
import { SendSecurityEmail } from '../../../../application/use-cases/commands/security-email/send-security-email/send-security-email.use-case.js';
import { HandlebarsEmailRenderer } from '../../../../infrastructure/adapters/templates/handlebars-email-renderer.adapter.js';
import { SignInProviderEventsHandler } from './sign-in-provider-events.handler.js';

/**
 * Interface RegisteredSubscription
 *
 * @description
 * A subscription the handler registers, as the kit receives it.
 */
interface RegisteredSubscription {
  // #region Properties
  /**
   * Property handler
   *
   * @description
   * Name of the handler, hence of the durable consumer.
   *
   * @type {string}
   * @readonly
   */
  readonly handler: string;

  /**
   * Property event
   *
   * @description
   * The event consumed.
   *
   * @type {EventName}
   * @readonly
   */
  readonly event: EventName;

  /**
   * Property deliverPolicy
   *
   * @description
   * Where a new consumer starts.
   *
   * @type {string}
   * @readonly
   */
  readonly deliverPolicy: string;

  /**
   * Property schemas
   *
   * @description
   * The schemas the kit validates the payload with.
   *
   * @type {unknown}
   * @readonly
   */
  readonly schemas: unknown;

  /**
   * Property handle
   *
   * @description
   * The function the kit calls with a validated payload.
   *
   * @type {(payload: never, context: EventContext) => Promise<void>}
   * @readonly
   */
  readonly handle: (payload: never, context: EventContext) => Promise<void>;
  // #endregion
}

/**
 * Constant context
 *
 * @description
 * The context the kit gives a first delivery; the handler does not read it.
 *
 * @type {EventContext}
 */
const context: EventContext = {
  deliveryCount: 1,
  streamSequence: 1,
  redelivered: false,
  claimVersion: () => Promise.resolve(true),
  signal: new AbortController().signal,
};

/**
 * Constant common
 *
 * @description
 * The members both events of Camille Martin share, as the examples of the contract give them, at
 * 9 November 2026, 14:24 in Paris, from Firefox on Windows.
 *
 * @type {Readonly<Record<string, unknown>>}
 */
const common: Readonly<Record<string, unknown>> = {
  occurredAt: '2026-11-09T13:24:00.000Z',
  organizationId: null,
  actor: { type: 'user', id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30' },
  userId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  client: {
    device: {
      type: 'desktop',
      browser: 'Firefox',
      browserVersion: '132',
      os: 'Windows',
      osVersion: null,
    },
    ipAddress: '192.0.2.14',
  },
  recipient: { email: 'camille.martin@ateliernord.fr', name: 'Camille Martin' },
  language: 'fr',
  timeZone: 'Europe/Paris',
};

/**
 * Constant linked
 *
 * @description
 * Camille Martin links her GitHub account, the example `githubLinked` of the contract.
 *
 * @type {UserSignInProviderLinkedV1}
 */
const linked: UserSignInProviderLinkedV1 = eventSchemas['user.sign-in-provider-linked.v1'].parse({
  ...common,
  id: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e10',
  version: 10,
  provider: 'github',
  accountLabel: '@cmartin',
});

/**
 * Constant unlinked
 *
 * @description
 * Camille Martin removes her Google account, the example `googleUnlinked` of the contract.
 *
 * @type {UserSignInProviderUnlinkedV1}
 */
const unlinked: UserSignInProviderUnlinkedV1 = eventSchemas[
  'user.sign-in-provider-unlinked.v1'
].parse({
  ...common,
  id: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e11',
  version: 11,
  provider: 'google',
  accountLabel: 'camille.martin@ateliernord.fr',
});

describe('SignInProviderEventsHandler', () => {
  let renderer: HandlebarsEmailRenderer;
  let deliveries: InMemorySecurityEmailDeliveries;
  let queue: InMemorySecurityEmailQueue;
  let sender: RecordingEmailSender;
  let sendSecurityEmail: SendSecurityEmail;
  let subscriptions: Map<EventName, RegisteredSubscription>;
  let consumers: Pick<EventConsumers, 'subscribe'>;
  let clock: FixedClock;

  /**
   * Function start
   *
   * @description
   * Builds the handler with its switch and runs its bootstrap, as Nest does.
   *
   * @param {boolean} enabled - `SIGN_IN_PROVIDER_EMAILS_ENABLED`.
   * @returns {Promise<void>} Settles once the bootstrap did.
   */
  async function start(enabled: boolean): Promise<void> {
    const handler: SignInProviderEventsHandler = new SignInProviderEventsHandler(
      consumers as EventConsumers,
      new RequestSecurityEmail(new ImmediateUnitOfWork(), deliveries, queue, clock),
      enabled,
    );
    await handler.onApplicationBootstrap();
  }

  /**
   * Function deliver
   *
   * @description
   * Delivers an event to its registered handler, as the kit does after validating it.
   *
   * @param {EventName} event - Name of the event.
   * @param {unknown} payload - The event.
   * @returns {Promise<void>} Settles once the handler did.
   */
  async function deliver(event: EventName, payload: unknown): Promise<void> {
    const subscription: RegisteredSubscription | undefined = subscriptions.get(event);
    if (subscription === undefined) {
      throw new Error(`No handler subscribed to ${event}.`);
    }
    await subscription.handle(payload as never, context);
  }

  /**
   * Function workQueue
   *
   * @description
   * Runs the job of every enqueued delivery once, as the worker of `email.send-security` would.
   *
   * @returns {Promise<void>} Settles once every job ran.
   */
  async function workQueue(): Promise<void> {
    for (const deliveryId of queue.enqueued) {
      await sendSecurityEmail.execute({ deliveryId, lastAttempt: false });
    }
  }

  beforeAll(async () => {
    // The handler logs each outcome; the console of the test run stays quiet.
    Logger.overrideLogger(false);
    renderer = await HandlebarsEmailRenderer.load('http://app.cadenway.localhost');
  });

  afterAll(() => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']);
  });

  beforeEach(() => {
    deliveries = new InMemorySecurityEmailDeliveries();
    queue = new InMemorySecurityEmailQueue();
    sender = new RecordingEmailSender();
    clock = new FixedClock(new Date('2026-11-09T13:24:01.000Z'));
    sendSecurityEmail = new SendSecurityEmail(
      new ImmediateUnitOfWork(),
      deliveries,
      renderer,
      sender,
      clock,
    );
    subscriptions = new Map<EventName, RegisteredSubscription>();
    consumers = {
      subscribe: (registered: unknown): Promise<void> => {
        const subscription: RegisteredSubscription = registered as RegisteredSubscription;
        subscriptions.set(subscription.event, subscription);
        return Promise.resolve();
      },
    };
  });

  it('subscribes no consumer while the switch is off', async () => {
    await start(false);

    expect(subscriptions.size).toBe(0);
  });

  it('subscribes one consumer per event, by the names cadenway-ops grants, from new messages on', async () => {
    await start(true);

    expect(
      [...subscriptions.values()].map((subscription) => ({
        handler: subscription.handler,
        event: subscription.event,
        deliverPolicy: subscription.deliverPolicy,
        schemas: subscription.schemas === eventSchemas,
      })),
    ).toEqual([
      {
        handler: 'request-sign-in-provider-linked-email',
        event: 'user.sign-in-provider-linked.v1',
        deliverPolicy: 'new',
        schemas: true,
      },
      {
        handler: 'request-sign-in-provider-unlinked-email',
        event: 'user.sign-in-provider-unlinked.v1',
        deliverPolicy: 'new',
        schemas: true,
      },
    ]);
  });

  it('sends one French security e-mail per event to the address of the account, with no unsubscription', async () => {
    await start(true);

    await deliver('user.sign-in-provider-linked.v1', linked);
    await deliver('user.sign-in-provider-unlinked.v1', unlinked);
    await workQueue();

    expect(
      sender.sent.map((email) => ({
        subject: email.subject,
        to: email.to,
        unsubscribe: email.unsubscribe,
      })),
    ).toEqual([
      {
        subject: 'GitHub a été associé à votre compte Cadenway',
        to: { address: 'camille.martin@ateliernord.fr', name: 'Camille Martin' },
        unsubscribe: false,
      },
      {
        subject: 'Google a été dissocié de votre compte Cadenway',
        to: { address: 'camille.martin@ateliernord.fr', name: 'Camille Martin' },
        unsubscribe: false,
      },
    ]);
    expect(sender.sent[0]?.text).toContain(
      'Le compte GitHub @cmartin vient d’être associé à votre compte Cadenway',
    );
    expect(sender.sent[0]?.text).toContain('Date : 9 novembre 2026 à 14:24 (heure de Paris)');
    expect(sender.sent[1]?.text).toContain(
      'Le compte Google camille.martin@ateliernord.fr vient d’être dissocié',
    );
    expect([...deliveries.deliveries.values()].map((delivery) => delivery.draft.template)).toEqual([
      'sign-in-provider-linked',
      'sign-in-provider-unlinked',
    ]);
  });

  it('sends the e-mail in English to an account whose language is not French', async () => {
    await start(true);

    await deliver('user.sign-in-provider-linked.v1', { ...linked, language: 'en-GB' });
    await workQueue();

    expect(sender.sent.map((email) => email.subject)).toEqual([
      'GitHub was linked to your Cadenway account',
    ]);
    expect(sender.sent[0]?.html).toContain('lang="en"');
  });

  it('names a provider a later contract adds generically', async () => {
    await start(true);

    await deliver('user.sign-in-provider-linked.v1', {
      ...linked,
      provider: 'apple',
      accountLabel: null,
    });
    await workQueue();

    expect(sender.sent.map((email) => email.subject)).toEqual([
      'Un fournisseur de connexion a été associé à votre compte',
    ]);
  });

  it.each([
    ["o'brien@example.com", '<strong>o&#x27;brien@example.com</strong>'],
    ['a+b@example.com', '<strong>a+b@example.com</strong>'],
  ])(
    'shows the address %s of the provider account, escaped in the HTML part',
    async (accountLabel, html) => {
      await start(true);

      await deliver('user.sign-in-provider-linked.v1', {
        ...linked,
        provider: 'google',
        accountLabel,
      });
      await workQueue();

      expect(sender.sent[0]?.text).toContain(
        `Le compte Google ${accountLabel} vient d’être associé à votre compte Cadenway`,
      );
      expect(sender.sent[0]?.html).toContain(html);
    },
  );

  it('names no provider account for a label that carries markup', async () => {
    await start(true);

    await deliver('user.sign-in-provider-linked.v1', {
      ...linked,
      provider: 'google',
      accountLabel: '<script>alert(1)</script>@example.com',
    });
    await workQueue();

    expect(sender.sent[0]?.text).toContain(
      'Un compte Google vient d’être associé à votre compte Cadenway',
    );
    expect(sender.sent[0]?.html).not.toContain('<script>alert(1)');
    expect(sender.sent[0]?.html).not.toContain('&lt;script&gt;');
  });

  it('sends one e-mail when the same event is delivered again', async () => {
    await start(true);

    await deliver('user.sign-in-provider-unlinked.v1', unlinked);
    await workQueue();
    await deliver('user.sign-in-provider-unlinked.v1', unlinked);
    await workQueue();

    expect(sender.sent).toHaveLength(1);
    expect(deliveries.deliveries.size).toBe(1);
  });

  it('sends nothing for a link reported more than a day late, and records it skipped', async () => {
    await start(true);
    clock.instant = new Date('2026-11-10T13:24:00.000Z');

    await deliver('user.sign-in-provider-linked.v1', linked);
    await workQueue();

    expect(sender.sent).toEqual([]);
    expect([...deliveries.deliveries.values()]).toMatchObject([
      { status: 'skipped', skipReason: 'expired' },
    ]);
  });
});
