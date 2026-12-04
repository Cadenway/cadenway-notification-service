import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  eventSchemas,
  ONE_TIME_CODE_ISSUED_V1,
  REAUTHENTICATION_CODE_ISSUED_V1,
} from '@cadenway/contracts/events/identity-service';
import type {
  OneTimeCodeIssuedV1,
  ReauthenticationCodeIssuedV1,
} from '@cadenway/contracts/events/identity-service';
import {
  createApplication,
  InternalTokenSigner,
  loadConfig,
  runWithOrganizationContext,
} from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import { ExpireCodeEmails } from '../src/modules/email/application/use-cases/commands/code-email/expire-code-emails/expire-code-emails.use-case.js';
import { CODE_EMAIL_DELIVERIES } from '../src/modules/email/composition/tokens/code-email/code-email-deliveries.token.js';
import type { CodeEmailDeliveries } from '../src/modules/email/application/ports/outbound/persistence/code-email/code-email-deliveries.port.js';
import { CODE_EMAIL_QUEUE } from '../src/modules/email/composition/tokens/code-email/code-email-queue.token.js';
import type { CodeEmailQueue } from '../src/modules/email/application/ports/outbound/jobs/code-email/code-email-queue.port.js';
import { CodeValidity } from '../src/modules/email/domain/value-objects/code-email/code-validity.value-object.js';
import { OneTimeCode } from '../src/modules/email/domain/value-objects/code-email/one-time-code.value-object.js';

// The code e-mails end to end, on the dependencies of compose.dev.yaml started as a throwaway
// Compose project on free ports: PostgreSQL with the two roles of cadenway-ops, NATS with the
// authorization of cadenway-ops (`identity` publishes the restricted events, `notification` alone
// reads them) and its three streams, and a disposable Mailpit that catches the e-mails and shows
// them on its HTTP API. The service runs as main.ts assembles it, as `notification_app` and the
// NATS user `notification`. A test never reaches the network: SMTP and HTTP stay on the loopback.

/** Compose file of the development dependencies. */
const composeFile: string = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));

/** Throwaway project name, apart from the dev stack and from the other integration specs. */
const project = `cadenway-notification-service-email-test-${String(process.pid)}`;

/** Durable consumer of the handler, as the kit names it. */
const consumer = 'notification-service__request-code-email';

/** Durable consumer of the restricted identity confirmation code event. */
const reauthenticationConsumer = 'notification-service__request-reauthentication-code-email';

/** The NATS user of identity-service, the publisher of the restricted events. */
const identity = { NATS_USER: 'identity', NATS_PASSWORD: 'identity' } as const;

/** Camille Martin (CM), the member of Atelier Nord the mockup signs in as. */
const camilleMartin = {
  id: '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c24',
  email: 'camille.martin@ateliernord.fr',
  name: 'Camille Martin',
} as const;

/** Atelier Nord, the organization of the mockup. */
const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';

/** Every code the specs issue: none of them may appear in a log line. */
const codes = {
  signUp: '482913',
  signIn: '739104',
  expired: '615320',
  emailChange: '208457',
  english: '904216',
  reauthentication: '903086',
  rolledBack: '530218',
  swept: '530219',
} as const;

/** Host port of NATS, fixed for the run like in tests/service-wiring.int-spec.ts. */
let natsHostPort = '0';

/** Base URL of the HTTP API of Mailpit. */
let mailpitUrl = '';

/**
 * Runs `docker compose` on the throwaway project.
 *
 * @param args - Compose command and its arguments.
 * @returns The standard output.
 */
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
        DEV_NATS_PORT: natsHostPort,
        DEV_SMTP_PORT: '0',
        DEV_MAILPIT_PORT: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

/**
 * Runs the NATS command line of the `nats-streams` container, as `admin` or as another user.
 *
 * @param user - Credentials that replace those of `admin`, or `null` for `admin`.
 * @param args - Arguments of the `nats` command.
 * @returns The standard output; throws when the broker refuses the command.
 */
function nats(
  user: { readonly NATS_USER: string; readonly NATS_PASSWORD: string } | null,
  ...args: readonly string[]
): string {
  const variables = Object.entries(user ?? {}).flatMap(([name, value]) => [
    '--env',
    `${name}=${value}`,
  ]);
  return compose('exec', '-T', ...variables, 'nats-streams', 'nats', '--timeout', '2s', ...args);
}

/**
 * Whether the broker accepts a command of a user.
 *
 * @param user - Credentials of the user.
 * @param args - Arguments of the `nats` command.
 * @returns Whether the command succeeded.
 */
function natsAccepts(
  user: { readonly NATS_USER: string; readonly NATS_PASSWORD: string },
  ...args: readonly string[]
): boolean {
  try {
    nats(user, ...args);
    return true;
  } catch {
    return false;
  }
}

/**
 * Finds a port of the loopback interface that nothing listens on.
 *
 * @returns A free port, released before it is returned.
 */
async function freePort(): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === 'string') {
          reject(new Error('The probe server has no TCP address.'));
        } else {
          resolve(String(address.port));
        }
      });
    });
  });
}

/**
 * Reads the published host port of a service of the project.
 *
 * @param service - Compose service.
 * @param port - Port inside the container.
 * @returns The host port.
 */
function hostPort(service: string, port: string): string {
  return compose('port', service, port).trim().split(':').at(-1) ?? '';
}

/**
 * A `one-time-code.issued.v1` event for Camille Martin, issued now and valid 10 minutes (15 for
 * an address change), checked against the schema of the contract.
 *
 * @param purpose - What the code proves.
 * @param code - The 6 digits.
 * @param overrides - Fields to change.
 * @returns The payload, as identity-service publishes it.
 */
function codeIssued(
  purpose: 'email-verification' | 'sign-in' | 'email-change',
  code: string,
  overrides: Partial<OneTimeCodeIssuedV1> = {},
): OneTimeCodeIssuedV1 {
  const now = Date.now();
  return eventSchemas['one-time-code.issued.v1'].parse({
    id: randomUUID(),
    occurredAt: new Date(now).toISOString(),
    organizationId: null,
    actor: { type: 'system', id: 'identity-service' },
    version: 1,
    codeId: randomUUID(),
    userId: camilleMartin.id,
    purpose,
    code,
    expiresAt: new Date(now + (purpose === 'email-change' ? 15 : 10) * 60_000).toISOString(),
    recipient: { email: camilleMartin.email, name: camilleMartin.name },
    language: 'fr',
    ...overrides,
  });
}

/**
 * Publishes an issued code as identity-service does, with the identity user's restricted subject.
 *
 * @param event - The payload.
 * @param messageId - `Nats-Msg-Id`; the event id unless a redelivery is simulated.
 */
function publishAsIdentity(
  event: OneTimeCodeIssuedV1 | ReauthenticationCodeIssuedV1,
  messageId: string,
): void {
  const eventName = 'purpose' in event ? ONE_TIME_CODE_ISSUED_V1 : REAUTHENTICATION_CODE_ISSUED_V1;
  nats(
    identity,
    '--inbox-prefix',
    '_INBOX.identity',
    'pub',
    '--jetstream',
    '--header',
    `Nats-Msg-Id:${messageId}`,
    '--header',
    `Cadenway-Event-Name:${eventName}`,
    `restricted.${eventName}`,
    JSON.stringify(event),
  );
}

/**
 * Waits until the consumer of the handler has acknowledged every message of its stream.
 */
async function waitUntilHandled(durable: string = consumer): Promise<void> {
  await vi.waitFor(
    () => {
      const info = JSON.parse(
        nats(null, 'consumer', 'info', 'EVENTS_RESTRICTED', durable, '--json'),
      ) as { readonly num_pending: number; readonly num_ack_pending: number };
      expect({ pending: info.num_pending, acknowledging: info.num_ack_pending }).toEqual({
        pending: 0,
        acknowledging: 0,
      });
    },
    { timeout: 30_000, interval: 250 },
  );
}

/** A message of Mailpit, as its list returns it. */
interface MailpitSummary {
  readonly ID: string;
  readonly MessageID: string;
  readonly Subject: string;
}

/** A message of Mailpit, as its detail returns it. */
interface MailpitMessage extends MailpitSummary {
  readonly From: { readonly Name: string; readonly Address: string };
  readonly To: readonly { readonly Name: string; readonly Address: string }[];
  readonly Text: string;
  readonly HTML: string;
}

/**
 * Reads a route of the HTTP API of Mailpit.
 *
 * @param path - Path of the route.
 * @returns The JSON answer.
 */
async function mailpit<TBody>(path: string): Promise<TBody> {
  const response = await fetch(`${mailpitUrl}${path}`);
  expect(response.status).toBe(200);
  return (await response.json()) as TBody;
}

/**
 * Waits until Mailpit holds a number of messages.
 *
 * @param total - The number of messages expected.
 * @returns The messages, newest first.
 */
async function waitForMessages(total: number): Promise<readonly MailpitSummary[]> {
  return vi.waitFor(
    async () => {
      const list = await mailpit<{
        readonly total: number;
        readonly messages: readonly MailpitSummary[];
      }>('/api/v1/messages');
      expect(list.total).toBe(total);
      return list.messages;
    },
    { timeout: 30_000, interval: 250 },
  );
}

describe('code e-mails', () => {
  const lines: string[] = [];
  let app: NestExpressApplication | undefined;
  let gatewaySigner: InternalTokenSigner;

  /**
   * The running application.
   *
   * @returns The application created in `beforeAll`.
   */
  function service(): NestExpressApplication {
    if (app === undefined) {
      throw new Error('The application did not start.');
    }
    return app;
  }

  /** Starts the application with the current fixture configuration. */
  async function startApp(): Promise<NestExpressApplication> {
    const config = loadConfig(appConfigSchema);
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
        write: (line: string): boolean => {
          lines.push(line);
          return true;
        },
      },
    });
    AppModule.registerAutomationNotificationPrivacy(started);
    AppModule.registerSitePrivacy(started);
    await started.init();
    return started;
  }

  /**
   * Reads the send log, as the system runner of the service sees it.
   *
   * @param eventId - Id of the event.
   * @returns Its deliveries, with whether a pending content remains.
   */
  async function deliveriesOf(eventId: string): Promise<
    readonly {
      readonly id: string;
      readonly status: string;
      readonly skip_reason: string | null;
      readonly sent: boolean;
      readonly pending: boolean;
    }[]
  > {
    return service()
      .get(SystemTransactionRunner)
      .run(async (tx) => {
        const result = await tx.client.query(
          `select d.id, d.status, d.skip_reason, d.sent_at is not null as sent,
                  exists (select 1 from pending_code_emails p where p.delivery_id = d.id) as pending
             from code_email_deliveries d
            where d.event_id = $1`,
          [eventId],
        );
        return result.rows as {
          readonly id: string;
          readonly status: string;
          readonly skip_reason: string | null;
          readonly sent: boolean;
          readonly pending: boolean;
        }[];
      });
  }

  /**
   * Waits until the job of a delivery has settled it.
   *
   * @param eventId - Id of the event.
   */
  async function waitUntilSettled(eventId: string): Promise<void> {
    await vi.waitFor(
      async () => {
        const deliveries = await deliveriesOf(eventId);
        expect(deliveries).toHaveLength(1);
        expect(deliveries.map((delivery) => delivery.status)).not.toContain('queued');
      },
      { timeout: 30_000, interval: 250 },
    );
  }

  beforeAll(async () => {
    natsHostPort = await freePort();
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
    const postgresPort = hostPort('postgres', '5432');
    mailpitUrl = `http://127.0.0.1:${hostPort('mailpit', '8025')}`;

    vi.stubEnv(
      'MIGRATION_DATABASE_URL',
      `postgres://notification_migrator:notification_migrator@127.0.0.1:${postgresPort}/notification`,
    );
    vi.resetModules();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await import('../src/migrate.js');
    } finally {
      log.mockRestore();
    }

    vi.stubEnv('PORT', '3016');
    vi.stubEnv('LOG_PRETTY', 'false');
    vi.stubEnv('LOG_LEVEL', 'debug');
    vi.stubEnv(
      'DATABASE_URL',
      `postgres://notification_app:notification_app@127.0.0.1:${postgresPort}/notification`,
    );
    vi.stubEnv('NATS_URL', `nats://127.0.0.1:${natsHostPort}`);
    vi.stubEnv('NATS_USER', 'notification');
    vi.stubEnv('NATS_PASSWORD', 'notification');
    vi.stubEnv('INTERNAL_TOKEN_AUDIENCE', 'notification-service');
    vi.stubEnv('INTERNAL_TOKEN_PRIVATE_JWK', '');
    vi.stubEnv('IDENTITY_SERVICE_URL', '');
    const { x, d } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    if (x === undefined || d === undefined) throw new Error('The fixture keypair is incomplete.');
    const publicJwk = { kty: 'OKP', crv: 'Ed25519', kid: 'test-site-gateway', x } as const;
    vi.stubEnv('INTERNAL_TOKEN_TRUSTED_ISSUERS', JSON.stringify({ 'api-gateway': [publicJwk] }));
    gatewaySigner = await InternalTokenSigner.create({
      issuer: 'api-gateway',
      privateJwk: { ...publicJwk, d },
    });
    vi.stubEnv('SMTP_HOST', '127.0.0.1');
    vi.stubEnv('SMTP_ALLOW_INSECURE_LOCAL', 'true');
    vi.stubEnv('SMTP_PORT', hostPort('mailpit', '1025'));
    vi.stubEnv('MAIL_FROM', 'no-reply@cadenway.localhost');
    vi.stubEnv('SITE_CONTACT_SUPPORT_ADDRESS', 'support@example.test');
    vi.stubEnv('WEB_APP_URL', 'http://app.cadenway.localhost');

    app = await startApp();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      vi.unstubAllEnvs();
      compose('down', '--volumes', '--remove-orphans');
    }
  });

  /** The sign-up event of the first spec, delivered again by a later one. */
  const signUp = codeIssued('email-verification', codes.signUp);

  it('receives a restricted event published as identity and e-mails the code through Mailpit', async () => {
    publishAsIdentity(signUp, signUp.id);

    const [summary] = await waitForMessages(1);
    if (summary === undefined) {
      throw new Error('Mailpit holds no message.');
    }
    const message = await mailpit<MailpitMessage>(`/api/v1/message/${summary.ID}`);
    const headers = await mailpit<Readonly<Record<string, readonly string[]>>>(
      `/api/v1/message/${summary.ID}/headers`,
    );

    expect(message.Subject).toBe('Confirmez votre adresse pour activer votre compte');
    expect(message.From).toEqual({ Name: 'Cadenway', Address: 'no-reply@cadenway.localhost' });
    expect(message.To).toEqual([{ Name: camilleMartin.name, Address: camilleMartin.email }]);
    // SMTP ends the lines of the text part with CRLF.
    expect(message.Text).toMatch(/^ {4}482 913\r?$/mu);
    expect(message.Text).toContain('Bonjour Camille Martin, votre compte a été créé.');
    expect(message.HTML).toContain('482 913');
    // A security e-mail cannot be turned off: it offers no unsubscription.
    expect(headers).not.toHaveProperty('List-Unsubscribe');
    expect(headers).not.toHaveProperty('List-Unsubscribe-Post');

    await waitUntilSettled(signUp.id);
    const deliveries = await deliveriesOf(signUp.id);
    expect(deliveries).toEqual([
      {
        id: expect.any(String) as string,
        status: 'sent',
        skip_reason: null,
        sent: true,
        pending: false,
      },
    ]);
    expect(message.MessageID).toBe(`${deliveries[0]?.id ?? ''}@cadenway.localhost`);
  });

  it('sends a sign-in code with the "Code de connexion" e-mail', async () => {
    const signIn = codeIssued('sign-in', codes.signIn);

    publishAsIdentity(signIn, signIn.id);

    const [latest] = await waitForMessages(2);
    expect(latest?.Subject).toBe('739 104 est votre code de connexion Cadenway');
    const message = await mailpit<MailpitMessage>(`/api/v1/message/${latest?.ID ?? ''}`);
    expect(message.Text).toContain(
      'Saisissez ce code sur la page de connexion pour accéder à Cadenway.',
    );
    expect(message.Text).toContain('http://app.cadenway.localhost/login/code');
  });

  it('sends one e-mail when the same event is delivered again', async () => {
    // A new Nats-Msg-Id, so the broker stores it again and the consumer receives it again.
    publishAsIdentity(signUp, randomUUID());
    await waitUntilHandled();

    expect(await waitForMessages(2)).toHaveLength(2);
    expect(await deliveriesOf(signUp.id)).toHaveLength(1);
  });

  it('does not send a code that expired before it arrived', async () => {
    const issuedAt = Date.now() - 15 * 60_000;
    const expired = codeIssued('sign-in', codes.expired, {
      occurredAt: new Date(issuedAt).toISOString(),
      expiresAt: new Date(issuedAt + 10 * 60_000).toISOString(),
    });

    publishAsIdentity(expired, expired.id);
    await waitUntilHandled();

    expect(await waitForMessages(2)).toHaveLength(2);
    expect(await deliveriesOf(expired.id)).toEqual([
      {
        id: expect.any(String) as string,
        status: 'skipped',
        skip_reason: 'expired',
        sent: false,
        pending: false,
      },
    ]);
  });

  it('sends an address-change code to the new address, valid 15 minutes', async () => {
    const change = codeIssued('email-change', codes.emailChange, {
      actor: { type: 'user', id: camilleMartin.id },
      recipient: { email: 'camille@ateliernord.fr', name: camilleMartin.name },
    });

    publishAsIdentity(change, change.id);

    const [latest] = await waitForMessages(3);
    expect(latest?.Subject).toBe('Confirmez votre nouvelle adresse e-mail');
    const message = await mailpit<MailpitMessage>(`/api/v1/message/${latest?.ID ?? ''}`);
    expect(message.To).toEqual([{ Name: camilleMartin.name, Address: 'camille@ateliernord.fr' }]);
    expect(message.Text).toMatch(/^ {4}208 457\r?$/mu);
    expect(message.Text).toContain('Valable 15 minutes, une seule fois');
    await waitUntilSettled(change.id);
    expect(await deliveriesOf(change.id)).toMatchObject([
      { status: 'sent', skip_reason: null, sent: true, pending: false },
    ]);
  });

  it('writes the code e-mail in English for an account whose language is not French', async () => {
    const signIn = codeIssued('sign-in', codes.english, { language: 'en-GB' });

    publishAsIdentity(signIn, signIn.id);

    const [latest] = await waitForMessages(4);
    expect(latest?.Subject).toBe('904 216 is your Cadenway sign-in code');
    const message = await mailpit<MailpitMessage>(`/api/v1/message/${latest?.ID ?? ''}`);
    expect(message.Text).toContain('Enter this code on the sign-in page to access Cadenway.');
    expect(message.Text).toContain('Valid for 10 minutes, single use');
    expect(message.Text).toContain(
      'Open the sign-in page: http://app.cadenway.localhost/login/code',
    );
    expect(message.HTML).toContain('lang="en"');
    expect(message.HTML).toContain('Security · always sent');
    await waitUntilSettled(signIn.id);
  });

  it('sends an identity confirmation code to the verified address on its own queue', async () => {
    const issuedAt = new Date();
    const issued = eventSchemas[REAUTHENTICATION_CODE_ISSUED_V1].parse({
      id: randomUUID(),
      occurredAt: issuedAt.toISOString(),
      organizationId: null,
      actor: { type: 'user', id: camilleMartin.id },
      version: 1,
      codeId: randomUUID(),
      userId: camilleMartin.id,
      code: codes.reauthentication,
      expiresAt: new Date(issuedAt.getTime() + 10 * 60_000).toISOString(),
      recipient: { email: camilleMartin.email, name: camilleMartin.name },
      language: 'fr',
    });
    publishAsIdentity(issued, issued.id);
    publishAsIdentity(issued, randomUUID());
    await waitUntilHandled(reauthenticationConsumer);
    await waitUntilSettled(issued.id);

    const deliveries = await deliveriesOf(issued.id);
    expect(deliveries).toMatchObject([
      { status: 'sent', skip_reason: null, sent: true, pending: false },
    ]);
    const delivery = deliveries[0];
    if (delivery === undefined) throw new Error('The identity confirmation delivery is missing.');

    const stored = await service()
      .get(SystemTransactionRunner)
      .run(({ client }) =>
        client.query("select name from pgboss.job where data->'payload'->>'deliveryId' = $1", [
          delivery.id,
        ]),
      );
    expect(stored.rows).toEqual([{ name: 'email.send-reauthentication-code' }]);

    const inbox = await mailpit<{ readonly messages: readonly MailpitSummary[] }>(
      '/api/v1/messages',
    );
    const messages = inbox.messages.filter(
      ({ MessageID }) => MessageID === `${delivery.id}@cadenway.localhost`,
    );
    expect(messages).toHaveLength(1);
    const id = messages[0]?.ID;
    if (id === undefined) throw new Error('Mailpit holds no identity confirmation e-mail.');
    const message = await mailpit<MailpitMessage>(`/api/v1/message/${id}`);
    const headers = await mailpit<Readonly<Record<string, readonly string[]>>>(
      `/api/v1/message/${id}/headers`,
    );
    expect(message.To).toEqual([{ Name: camilleMartin.name, Address: camilleMartin.email }]);
    expect(message.Subject).toBe('Votre code de confirmation d’identité Cadenway');
    expect(message.Text).toMatch(/^ {4}903 086\r?$/mu);
    expect(headers['List-Unsubscribe']).toBeUndefined();
  });

  it('leaves no delivery, content or job behind when the transaction that enqueued them rolls back', async () => {
    const system = service().get(SystemTransactionRunner);
    const deliveries = service().get<symbol, CodeEmailDeliveries>(CODE_EMAIL_DELIVERIES);
    const queue = service().get<symbol, CodeEmailQueue>(CODE_EMAIL_QUEUE);
    const eventId = randomUUID();
    let deliveryId = '';

    await expect(
      system.run(async () => {
        deliveryId =
          (await deliveries.record(
            {
              eventId,
              codeId: randomUUID(),
              userId: camilleMartin.id,
              purpose: 'sign-in',
              language: 'fr',
              validity: CodeValidity.between(new Date(), new Date(Date.now() + 10 * 60_000)),
              skipReason: null,
            },
            {
              code: OneTimeCode.of(codes.rolledBack),
              recipientEmail: camilleMartin.email,
              recipientName: camilleMartin.name,
            },
          )) ?? '';
        await queue.enqueue(deliveryId, 'sign-in');
        throw new Error('rolled back after the enqueue');
      }),
    ).rejects.toThrow('rolled back after the enqueue');

    /**
     * Counts what remains of a delivery: its pending content and its jobs.
     *
     * @param id - Id of the delivery.
     * @returns The counts.
     */
    const remainsOf = async (
      id: string,
    ): Promise<{ readonly pending: number; readonly jobs: number }> =>
      system.run(async (tx) => {
        const result = await tx.client.query(
          `select (select count(*)::int from pending_code_emails where delivery_id = $1) as pending,
                  (select count(*)::int from pgboss.job
                    where name = 'email.send-code' and data -> 'payload' ->> 'deliveryId' = $1::text)
                    as jobs`,
          [id],
        );
        return result.rows[0] as { readonly pending: number; readonly jobs: number };
      });

    expect(deliveryId).not.toBe('');
    expect(await deliveriesOf(eventId)).toEqual([]);
    expect(await remainsOf(deliveryId)).toEqual({ pending: 0, jobs: 0 });
    // The same query finds the job of the e-mail sent by the first spec, kept an hour once done.
    const sent = (await deliveriesOf(signUp.id))[0]?.id ?? '';
    expect(await remainsOf(sent)).toEqual({ pending: 0, jobs: 1 });
  });

  it('settles with the sweep a queued e-mail whose code expired, and deletes its code and address', async () => {
    const system = service().get(SystemTransactionRunner);
    const deliveries = service().get<symbol, CodeEmailDeliveries>(CODE_EMAIL_DELIVERIES);
    const eventId = randomUUID();
    const issuedAt = Date.now() - 20 * 60_000;
    // Recorded as a job deleted before it started would leave it: queued, with its content.
    await system.run(() =>
      deliveries.record(
        {
          eventId,
          codeId: randomUUID(),
          userId: camilleMartin.id,
          purpose: 'sign-in',
          language: 'fr',
          validity: CodeValidity.between(new Date(issuedAt), new Date(issuedAt + 10 * 60_000)),
          skipReason: null,
        },
        {
          code: OneTimeCode.of(codes.swept),
          recipientEmail: camilleMartin.email,
          recipientName: camilleMartin.name,
        },
      ),
    );

    const result = await service().get(ExpireCodeEmails).execute();

    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect(await deliveriesOf(eventId)).toMatchObject([
      { status: 'skipped', skip_reason: 'expired', pending: false },
    ]);
    const schedules = await system.run(async (tx) => {
      const rows = await tx.client.query(
        `select name, cron, timezone from pgboss.schedule where name = 'email.expire-codes'`,
      );
      return rows.rows as readonly Readonly<Record<string, string>>[];
    });
    expect(schedules).toEqual([
      { name: 'email.expire-codes', cron: '*/5 * * * *', timezone: 'UTC' },
    ]);
  });

  it('lets no other user read the restricted stream, not even its publisher', () => {
    const inbox = ['--inbox-prefix', '_INBOX.identity'];

    expect(natsAccepts(identity, 'sub', 'restricted.>', '--count', '1')).toBe(false);
    expect(
      natsAccepts(
        identity,
        ...inbox,
        'consumer',
        'add',
        'EVENTS_RESTRICTED',
        'identity__read-codes',
        '--pull',
        '--filter',
        'restricted.one-time-code.issued.v1',
        '--defaults',
      ),
    ).toBe(false);
    expect(natsAccepts(identity, ...inbox, 'stream', 'get', 'EVENTS_RESTRICTED', '1')).toBe(false);
    expect(
      natsAccepts(
        identity,
        ...inbox,
        'consumer',
        'next',
        'EVENTS_RESTRICTED',
        consumer,
        '--no-ack',
      ),
    ).toBe(false);
    expect(
      natsAccepts({ NATS_USER: '', NATS_PASSWORD: '' }, 'sub', 'restricted.>', '--count', '1'),
    ).toBe(false);
    // The reader of the stream may not publish into it: only identity-service issues codes.
    expect(
      natsAccepts(
        { NATS_USER: 'notification', NATS_PASSWORD: 'notification' },
        '--inbox-prefix',
        '_INBOX.notification',
        'pub',
        '--jetstream',
        'restricted.one-time-code.issued.v1',
        '{}',
      ),
    ).toBe(false);
  });

  it('keeps the send log and the pending codes out of every tenant transaction', async () => {
    const tenant = service().get(TenantTransactionRunner);

    const visible = await runWithOrganizationContext(
      {
        organizationId: atelierNordId,
        actor: { type: 'user', id: camilleMartin.id },
        role: null,
        scopes: [],
      },
      () =>
        tenant.run(async (tx) => {
          const result = await tx.client.query(
            `select (select count(*)::int from code_email_deliveries) as deliveries,
                    (select count(*)::int from pending_code_emails) as pending`,
          );
          return result.rows[0] as { readonly deliveries: number; readonly pending: number };
        }),
    );

    expect(visible).toEqual({ deliveries: 0, pending: 0 });
    expect((await deliveriesOf(signUp.id)).length).toBe(1);
  });

  it('never writes a code nor the address of the recipient in a log line', async () => {
    const deliveryId = (await deliveriesOf(signUp.id))[0]?.id ?? '';
    const written = lines.join('');

    // The capture holds the lines of the handled events.
    expect(written).toContain(deliveryId);
    for (const code of Object.values(codes)) {
      expect(written).not.toContain(code);
      expect(written).not.toContain(`${code.slice(0, 3)} ${code.slice(3)}`);
    }
    expect(written).not.toContain(camilleMartin.email);
  });

  it('delivers one valid signed Contact submission to Mailpit across equivalent retries', async () => {
    const token = await gatewaySigner.sign('notification-service', {
      actor: { type: 'system', id: 'api-gateway' },
      organizationId: null,
    });
    const key = randomUUID();
    const email = 'visitor@example.test';
    const message = 'Je ne parviens plus à me connecter à mon compte.';
    const malformedValue = 'parser-body-value-must-stay-private';
    const contact = () =>
      request(service().getHttpServer())
        .post('/internal/v1/contact-submissions')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/json')
        .set('Idempotency-Key', key);

    const malformed = await contact().send(`{"message":"${malformedValue}`).expect(400);
    expect(malformed.headers['cache-control']).toBe('private, no-store');
    expect(malformed.text).not.toContain(malformedValue);
    const unsupported = await contact()
      .set('Content-Type', 'application/json; charset=iso-8859-1')
      .send('{"message":"test"}')
      .expect(400);
    expect(unsupported.headers['cache-control']).toBe('private, no-store');
    expect(unsupported.body).toMatchObject({
      code: 'request.invalid',
      details: { issues: [{ in: 'body', path: '', code: 'invalid_format' }] },
    });

    const valid = { email, subject: 'login', message };
    await contact().send(valid).expect(202).expect('Cache-Control', 'private, no-store');
    await contact().send(valid).expect(202).expect('Cache-Control', 'private, no-store');
    await contact()
      .send({ ...valid, message: `${message} Merci.` })
      .expect(422);

    const sent = await vi.waitFor(
      async () => {
        const system = service().get(SystemTransactionRunner);
        const stored = await system.run(({ client }) =>
          client.query('select id, status from site_contact_submissions where reply_to = $1', [
            email,
          ]),
        );
        const rows = stored.rows as readonly { readonly id: string; readonly status: string }[];
        expect(rows).toHaveLength(1);
        const receipt = rows[0];
        if (receipt === undefined) throw new Error('The contact receipt is missing.');
        expect(receipt.status).toBe('sent');
        const inbox = await mailpit<{ readonly messages: readonly MailpitSummary[] }>(
          '/api/v1/messages',
        );
        const messages = inbox.messages.filter(
          ({ MessageID }) => MessageID === `${receipt.id}@cadenway.localhost`,
        );
        expect(messages).toHaveLength(1);
        return messages[0];
      },
      { timeout: 25_000, interval: 250 },
    );
    if (sent === undefined) throw new Error('Mailpit holds no contact message.');
    const delivered = await mailpit<MailpitMessage>(`/api/v1/message/${sent.ID}`);
    const headers = await mailpit<Readonly<Record<string, readonly string[]>>>(
      `/api/v1/message/${sent.ID}/headers`,
    );
    expect(delivered.Subject).toBe('Support · Connexion');
    expect(delivered.From.Address).toBe('no-reply@cadenway.localhost');
    expect(delivered.To).toEqual([{ Name: '', Address: 'support@example.test' }]);
    expect(headers['Reply-To']).toEqual([email]);
    expect(delivered.Text.trim()).toBe(message);
    expect(delivered.HTML).toBe('');
    for (const privateValue of [email, message, key, malformedValue]) {
      expect(lines.join('')).not.toContain(privateValue);
    }
  });

  it('honours accepted Contact receipts after support delivery is disabled', async () => {
    const token = await gatewaySigner.sign('notification-service', {
      actor: { type: 'system', id: 'api-gateway' },
      organizationId: null,
    });
    const key = randomUUID();
    const email = 'camille.receipt@ateliernord.test';
    const rejectedEmail = 'camille.rejected@ateliernord.test';
    const valid = {
      email,
      subject: 'login',
      message: 'Je ne parviens plus à me connecter à mon compte.',
    };
    const contact = (idempotencyKey: string) =>
      request(service().getHttpServer())
        .post('/internal/v1/contact-submissions')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', idempotencyKey);

    await contact(key).send(valid).expect(202);
    const id = await vi.waitFor(
      async () => {
        const result = await service()
          .get(SystemTransactionRunner)
          .run(({ client }) =>
            client.query('select id, status from site_contact_submissions where reply_to = $1', [
              email,
            ]),
          );
        const rows = result.rows as readonly { readonly id: string; readonly status: string }[];
        expect(rows).toHaveLength(1);
        expect(rows[0]?.status).toBe('sent');
        const submission = rows[0];
        if (submission === undefined) throw new Error('The contact submission is missing.');
        return submission.id;
      },
      { timeout: 25_000, interval: 250 },
    );

    await service().close();
    app = undefined;
    vi.stubEnv('SITE_CONTACT_SUPPORT_ADDRESS', undefined);
    app = await startApp();

    const replay = await contact(key).send(valid).expect(202);
    expect(replay.text).toBe('');
    expect(replay.headers['cache-control']).toBe('private, no-store');
    const changed = await contact(key)
      .send({ ...valid, message: `${valid.message} Merci.` })
      .expect(422);
    expect(changed.body).toMatchObject({ code: 'idempotency.key-reused' });
    const rejectedKey = randomUUID();
    const unavailable = await contact(rejectedKey)
      .send({ ...valid, email: rejectedEmail })
      .expect(503);
    expect(unavailable.body).toMatchObject({ code: 'upstream.unavailable' });

    const state = await service()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        const submissions = await client.query(
          'select id, reply_to from site_contact_submissions where reply_to = any($1::text[])',
          [[email, rejectedEmail]],
        );
        const receipts = await client.query(
          'select submission_id from site_contact_receipts where key_hash = any($1::text[])',
          [[key, rejectedKey].map((value) => createHash('sha256').update(value).digest('hex'))],
        );
        const jobs = await client.query(
          "select count(*)::int as total from pgboss.job where name = 'email.send-site-contact' and data->'payload'->>'submissionId' = $1",
          [id],
        );
        return { submissions: submissions.rows, receipts: receipts.rows, jobs: jobs.rows };
      });
    expect(state.submissions).toEqual([{ id, reply_to: email }]);
    expect(state.receipts).toEqual([{ submission_id: id }]);
    expect(state.jobs).toEqual([{ total: 1 }]);
  });
});
