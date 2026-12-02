import { RESTRICTED_EVENT_NAMES as BILLING_RESTRICTED_EVENT_NAMES } from '@cadenway/contracts/events/billing-service';
import {
  RESTRICTED_EVENT_NAMES as IDENTITY_RESTRICTED_EVENT_NAMES,
  SESSION_OPENED_ON_NEW_DEVICE_V1,
  USER_DELETION_CANCELLED_V1,
  USER_DELETION_SCHEDULED_V1,
  USER_EMAIL_CHANGED_V1,
  USER_PASSWORD_CHANGED_V1,
  USER_TWO_STEP_VERIFICATION_CHANGED_V1,
} from '@cadenway/contracts/events/identity-service';
import { INVITATION_ISSUED_V1 } from '@cadenway/contracts/events/organization-service';
import { CONFIG, HealthModule, postgresIndicator } from '@cadenway/nest-common';
import type { PostgresProbe } from '@cadenway/nest-common';
import { DATABASE_POOL, DatabaseModule } from '@cadenway/nest-common/database';
import { JobsModule } from '@cadenway/nest-jobs';
import {
  MessagingConnection,
  MessagingModule,
  messagingHealthIndicator,
} from '@cadenway/nest-messaging';
import type { MessagingModuleOptions } from '@cadenway/nest-messaging';
import { OutboxModule } from '@cadenway/nest-messaging/outbox';
import { Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

import type { AppConfig } from './config/app-config.js';
import { jobQueues } from './config/job-queues.js';
import { ActivityDigestsModule } from './modules/activity-digests/activity-digests.module.js';
import { EmailModule } from './modules/email/email.module.js';
import { SiteFormsModule } from './modules/site-forms/site-forms.module.js';
import { InboxModule } from './modules/inbox/inbox.module.js';
import { NotificationPreferencesModule } from './modules/notification-preferences/notification-preferences.module.js';
import { OrganizationDeletionModule } from './modules/organization-deletion/organization-deletion.module.js';
import { OrganizationLifecycleModule } from './modules/organization-lifecycle/organization-lifecycle.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { RemindersModule } from './modules/reminders/reminders.module.js';
import { QuotaAlertsModule } from './modules/quota-alerts/quota-alerts.module.js';
import { SalesRequestsModule } from './modules/sales-requests/sales-requests.module.js';

/**
 * Class AppModule
 *
 * @description
 * Root module of the service. `createApplication` of `@cadenway/nest-common` wraps it with the
 * logs, the `application/problem+json` errors, the validation pipe, the internal token guard and
 * the other shared formats; this module declares what the service itself depends on. Importing it
 * reads no configuration: every module below is built when the application is created.
 *
 * - `CONFIG` is not provided here: `main.ts` validates the environment once against
 *   `appConfigSchema`, inside `runApplication`, and `createApplication` provides that result
 *   globally (`provideConfig: true`); a test provides its own with `ConfigModule.forValue`.
 *   Importing this module reads no configuration.
 * - `DatabaseModule`: the pool of this service's own database, opened as the application role of
 *   `DATABASE_URL`, the tenant and system transaction runners, and the `Idempotency-Key`
 *   interceptor for the routes marked `@Idempotent()`. The pool closes on shutdown.
 * - `MessagingModule`: the NATS connection of the `notification` user, with the inbox prefix
 *   `_INBOX.notification` the broker requires. The creation waits for the first connection, then
 *   checks that the `EVENTS`, `EVENTS_RESTRICTED` and `EVENTS_DLQ` streams exist: cadenway-ops
 *   creates them (`manageStreams: false`). This service runs the dead-letter worker of the platform
 *   (`deadLetterWorker: true`), because it alone may read `EVENTS_RESTRICTED`: it receives the
 *   delivery advisories of `EVENTS` and `EVENTS_RESTRICTED` in a queue group, reads the message a
 *   consumer gave up on by its sequence and copies it into `EVENTS_DLQ` on
 *   `dlq.<consumer>.<subject>`. The copy of a restricted event keeps its headers only
 *   (`restrictedDeadLetterPayload: 'drop'`, the default of the kit, stated here on purpose): its
 *   body may hold a single-use code or a reset token, which would otherwise stay 30 days in
 *   `EVENTS_DLQ`. `restrictedEvents` lists `RESTRICTED_EVENT_NAMES` of the identity-service events
 *   of `@cadenway/contracts` (`one-time-code.issued.v1`, `password-reset-link.issued.v1`) and of
 *   the billing-service events (`sales-request.submitted.v1`, whose payload holds the requester's
 *   addresses and message): their consumers read `EVENTS_RESTRICTED` on `restricted.<name>`, and
 *   their dead letters keep no body. Inbox publishes redacted
 *   delivery authorization requests and notification-created facts on `EVENTS`.
 * - `OutboxModule`: the outbox writer, the PostgreSQL deduplicator and the relay, which polls
 *   `outbox_events` every second in a system transaction and publishes the pending rows. It runs in
 *   every replica; `for update skip locked` keeps two of them from publishing the same row.
 * - `HealthModule`: `GET /health/live` answers as soon as the process runs; `GET /health/ready`
 *   answers 503 while PostgreSQL or NATS does not answer within 1 second, and from the start of a
 *   shutdown. Both routes are exempt from the internal token, every other route requires it.
 *   `shutdownDelayMs` is 0: nothing that routes to this internal service reads its readiness.
 *   Callers reach it through the Docker DNS of the `internal` network, which keeps returning a
 *   stopping container until it exits, whatever its health (checked on Docker 28.2), and the GitOps
 *   agent only waits for the new container to be healthy before it stops the old one. A delay would
 *   lengthen every stop, under the 10 second default grace period of Docker, without moving any
 *   request away; set it above the probe interval of a proxy if one ever routes on readiness.
 * - `JobsModule`: the durable jobs of `@cadenway/nest-jobs`, on pg-boss in the `pgboss` schema of
 *   this service's own database, as the application role of `DATABASE_URL`, with a pool of two
 *   connections of its own. `src/migrate.ts` provisions the schema and the queues of
 *   `src/config/job-queues.ts` as the migrator role; the start-up fails while they are missing.
 *   Running jobs get 30 seconds to finish at shutdown.
 * - `PlatformModule`: the owner of the kit tables in the migrations of the service.
 * - `EmailModule`: the e-mails that carry a single-use code, the invitation e-mail and the
 *   security e-mails of the account events (`src/modules/email/MODULE.md`).
 *
 * - `OrganizationLifecycleModule` and `OrganizationDeletionModule`: the deletion of organizations,
 *   behind `NOTIFICATION_ORGANIZATION_DELETION_ENABLED` (their `MODULE.md`).
 *
 * Business modules under `src/modules/` are registered here as they are created.
 */
@Module({
  imports: [
    DatabaseModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (config: AppConfig) => ({
        connectionString: config.DATABASE_URL,
        applicationName: 'notification-service',
        idempotency: true,
        transactionMaxAttempts: config.DATABASE_TRANSACTION_MAX_ATTEMPTS,
      }),
    }),
    MessagingModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (config: AppConfig): MessagingModuleOptions => ({
        service: 'notification-service',
        servers: config.NATS_URL,
        user: config.NATS_USER,
        password: config.NATS_PASSWORD,
        manageStreams: false,
        deadLetterWorker: true,
        restrictedDeadLetterPayload: 'drop',
        restrictedEvents: [...IDENTITY_RESTRICTED_EVENT_NAMES, ...BILLING_RESTRICTED_EVENT_NAMES],
        deadLetterPayloadDropEvents: [
          INVITATION_ISSUED_V1,
          SESSION_OPENED_ON_NEW_DEVICE_V1,
          USER_DELETION_CANCELLED_V1,
          USER_DELETION_SCHEDULED_V1,
          USER_EMAIL_CHANGED_V1,
          USER_PASSWORD_CHANGED_V1,
          USER_TWO_STEP_VERIFICATION_CHANGED_V1,
        ],
      }),
    }),
    OutboxModule.forRoot(),
    JobsModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (config: AppConfig) => ({
        connection: { connectionString: config.DATABASE_URL },
        queues: jobQueues,
      }),
    }),
    HealthModule.forRootAsync({
      inject: [DATABASE_POOL, MessagingConnection],
      useFactory: (pool: PostgresProbe, connection: MessagingConnection) => ({
        indicators: [postgresIndicator(pool), messagingHealthIndicator(connection)],
        shutdownDelayMs: 0,
      }),
    }),
    PlatformModule,
    EmailModule,
    SiteFormsModule,
    NotificationPreferencesModule,
    ActivityDigestsModule,
    InboxModule,
    RemindersModule,
    QuotaAlertsModule,
    SalesRequestsModule,
    OrganizationLifecycleModule,
    OrganizationDeletionModule,
  ],
})
export class AppModule {
  // #region Methods
  /** Applies the automation command's cache and parser policy before Nest routes requests. */
  public static registerAutomationNotificationPrivacy(
    app: Pick<NestExpressApplication, 'use'>,
  ): void {
    InboxModule.registerAutomationNotificationPrivacy(app);
  }

  /** Applies the cache policy for Site routes before the application starts listening. */
  public static registerSitePrivacy(
    app: Parameters<typeof SiteFormsModule.registerRequestPrivacy>[0],
  ): void {
    SiteFormsModule.registerRequestPrivacy(app);
  }
  // #endregion
}
