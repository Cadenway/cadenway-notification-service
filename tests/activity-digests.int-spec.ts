import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { json } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

import {
  QUOTA_THRESHOLD_REACHED_V1,
  QUOTA_THRESHOLD_REACHED_V2,
  quotaThresholdReachedV1Schema,
  quotaThresholdReachedV2Schema,
  type QuotaThresholdReachedV1,
  type QuotaThresholdReachedV2,
} from '@cadenway/contracts/events/billing-service';
import {
  NOTIFICATION_CREATED_V1,
  notificationCreatedV1Schema,
  notificationDeliveryAuthorizationRequestedV1Schema,
} from '@cadenway/contracts/events/notification-service';
import {
  taskAssignedV1Schema,
  taskNotificationDeliveryAuthorizedV1Schema,
  type TaskAssignedV1,
  type TaskNotificationDeliveryAuthorizedV1,
} from '@cadenway/contracts/events/task-service';
import { GetNotificationRecipientInternalResponse } from '@cadenway/contracts/validators/internal/identity-service';
import {
  ListInboxNotificationsInternalResponse,
  UpdateNotificationPreferencesInternalResponse,
} from '@cadenway/contracts/validators/internal/notification-service';
import {
  ListQuotaNotificationRecipientsInternalQueryParams,
  LookupQuotaNotificationRecipientsInternalBody,
} from '@cadenway/contracts/validators/internal/organization-service';
import {
  createApplication,
  InternalTokenSigner,
  InternalTokenVerifier,
  loadConfig,
  runWithOrganizationContext,
  type Ed25519PrivateJwk,
} from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PgDialect } from 'drizzle-orm/pg-core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AppModule } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import {
  PLAN_ACTIVITY_EMAIL_QUEUE,
  QUOTA_ALERT_QUEUE,
  QUOTA_ALERT_V2_QUEUE,
  SEND_ACTIVITY_EMAIL_QUEUE,
} from '../src/config/job-queues.js';
import { PlanActivityEmail } from '../src/modules/activity-digests/application/use-cases/commands/digest/plan-activity-email/plan-activity-email.use-case.js';
import { StageActivityEmail } from '../src/modules/activity-digests/application/use-cases/commands/digest/stage-activity-email/stage-activity-email.use-case.js';
import { EraseQuotaCrossingsHandler } from '../src/modules/quota-alerts/presentation/jobs/handlers/retention/erase-quota-crossings.handler.js';
import { UpdateNotificationPreferences } from '../src/modules/notification-preferences/application/use-cases/commands/preferences/update-notification-preferences/update-notification-preferences.use-case.js';
import { notificationIdentityTestKey } from './support/notification-identity-test-config.js';

const composeFile = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));
const project = `cadenway-notification-activity-test-${String(process.pid)}`;
const WEB_APP = 'https://activity.example.test';
const PRIVATE_TASK_NAME = 'Synthetic task title · never include in email';
const ASSIGNED = 'task.assigned.v1';
const DECISION = 'task.notification-delivery-authorized.v1';
const REQUEST = 'notification.delivery-authorization-requested.v1';
const QUOTA_RECIPIENTS = '/internal/v1/quota-notification-recipients';
const WAIT = { timeout: 25_000, interval: 200 };

const attemptRow = z.object({ id: z.uuid(), expires_at: z.date(), outcome: z.string() });
type Attempt = z.output<typeof attemptRow>;

const mailList = z.object({
  messages: z
    .array(z.object({ ID: z.string(), MessageID: z.string() }))
    .nullable()
    .transform((messages) => messages ?? []),
});
const mailDetail = z.object({
  Subject: z.string(),
  Text: z.string(),
  HTML: z.string(),
  To: z.array(z.object({ Address: z.email() })),
});

/** Uses ephemeral loopback ports and a separate project for the three integration dependencies. */
function compose(...args: readonly string[]): string {
  return execFileSync(
    'docker',
    ['compose', '--project-name', project, '--file', composeFile, ...args],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        COMPOSE_DISABLE_ENV_FILE: '1',
        DEV_POSTGRES_PORT: '0',
        DEV_NATS_PORT: '0',
        DEV_SMTP_PORT: '0',
        DEV_MAILPIT_PORT: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

/** Resolves the disposable host port of a published dependency. */
function port(service: string, containerPort: string): string {
  const value = compose('port', service, containerPort).trim().split(':').at(-1);
  if (value === undefined || !/^[1-9][0-9]*$/u.test(value)) {
    throw new Error(`Compose did not publish ${service}:${containerPort}.`);
  }
  return value;
}

/** Publishes Task's synthetic facts and inspects the throwaway JetStream. */
function nats(...args: readonly string[]): string {
  return compose('exec', '-T', 'nats-streams', 'nats', '--timeout', '2s', ...args);
}

/** Gives each transport publication a fresh NATS id so application replay handling is exercised. */
function publish(event: typeof ASSIGNED, payload: TaskAssignedV1): void;
function publish(event: typeof DECISION, payload: TaskNotificationDeliveryAuthorizedV1): void;
function publish(event: typeof QUOTA_THRESHOLD_REACHED_V1, payload: QuotaThresholdReachedV1): void;
function publish(event: typeof QUOTA_THRESHOLD_REACHED_V2, payload: QuotaThresholdReachedV2): void;
function publish(
  event: string,
  payload:
    | TaskAssignedV1
    | TaskNotificationDeliveryAuthorizedV1
    | QuotaThresholdReachedV1
    | QuotaThresholdReachedV2,
): void {
  nats(
    'pub',
    '--jetstream',
    '--header',
    `Nats-Msg-Id:${randomUUID()}`,
    '--header',
    `Cadenway-Event-Name:${event}`,
    `evt.${event}`,
    JSON.stringify(payload),
  );
}

/** Waits for the exact handler to acknowledge the publications, including replays. */
async function waitUntilHandled(handler: string): Promise<void> {
  await vi.waitFor(() => {
    const offsets = z
      .object({ num_pending: z.number(), num_ack_pending: z.number() })
      .parse(
        JSON.parse(
          nats('consumer', 'info', 'EVENTS', `notification-service__${handler}`, '--json'),
        ),
      );
    expect(offsets).toEqual({ num_pending: 0, num_ack_pending: 0 });
  }, WAIT);
}

/** Supplies only the public verification material of an in-memory fixture key. */
function publicKeyOf({ kty, crv, kid, x }: Ed25519PrivateJwk) {
  return { kty, crv, kid, x };
}

/** Builds a contracted Task assignment without passing any actual task or account data. */
function assignment(
  recipient: string = randomUUID(),
  organization: string = randomUUID(),
  key = 'CAD-482',
): TaskAssignedV1 {
  return taskAssignedV1Schema.parse({
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    organizationId: organization,
    actor: { type: 'user', id: randomUUID() },
    version: 1,
    key,
    spaceId: randomUUID(),
    listId: randomUUID(),
    parentKey: null,
    name: PRIVATE_TASK_NAME,
    status: 'todo',
    cancelReason: null,
    priority: 'moyenne',
    assigneeId: recipient,
    assigneeIds: [recipient],
    dueDate: null,
    startDate: null,
    estimateMinutes: null,
    labels: [],
    completedAt: null,
  });
}

/** Permits exactly one live correlation without returning recipient, task, or resource content. */
function permit(source: TaskAssignedV1, attempt: Attempt): TaskNotificationDeliveryAuthorizedV1 {
  return taskNotificationDeliveryAuthorizedV1Schema.parse({
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    organizationId: source.organizationId,
    actor: { type: 'system', id: 'task-service' },
    version: 1,
    authorizationRequestId: attempt.id,
    decision: 'permit',
    validUntil: attempt.expires_at.toISOString(),
  });
}

describe('activity and quota email delivery', () => {
  const knownRecipients = new Map<string, string>();
  const recipientLanguages = new Map<string, string>();
  const identityReads: string[] = [];
  const logs: string[] = [];
  const quotaLookups: string[] = [];
  const quotaPages: (string | undefined)[] = [];
  /** Makes the synthetic Organization answer 503, which defers every quota job that calls it. */
  let organizationUnavailable = false;
  let quotaRecipients:
    | {
        organizationId: string;
        emailOnly: string;
        inboxOnly: string;
        revoked: string;
        current: Set<string>;
      }
    | undefined;
  let notification: NestExpressApplication | undefined;
  let identity: ReturnType<typeof createServer> | undefined;
  let gatewaySigner: InternalTokenSigner;
  let mailpitUrl: string;
  let composeStarted = false;
  let environment: Readonly<Record<string, string>> = {};

  /** Returns the running app from the suite setup. */
  function app(): NestExpressApplication {
    if (notification === undefined) throw new Error('Notification did not start.');
    return notification;
  }

  /** Accepts only a signed, global Notification system lookup for a configured fixture account. */
  async function identityRequest(
    verifier: InternalTokenVerifier,
    incoming: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');
    const account = /^\/internal\/v1\/users\/([^/?]+)\/notification-recipient$/u.exec(
      incoming.url ?? '',
    )?.[1];
    const authorization = /^Bearer (\S+)$/u.exec(incoming.headers.authorization ?? '')?.[1];
    if (incoming.method !== 'GET' || account === undefined || authorization === undefined) {
      response.writeHead(403).end();
      return;
    }
    const principal = await verifier.verify(authorization);
    if (
      principal.issuer !== 'notification-service' ||
      principal.organizationId !== null ||
      principal.actor.type !== 'system' ||
      principal.actor.id !== null ||
      principal.role !== null ||
      principal.scopes.length !== 0
    ) {
      response.writeHead(403).end();
      return;
    }
    const email = knownRecipients.get(account);
    identityReads.push(account);
    if (email === undefined) {
      response.writeHead(404, { 'Content-Type': 'application/problem+json' }).end(
        JSON.stringify({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'user.not-found',
        }),
      );
      return;
    }
    const profile = GetNotificationRecipientInternalResponse.parse({
      email,
      language: recipientLanguages.get(account) ?? 'en-GB',
      timeZone: 'Europe/Paris',
      version: 3,
    });
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(profile));
  }

  /** Models current membership with a revocation between discovery and the delivery check. */
  async function organizationRequest(
    verifier: InternalTokenVerifier,
    incoming: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const authorization = /^Bearer (\S+)$/u.exec(incoming.headers.authorization ?? '')?.[1];
    const fixture = quotaRecipients;
    response.setHeader('Cache-Control', 'private, no-store');
    if (organizationUnavailable) {
      response
        .writeHead(503, { 'Content-Type': 'application/problem+json' })
        .end(JSON.stringify({ type: 'about:blank', title: 'Unavailable', status: 503 }));
      return;
    }
    if (authorization === undefined || fixture === undefined) {
      response.writeHead(403).end();
      return;
    }
    const principal = await verifier.verify(authorization);
    if (
      principal.issuer !== 'notification-service' ||
      principal.organizationId !== fixture.organizationId ||
      principal.actor.type !== 'system' ||
      principal.actor.id !== 'notification-service' ||
      principal.role !== null ||
      principal.scopes.length !== 0
    ) {
      response.writeHead(403).end();
      return;
    }
    const url = new URL(incoming.url ?? '/', 'http://organization.test');
    if (incoming.method === 'GET' && url.pathname === QUOTA_RECIPIENTS) {
      const { cursor, limit } = ListQuotaNotificationRecipientsInternalQueryParams.parse(
        Object.fromEntries(url.searchParams),
      );
      if (limit !== 100) {
        response.writeHead(400).end();
        return;
      }
      quotaPages.push(cursor);
      const page =
        cursor === undefined
          ? { items: [fixture.revoked], nextCursor: 'fixture-next-page' }
          : { items: [fixture.emailOnly, fixture.inboxOnly], nextCursor: null };
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(page));
      return;
    }
    if (incoming.method === 'POST' && url.pathname === `${QUOTA_RECIPIENTS}/lookup`) {
      const { userIds } = LookupQuotaNotificationRecipientsInternalBody.parse(await json(incoming));
      quotaLookups.push(...userIds);
      const items = userIds.filter((userId) => fixture.current.has(userId));
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ items }));
      return;
    }
    response.writeHead(403).end();
  }

  beforeAll(async () => {
    const notificationKey = notificationIdentityTestKey();
    const gatewayKey = notificationIdentityTestKey();
    gatewaySigner = await InternalTokenSigner.create({
      issuer: 'api-gateway',
      privateJwk: gatewayKey,
    });
    const verifier = await InternalTokenVerifier.create({
      audience: 'identity-service',
      trustedIssuers: { 'notification-service': [publicKeyOf(notificationKey)] },
    });
    const organizationVerifier = await InternalTokenVerifier.create({
      audience: 'organization-service',
      trustedIssuers: { 'notification-service': [publicKeyOf(notificationKey)] },
    });
    const endpoint = createServer((incoming, response) => {
      const result = incoming.url?.startsWith(QUOTA_RECIPIENTS)
        ? organizationRequest(organizationVerifier, incoming, response)
        : identityRequest(verifier, incoming, response);
      void result.catch(() => {
        response.writeHead(403).end();
      });
    });
    identity = endpoint;
    await new Promise<void>((resolve, reject) => {
      endpoint.once('error', reject);
      endpoint.listen(0, '127.0.0.1', resolve);
    });
    const identityAddress = endpoint.address();
    if (identityAddress === null || typeof identityAddress === 'string') {
      throw new Error('The synthetic Identity endpoint has no TCP address.');
    }

    composeStarted = true;
    compose(
      'up',
      '--detach',
      '--wait',
      '--wait-timeout',
      '120',
      'postgres',
      'nats',
      'nats-streams',
      'mailpit',
    );
    const postgresPort = port('postgres', '5432');
    mailpitUrl = `http://127.0.0.1:${port('mailpit', '8025')}`;
    vi.stubEnv(
      'MIGRATION_DATABASE_URL',
      `postgres://notification_migrator:notification_migrator@127.0.0.1:${postgresPort}/notification`,
    );
    try {
      await import('../src/migrate.js');
    } finally {
      vi.unstubAllEnvs();
    }

    environment = {
      NODE_ENV: 'test',
      PORT: '3016',
      LOG_PRETTY: 'false',
      LOG_LEVEL: 'debug',
      DATABASE_URL: `postgres://notification_app:notification_app@127.0.0.1:${postgresPort}/notification`,
      NATS_URL: `nats://127.0.0.1:${port('nats', '4222')}`,
      NATS_USER: 'notification',
      NATS_PASSWORD: 'notification',
      INTERNAL_TOKEN_AUDIENCE: 'notification-service',
      INTERNAL_TOKEN_TRUSTED_ISSUERS: JSON.stringify({ 'api-gateway': [publicKeyOf(gatewayKey)] }),
      INTERNAL_TOKEN_PRIVATE_JWK: JSON.stringify(notificationKey),
      IDENTITY_SERVICE_URL: `http://127.0.0.1:${String(identityAddress.port)}`,
      ORGANIZATION_SERVICE_URL: `http://127.0.0.1:${String(identityAddress.port)}`,
      SMTP_HOST: '127.0.0.1',
      SMTP_ALLOW_INSECURE_LOCAL: 'true',
      SMTP_PORT: port('mailpit', '1025'),
      MAIL_FROM: 'notice@example.test',
      WEB_APP_URL: WEB_APP,
    };
    notification = await startNotification();
  });

  /** Starts Notification on the suite environment, with the given variables replaced. */
  async function startNotification(
    overrides: Readonly<Record<string, string>> = {},
  ): Promise<NestExpressApplication> {
    const config = loadConfig(appConfigSchema, { ...environment, ...overrides });
    const started = await createApplication(AppModule, {
      service: 'notification-service',
      config,
      provideConfig: true,
      internalToken: {
        verifier: {
          audience: config.INTERNAL_TOKEN_AUDIENCE,
          trustedIssuers: config.INTERNAL_TOKEN_TRUSTED_ISSUERS,
        },
      },
      logDestination: {
        write: (line: string) => {
          logs.push(line);
          return true;
        },
      },
    });
    await started.init();
    return started;
  }

  afterAll(async () => {
    try {
      await notification?.close();
    } finally {
      try {
        const endpoint = identity;
        if (endpoint?.listening === true) {
          await new Promise<void>((resolve, reject) => {
            endpoint.close((error) => {
              if (error === undefined) resolve();
              else reject(error);
            });
          });
        }
      } finally {
        if (composeStarted) compose('down', '--volumes', '--remove-orphans');
      }
    }
  });

  /** Sets the fixture account's real preferences through the signed internal HTTP route. */
  async function setPreferences(
    source: TaskAssignedV1,
    email: boolean,
    digest: 'each' | 'weekly' = 'each',
  ): Promise<void> {
    const token = await gatewaySigner.sign('notification-service', {
      actor: { type: 'user', id: source.assigneeId },
      organizationId: null,
    });
    const response = await request(app().getHttpServer())
      .patch('/internal/v1/me/notification-preferences')
      .set('Authorization', `Bearer ${token}`)
      .send({
        digest,
        doNotDisturb: true,
        channels: { assignment: { email, inApp: !email } },
      });
    expect(response.status).toBe(200);
    expect(UpdateNotificationPreferencesInternalResponse.parse(response.body)).toMatchObject({
      digest,
      doNotDisturb: true,
      channels: { assignment: { email, inApp: !email } },
    });
  }

  /** Reads tenant-scoped attempts and the actual outbox facts for this source event. */
  async function attempts(source: TaskAssignedV1) {
    const tenant = app().get(TenantTransactionRunner);
    return runWithOrganizationContext(
      {
        organizationId: source.organizationId,
        actor: { type: 'user', id: source.assigneeId },
        role: 'owner',
        scopes: [],
      },
      () =>
        tenant.run(async ({ client }) => {
          const inbox = await client.query(
            `select id, expires_at, outcome from inbox_delivery_authorization_attempts
           where organization_id = $1 and source_event_id = $2 and recipient_id = $3`,
            [source.organizationId, source.id, source.assigneeId],
          );
          const activity = await client.query(
            `select a.id, a.expires_at, a.outcome from activity_email_authorization_attempts a
           join activity_email_candidates c on c.organization_id = a.organization_id
             and c.id = a.candidate_id and c.recipient_id = a.recipient_id
           where a.organization_id = $1 and c.source_event_id = $2 and a.recipient_id = $3
           order by a.created_at`,
            [source.organizationId, source.id, source.assigneeId],
          );
          const outbox = await client.query(
            `select payload from outbox_events where organization_id = $1 and event_name = $2
             and payload->>'recipientId' = $3 and status = 'sent'`,
            [source.organizationId, REQUEST, source.assigneeId],
          );
          const inboxItems = await client.query(
            `select id from inbox_notifications where organization_id = $1 and source_event_id = $2
             and recipient_id = $3`,
            [source.organizationId, source.id, source.assigneeId],
          );
          const emailCandidates = await client.query(
            `select id from activity_email_candidates where organization_id = $1 and source_event_id = $2
             and recipient_id = $3`,
            [source.organizationId, source.id, source.assigneeId],
          );
          return {
            inbox: attemptRow.array().parse(inbox.rows),
            activity: attemptRow.array().parse(activity.rows),
            published: z
              .object({ payload: notificationDeliveryAuthorizationRequestedV1Schema })
              .array()
              .parse(outbox.rows),
            inboxCount: inboxItems.rows.length,
            emailCandidateCount: emailCandidates.rows.length,
          };
        }),
    );
  }

  /** Reads a response from the isolated Mailpit only. */
  async function mailpit(path: string): Promise<unknown> {
    const response = await fetch(`${mailpitUrl}${path}`, { signal: AbortSignal.timeout(3_000) });
    if (!response.ok)
      throw new Error(`Mailpit declined the fixture operation (${String(response.status)}).`);
    return response.json() as Promise<unknown>;
  }

  /** Returns the Message-ID backed by the durably completed email occurrence for this fact. */
  async function completedMessageId(source: TaskAssignedV1): Promise<string> {
    const system = app().get(SystemTransactionRunner);
    return vi.waitFor(async () => {
      const result = await system.run(({ client }) =>
        client.query(
          `select o.id, o.state from activity_email_occurrences o join activity_email_candidates c
           on c.occurrence_id = o.id and c.recipient_id = o.recipient_id
         where c.organization_id = $1 and c.source_event_id = $2 and c.recipient_id = $3`,
          [source.organizationId, source.id, source.assigneeId],
        ),
      );
      const rows = z
        .object({ id: z.uuid(), state: z.literal('completed') })
        .array()
        .parse(result.rows);
      const [row] = rows;
      expect(rows).toHaveLength(1);
      if (row === undefined) throw new Error('Missing completed activity occurrence.');
      return `activity-${row.id}@example.test`;
    }, WAIT);
  }

  it('authorizes the Inbox and email separately and sends one redacted activity notice across replay', async () => {
    const source = assignment();
    const recipient = 'activity-enabled@example.test';
    knownRecipients.set(source.assigneeId, recipient);
    await setPreferences(source, true);
    publish(ASSIGNED, source);

    const pending = await vi.waitFor(async () => {
      const result = await attempts(source);
      expect(result.inbox).toHaveLength(1);
      expect(result.activity).toHaveLength(1);
      expect(result.published).toHaveLength(2);
      return result;
    }, WAIT);
    const inbox = pending.inbox[0];
    const activity = pending.activity[0];
    if (inbox === undefined || activity === undefined)
      throw new Error('Missing authorization attempt.');
    expect(inbox.id).not.toBe(activity.id);
    expect(pending.published.map(({ payload }) => payload.authorizationRequestId).sort()).toEqual(
      [inbox.id, activity.id].sort(),
    );
    expect(JSON.stringify(pending.published)).not.toContain(PRIVATE_TASK_NAME);
    expect(JSON.stringify(pending.published)).not.toContain(recipient);

    const inboxDecision = permit(source, inbox);
    publish(DECISION, inboxDecision);
    await vi.waitFor(async () => {
      const result = await attempts(source);
      expect(result.inbox[0]?.outcome).toBe('permitted');
      expect(result.activity[0]?.outcome).toBe('pending');
      expect(result.inboxCount).toBe(0);
    }, WAIT);
    expect(mailList.parse(await mailpit('/api/v1/messages')).messages).toEqual([]);

    const activityDecision = permit(source, activity);
    publish(DECISION, activityDecision);
    const summary = await vi.waitFor(async () => {
      const items = mailList.parse(await mailpit('/api/v1/messages')).messages;
      expect(items).toHaveLength(1);
      return items[0];
    }, WAIT);
    if (summary === undefined) throw new Error('Mailpit did not receive the activity notice.');
    const email = mailDetail.parse(await mailpit(`/api/v1/message/${summary.ID}`));
    expect(email.Subject).toBe('Your Cadenway activity');
    expect(email.To).toEqual([{ Address: recipient }]);
    expect(email.Text).toContain('1 new activity');
    expect(email.Text).toContain(`${WEB_APP}/account/notifications`);
    expect(email.HTML).toContain(`${WEB_APP}/account/notifications`);
    const headers = await mailpit(`/api/v1/message/${summary.ID}/headers`);
    expect(headers).not.toHaveProperty('List-Unsubscribe-Post');
    const content = email.Subject + email.Text + email.HTML;
    for (const value of [PRIVATE_TASK_NAME, source.key, source.listId, source.spaceId]) {
      expect(content).not.toContain(value);
    }

    expect(summary.MessageID).toBe(await completedMessageId(source));

    publish(ASSIGNED, source);
    publish(DECISION, inboxDecision);
    publish(DECISION, activityDecision);
    await waitUntilHandled('inbox-task-assigned');
    await waitUntilHandled('inbox-task-delivery-authorized');
    await waitUntilHandled('activity-task-delivery-authorized');
    const replayed = await attempts(source);
    expect(replayed).toMatchObject({
      inbox: [{ id: inbox.id, outcome: 'permitted' }],
      activity: [{ id: activity.id, outcome: 'permitted' }],
      inboxCount: 0,
    });
    expect(replayed.published.map(({ payload }) => payload.authorizationRequestId).sort()).toEqual(
      [inbox.id, activity.id].sort(),
    );
    expect(mailList.parse(await mailpit('/api/v1/messages')).messages).toEqual([summary]);
    expect(identityReads.filter((id) => id === source.assigneeId).length).toBeGreaterThanOrEqual(2);
    expect(logs.join('\n')).not.toContain(recipient);
    expect(logs.join('\n')).not.toContain(PRIVATE_TASK_NAME);
  }, 100_000);

  it('delivers to Inbox while email is off and mails only a new fact after reactivation, in French for a French account', async () => {
    const source = assignment();
    knownRecipients.set(source.assigneeId, 'inbox-only@example.test');
    recipientLanguages.set(source.assigneeId, 'fr-FR');
    const prior = mailList.parse(await mailpit('/api/v1/messages')).messages;
    await setPreferences(source, false);
    publish(ASSIGNED, source);
    const pending = await vi.waitFor(async () => {
      const result = await attempts(source);
      expect(result.inbox).toHaveLength(1);
      expect(result.published).toHaveLength(1);
      return result.inbox[0];
    }, WAIT);
    if (pending === undefined) throw new Error('Missing Inbox authorization attempt.');
    publish(DECISION, permit(source, pending));

    const system = app().get(SystemTransactionRunner);
    await vi.waitFor(async () => {
      expect(await attempts(source)).toMatchObject({
        inboxCount: 1,
        activity: [],
        emailCandidateCount: 0,
      });
    }, WAIT);
    await waitUntilHandled('inbox-task-assigned');
    await vi.waitFor(async () => {
      const handoff = await system.run(({ client }) =>
        client.query(
          'select event_id from processed_events where consumer = $1 and event_id = $2',
          ['notification-service__activity-email-source', source.id],
        ),
      );
      expect(handoff.rows).toEqual([{ event_id: source.id }]);
    }, WAIT);
    const plan = await system.run(({ client }) =>
      client.query(
        `select state from pgboss.job where name = $1 and data -> 'payload' ->> 'userId' = $2`,
        [PLAN_ACTIVITY_EMAIL_QUEUE, source.assigneeId],
      ),
    );
    expect(plan.rows).toEqual([]);
    expect(identityReads).not.toContain(source.assigneeId);
    expect((await attempts(source)).published).toHaveLength(1);
    expect(mailList.parse(await mailpit('/api/v1/messages')).messages).toEqual(prior);

    await setPreferences(source, true);
    const newSource = assignment(source.assigneeId, source.organizationId, 'CAD-483');
    publish(ASSIGNED, newSource);
    const next = await vi.waitFor(async () => {
      const result = await attempts(newSource);
      expect(result.inbox).toHaveLength(1);
      expect(result.activity).toHaveLength(1);
      expect(result.published).toHaveLength(3);
      return result;
    }, WAIT);
    const [nextInbox] = next.inbox;
    const [nextActivity] = next.activity;
    if (nextInbox === undefined || nextActivity === undefined) {
      throw new Error('Missing authorization after reactivating email.');
    }
    publish(DECISION, permit(newSource, nextInbox));
    publish(DECISION, permit(newSource, nextActivity));
    const messageId = await completedMessageId(newSource);
    const messages = mailList.parse(await mailpit('/api/v1/messages')).messages;
    expect(messages).toHaveLength(prior.length + 1);
    expect(messages.map((message) => message.MessageID)).toContain(messageId);
    const french = messages.find((message) => message.MessageID === messageId);
    if (french === undefined)
      throw new Error('Mailpit did not receive the French activity notice.');
    const frenchEmail = mailDetail.parse(await mailpit(`/api/v1/message/${french.ID}`));
    expect(frenchEmail.Subject).toBe('Votre activité Cadenway');
    expect(frenchEmail.Text).toContain('1 nouvelle activité');
    expect(await attempts(source)).toMatchObject({
      inboxCount: 1,
      activity: [],
      emailCandidateCount: 0,
    });
  }, 100_000);

  it('locks overlapping intake audiences in UUID order and reads a concurrent first update', async () => {
    const low = '019a7002-3c4d-7e5f-8a6b-7c8d9e0f1a26';
    const high = '019a7002-3c4d-7e5f-8a6b-7c8d9e0f1a27';
    const system = app().get(SystemTransactionRunner);
    const tenant = app().get(TenantTransactionRunner);
    const stage = app().get(StageActivityEmail);
    const update = app().get(UpdateNotificationPreferences);
    const dialect = new PgDialect();
    let notifyWriterReady: () => void = () => undefined;
    let releaseWriter: () => void = () => undefined;
    const writerReady = new Promise<void>((resolve) => {
      notifyWriterReady = resolve;
    });
    const writerMayCommit = new Promise<void>((resolve) => {
      releaseWriter = resolve;
    });
    const writer = system.run(
      async ({ client }) => {
        await client.query("select set_config('application_name', 'digest-batch-writer', true)");
        await update.execute({ userId: high, patch: { digest: 'never' } });
        notifyWriterReady();
        await writerMayCommit;
      },
      { isolationLevel: 'read committed' },
    );

    function startIntake(name: string, recipientIds: readonly string[]) {
      const fact = assignment(low);
      return runWithOrganizationContext(
        {
          organizationId: fact.organizationId,
          actor: { type: 'user', id: fact.assigneeId },
          role: 'owner',
          scopes: [],
        },
        () =>
          tenant.run(async ({ client, db }) => {
            await client.query("select set_config('application_name', $1, true)", [name]);
            const execute = vi.spyOn(db, 'execute');
            try {
              const inserted = await stage.execute({
                source: {
                  organizationId: fact.organizationId,
                  sourceEventId: fact.id,
                  actorUserId: null,
                  taskKey: fact.key,
                  commentId: null,
                  status: null,
                },
                audiences: [{ kind: 'assignment', recipientIds }],
              });
              const locks = execute.mock.calls.filter(([query]) => {
                const sql =
                  typeof query === 'string' ? query : dialect.sqlToQuery(query.getSQL()).sql;
                return (
                  sql.includes('pg_advisory_xact_lock') && sql.includes('notification_preferences:')
                );
              }).length;
              const currentScope = await client.query(
                "select nullif(current_setting('app.notification_recipient_id', true), '') as recipient",
              );
              return { inserted, locks, scope: currentScope.rows[0] };
            } finally {
              execute.mockRestore();
            }
          }),
      );
    }

    async function expectBlockedBy(waiter: string, holder: string): Promise<void> {
      await vi.waitFor(
        async () => {
          const result = await system.run(({ client }) =>
            client.query(
              `select exists (
               select 1 from pg_stat_activity waiter
               join pg_stat_activity blocker on blocker.pid = any(pg_blocking_pids(waiter.pid))
               where waiter.application_name = $1 and blocker.application_name = $2
             ) as blocked`,
              [waiter, holder],
            ),
          );
          expect(result.rows).toEqual([{ blocked: true }]);
        },
        { timeout: 3_000, interval: 40 },
      );
    }

    const intakes: ReturnType<typeof startIntake>[] = [];
    try {
      await Promise.race([writerReady, writer]);
      const first = startIntake('digest-batch-first', [high, low]);
      intakes.push(first);
      void first.catch(() => undefined);
      await expectBlockedBy('digest-batch-first', 'digest-batch-writer');
      const second = startIntake('digest-batch-second', [low, high]);
      intakes.push(second);
      void second.catch(() => undefined);
      await expectBlockedBy('digest-batch-second', 'digest-batch-first');
      releaseWriter();
      await writer;
      await expect(Promise.all(intakes)).resolves.toEqual(
        Array.from({ length: 2 }, () => ({ inserted: 1, locks: 1, scope: { recipient: null } })),
      );
      const saved = await system.run(({ client }) =>
        client.query(
          'select user_id, digest from notification_preferences where user_id in ($1, $2)',
          [low, high],
        ),
      );
      expect(saved.rows).toEqual([{ user_id: high, digest: 'never' }]);
    } finally {
      releaseWriter();
      await Promise.allSettled([writer, ...intakes]);
    }
  });

  it('reserves one weekly slot and persists a single deferred continuation for overflow', async () => {
    const source = assignment();
    knownRecipients.set(source.assigneeId, 'weekly@example.test');
    await setPreferences(source, true, 'weekly');
    const system = app().get(SystemTransactionRunner);
    await system.run(async ({ client }) => {
      await client.query(
        `insert into activity_email_candidates (organization_id, source_event_id, recipient_id, kind, task_key)
         select $1, gen_random_uuid(), $2, 'assignment', $3 from generate_series(1, 101)`,
        [source.organizationId, source.assigneeId, source.key],
      );
    });
    const plan = app().get(PlanActivityEmail);
    const notBeforeMs = Date.now() + 8 * 86_400_000;
    const input = { userId: source.assigneeId, notBeforeMs };
    const passes = await Promise.all([plan.execute(input), plan.execute(input)]);
    expect(passes.sort()).toEqual([0, 1]);

    const state = () =>
      system.run(async ({ client }) => {
        const slots = await client.query(
          `select occurrence.due_at, count(candidate.id)::int as assigned
             from activity_email_occurrences occurrence
             join activity_email_candidates candidate on candidate.occurrence_id = occurrence.id
            where occurrence.recipient_id = $1
            group by occurrence.id order by occurrence.due_at`,
          [source.assigneeId],
        );
        const jobs = await client.query(
          `select name, start_after from pgboss.job
            where data -> 'payload' ->> 'userId' = $1 order by start_after`,
          [source.assigneeId],
        );
        return {
          slots: z.object({ due_at: z.date(), assigned: z.number() }).array().parse(slots.rows),
          jobs: z.object({ name: z.string(), start_after: z.date() }).array().parse(jobs.rows),
        };
      });

    const first = await state();
    expect(first.slots).toHaveLength(1);
    const [slot] = first.slots;
    if (slot === undefined) throw new Error('Missing first weekly digest slot.');
    expect(slot.assigned).toBe(100);
    const cutoff = slot.due_at.getTime() + 1;
    expect(first.jobs).toEqual([
      { name: SEND_ACTIVITY_EMAIL_QUEUE, start_after: slot.due_at },
      { name: PLAN_ACTIVITY_EMAIL_QUEUE, start_after: new Date(cutoff) },
    ]);

    await expect(plan.execute({ ...input, notBeforeMs: cutoff })).resolves.toBe(1);
    const next = await state();
    expect(next.slots.map(({ assigned }) => assigned)).toEqual([100, 1]);
    expect(next.jobs.map(({ name }) => name)).toEqual([
      SEND_ACTIVITY_EMAIL_QUEUE,
      PLAN_ACTIVITY_EMAIL_QUEUE,
      SEND_ACTIVITY_EMAIL_QUEUE,
    ]);
  });

  it('delivers one quota email through Mailpit and one neutral Inbox receipt across channel preferences and replay', async () => {
    const organizationId = randomUUID();
    const emailOnly = randomUUID();
    const inboxOnly = randomUUID();
    const revoked = randomUUID();
    const recipient = 'current-quota-owner@example.test';
    const removedRecipient = 'removed-quota-owner@example.test';
    const current = new Set([emailOnly, inboxOnly]);
    quotaRecipients = { organizationId, emailOnly, inboxOnly, revoked, current };
    knownRecipients.set(emailOnly, recipient);
    knownRecipients.set(revoked, removedRecipient);
    for (const [id, email] of [
      [emailOnly, true],
      [inboxOnly, false],
    ] as const) {
      const token = await gatewaySigner.sign('notification-service', {
        actor: { type: 'user', id },
        organizationId: null,
      });
      const response = await request(app().getHttpServer())
        .patch('/internal/v1/me/notification-preferences')
        .set('Authorization', `Bearer ${token}`)
        .send({ channels: { billing: { email, inApp: !email } } });
      expect(response.status).toBe(200);
    }
    const threshold = quotaThresholdReachedV1Schema.parse({
      id: randomUUID(),
      occurredAt: new Date().toISOString(),
      organizationId,
      actor: { type: 'system', id: 'billing-service' },
      version: 1,
      metric: 'seats',
      thresholdPercent: 80,
      used: 4,
      limit: 5,
    });

    publish(QUOTA_THRESHOLD_REACHED_V1, threshold);
    publish(QUOTA_THRESHOLD_REACHED_V1, threshold);
    await waitUntilHandled('notify-quota-threshold');
    const system = app().get(SystemTransactionRunner);
    await vi.waitFor(async () => {
      const result = await system.run(({ client }) =>
        client.query(
          `select state from pgboss.job
           where name = $1 and (
             data -> 'payload' -> 'alert' ->> 'eventId' = $2 or
             data -> 'payload' ->> 'sourceEventId' = $2
           )`,
          [QUOTA_ALERT_QUEUE, threshold.id],
        ),
      );
      expect(result.rows).toEqual(Array.from({ length: 8 }, () => ({ state: 'completed' })));
    }, WAIT);
    // The payloads keep the shape of the releases before v2, whose worker reads them after a rollback.
    const firstPage = await system.run(({ client }) =>
      client.query(
        `select data -> 'payload' as payload from pgboss.job
         where name = $1 and data -> 'payload' ->> 'kind' = 'page'
           and data -> 'payload' -> 'cursor' = 'null'::jsonb
           and data -> 'payload' -> 'alert' ->> 'eventId' = $2`,
        [QUOTA_ALERT_QUEUE, threshold.id],
      ),
    );
    expect(firstPage.rows).toEqual([
      {
        payload: {
          kind: 'page',
          alert: {
            eventId: threshold.id,
            metric: 'seats',
            thresholdPercent: 80,
            used: 4,
            limit: 5,
          },
          cursor: null,
        },
      },
    ]);
    expect(quotaPages).toEqual([undefined, 'fixture-next-page']);
    expect(quotaLookups.toSorted()).toEqual(
      [emailOnly, emailOnly, inboxOnly, revoked, revoked].sort(),
    );
    expect(identityReads).not.toContain(inboxOnly);

    // A distinct job for the same source is equivalent to an Inbox retry after commit.
    const replay = await runWithOrganizationContext(
      { organizationId, actor: { type: 'system', id: null }, role: null, scopes: [] },
      () =>
        app()
          .get(TenantTransactionRunner)
          .run((scope) =>
            app().get(JobsService).enqueue(scope, QUOTA_ALERT_QUEUE, {
              kind: 'in-app',
              userId: inboxOnly,
              sourceEventId: threshold.id,
            }),
          ),
    );
    await vi.waitFor(async () => {
      const jobs = await system.run(({ client }) =>
        client.query('select state from pgboss.job where name = $1 and id = $2', [
          QUOTA_ALERT_QUEUE,
          replay.jobId,
        ]),
      );
      expect(jobs.rows).toEqual([{ state: 'completed' }]);
    }, WAIT);
    expect(quotaLookups.filter((id) => id === inboxOnly)).toHaveLength(2);
    await vi.waitFor(async () => {
      const effects = await system.run(async ({ client }) => {
        const stored = await client.query(
          `select id, recipient_id, kind, actor_user_id, subject_kind, subject_value, comment_id, status
           from inbox_notifications where organization_id = $1 and source_event_id = $2`,
          [organizationId, threshold.id],
        );
        const facts = await client.query(
          `select payload from outbox_events where organization_id = $1 and event_name = $2 and status = 'sent'`,
          [organizationId, NOTIFICATION_CREATED_V1],
        );
        return { stored: stored.rows, facts: facts.rows };
      });
      const receipts = z.object({ id: z.uuid() }).array().parse(effects.stored);
      const [receipt] = receipts;
      expect(effects.stored).toEqual([
        {
          id: receipt?.id,
          recipient_id: inboxOnly,
          kind: 'billing',
          actor_user_id: null,
          subject_kind: null,
          subject_value: null,
          comment_id: null,
          status: null,
        },
      ]);
      const facts = z.object({ payload: notificationCreatedV1Schema }).array().parse(effects.facts);
      expect(facts).toHaveLength(1);
      expect(facts[0]?.payload).toMatchObject({
        notificationId: receipt?.id,
        recipientId: inboxOnly,
        subject: null,
      });
    }, WAIT);

    current.delete(inboxOnly);
    const memberToken = await gatewaySigner.sign('notification-service', {
      actor: { type: 'user', id: inboxOnly },
      organizationId,
      role: 'member',
    });
    const retainedReceipt = await request(app().getHttpServer())
      .get('/internal/v1/inbox/notifications')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(retainedReceipt.status).toBe(200);
    const page = ListInboxNotificationsInternalResponse.parse(retainedReceipt.body);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.record).toMatchObject({
      kind: 'billing',
      actorUserId: null,
      subject: null,
    });

    const messages = mailList.parse(await mailpit('/api/v1/messages')).messages;
    const quota = messages.filter(({ MessageID }) => MessageID.startsWith('quota-'));
    expect(quota).toHaveLength(1);
    const [summary] = quota;
    if (summary === undefined) throw new Error('Mailpit did not receive the quota email.');
    const message = mailDetail.parse(await mailpit(`/api/v1/message/${summary.ID}`));
    expect(message.Subject).toBe('Seat limit almost reached');
    expect(message.Text).toContain('(4 of 5 seats)');
    expect(message.HTML).toContain(`${WEB_APP}/org/quotas`);
    expect(message.To).toEqual([{ Address: recipient }]);
    expect(logs.join('\n')).not.toContain(recipient);
    expect(logs.join('\n')).not.toContain(removedRecipient);
  }, 100_000);

  /**
   * Sets up a fresh organization whose current administrators are one email-only account, one
   * Inbox-only account and an account revoked before delivery, as the Organization fixture pages them.
   */
  async function quotaOrganization(
    address: string,
    language = 'en-GB',
  ): Promise<{
    readonly organizationId: string;
    readonly emailOnly: string;
    readonly inboxOnly: string;
  }> {
    const organizationId = randomUUID();
    const emailOnly = randomUUID();
    const inboxOnly = randomUUID();
    const revoked = randomUUID();
    quotaRecipients = {
      organizationId,
      emailOnly,
      inboxOnly,
      revoked,
      current: new Set([emailOnly, inboxOnly]),
    };
    knownRecipients.set(emailOnly, address);
    recipientLanguages.set(emailOnly, language);
    for (const [id, email] of [
      [emailOnly, true],
      [inboxOnly, false],
    ] as const) {
      const token = await gatewaySigner.sign('notification-service', {
        actor: { type: 'user', id },
        organizationId: null,
      });
      const response = await request(app().getHttpServer())
        .patch('/internal/v1/me/notification-preferences')
        .set('Authorization', `Bearer ${token}`)
        .send({ channels: { billing: { email, inApp: !email } } });
      expect(response.status).toBe(200);
    }
    return { organizationId, emailOnly, inboxOnly };
  }

  /** A v2 crossing of Atelier Nord's allowance shape for a fixture organization. */
  function thresholdV2(
    organizationId: string,
    overrides: Partial<QuotaThresholdReachedV2> = {},
  ): QuotaThresholdReachedV2 {
    return quotaThresholdReachedV2Schema.parse({
      id: randomUUID(),
      occurredAt: new Date().toISOString(),
      organizationId,
      actor: { type: 'system', id: 'billing-service' },
      version: 1,
      metric: 'api-calls',
      thresholdPercent: 80,
      used: 400_120,
      limit: 500_000,
      periodStart: '2026-12-01T00:00:00Z',
      ...overrides,
    });
  }

  /** Reads the quota emails Mailpit received for an address. */
  async function quotaEmailsTo(address: string): Promise<z.output<typeof mailDetail>[]> {
    const messages = mailList
      .parse(await mailpit('/api/v1/messages'))
      .messages.filter(({ MessageID }) => MessageID.startsWith('quota-'));
    const details = await Promise.all(
      messages.map(async ({ ID }) => mailDetail.parse(await mailpit(`/api/v1/message/${ID}`))),
    );
    return details.filter(({ To }) => To.some(({ Address }) => Address === address));
  }

  /** Reads the queue and state of the quota jobs of an organization, on both quota queues. */
  async function quotaJobs(
    organizationId: string,
  ): Promise<readonly { readonly name: string; readonly state: string }[]> {
    const result = await app()
      .get(SystemTransactionRunner)
      .run(({ client }) =>
        client.query(
          `select name, state from pgboss.job
            where name in ($1, $2) and data ->> 'organizationId' = $3
            order by name`,
          [QUOTA_ALERT_QUEUE, QUOTA_ALERT_V2_QUEUE, organizationId],
        ),
      );
    return z.object({ name: z.string(), state: z.string() }).array().parse(result.rows);
  }

  /** Waits until the given number of quota jobs of an organization completed on one queue. */
  async function settledQuotaJobs(
    organizationId: string,
    queue: string,
    expected: number,
  ): Promise<void> {
    await vi.waitFor(async () => {
      expect(await quotaJobs(organizationId)).toEqual(
        Array.from({ length: expected }, () => ({ name: queue, state: 'completed' })),
      );
    }, WAIT);
  }

  /** Reads the crossing receipts of an organization. */
  async function crossingReceipts(organizationId: string): Promise<readonly unknown[]> {
    return app()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        const result = await client.query(
          `select metric, quota_version::int as version, source_event_id
             from quota_alert_crossings where organization_id = $1`,
          [organizationId],
        );
        return result.rows;
      });
  }

  /** Reads the Inbox receipts of an organization. */
  async function quotaReceipts(organizationId: string): Promise<readonly unknown[]> {
    return app()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        const result = await client.query(
          'select recipient_id from inbox_notifications where organization_id = $1',
          [organizationId],
        );
        return result.rows;
      });
  }

  const QUOTA_V2_CONSUMER = 'notification-service__notify-quota-threshold-v2';

  it('leaves v2 crossings unread and keeps v1 alerts while the v2 alerts are off', async () => {
    const { organizationId } = await quotaOrganization('quota-v2-off@example.test');
    const monthly = thresholdV2(organizationId);

    publish(QUOTA_THRESHOLD_REACHED_V2, monthly);
    await new Promise((resolve) => setTimeout(resolve, 2_000));

    expect(() => nats('consumer', 'info', 'EVENTS', QUOTA_V2_CONSUMER, '--json')).toThrow();
    expect(await quotaJobs(organizationId)).toEqual([]);
    expect(await crossingReceipts(organizationId)).toEqual([]);
    expect(await quotaEmailsTo('quota-v2-off@example.test')).toEqual([]);
  }, 100_000);

  it('mails the monthly API call alert once to current administrators when v2 is on', async () => {
    await app().close();
    notification = undefined;
    notification = await startNotification({ QUOTA_ALERTS_V2_ENABLED: 'true' });
    const address = 'quota-api-calls@example.test';
    const { organizationId, inboxOnly } = await quotaOrganization(address);
    const monthly = thresholdV2(organizationId);

    publish(QUOTA_THRESHOLD_REACHED_V2, monthly);
    publish(QUOTA_THRESHOLD_REACHED_V2, monthly);
    await waitUntilHandled('notify-quota-threshold-v2');
    await settledQuotaJobs(organizationId, QUOTA_ALERT_V2_QUEUE, 8);

    const emails = await quotaEmailsTo(address);
    expect(emails).toHaveLength(1);
    const [email] = emails;
    expect(email?.Subject).toBe('Monthly API calls almost used up');
    expect(email?.Text).toContain(
      'Your organization has passed 80% of its API calls for December 2026: 400,120 of 500,000 used. The allowance resets on January 1, 2027.',
    );
    expect(email?.HTML).toContain('API calls: 400,120 of 500,000 used in December 2026.');
    expect(email?.HTML).toContain(`${WEB_APP}/org/quotas`);
    expect(await crossingReceipts(organizationId)).toEqual([
      { metric: 'api-calls', version: 1, source_event_id: monthly.id },
    ]);
    expect(await quotaReceipts(organizationId)).toEqual([{ recipient_id: inboxOnly }]);
    expect(logs.join('\n')).not.toContain(address);
  }, 100_000);

  it('alerts once, in French for a French account, for the v1 and v2 events of one seat crossing', async () => {
    const address = 'quota-seat-twins@example.test';
    const { organizationId, inboxOnly } = await quotaOrganization(address, 'fr');
    const v1 = quotaThresholdReachedV1Schema.parse({
      id: randomUUID(),
      occurredAt: new Date().toISOString(),
      organizationId,
      actor: { type: 'system', id: 'billing-service' },
      version: 4,
      metric: 'seats',
      thresholdPercent: 80,
      used: 8,
      limit: 10,
    });
    const v2 = thresholdV2(organizationId, {
      occurredAt: v1.occurredAt,
      version: 4,
      metric: 'seats',
      used: 8,
      limit: 10,
      periodStart: null,
    });

    publish(QUOTA_THRESHOLD_REACHED_V1, v1);
    await waitUntilHandled('notify-quota-threshold');
    await settledQuotaJobs(organizationId, QUOTA_ALERT_QUEUE, 8);
    // The queue's retention deletes the jobs well before the receipt: the twin still finds it.
    await app()
      .get(SystemTransactionRunner)
      .run(({ client }) =>
        client.query(
          `delete from pgboss.job where name in ($1, $2) and data ->> 'organizationId' = $3`,
          [QUOTA_ALERT_QUEUE, QUOTA_ALERT_V2_QUEUE, organizationId],
        ),
      );
    publish(QUOTA_THRESHOLD_REACHED_V2, v2);
    await waitUntilHandled('notify-quota-threshold-v2');

    expect(await quotaJobs(organizationId)).toEqual([]);
    expect(await crossingReceipts(organizationId)).toEqual([
      { metric: 'seats', version: 4, source_event_id: v1.id },
    ]);
    const emails = await quotaEmailsTo(address);
    expect(emails).toHaveLength(1);
    expect(emails[0]?.Subject).toBe('Limite de sièges proche');
    expect(emails[0]?.Text).toContain('8 sur 10 sièges');
    expect(await quotaReceipts(organizationId)).toEqual([{ recipient_id: inboxOnly }]);
  }, 100_000);

  it('alerts once when the v1 and v2 events of one storage crossing arrive together', async () => {
    const address = 'quota-storage-twins@example.test';
    const { organizationId, inboxOnly } = await quotaOrganization(address);
    const v1 = quotaThresholdReachedV1Schema.parse({
      id: randomUUID(),
      occurredAt: new Date().toISOString(),
      organizationId,
      actor: { type: 'system', id: 'billing-service' },
      version: 2,
      metric: 'storage',
      thresholdPercent: 80,
      used: 4_000_000_000,
      limit: 5_000_000_000,
    });
    const v2 = thresholdV2(organizationId, {
      occurredAt: v1.occurredAt,
      version: 2,
      metric: 'storage',
      used: 4_000_000_000,
      limit: 5_000_000_000,
      periodStart: null,
    });

    publish(QUOTA_THRESHOLD_REACHED_V1, v1);
    publish(QUOTA_THRESHOLD_REACHED_V2, v2);
    await waitUntilHandled('notify-quota-threshold');
    await waitUntilHandled('notify-quota-threshold-v2');

    const [receipt] = z
      .object({ metric: z.literal('storage'), version: z.literal(2), source_event_id: z.uuid() })
      .array()
      .length(1)
      .parse(await crossingReceipts(organizationId));
    expect([v1.id, v2.id]).toContain(receipt?.source_event_id);
    // Whichever version claimed it, a storage crossing is delivered through quota.alert.
    await settledQuotaJobs(organizationId, QUOTA_ALERT_QUEUE, 8);
    const emails = await quotaEmailsTo(address);
    expect(emails).toHaveLength(1);
    expect(emails[0]?.Subject).toBe('Storage almost full');
    expect(await quotaReceipts(organizationId)).toEqual([{ recipient_id: inboxOnly }]);
  }, 100_000);

  it('acknowledges a v2 metric it cannot describe without an alert', async () => {
    const address = 'quota-unknown-metric@example.test';
    const { organizationId } = await quotaOrganization(address);
    const unknown = thresholdV2(organizationId, { metric: 'ai-credits', periodStart: null });

    publish(QUOTA_THRESHOLD_REACHED_V2, unknown);
    await waitUntilHandled('notify-quota-threshold-v2');

    const system = app().get(SystemTransactionRunner);
    await vi.waitFor(async () => {
      const receipt = await system.run(({ client }) =>
        client.query(
          'select event_id from processed_events where consumer = $1 and event_id = $2',
          [QUOTA_V2_CONSUMER, unknown.id],
        ),
      );
      expect(receipt.rows).toEqual([{ event_id: unknown.id }]);
    }, WAIT);
    expect(await quotaJobs(organizationId)).toEqual([]);
    expect(await crossingReceipts(organizationId)).toEqual([]);
    expect(await quotaEmailsTo(address)).toEqual([]);
  }, 100_000);

  it('erases crossing receipts 45 days after they were recorded and keeps the others', async () => {
    const system = app().get(SystemTransactionRunner);
    const organizationId = randomUUID();
    await system.run(({ client }) =>
      client.query(
        `insert into quota_alert_crossings
           (organization_id, metric, quota_version, source_event_id, created_at)
         values ($1, 'seats', 1, gen_random_uuid(), now() - interval '46 days'),
                ($1, 'seats', 2, gen_random_uuid(), now() - interval '44 days')`,
        [organizationId],
      ),
    );

    await app().get(EraseQuotaCrossingsHandler).handle({
      id: randomUUID(),
      queue: 'quota.erase-crossings',
      payload: null,
      organizationId: null,
      attempt: 1,
      signal: new AbortController().signal,
    });

    expect(await crossingReceipts(organizationId)).toEqual([
      { metric: 'seats', version: 2, source_event_id: expect.any(String) as string },
    ]);
    const seenByAnotherOrganization = await runWithOrganizationContext(
      { organizationId: randomUUID(), actor: { type: 'system', id: null }, role: null, scopes: [] },
      () =>
        app()
          .get(TenantTransactionRunner)
          .run(async ({ client }) => {
            const result = await client.query(
              'select count(*)::int as total from quota_alert_crossings where organization_id = $1',
              [organizationId],
            );
            return (result.rows[0] as { readonly total: number }).total;
          }),
    );
    expect(seenByAnotherOrganization).toBe(0);
  }, 100_000);

  it('delivers through quota.alert a seat crossing claimed by v2, after the flag is turned off', async () => {
    const address = 'quota-v2-seats-rollback@example.test';
    const { organizationId, inboxOnly } = await quotaOrganization(address);
    const seats = thresholdV2(organizationId, {
      version: 7,
      metric: 'seats',
      used: 8,
      limit: 10,
      periodStart: null,
    });
    // The quota.alert payload as the worker of the releases before v2 reads it.
    const previousReleaseAlert = quotaThresholdReachedV1Schema
      .pick({ metric: true, thresholdPercent: true, used: true, limit: true })
      .extend({ eventId: z.uuid() });
    const previousReleasePage = z.strictObject({
      kind: z.literal('page'),
      alert: previousReleaseAlert,
      cursor: z.string().min(1).max(1_024).nullable(),
    });

    organizationUnavailable = true;
    try {
      publish(QUOTA_THRESHOLD_REACHED_V2, seats);
      await waitUntilHandled('notify-quota-threshold-v2');
      // Delivery pauses: Organization is unavailable, so the first page waits for its retry.
      await vi.waitFor(async () => {
        expect(await quotaJobs(organizationId)).toEqual([
          { name: QUOTA_ALERT_QUEUE, state: 'retry' },
        ]);
      }, WAIT);
      const staged = await app()
        .get(SystemTransactionRunner)
        .run(({ client }) =>
          client.query(
            `select data -> 'payload' as payload from pgboss.job
              where name = $1 and data ->> 'organizationId' = $2`,
            [QUOTA_ALERT_QUEUE, organizationId],
          ),
        );
      expect(staged.rows).toEqual([
        {
          payload: {
            kind: 'page',
            alert: { eventId: seats.id, metric: 'seats', thresholdPercent: 80, used: 8, limit: 10 },
            cursor: null,
          },
        },
      ]);
      expect(
        previousReleasePage.safeParse((staged.rows[0] as { readonly payload: unknown }).payload)
          .success,
      ).toBe(true);
    } finally {
      await app().close();
      notification = undefined;
      organizationUnavailable = false;
    }

    notification = await startNotification({ QUOTA_ALERTS_V2_ENABLED: 'false' });
    await vi.waitFor(
      async () => {
        expect(await quotaJobs(organizationId)).toEqual(
          Array.from({ length: 8 }, () => ({ name: QUOTA_ALERT_QUEUE, state: 'completed' })),
        );
      },
      { timeout: 90_000, interval: 500 },
    );
    const emails = await quotaEmailsTo(address);
    expect(emails).toHaveLength(1);
    expect(emails[0]?.Subject).toBe('Seat limit almost reached');
    expect(await quotaReceipts(organizationId)).toEqual([{ recipient_id: inboxOnly }]);
    expect(await crossingReceipts(organizationId)).toEqual([
      { metric: 'seats', version: 7, source_event_id: seats.id },
    ]);
  }, 150_000);
});
