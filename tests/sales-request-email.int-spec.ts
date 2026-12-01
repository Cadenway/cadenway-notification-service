import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { eventSchemas } from '@cadenway/contracts/events/billing-service';
import type { SalesRequestSubmittedV1 } from '@cadenway/contracts/events/billing-service';
import { createApplication, loadConfig, runWithOrganizationContext } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import { EraseSalesRequestsHandler } from '../src/modules/sales-requests/presentation/jobs/handlers/retention/erase-sales-requests.handler.js';

// The sales request e-mail end to end, on the dependencies of compose.dev.yaml started as a
// throwaway Compose project on free ports: PostgreSQL with the two roles of cadenway-ops, NATS with
// its authorization (`billing` publishes the restricted sales requests, `notification` alone reads
// them) and its three streams, and a disposable Mailpit. The service runs as main.ts assembles it.

/** Compose file of the development dependencies. */
const composeFile: string = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));

/** Throwaway project name, apart from the dev stack and from the other integration specs. */
const project = `cadenway-notification-service-sales-test-${String(process.pid)}`;

/** Durable consumer of the handler, as the kit names it. */
const consumer = 'notification-service__email-sales-request';

/** Subject billing-service publishes the restricted event on. */
const subject = 'restricted.sales-request.submitted.v1';

/** The NATS user of billing-service, the publisher of the sales requests. */
const billing = { NATS_USER: 'billing', NATS_PASSWORD: 'billing' } as const;

/** The sales mailbox of the configuration. */
const salesAddress = 'sales@cadenway.localhost';

/** Atelier Nord, the organization of the mockup, and another one. */
const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const otherOrganizationId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b99';

/** Camille Martin (CM), the owner of Atelier Nord who asks. */
const camilleMartin = {
  id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  email: 'camille.martin@ateliernord.fr',
} as const;

/** The free text of the request, which no log line may carry. */
const requestMessage = 'Sprint 14 goes to every team of Atelier Nord. Can we talk about SSO?';

/** Host port of NATS, fixed for the run. */
let natsHostPort = '0';

/** Base URL of the HTTP API of Mailpit. */
let mailpitUrl = '';

/** Host port of the SMTP side of Mailpit. */
let mailpitSmtpPort = '';

/** Runs `docker compose` on the throwaway project. */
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

/** Runs the NATS command line of the `nats-streams` container, as `admin` or as another user. */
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

/** Finds a port of the loopback interface that nothing listens on. */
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

/** Reads the published host port of a service of the project. */
function hostPort(service: string, port: string): string {
  return compose('port', service, port).trim().split(':').at(-1) ?? '';
}

/** A `sales-request.submitted.v1` event of Atelier Nord, checked against the contract schema. */
function salesRequest(overrides: Partial<SalesRequestSubmittedV1> = {}): SalesRequestSubmittedV1 {
  return eventSchemas['sales-request.submitted.v1'].parse({
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    organizationId: atelierNordId,
    actor: { type: 'user', id: camilleMartin.id },
    version: 1,
    salesRequestId: randomUUID(),
    plan: 'enterprise',
    currentPlan: 'team',
    seatQuantity: 25,
    seatsInUse: 18,
    teamSize: 40,
    message: requestMessage,
    contactEmail: 'achats@ateliernord.fr',
    requesterEmail: camilleMartin.email,
    ...overrides,
  });
}

/** Publishes a body as billing-service does: as the `billing` user, into `EVENTS_RESTRICTED`. */
function publishAsBilling(body: string, messageId: string): void {
  nats(
    billing,
    '--inbox-prefix',
    '_INBOX.billing',
    'pub',
    '--jetstream',
    '--header',
    `Nats-Msg-Id:${messageId}`,
    '--header',
    'Cadenway-Event-Name:sales-request.submitted.v1',
    subject,
    body,
  );
}

/** Reads the pending and unacknowledged counts of the consumer. */
function consumerCounts(): { readonly pending: number; readonly acknowledging: number } {
  const info = JSON.parse(
    nats(null, 'consumer', 'info', 'EVENTS_RESTRICTED', consumer, '--json'),
  ) as { readonly num_pending: number; readonly num_ack_pending: number };
  return { pending: info.num_pending, acknowledging: info.num_ack_pending };
}

/** Waits until the consumer of the handler has acknowledged every message of its stream. */
async function waitUntilHandled(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(consumerCounts()).toEqual({ pending: 0, acknowledging: 0 });
    },
    { timeout: 30_000, interval: 250 },
  );
}

/** Reads the last dead letter stored under a subject of `EVENTS_DLQ`, as an operator would. */
function lastDeadLetter(dlqSubject: string): {
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
} {
  const message = JSON.parse(
    nats(null, 'stream', 'get', 'EVENTS_DLQ', '--last-for', dlqSubject, '--json'),
  ) as { readonly hdrs?: string; readonly data?: string };
  const headerLines = Buffer.from(message.hdrs ?? '', 'base64')
    .toString('utf8')
    .split('\r\n')
    .slice(1)
    .filter((line) => line.includes(':'));
  return {
    headers: Object.fromEntries(
      headerLines.map((line) => [
        line.slice(0, line.indexOf(':')),
        line.slice(line.indexOf(':') + 1).trim(),
      ]),
    ),
    body: Buffer.from(message.data ?? '', 'base64').toString('utf8'),
  };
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
  readonly ReplyTo: readonly { readonly Name: string; readonly Address: string }[];
  readonly Text: string;
  readonly HTML: string;
}

/** Reads a route of the HTTP API of Mailpit. */
async function mailpit<TBody>(path: string): Promise<TBody> {
  const response = await fetch(`${mailpitUrl}${path}`);
  expect(response.status).toBe(200);
  return (await response.json()) as TBody;
}

/** Waits until Mailpit holds a number of messages, newest first. */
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

/** A row of `sales_request_emails`, as the system runner reads it. */
interface SalesRequestRow {
  readonly id: string;
  readonly status: string;
  readonly settled: boolean;
}

describe('sales request e-mails', () => {
  const lines: string[] = [];
  let app: NestExpressApplication | undefined;

  /** The running application. */
  function service(): NestExpressApplication {
    if (app === undefined) throw new Error('The application did not start.');
    return app;
  }

  /** Starts the application with the current environment. */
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

  /** Reads the rows of an event, across organizations. */
  async function rowsOf(eventId: string): Promise<readonly SalesRequestRow[]> {
    return service()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        const result = await client.query(
          `select id, status, settled_at is not null as settled
             from sales_request_emails
            where event_id = $1`,
          [eventId],
        );
        return result.rows as SalesRequestRow[];
      });
  }

  /** Waits until the job of an event has settled its row. */
  async function waitUntilSettled(eventId: string): Promise<readonly SalesRequestRow[]> {
    return vi.waitFor(
      async () => {
        const rows = await rowsOf(eventId);
        expect(rows.map((row) => row.status)).toEqual(['sent']);
        return rows;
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
    vi.stubEnv(
      'INTERNAL_TOKEN_TRUSTED_ISSUERS',
      '{"api-gateway":[{"kty":"OKP","crv":"Ed25519","x":"MVZQc5h6AXxnMpaBTaYw5kI-yWWawl6zp8Srhuf5NK0","kid":"local-placeholder"}]}',
    );
    vi.stubEnv('INTERNAL_TOKEN_PRIVATE_JWK', '');
    vi.stubEnv('IDENTITY_SERVICE_URL', '');
    vi.stubEnv('SMTP_HOST', '127.0.0.1');
    vi.stubEnv('SMTP_ALLOW_INSECURE_LOCAL', 'true');
    mailpitSmtpPort = hostPort('mailpit', '1025');
    vi.stubEnv('SMTP_PORT', mailpitSmtpPort);
    vi.stubEnv('MAIL_FROM', 'no-reply@cadenway.localhost');
    vi.stubEnv('SALES_CONTACT_EMAIL', salesAddress);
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

  /** The request of the first spec, delivered again by a later one. */
  const first = salesRequest();

  it('e-mails a restricted request published as billing to the sales mailbox, answering the contact address', async () => {
    publishAsBilling(JSON.stringify(first), first.id);

    const [summary] = await waitForMessages(1);
    if (summary === undefined) throw new Error('Mailpit holds no message.');
    const message = await mailpit<MailpitMessage>(`/api/v1/message/${summary.ID}`);
    const headers = await mailpit<Readonly<Record<string, readonly string[]>>>(
      `/api/v1/message/${summary.ID}/headers`,
    );

    expect(message.Subject).toBe('New sales request for the enterprise plan');
    expect(message.From).toEqual({ Name: 'Cadenway', Address: 'no-reply@cadenway.localhost' });
    expect(message.To).toEqual([{ Name: '', Address: salesAddress }]);
    expect(message.ReplyTo).toEqual([{ Name: '', Address: 'achats@ateliernord.fr' }]);
    expect(message.Text).toContain(`Organization: ${atelierNordId}`);
    expect(message.Text).toContain(`Sales request: ${first.salesRequestId}`);
    expect(message.Text).toContain(`Event: ${first.id}, version 1, occurred at `);
    expect(message.Text).toContain(`Requested by: user ${camilleMartin.id}`);
    expect(message.Text).toContain('Seats billed: 25');
    expect(message.Text).toContain('Expected team size: 40');
    expect(message.Text).toContain(`Account address: ${camilleMartin.email}`);
    expect(message.Text).toContain(requestMessage);
    expect(message.HTML).toContain(requestMessage);
    expect(headers).not.toHaveProperty('List-Unsubscribe');

    const rows = await waitUntilSettled(first.id);
    expect(rows).toEqual([{ id: expect.any(String) as string, status: 'sent', settled: true }]);
    expect(message.MessageID).toBe(`sales-${rows[0]?.id ?? ''}@cadenway.localhost`);
  });

  it('sends one e-mail when the same event is delivered again', async () => {
    // A new Nats-Msg-Id, so the broker stores it again and the consumer receives it again.
    publishAsBilling(JSON.stringify(first), randomUUID());
    await waitUntilHandled();

    expect(await waitForMessages(1)).toHaveLength(1);
    expect(await rowsOf(first.id)).toHaveLength(1);
  });

  it('answers the account address when the requester gave no contact address', async () => {
    const request = salesRequest({ contactEmail: null, message: null, teamSize: null });

    publishAsBilling(JSON.stringify(request), request.id);

    const [latest] = await waitForMessages(2);
    const message = await mailpit<MailpitMessage>(`/api/v1/message/${latest?.ID ?? ''}`);
    expect(message.ReplyTo).toEqual([{ Name: '', Address: camilleMartin.email }]);
    expect(message.Text).toContain('Contact address: Not given');
    await waitUntilSettled(request.id);
  });

  it('terminates an invalid payload into a dead letter without its body, and records nothing', async () => {
    const invalid = { ...salesRequest(), crmId: 'not-in-the-contract' };

    publishAsBilling(JSON.stringify(invalid), invalid.id);
    await waitUntilHandled();

    const deadLetter = await vi.waitFor(() => lastDeadLetter(`dlq.${consumer}.${subject}`), {
      timeout: 15_000,
      interval: 500,
    });
    expect(deadLetter.headers).toMatchObject({ 'Cadenway-Dead-Letter-Consumer': consumer });
    expect(deadLetter.body).toBe('');
    expect(await rowsOf(invalid.id)).toEqual([]);
    expect(await waitForMessages(2)).toHaveLength(2);
  });

  it('keeps the requests of an organization out of the tenant transactions of another', async () => {
    const seen = await runWithOrganizationContext(
      {
        organizationId: otherOrganizationId,
        actor: { type: 'system', id: null },
        role: null,
        scopes: [],
      },
      () =>
        service()
          .get(TenantTransactionRunner)
          .run(async ({ client }) => {
            const result = await client.query(
              'select count(*)::int as total from sales_request_emails',
            );
            return (result.rows[0] as { readonly total: number }).total;
          }),
    );
    expect(seen).toBe(0);
  });

  /** Reads the delivery state, failure code and job link of the row of an event. */
  async function stateOf(
    eventId: string,
  ): Promise<{ readonly status: string; readonly failure_code: string | null } | undefined> {
    return service()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        const result = await client.query(
          'select status, failure_code from sales_request_emails where event_id = $1',
          [eventId],
        );
        return result.rows[0] as
          { readonly status: string; readonly failure_code: string | null } | undefined;
      });
  }

  /**
   * Inserts a request of Atelier Nord in a delivery state, recorded some time ago, as the system
   * runner, and returns the id of its event.
   */
  async function insertRequest(
    status: 'pending' | 'sending',
    age: string,
    jobId: string | null,
  ): Promise<string> {
    const eventId = randomUUID();
    await service()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        await client.query(
          `insert into sales_request_emails
             (organization_id, event_id, event_version, sales_request_id, requester_type,
              requester_id, submitted_at, plan, current_plan, seats_in_use, job_id, status,
              sending_at, created_at)
           values ($1, $2, 1, $3, 'user', $4, now() - $5::interval, 'enterprise', 'team', 18,
                   $6, $7, case when $7 = 'sending' then now() end, now() - $5::interval)`,
          [atelierNordId, eventId, randomUUID(), camilleMartin.id, age, jobId, status],
        );
      });
    return eventId;
  }

  /** Inserts a job of the send queue in a pg-boss state, never due before tomorrow. */
  async function insertJob(state: 'retry' | 'active' | 'failed'): Promise<string> {
    return service()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        const result = await client.query(
          `insert into pgboss.job (id, name, state, data, start_after)
           values (gen_random_uuid(), 'email.send-sales-request', $1, '{}'::jsonb,
                   now() + interval '1 day')
           returning id`,
          [state],
        );
        return (result.rows[0] as { readonly id: string }).id;
      });
  }

  /** Runs one sweep of `sales-request.erase` as its schedule would. */
  async function sweep(): Promise<void> {
    await service().get(EraseSalesRequestsHandler).handle({
      id: randomUUID(),
      queue: 'sales-request.erase',
      payload: null,
      organizationId: null,
      attempt: 1,
      signal: new AbortController().signal,
    });
  }

  it('keeps the job of each delivery with its row', async () => {
    const jobs = await service()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        const result = await client.query(
          `select j.name, j.state
             from sales_request_emails r
             join pgboss.job j on j.name = 'email.send-sales-request' and j.id = r.job_id
            where r.event_id = $1`,
          [first.id],
        );
        return result.rows as readonly { readonly name: string; readonly state: string }[];
      });
    expect(jobs).toEqual([{ name: 'email.send-sales-request', state: 'completed' }]);
  });

  it('settles only the deliveries whose job can no longer run, then erases 30 days after the outcome', async () => {
    const stranded = await insertRequest('pending', '49 hours', randomUUID());
    const retrying = await insertRequest('pending', '49 hours', await insertJob('retry'));
    const running = await insertRequest('sending', '1 hour', await insertJob('active'));
    const abandoned = await insertRequest('sending', '1 hour', await insertJob('failed'));
    await service()
      .get(SystemTransactionRunner)
      .run(async ({ client }) => {
        // The first request was e-mailed 31 days ago.
        await client.query(
          `update sales_request_emails set settled_at = now() - interval '31 days' where event_id = $1`,
          [first.id],
        );
      });

    await sweep();

    expect(await rowsOf(first.id)).toEqual([]);
    expect(await stateOf(stranded)).toEqual({ status: 'failed', failure_code: 'job-ended' });
    expect(await stateOf(retrying)).toEqual({ status: 'pending', failure_code: null });
    expect(await stateOf(running)).toEqual({ status: 'sending', failure_code: null });
    expect(await stateOf(abandoned)).toEqual({
      status: 'unconfirmed',
      failure_code: 'unconfirmed',
    });
  });

  it('does not send again a request an earlier attempt claimed and never settled', async () => {
    const eventId = await insertRequest('sending', '5 minutes', null);
    const [row] = await rowsOf(eventId);
    if (row === undefined) throw new Error('The claimed request is missing.');

    await runWithOrganizationContext(
      {
        organizationId: atelierNordId,
        actor: { type: 'system', id: null },
        role: null,
        scopes: [],
      },
      () =>
        service()
          .get(TenantTransactionRunner)
          .run(async (scope) => {
            await service().get(JobsService).enqueue(
              scope,
              'email.send-sales-request',
              { deliveryId: row.id },
              {
                occurrenceKey: row.id,
              },
            );
          }),
    );

    await vi.waitFor(
      async () => {
        expect(await stateOf(eventId)).toEqual({
          status: 'unconfirmed',
          failure_code: 'unconfirmed',
        });
      },
      { timeout: 30_000, interval: 250 },
    );
    expect(await waitForMessages(2)).toHaveLength(2);
  });

  it('never writes an address or the message of a request in a log line', () => {
    const logs = lines.join('\n');
    expect(logs).not.toContain('achats@ateliernord.fr');
    expect(logs).not.toContain(camilleMartin.email);
    expect(logs).not.toContain(salesAddress);
    expect(logs).not.toContain(requestMessage);
  });

  it('settles unconfirmed, without sending again, an e-mail a relay dropped after DATA', async () => {
    // A loopback relay that takes the whole message and closes before the final 250: whether it
    // delivered the e-mail is unknown, so the delivery must not be retried.
    const received: string[] = [];
    const relay = createServer((socket) => {
      let data = false;
      let buffer = '';
      socket.write('220 relay.test ESMTP\r\n');
      socket.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('latin1');
        if (data) {
          if (buffer.includes('\r\n.\r\n')) {
            received.push('message');
            socket.destroy();
          }
          return;
        }
        let end = buffer.indexOf('\r\n');
        while (end >= 0) {
          const line = buffer.slice(0, end).toUpperCase();
          buffer = buffer.slice(end + 2);
          if (line.startsWith('EHLO') || line.startsWith('HELO'))
            socket.write('250 relay.test\r\n');
          else if (line.startsWith('MAIL') || line.startsWith('RCPT')) socket.write('250 OK\r\n');
          else if (line.startsWith('DATA')) {
            data = true;
            socket.write('354 Go ahead\r\n');
            return;
          } else if (line.startsWith('QUIT')) socket.end('221 Bye\r\n');
          else socket.write('502 Not implemented\r\n');
          end = buffer.indexOf('\r\n');
        }
      });
    });
    await new Promise<void>((resolve) => relay.listen(0, '127.0.0.1', resolve));
    const address = relay.address();
    if (address === null || typeof address === 'string') throw new Error('The relay has no port.');

    try {
      await service().close();
      app = undefined;
      vi.stubEnv('SMTP_PORT', String(address.port));
      app = await startApp();
      const request = salesRequest();

      publishAsBilling(JSON.stringify(request), request.id);

      await vi.waitFor(
        async () => {
          expect((await stateOf(request.id))?.status).toBe('unconfirmed');
        },
        { timeout: 30_000, interval: 250 },
      );
      expect((await stateOf(request.id))?.failure_code).toMatch(/^code E[A-Z]+/u);
      // The job completed: pg-boss will not run it again.
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      expect(received).toEqual(['message']);
    } finally {
      await service().close();
      app = undefined;
      await new Promise<void>((resolve) => {
        relay.close(() => {
          resolve();
        });
      });
      vi.stubEnv('SMTP_PORT', mailpitSmtpPort);
      app = await startApp();
    }
  });

  it('reads nothing and keeps no request once the sales mailbox is not configured', async () => {
    await service().close();
    app = undefined;
    vi.stubEnv('SALES_CONTACT_EMAIL', '');
    app = await startApp();
    const request = salesRequest();

    publishAsBilling(JSON.stringify(request), request.id);
    await new Promise((resolve) => setTimeout(resolve, 3_000));

    expect(consumerCounts().pending).toBe(1);
    expect(await rowsOf(request.id)).toEqual([]);
    expect(await waitForMessages(2)).toHaveLength(2);
  });
});
