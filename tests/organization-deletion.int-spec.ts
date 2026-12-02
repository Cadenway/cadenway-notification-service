import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

import {
  QUOTA_THRESHOLD_REACHED_V1,
  quotaThresholdReachedV1Schema,
} from '@cadenway/contracts/events/billing-service';
import {
  ORGANIZATION_DELETED_V1,
  ORGANIZATION_DELETION_CANCELLED_V1,
  ORGANIZATION_DELETION_SCHEDULED_V1,
  organizationDeletedV1Schema,
  organizationDeletionCancelledV1Schema,
  organizationDeletionScheduledV1Schema,
} from '@cadenway/contracts/events/organization-service';
import { GetNotificationRecipientInternalResponse } from '@cadenway/contracts/validators/internal/identity-service';
import {
  GetOrganizationDeletionStatesInternalBody,
  GetOrganizationDeletionStatesInternalResponse,
  ListDeletedOrganizationsInternalQueryParams,
  ListDeletedOrganizationsInternalResponse,
  ListPendingOrganizationDeletionsInternalQueryParams,
  ListPendingOrganizationDeletionsInternalResponse,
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
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AppModule } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import { RECOVER_DELETED_ORGANIZATIONS_QUEUE } from '../src/config/job-queues.js';
import { ApplyOrganizationDeletion } from '../src/modules/organization-lifecycle/public/deletion/apply-organization-deletion.js';
import { notificationIdentityTestKey } from './support/notification-identity-test-config.js';

// The deletion of an organization end to end, on the dependencies of compose.dev.yaml started as a
// throwaway Compose project on free ports: the three events published on EVENTS as
// organization-service does, the owner e-mails read back from a disposable Mailpit, the erasure
// read from PostgreSQL, and the tombstone export, the pending deletions and the lookup of the
// deletion states served by a synthetic organization-service.

const composeFile = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));
const project = `cadenway-notification-orgdel-test-${String(process.pid)}`;
const WEB_APP = 'https://app.example.test';
const DELETED_ORGANIZATIONS = '/internal/v1/deleted-organizations';
const PENDING_DELETIONS = '/internal/v1/pending-organization-deletions';
const DELETION_STATES = '/internal/v1/organization-deletion-states/lookup';
const WAIT = { timeout: 25_000, interval: 200 };

const mailList = z.object({
  messages: z
    .array(
      z.object({
        ID: z.string(),
        Subject: z.string(),
        To: z.array(z.object({ Address: z.string() })),
      }),
    )
    .nullable()
    .transform((messages) => messages ?? []),
});
const mailDetail = z.object({ Subject: z.string(), Text: z.string(), HTML: z.string() });

/** Uses ephemeral loopback ports and a separate project. */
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

/** Runs the NATS command line of the stream container, as `admin`. */
function nats(...args: readonly string[]): string {
  return compose('exec', '-T', 'nats-streams', 'nats', '--timeout', '2s', ...args);
}

/** Publishes an event on EVENTS with a fresh transport id, as its producer does. */
function publish(event: string, payload: unknown): void {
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

/** Waits for a handler to acknowledge every publication, replays included. */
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

/** An owner account: its id and its address, French or English. */
interface Owner {
  readonly id: string;
  readonly email: string;
  readonly language: string;
}

/** A new owner of a new organization, as Camille Martin owns Atelier Nord. */
function newOwner(language = 'fr'): Owner {
  const id = randomUUID();
  return { id, email: `camille.martin.${id.slice(0, 8)}@ateliernord.example`, language };
}

function scheduled(
  organizationId: string,
  owner: Owner,
  deletionSequence: number,
  deletionId: string = randomUUID(),
) {
  return organizationDeletionScheduledV1Schema.parse({
    id: randomUUID(),
    occurredAt: '2026-12-02T10:00:00Z',
    organizationId,
    actor: { type: 'user', id: owner.id },
    version: 5,
    deletionId,
    deletionSequence,
    deleteAt: '2027-01-01T10:00:00Z',
    organization: { name: 'Atelier Nord' },
  });
}

function cancelled(
  organizationId: string,
  owner: Owner,
  deletionSequence: number,
  deletionId: string,
) {
  return organizationDeletionCancelledV1Schema.parse({
    id: randomUUID(),
    occurredAt: '2026-12-05T08:30:00Z',
    organizationId,
    actor: { type: 'user', id: owner.id },
    version: 6,
    deletionId,
    deletionSequence,
  });
}

function deleted(organizationId: string, owner: Owner, deletionSequence: number) {
  return organizationDeletedV1Schema.parse({
    id: randomUUID(),
    occurredAt: '2027-01-01T10:00:05Z',
    organizationId,
    actor: { type: 'system', id: 'organization-service' },
    version: 6,
    deletionId: randomUUID(),
    deletionSequence,
    ownerUserId: owner.id,
    organization: { name: 'Atelier Nord' },
  });
}

describe('deletion of an organization', () => {
  const owners = new Map<string, Owner>();
  const tombstones: z.input<typeof ListDeletedOrganizationsInternalResponse>['items'][number][] =
    [];
  const exportCursors: (string | undefined)[] = [];
  const pendingDeletions: z.input<
    typeof ListPendingOrganizationDeletionsInternalResponse
  >['items'][number][] = [];
  const deletionStates = new Map<
    string,
    z.input<typeof GetOrganizationDeletionStatesInternalResponse>['items'][number]
  >();
  const lookups: string[][] = [];
  let lookupFailure: 404 | 503 | null = null;
  let tombstonesUnavailable = false;
  let pendingCursorRejections = 0;
  let beforeLookup: ((organizationIds: readonly string[]) => Promise<void>) | null = null;
  const pendingCursors: (string | undefined)[] = [];
  let endpoint: ReturnType<typeof createServer> | undefined;
  let notification: NestExpressApplication | undefined;
  let mailpitUrl = '';
  let composeStarted = false;
  let gatewaySigner: InternalTokenSigner | undefined;

  function app(): NestExpressApplication {
    if (notification === undefined) throw new Error('Notification did not start.');
    return notification;
  }

  /** Answers the recipient of a known owner, 404 otherwise. */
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
    if (account === undefined || authorization === undefined) {
      response.writeHead(403).end();
      return;
    }
    const principal = await verifier.verify(authorization);
    if (principal.issuer !== 'notification-service' || principal.organizationId !== null) {
      response.writeHead(403).end();
      return;
    }
    const owner = owners.get(account);
    if (owner === undefined) {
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
      email: owner.email,
      language: owner.language,
      timeZone: 'Europe/Paris',
      version: 1,
    });
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(profile));
  }

  /**
   * Serves the pending deletions two per page and the lookup of the deletion states, every known
   * id answered from `deletionStates`, the others as unknown; `lookupFailure` answers the lookup
   * as an unavailable service or a release that does not serve it yet.
   */
  async function reconciliationRequest(
    url: URL,
    incoming: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (url.pathname === PENDING_DELETIONS) {
      const { cursor } = ListPendingOrganizationDeletionsInternalQueryParams.parse(
        Object.fromEntries(url.searchParams),
      );
      pendingCursors.push(cursor);
      if (cursor !== undefined && pendingCursorRejections > 0) {
        pendingCursorRejections -= 1;
        response.writeHead(400, { 'Content-Type': 'application/problem+json' }).end(
          JSON.stringify({
            type: 'about:blank',
            title: 'Bad Request',
            status: 400,
            code: 'request.invalid',
          }),
        );
        return;
      }
      const start = cursor === undefined ? 0 : Number(cursor.slice('pending-'.length));
      const items = pendingDeletions.slice(start, start + 2);
      const next = start + items.length;
      const page = ListPendingOrganizationDeletionsInternalResponse.parse({
        items,
        nextCursor: next < pendingDeletions.length ? `pending-${String(next)}` : null,
      });
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(page));
      return;
    }
    if (lookupFailure !== null) {
      response.writeHead(lookupFailure, { 'Content-Type': 'application/problem+json' }).end(
        JSON.stringify({
          type: 'about:blank',
          title: 'Unavailable',
          status: lookupFailure,
          code: lookupFailure === 404 ? 'route.not-found' : 'service.unavailable',
        }),
      );
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk as Uint8Array));
    const { organizationIds } = GetOrganizationDeletionStatesInternalBody.parse(
      JSON.parse(Buffer.concat(chunks).toString('utf8')),
    );
    lookups.push(organizationIds);
    await beforeLookup?.(organizationIds);
    const answer = GetOrganizationDeletionStatesInternalResponse.parse({
      items: organizationIds.flatMap((id) => {
        const state = deletionStates.get(id);
        return state === undefined ? [] : [state];
      }),
      unknown: organizationIds.filter((id) => !deletionStates.has(id)),
    });
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
  }

  /** Serves the tombstones two per page to the system actor of notification-service only. */
  async function organizationRequest(
    verifier: InternalTokenVerifier,
    incoming: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    response.setHeader('Cache-Control', 'private, no-store');
    const authorization = /^Bearer (\S+)$/u.exec(incoming.headers.authorization ?? '')?.[1];
    if (authorization === undefined) {
      response.writeHead(401).end();
      return;
    }
    const principal = await verifier.verify(authorization);
    if (
      principal.issuer !== 'notification-service' ||
      principal.organizationId !== null ||
      principal.actor.type !== 'system' ||
      principal.actor.id !== 'notification-service'
    ) {
      response.writeHead(403).end();
      return;
    }
    const url = new URL(incoming.url ?? '/', 'http://organization.test');
    if (url.pathname !== DELETED_ORGANIZATIONS) {
      await reconciliationRequest(url, incoming, response);
      return;
    }
    const { cursor } = ListDeletedOrganizationsInternalQueryParams.parse(
      Object.fromEntries(url.searchParams),
    );
    exportCursors.push(cursor);
    if (tombstonesUnavailable) {
      response.writeHead(500).end();
      return;
    }
    if (cursor !== undefined && !/^after-\d+$/u.test(cursor)) {
      response.writeHead(400, { 'Content-Type': 'application/problem+json' }).end(
        JSON.stringify({
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          code: 'request.invalid',
        }),
      );
      return;
    }
    const start = cursor === undefined ? 0 : Number(cursor.slice('after-'.length));
    const items = tombstones.slice(start, start + 2);
    const next = start + items.length;
    const page = ListDeletedOrganizationsInternalResponse.parse({
      items,
      nextCursor: next < tombstones.length ? `after-${String(next)}` : null,
    });
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(page));
  }

  beforeAll(async () => {
    const notificationKey = notificationIdentityTestKey();
    const gatewayKey = notificationIdentityTestKey();
    gatewaySigner = await InternalTokenSigner.create({
      issuer: 'api-gateway',
      privateJwk: gatewayKey,
    });
    const identityVerifier = await InternalTokenVerifier.create({
      audience: 'identity-service',
      trustedIssuers: { 'notification-service': [publicKeyOf(notificationKey)] },
    });
    const organizationVerifier = await InternalTokenVerifier.create({
      audience: 'organization-service',
      trustedIssuers: { 'notification-service': [publicKeyOf(notificationKey)] },
    });
    const server = createServer((incoming, response) => {
      const result = [DELETED_ORGANIZATIONS, PENDING_DELETIONS, DELETION_STATES].some((route) =>
        incoming.url?.startsWith(route),
      )
        ? organizationRequest(organizationVerifier, incoming, response)
        : identityRequest(identityVerifier, incoming, response);
      void result.catch(() => {
        response.writeHead(403).end();
      });
    });
    endpoint = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('The synthetic endpoint has no TCP address.');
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

    const config = loadConfig(appConfigSchema, {
      NODE_ENV: 'test',
      PORT: '3016',
      LOG_LEVEL: 'warn',
      DATABASE_URL: `postgres://notification_app:notification_app@127.0.0.1:${postgresPort}/notification`,
      NATS_URL: `nats://127.0.0.1:${port('nats', '4222')}`,
      NATS_USER: 'notification',
      NATS_PASSWORD: 'notification',
      INTERNAL_TOKEN_AUDIENCE: 'notification-service',
      INTERNAL_TOKEN_TRUSTED_ISSUERS: JSON.stringify({
        'api-gateway': [publicKeyOf(gatewayKey)],
      }),
      INTERNAL_TOKEN_PRIVATE_JWK: JSON.stringify(notificationKey),
      IDENTITY_SERVICE_URL: `http://127.0.0.1:${String(address.port)}`,
      ORGANIZATION_SERVICE_URL: `http://127.0.0.1:${String(address.port)}`,
      NOTIFICATION_ORGANIZATION_DELETION_ENABLED: 'true',
      SMTP_HOST: '127.0.0.1',
      SMTP_ALLOW_INSECURE_LOCAL: 'true',
      SMTP_PORT: port('mailpit', '1025'),
      MAIL_FROM: 'notice@example.test',
      WEB_APP_URL: WEB_APP,
    });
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
    });
    await started.init();
    notification = started;
  });

  afterAll(async () => {
    try {
      await notification?.close();
    } finally {
      try {
        const server = endpoint;
        if (server?.listening === true) {
          await new Promise<void>((resolve) => {
            server.close(() => {
              resolve();
            });
          });
        }
      } finally {
        if (composeStarted) compose('down', '--volumes', '--remove-orphans');
      }
    }
  });

  /** The e-mails Mailpit received for an address, with their subject and text. */
  async function mailsTo(address: string): Promise<z.output<typeof mailDetail>[]> {
    const listed = mailList.parse(
      await (
        await fetch(`${mailpitUrl}/api/v1/messages?limit=200`, {
          signal: AbortSignal.timeout(3_000),
        })
      ).json(),
    );
    const details: z.output<typeof mailDetail>[] = [];
    for (const message of listed.messages) {
      if (!message.To.some(({ Address }) => Address === address)) continue;
      const response = await fetch(`${mailpitUrl}/api/v1/message/${message.ID}`, {
        signal: AbortSignal.timeout(3_000),
      });
      details.push(mailDetail.parse(await response.json()));
    }
    return details;
  }

  /** Runs SQL in the tenant transaction of an organization, as the application role. */
  function inTenant<T>(
    organizationId: string,
    work: (query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }>) => Promise<T>,
  ): Promise<T> {
    const tenant = app().get(TenantTransactionRunner);
    return runWithOrganizationContext(
      { organizationId, actor: { type: 'system', id: null }, role: null, scopes: [] },
      () => tenant.run(({ client }) => work((text, values) => client.query(text, values))),
    );
  }

  /** The deletion state of an organization. */
  function stateOf(organizationId: string) {
    return inTenant(organizationId, async (query) => {
      const { rows } = await query(
        `select status, applied_sequence, emailed_sequence, organization_name, delete_at, erased_at,
                terminal_fence, final_sequence
           from organization_deletion_states
          where organization_id = $1`,
        [organizationId],
      );
      return z
        .array(
          z.object({
            status: z.string(),
            applied_sequence: z.number(),
            emailed_sequence: z.number(),
            organization_name: z.string().nullable(),
            delete_at: z.date().nullable(),
            erased_at: z.date().nullable(),
            terminal_fence: z.boolean(),
            final_sequence: z.number().nullable(),
          }),
        )
        .parse(rows)[0];
    });
  }

  /** Rows the organization still has in the tenant tables of three modules. */
  function tenantRows(organizationId: string): Promise<number> {
    return inTenant(organizationId, async (query) => {
      const { rows } = await query(
        `select (select count(*) from quota_alert_crossings where organization_id = $1)
              + (select count(*) from inbox_generations where organization_id = $1)
              + (select count(*) from reminder_generations where organization_id = $1) as count`,
        [organizationId],
      );
      return z.object({ count: z.coerce.number() }).parse(rows[0]).count;
    });
  }

  /** Seeds rows of the organization in the tenant tables of three modules. */
  async function seedTenantRows(organizationId: string, count: number): Promise<void> {
    await inTenant(organizationId, async (query) => {
      for (let index = 0; index < count; index += 1) {
        await query(
          `insert into quota_alert_crossings (organization_id, metric, quota_version, source_event_id)
           values ($1, 'seats', $2, $3)`,
          [organizationId, index + 1, randomUUID()],
        );
        await query(
          'insert into inbox_generations (organization_id, recipient_id) values ($1, $2)',
          [organizationId, randomUUID()],
        );
        await query('insert into reminder_generations (organization_id, user_id) values ($1, $2)', [
          organizationId,
          randomUUID(),
        ]);
      }
    });
  }

  /** Runs the recovery job once, as its schedule would, and waits for it to finish. */
  async function runRecovery(): Promise<void> {
    const jobs = app().get(JobsService);
    const system = app().get(SystemTransactionRunner);
    const { jobId } = await system.run((scope) =>
      jobs.enqueue(scope, RECOVER_DELETED_ORGANIZATIONS_QUEUE, null),
    );
    await vi.waitFor(async () => {
      const { rows } = await system.run(({ client }) =>
        client.query('select state from pgboss.job where id = $1', [jobId]),
      );
      expect(z.array(z.object({ state: z.string() })).parse(rows)[0]?.state).toBe('completed');
    }, WAIT);
  }

  it('e-mails the owner once at the scheduling and at the cancellation, and pauses in between', async () => {
    const organizationId = randomUUID();
    const owner = newOwner('fr');
    owners.set(owner.id, owner);
    const deletionId = randomUUID();
    const scheduling = scheduled(organizationId, owner, 1, deletionId);

    publish(ORGANIZATION_DELETION_SCHEDULED_V1, scheduling);
    publish(ORGANIZATION_DELETION_SCHEDULED_V1, scheduling);
    await waitUntilHandled('apply-organization-deletion-scheduled');
    expect(await stateOf(organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 1,
      organization_name: 'Atelier Nord',
    });
    const [first] = await vi.waitFor(async () => {
      const mails = await mailsTo(owner.email);
      expect(mails).toHaveLength(1);
      return mails;
    }, WAIT);
    expect(first?.Subject).toBe('La suppression de votre organisation est programmée');
    expect(first?.Text).toContain(`Annuler la suppression : ${WEB_APP}/organizations`);

    publish(ORGANIZATION_DELETION_CANCELLED_V1, cancelled(organizationId, owner, 2, deletionId));
    await waitUntilHandled('apply-organization-deletion-cancelled');
    expect(await stateOf(organizationId)).toMatchObject({ status: 'active', applied_sequence: 2 });
    const mails = await vi.waitFor(async () => {
      const received = await mailsTo(owner.email);
      expect(received).toHaveLength(2);
      return received;
    }, WAIT);
    const cancellation = mails.find(({ Subject }) => Subject.includes('annulée'));
    expect(cancellation?.Text).toContain('l’organisation « Atelier Nord »');
  });

  it('ignores a scheduling that arrives after its own cancellation', async () => {
    const organizationId = randomUUID();
    const owner = newOwner('en');
    owners.set(owner.id, owner);
    const deletionId = randomUUID();

    publish(ORGANIZATION_DELETION_CANCELLED_V1, cancelled(organizationId, owner, 2, deletionId));
    await waitUntilHandled('apply-organization-deletion-cancelled');
    publish(ORGANIZATION_DELETION_SCHEDULED_V1, scheduled(organizationId, owner, 1, deletionId));
    await waitUntilHandled('apply-organization-deletion-scheduled');

    expect(await stateOf(organizationId)).toMatchObject({ status: 'active', applied_sequence: 2 });
    const mails = await vi.waitFor(async () => {
      const received = await mailsTo(owner.email);
      expect(received).toHaveLength(1);
      return received;
    }, WAIT);
    expect(mails[0]?.Subject).toBe('The deletion of your organization was cancelled');
    expect(mails[0]?.Text).toContain('scheduled deletion of your organization');
  });

  it('applies the final deletion over a newer scheduling, erases the organization and drops later facts', async () => {
    const organizationId = randomUUID();
    const owner = newOwner('en');
    owners.set(owner.id, owner);
    await seedTenantRows(organizationId, 3);
    expect(await tenantRows(organizationId)).toBe(9);

    publish(ORGANIZATION_DELETION_SCHEDULED_V1, scheduled(organizationId, owner, 5));
    await waitUntilHandled('apply-organization-deletion-scheduled');
    publish(ORGANIZATION_DELETED_V1, deleted(organizationId, owner, 2));
    await waitUntilHandled('apply-organization-deleted');

    await vi.waitFor(async () => {
      const state = await stateOf(organizationId);
      expect(state).toMatchObject({
        status: 'deleted',
        applied_sequence: 5,
        organization_name: null,
      });
      expect(state?.erased_at).toBeInstanceOf(Date);
    }, WAIT);
    expect(await tenantRows(organizationId)).toBe(0);

    // A late cancellation and a late quota crossing of the deleted organization are dropped.
    publish(ORGANIZATION_DELETION_CANCELLED_V1, cancelled(organizationId, owner, 9, randomUUID()));
    publish(
      QUOTA_THRESHOLD_REACHED_V1,
      quotaThresholdReachedV1Schema.parse({
        id: randomUUID(),
        occurredAt: new Date().toISOString(),
        organizationId,
        actor: { type: 'system', id: 'billing-service' },
        version: 99,
        metric: 'seats',
        thresholdPercent: 80,
        used: 8,
        limit: 10,
      }),
    );
    await waitUntilHandled('apply-organization-deletion-cancelled');
    await waitUntilHandled('notify-quota-threshold');
    expect(await stateOf(organizationId)).toMatchObject({ status: 'deleted' });
    expect(await tenantRows(organizationId)).toBe(0);

    // A request in flight when the tombstone committed writes nothing: the route answers 404.
    if (gatewaySigner === undefined) throw new Error('The gateway signer is missing.');
    const token = await gatewaySigner.sign('notification-service', {
      actor: { type: 'user', id: owner.id },
      organizationId,
    });
    const refused = await request(app().getHttpServer())
      .put(`/internal/v1/tasks/${randomUUID()}/reminder`)
      .set('Authorization', `Bearer ${token}`)
      .send({ remindAt: new Date(Date.now() + 3_600_000).toISOString(), note: null });
    expect(refused.status).toBe(404);
    expect(refused.body).toMatchObject({ code: 'organization.not-found' });
    expect(await tenantRows(organizationId)).toBe(0);

    const mails = await vi.waitFor(async () => {
      const received = await mailsTo(owner.email);
      expect(received.map(({ Subject }) => Subject).sort()).toEqual([
        'The deletion of your organization is scheduled',
        'Your organization was deleted',
      ]);
      return received;
    }, WAIT);
    expect(
      mails.find(({ Subject }) => Subject === 'Your organization was deleted')?.Text,
    ).toContain('the organization Atelier Nord and its data were permanently deleted');

    // The content of the e-mails (the organization name) is discarded once they left.
    await vi.waitFor(async () => {
      const staged = await inTenant(organizationId, (query) =>
        query('select id from organization_deletion_emails where organization_id = $1', [
          organizationId,
        ]),
      );
      expect(staged.rows).toEqual([]);
    }, WAIT);
  });

  it('recovers a missed deletion from the export once, and resumes an unfinished erasure', async () => {
    const missed = randomUUID();
    const owner = newOwner('en');
    owners.set(owner.id, owner);
    await seedTenantRows(missed, 2);
    const known = randomUUID();
    const knownOwner = newOwner('en');
    owners.set(knownOwner.id, knownOwner);
    publish(ORGANIZATION_DELETED_V1, deleted(known, knownOwner, 2));
    await waitUntilHandled('apply-organization-deleted');
    await vi.waitFor(async () => {
      expect((await mailsTo(knownOwner.email)).length).toBe(1);
    }, WAIT);

    tombstones.push(
      {
        organizationId: known,
        deletedAt: '2027-01-01T10:00:05Z',
        ownerUserId: knownOwner.id,
        organization: { name: 'Atelier Nord' },
      },
      {
        organizationId: randomUUID(),
        deletedAt: '2027-01-01T11:00:00Z',
        ownerUserId: randomUUID(),
        organization: { name: 'Studio Pivot' },
      },
      {
        organizationId: missed,
        deletedAt: '2027-01-02T03:00:00Z',
        ownerUserId: owner.id,
        organization: { name: 'Atelier Nord' },
      },
    );
    await runRecovery();

    expect(exportCursors).toContain(undefined);
    expect(exportCursors).toContain('after-2');
    await vi.waitFor(async () => {
      const state = await stateOf(missed);
      expect(state?.status).toBe('deleted');
      expect(state?.erased_at).toBeInstanceOf(Date);
    }, WAIT);
    expect(await tenantRows(missed)).toBe(0);
    await vi.waitFor(async () => {
      expect((await mailsTo(owner.email)).map(({ Subject }) => Subject)).toEqual([
        'Your organization was deleted',
      ]);
    }, WAIT);

    // A second run starts from the kept cursor and sends nothing again.
    await runRecovery();
    expect(exportCursors.at(-1)).toBe('after-2');
    expect(await mailsTo(owner.email)).toHaveLength(1);
    expect(await mailsTo(knownOwner.email)).toHaveLength(1);

    // An erasure interrupted before its end, an hour ago, is resumed by the recovery.
    await seedTenantRows(missed, 1);
    await inTenant(missed, (query) =>
      query(
        `update organization_deletion_states
            set erased_at = null, deleted_at = now() - interval '2 hours'
          where organization_id = $1`,
        [missed],
      ),
    );
    await runRecovery();
    await vi.waitFor(async () => {
      expect((await stateOf(missed))?.erased_at).toBeInstanceOf(Date);
      expect(await tenantRows(missed)).toBe(0);
    }, WAIT);

    // A cursor organization-service no longer accepts starts the scan again from the first page.
    await app()
      .get(SystemTransactionRunner)
      .run(({ client }) =>
        client.query(
          `update organization_deletion_recovery set cursor = 'expired-cursor' where source = 'deleted-organizations'`,
        ),
      );
    const before = exportCursors.length;
    await runRecovery();
    expect(exportCursors.slice(before, before + 2)).toEqual(['expired-cursor', undefined]);
    expect(await mailsTo(owner.email)).toHaveLength(1);
  });

  /** Makes the next recovery read the whole export again, so that it reconciles the stops. */
  async function runFullScan(): Promise<void> {
    await app()
      .get(SystemTransactionRunner)
      .run(({ client }) =>
        client.query(
          `update organization_deletion_recovery
              set scanned_at = null, scan_cursor = null, scan_started_at = null
            where source = 'deleted-organizations'`,
        ),
      );
    await runRecovery();
  }

  /** A new organization pending its deletion at `deletionSequence`, its scheduling e-mailed. */
  function pendingOrganization(deletionSequence: number): {
    organizationId: string;
    owner: Owner;
    deletionId: string;
  } {
    const organizationId = randomUUID();
    const owner = newOwner('en');
    owners.set(owner.id, owner);
    const deletionId = randomUUID();
    publish(
      ORGANIZATION_DELETION_SCHEDULED_V1,
      scheduled(organizationId, owner, deletionSequence, deletionId),
    );
    return { organizationId, owner, deletionId };
  }

  /** Waits until the owner received exactly these subjects. */
  async function expectMails(owner: Owner, subjects: readonly string[]): Promise<void> {
    await vi.waitFor(async () => {
      const received = (await mailsTo(owner.email)).map(({ Subject }) => Subject).sort();
      expect(received).toEqual([...subjects].sort());
    }, WAIT);
  }

  it('reconciles the stops from the pending deletions and the lookup, state only, without e-mail', async () => {
    const SCHEDULED = 'The deletion of your organization is scheduled';
    const CANCELLED = 'The deletion of your organization was cancelled';
    const DELETED = 'Your organization was deleted';
    // Step 1: a scheduling this service never saw, listed by the pending deletions.
    const listed = randomUUID();
    const listedOwner = newOwner('en');
    owners.set(listedOwner.id, listedOwner);
    const listedDeletion = randomUUID();
    pendingDeletions.push({
      organizationId: listed,
      deletionSequence: 3,
      deletionId: listedDeletion,
      deleteAt: '2027-02-01T10:00:00Z',
    });
    // Step 2: local stops the export does not list, one per answer of the lookup.
    const released = pendingOrganization(1);
    const rescheduled = pendingOrganization(1);
    const lower = pendingOrganization(5);
    const unknown = pendingOrganization(1);
    const fenced = pendingOrganization(1);
    await waitUntilHandled('apply-organization-deletion-scheduled');
    for (const { owner } of [released, rescheduled, lower, unknown, fenced]) {
      await expectMails(owner, [SCHEDULED]);
    }
    const newDeletion = randomUUID();
    deletionStates.set(released.organizationId, {
      organizationId: released.organizationId,
      status: 'active',
      deletionSequence: 2,
      pendingDeletion: null,
    });
    deletionStates.set(rescheduled.organizationId, {
      organizationId: rescheduled.organizationId,
      status: 'pending-deletion',
      deletionSequence: 4,
      pendingDeletion: { deletionId: newDeletion, deleteAt: '2027-03-01T10:00:00Z' },
    });
    deletionStates.set(lower.organizationId, {
      organizationId: lower.organizationId,
      status: 'active',
      deletionSequence: 3,
      pendingDeletion: null,
    });
    deletionStates.set(fenced.organizationId, {
      organizationId: fenced.organizationId,
      status: 'deleted',
      deletionSequence: 3,
      pendingDeletion: null,
    });
    const lookedUpBefore = lookups.length;

    await runFullScan();

    const lookedUp = lookups.slice(lookedUpBefore).flat();
    expect(lookedUp).not.toContain(listed);
    expect(lookedUp).toEqual(
      expect.arrayContaining(
        [released, rescheduled, lower, unknown, fenced].map(({ organizationId }) => organizationId),
      ),
    );
    expect(await stateOf(listed)).toMatchObject({
      status: 'pending',
      applied_sequence: 3,
      emailed_sequence: 0,
      organization_name: null,
      delete_at: new Date('2027-02-01T10:00:00Z'),
      terminal_fence: false,
    });
    expect(await stateOf(released.organizationId)).toMatchObject({
      status: 'active',
      applied_sequence: 2,
      emailed_sequence: 1,
      delete_at: null,
    });
    expect(await stateOf(rescheduled.organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 4,
      delete_at: new Date('2027-03-01T10:00:00Z'),
    });
    expect(await stateOf(lower.organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 5,
    });
    expect(await stateOf(unknown.organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 1,
    });
    expect(await stateOf(fenced.organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 1,
      terminal_fence: true,
      final_sequence: 3,
    });

    // A late cancellation older than the reconciled scheduling is stale; the event of the
    // reconciled scheduling still sends its e-mail, exactly once, and gives the stop its name.
    publish(ORGANIZATION_DELETION_CANCELLED_V1, cancelled(listed, listedOwner, 2, randomUUID()));
    publish(
      ORGANIZATION_DELETION_CANCELLED_V1,
      cancelled(rescheduled.organizationId, rescheduled.owner, 2, rescheduled.deletionId),
    );
    await waitUntilHandled('apply-organization-deletion-cancelled');
    publish(ORGANIZATION_DELETION_SCHEDULED_V1, scheduled(listed, listedOwner, 3, listedDeletion));
    publish(ORGANIZATION_DELETION_SCHEDULED_V1, scheduled(listed, listedOwner, 3, listedDeletion));
    await waitUntilHandled('apply-organization-deletion-scheduled');
    expect(await stateOf(listed)).toMatchObject({
      status: 'pending',
      applied_sequence: 3,
      emailed_sequence: 3,
      organization_name: 'Atelier Nord',
    });
    expect(await stateOf(rescheduled.organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 4,
    });

    // The cancellation event of the reconciled release sends its e-mail, the state unchanged.
    publish(
      ORGANIZATION_DELETION_CANCELLED_V1,
      cancelled(released.organizationId, released.owner, 2, released.deletionId),
    );
    // Behind the fence, a cancellation is dropped whatever its sequence, without e-mail.
    publish(
      ORGANIZATION_DELETION_CANCELLED_V1,
      cancelled(fenced.organizationId, fenced.owner, 9, fenced.deletionId),
    );
    await waitUntilHandled('apply-organization-deletion-cancelled');
    expect(await stateOf(released.organizationId)).toMatchObject({
      status: 'active',
      applied_sequence: 2,
      emailed_sequence: 2,
    });
    expect(await stateOf(fenced.organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 1,
      emailed_sequence: 1,
      terminal_fence: true,
    });

    // A late organization.deleted.v1 still applies behind the fence, with its last e-mail.
    publish(ORGANIZATION_DELETED_V1, deleted(fenced.organizationId, fenced.owner, 3));
    await waitUntilHandled('apply-organization-deleted');
    await vi.waitFor(async () => {
      const state = await stateOf(fenced.organizationId);
      expect(state).toMatchObject({ status: 'deleted', applied_sequence: 3 });
      expect(state?.erased_at).toBeInstanceOf(Date);
    }, WAIT);

    await expectMails(listedOwner, [SCHEDULED]);
    await expectMails(released.owner, [SCHEDULED, CANCELLED]);
    await expectMails(fenced.owner, [SCHEDULED, DELETED]);
    for (const { owner } of [rescheduled, lower, unknown]) {
      await expectMails(owner, [SCHEDULED]);
    }
    pendingDeletions.length = 0;
  });

  /** The generations of the reconciliation: requested by the full scans, and reconciled. */
  async function generations(): Promise<{ requested: number; reconciled: number }> {
    const { rows } = await app()
      .get(SystemTransactionRunner)
      .run(({ client }) =>
        client.query(
          `select reconciliation_generation as requested, reconciled_generation as reconciled
             from organization_deletion_recovery where source = 'deleted-organizations'`,
        ),
      );
    const [row] = z.array(z.object({ requested: z.number(), reconciled: z.number() })).parse(rows);
    if (row === undefined) throw new Error('The recovery has not run.');
    return row;
  }

  it('keeps a stop and its generation pending while the lookup is unavailable, and retries at every run', async () => {
    const stopped = pendingOrganization(1);
    await waitUntilHandled('apply-organization-deletion-scheduled');
    deletionStates.set(stopped.organizationId, {
      organizationId: stopped.organizationId,
      status: 'active',
      deletionSequence: 2,
      pendingDeletion: null,
    });

    lookupFailure = 503;
    await runFullScan();
    expect(await stateOf(stopped.organizationId)).toMatchObject({
      status: 'pending',
      applied_sequence: 1,
    });
    const pending = await generations();
    expect(pending.reconciled).toBeLessThan(pending.requested);

    // A scheduled run without a new full scan retries the pending generation.
    lookupFailure = 404;
    const lookedUpBefore = lookups.length;
    await runRecovery();
    expect(await stateOf(stopped.organizationId)).toMatchObject({ status: 'pending' });
    expect(await generations()).toEqual(pending);

    lookupFailure = null;
    await runRecovery();
    expect(lookups.slice(lookedUpBefore).flat()).toContain(stopped.organizationId);
    expect(await stateOf(stopped.organizationId)).toMatchObject({
      status: 'active',
      applied_sequence: 2,
      emailed_sequence: 1,
    });
    expect(await generations()).toEqual({
      requested: pending.requested,
      reconciled: pending.requested,
    });
  });

  /** The progress of the reconciliation as stored. */
  async function reconciliationRow() {
    const { rows } = await app()
      .get(SystemTransactionRunner)
      .run(({ client }) =>
        client.query(
          `select reconciliation_generation as requested, reconciled_generation as reconciled,
                  reconciliation_queued as queued, pending_cursor, pending_complete
             from organization_deletion_recovery where source = 'deleted-organizations'`,
        ),
      );
    const [row] = z
      .array(
        z.object({
          requested: z.number(),
          reconciled: z.number(),
          queued: z.boolean(),
          pending_cursor: z.string().nullable(),
          pending_complete: z.boolean(),
        }),
      )
      .parse(rows);
    if (row === undefined) throw new Error('The recovery has not run.');
    return row;
  }

  /** Enqueues one recovery run without waiting for it to complete. */
  async function enqueueRecovery(): Promise<void> {
    const jobs = app().get(JobsService);
    await app()
      .get(SystemTransactionRunner)
      .run((scope) => jobs.enqueue(scope, RECOVER_DELETED_ORGANIZATIONS_QUEUE, null));
  }

  it('queues a newer full scan behind an unfinished generation, and continues it when the tombstones fail', async () => {
    const stopped = pendingOrganization(1);
    await waitUntilHandled('apply-organization-deletion-scheduled');
    deletionStates.set(stopped.organizationId, {
      organizationId: stopped.organizationId,
      status: 'active',
      deletionSequence: 2,
      pendingDeletion: null,
    });
    lookupFailure = 503;
    await runFullScan();
    const unfinished = await reconciliationRow();
    expect(unfinished).toMatchObject({ queued: false, pending_complete: true });
    expect(unfinished.reconciled).toBeLessThan(unfinished.requested);

    // A newer full scan does not replace the unfinished generation: it is queued behind it.
    await runFullScan();
    expect(await reconciliationRow()).toMatchObject({
      requested: unfinished.requested,
      reconciled: unfinished.reconciled,
      queued: true,
      pending_complete: true,
    });

    // The tombstone export fails, yet the due generation still progresses in that run.
    lookupFailure = null;
    tombstonesUnavailable = true;
    try {
      await enqueueRecovery();
      await vi.waitFor(async () => {
        expect(await stateOf(stopped.organizationId)).toMatchObject({
          status: 'active',
          applied_sequence: 2,
        });
      }, WAIT);
    } finally {
      tombstonesUnavailable = false;
    }
    // Reconciling it started the queued generation, from the first page of its walk.
    expect(await reconciliationRow()).toMatchObject({
      requested: unfinished.requested + 1,
      reconciled: unfinished.requested,
      queued: false,
      pending_cursor: null,
      pending_complete: false,
    });
  });

  it('walks the pending deletions again from the first page when organization-service refuses its cursor', async () => {
    const listed = [randomUUID(), randomUUID(), randomUUID()].sort();
    for (const organizationId of listed) {
      pendingDeletions.push({
        organizationId,
        deletionSequence: 2,
        deletionId: randomUUID(),
        deleteAt: '2027-02-01T10:00:00Z',
      });
    }
    pendingCursorRejections = 1;
    const cursorsBefore = pendingCursors.length;
    const lookedUpBefore = lookups.length;
    try {
      await vi.waitFor(async () => {
        await runRecovery();
        const row = await reconciliationRow();
        expect(row.reconciled).toBe(row.requested);
      }, WAIT);
    } finally {
      pendingDeletions.length = 0;
    }

    expect(pendingCursors.slice(cursorsBefore, cursorsBefore + 4)).toEqual([
      undefined,
      'pending-2',
      undefined,
      'pending-2',
    ]);
    for (const organizationId of listed) {
      expect(await stateOf(organizationId)).toMatchObject({
        status: 'pending',
        applied_sequence: 2,
      });
    }
    const lookedUp = lookups.slice(lookedUpBefore).flat();
    for (const organizationId of listed) expect(lookedUp).not.toContain(organizationId);
  });

  it('keeps the newer sequence of an active answer when a cancellation was applied before it', async () => {
    const stopped = pendingOrganization(1);
    await waitUntilHandled('apply-organization-deletion-scheduled');
    await expectMails(stopped.owner, ['The deletion of your organization is scheduled']);
    deletionStates.set(stopped.organizationId, {
      organizationId: stopped.organizationId,
      status: 'active',
      deletionSequence: 4,
      pendingDeletion: null,
    });
    // The cancellation (sequence 2) is applied after the stop was listed, before the answer.
    beforeLookup = async (organizationIds) => {
      if (!organizationIds.includes(stopped.organizationId)) return;
      beforeLookup = null;
      await runWithOrganizationContext(
        {
          organizationId: stopped.organizationId,
          actor: { type: 'system', id: null },
          role: null,
          scopes: [],
        },
        () =>
          app()
            .get(ApplyOrganizationDeletion)
            .execute({
              organizationId: stopped.organizationId,
              transition: {
                kind: 'cancelled',
                deletionSequence: 2,
                deletionId: stopped.deletionId,
              },
            }),
      );
    };
    try {
      await runFullScan();
    } finally {
      beforeLookup = null;
    }
    expect(await stateOf(stopped.organizationId)).toMatchObject({
      status: 'active',
      applied_sequence: 4,
    });

    // A scheduling delayed between the two sequences stays stale and sends nothing.
    publish(
      ORGANIZATION_DELETION_SCHEDULED_V1,
      scheduled(stopped.organizationId, stopped.owner, 3, randomUUID()),
    );
    await waitUntilHandled('apply-organization-deletion-scheduled');
    expect(await stateOf(stopped.organizationId)).toMatchObject({
      status: 'active',
      applied_sequence: 4,
      emailed_sequence: 2,
      delete_at: null,
    });
    await expectMails(stopped.owner, ['The deletion of your organization is scheduled']);
  });
});
