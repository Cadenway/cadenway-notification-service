import {
  baseConfigShape,
  internalTokenSignerConfigShape,
  internalTokenVerifierConfigShape,
} from '@cadenway/nest-common';
import type {
  BaseConfig,
  InternalTokenSignerConfig,
  InternalTokenVerifierConfig,
} from '@cadenway/nest-common';
import { databaseConfigShape } from '@cadenway/nest-common/database';
import type { DatabaseConfig } from '@cadenway/nest-common/database';
import { messagingConfigShape } from '@cadenway/nest-messaging';
import type { MessagingConfig } from '@cadenway/nest-messaging';
import { z } from 'zod';

/**
 * Type AppConfig
 *
 * @description
 * Variables the running service reads, validated when the application is created: by `loadConfig`
 * in `main.ts` for the options of `createApplication`, and by `ConfigModule` for the providers that
 * inject `CONFIG`.
 *
 * - `NODE_ENV`, `PORT`, `LOG_LEVEL`, `LOG_PRETTY`: `baseConfigShape` of `@cadenway/nest-common`;
 *   `PORT` is required, the others default to `production`, `info` and `false`.
 * - `DATABASE_URL`: the application role of this service's own database (`notification_app`),
 *   subject to row-level security and holding no DDL right.
 * - `DATABASE_TRANSACTION_MAX_ATTEMPTS`: total attempts for retryable database transactions.
 *   The kit defaults to three attempts and accepts one to disable retries.
 * - `NATS_URL`, `NATS_USER`, `NATS_PASSWORD`: `messagingConfigShape` of `@cadenway/nest-messaging`.
 *   `NATS_URL` is required; the user (`notification`) and its password are optional for the kit,
 *   which accepts an anonymous local broker, but every broker of Cadenway refuses a connection
 *   without them.
 * - `INTERNAL_TOKEN_AUDIENCE` and `INTERNAL_TOKEN_TRUSTED_ISSUERS`: the `aud` this service accepts
 *   and the public keys of the backends allowed to call it.
 * - `IDENTITY_SERVICE_URL` and `INTERNAL_TOKEN_PRIVATE_JWK`: configure both to bind the Identity
 *   recipient reader. Both absent keeps activity email dormant. The issuer is `notification-service`.
 * - `ORGANIZATION_SERVICE_URL`: enables quota recipient verification when Identity delivery is configured.
 * - `QUOTA_ALERTS_V2_ENABLED`: `true` adds the `quota.threshold-reached.v2` consumer, which also
 *   alerts on the monthly API call and automation run allowances, beside the v1 one. Defaults to
 *   `false`. It takes effect only where quota alerts run (Organization and Identity configured).
 * - `NOTIFICATION_ORGANIZATION_DELETION_ENABLED`: `true` consumes the deletion events of
 *   organization-service (`organization.deletion-scheduled.v1`, `organization.deletion-cancelled.v1`
 *   and `organization.deleted.v1`), e-mails the owner at each step, pauses reminders and digests
 *   while a deletion is pending, erases the data of a deleted organization, drops every later event
 *   of it and recovers missed deletions from the tombstone export of organization-service. Defaults
 *   to `false`; requires `IDENTITY_SERVICE_URL`, `ORGANIZATION_SERVICE_URL` and
 *   `INTERNAL_TOKEN_PRIVATE_JWK`.
 * - `SIGN_IN_PROVIDER_EMAILS_ENABLED`: `true` consumes `user.sign-in-provider-linked.v1` and
 *   `user.sign-in-provider-unlinked.v1` of identity-service and sends their security e-mails.
 *   Defaults to `false`: the two consumers exist only once cadenway-ops grants them.
 * - `TASK_SERVICE_URL`: enables live Task authority checks for automation notices when the
 *   Notification signer is configured and Task trusts its public key.
 *
 * - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` and `WEB_APP_URL`: the
 *   outgoing e-mail, see `EmailConfig`.
 * - `SITE_CONTACT_SUPPORT_ADDRESS` and `SALES_CONTACT_EMAIL`: optional mailboxes that enable the
 *   public contact form and the Enterprise sales request e-mail, see `EmailConfig`.
 *
 * `OTEL_EXPORTER_OTLP_ENDPOINT` is read by `telemetry.ts`, before the application exists.
 *
 */
export type AppConfig = BaseConfig &
  DatabaseConfig &
  MessagingConfig &
  InternalTokenVerifierConfig &
  Partial<Pick<InternalTokenSignerConfig, 'INTERNAL_TOKEN_PRIVATE_JWK'>> &
  EmailConfig & {
    readonly IDENTITY_SERVICE_URL?: string;
    readonly ORGANIZATION_SERVICE_URL?: string;
    readonly TASK_SERVICE_URL?: string;
    readonly QUOTA_ALERTS_V2_ENABLED: boolean;
    readonly NOTIFICATION_ORGANIZATION_DELETION_ENABLED: boolean;
    readonly SIGN_IN_PROVIDER_EMAILS_ENABLED: boolean;
  };

/**
 * Interface EmailConfig
 *
 * @description
 * Variables of the outgoing e-mail. cadenway-ops passes the account of the e-mail provider on a
 * server (`docs/service-environment.md` there); locally they point at Mailpit, which asks for no
 * account. None of them is ever logged.
 */
export interface EmailConfig {
  // #region Properties
  /**
   * Property SMTP_HOST
   *
   * @description
   * Host name of the SMTP server: `localhost` for the Mailpit of `compose.dev.yaml`, `mailpit` in
   * the stack of cadenway-ops, the relay of the provider on a server.
   *
   * @type {string}
   * @readonly
   */
  readonly SMTP_HOST: string;

  /**
   * Property SMTP_PORT
   *
   * @description
   * Port of the SMTP server, from 1 to 65535. Port 465 opens the connection in TLS; any other port
   * starts in clear and upgrades with STARTTLS when the server offers it, which is required as
   * soon as an account is set.
   *
   * @type {number}
   * @readonly
   */
  readonly SMTP_PORT: number;

  /** Allows the unauthenticated, local Mailpit transport during development and tests. */
  readonly SMTP_ALLOW_INSECURE_LOCAL: boolean;

  /**
   * Property SMTP_USER
   *
   * @description
   * Account on the SMTP server; unset (or empty) for a server that asks for none, such as Mailpit.
   * Set together with `SMTP_PASSWORD`.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly SMTP_USER?: string;

  /**
   * Property SMTP_PASSWORD
   *
   * @description
   * Password of `SMTP_USER`. A secret, kept in cadenway-ops and never logged.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly SMTP_PASSWORD?: string;

  /**
   * Property MAIL_FROM
   *
   * @description
   * Sender address of every e-mail, shown as `Cadenway <MAIL_FROM>`; its domain also names the
   * `Message-ID` of each e-mail.
   *
   * @type {string}
   * @readonly
   */
  readonly MAIL_FROM: string;

  /**
   * Property WEB_APP_URL
   *
   * @description
   * Origin of the web application, without a trailing slash, from which the links of the e-mails
   * are built: the manage-notifications page of `List-Unsubscribe` and the buttons of the
   * templates. `deploy/compose.yaml` builds it from the `PUBLIC_SCHEME` and `DOMAIN` of each
   * environment; unset, it is `http://app.cadenway.localhost`, the web application of the local
   * stack of cadenway-ops.
   *
   * @type {string}
   * @readonly
   */
  readonly WEB_APP_URL: string;

  /** Server-controlled mailbox for the public contact form, when the form is enabled. */
  readonly SITE_CONTACT_SUPPORT_ADDRESS?: string;

  /**
   * Property SALES_CONTACT_EMAIL
   *
   * @description
   * Mailbox of the sales team that receives each Enterprise sales request of billing-service
   * (`sales-request.submitted.v1`). Unset (or empty), the sales request consumer and its send
   * worker are not started: nothing is read from `EVENTS_RESTRICTED` for it and no request is kept.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly SALES_CONTACT_EMAIL?: string;
  // #endregion
}

/**
 * Constant LOCAL_WEB_APP_URL
 *
 * @description
 * Origin of the web application of the local stack of cadenway-ops (`PUBLIC_SCHEME=http`,
 * `DOMAIN=cadenway.localhost`), the value of `WEB_APP_URL` when it is not set. Every environment
 * of cadenway-ops sets the variable through `deploy/compose.yaml`.
 *
 * @type {string}
 */
const LOCAL_WEB_APP_URL: string = 'http://app.cadenway.localhost';

/** Accepts a service origin without credentials, a path, query or fragment. */
function serviceOrigin(service: 'Identity' | 'Organization' | 'Task'): z.ZodType<string> {
  return z
    .url({ protocol: /^https?$/u, error: `Expected the http:// or https:// origin of ${service}.` })
    .transform((value, context) => {
      const url = new URL(value);
      if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        context.addIssue({ code: 'custom', message: `Expected the origin of ${service}.` });
        return z.NEVER;
      }
      return url.origin;
    });
}

/**
 * Constant appConfigSchema
 *
 * @description
 * Zod schema of `AppConfig`, composed from the shapes of `@cadenway/nest-common` and
 * `@cadenway/nest-messaging` so the names, defaults and validation stay those of the kit, and from
 * the variables of the outgoing e-mail. A missing or invalid variable makes `loadConfig` throw a
 * `ConfigError` that names it without printing its value. An empty variable counts as unset, so
 * the empty `SMTP_USER` and `SMTP_PASSWORD` of `.env.example` mean "no account"; the two are set
 * together or not at all.
 *
 * @type {z.ZodType<AppConfig>}
 */
export const appConfigSchema: z.ZodType<AppConfig> = z
  .object({
    ...baseConfigShape,
    ...databaseConfigShape,
    ...messagingConfigShape,
    ...internalTokenVerifierConfigShape,
    INTERNAL_TOKEN_PRIVATE_JWK:
      internalTokenSignerConfigShape.INTERNAL_TOKEN_PRIVATE_JWK.optional(),
    IDENTITY_SERVICE_URL: serviceOrigin('Identity').optional(),
    ORGANIZATION_SERVICE_URL: serviceOrigin('Organization').optional(),
    TASK_SERVICE_URL: serviceOrigin('Task').optional(),
    QUOTA_ALERTS_V2_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    NOTIFICATION_ORGANIZATION_DELETION_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SIGN_IN_PROVIDER_EMAILS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().min(1).max(65_535),
    SMTP_ALLOW_INSECURE_LOCAL: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    MAIL_FROM: z.email({ error: 'Expected the sender e-mail address.' }),
    SITE_CONTACT_SUPPORT_ADDRESS: z
      .email({ error: 'Expected the support e-mail address.' })
      .optional(),
    SALES_CONTACT_EMAIL: z.email({ error: 'Expected the sales team e-mail address.' }).optional(),
    WEB_APP_URL: z
      .url({ protocol: /^https?$/u, error: 'Expected the http:// or https:// origin of the app.' })
      .default(LOCAL_WEB_APP_URL)
      .transform((url) => url.replace(/\/+$/u, '')),
  })
  .superRefine((config, context) => {
    const hasOutboundOrigin =
      config.IDENTITY_SERVICE_URL !== undefined || config.TASK_SERVICE_URL !== undefined;
    if (hasOutboundOrigin !== (config.INTERNAL_TOKEN_PRIVATE_JWK !== undefined)) {
      context.addIssue({
        code: 'custom',
        path: [hasOutboundOrigin ? 'INTERNAL_TOKEN_PRIVATE_JWK' : 'IDENTITY_SERVICE_URL'],
        message:
          'INTERNAL_TOKEN_PRIVATE_JWK requires IDENTITY_SERVICE_URL or TASK_SERVICE_URL, and each origin requires the signer.',
      });
    }
    if ((config.SMTP_USER === undefined) !== (config.SMTP_PASSWORD === undefined)) {
      context.addIssue({
        code: 'custom',
        path: [config.SMTP_USER === undefined ? 'SMTP_USER' : 'SMTP_PASSWORD'],
        message: 'SMTP_USER and SMTP_PASSWORD are set together or not at all.',
      });
    }
    if (
      config.SMTP_ALLOW_INSECURE_LOCAL &&
      (config.NODE_ENV === 'production' ||
        !['localhost', '127.0.0.1', '::1', 'mailpit'].includes(config.SMTP_HOST) ||
        config.SMTP_USER !== undefined ||
        config.SMTP_PASSWORD !== undefined ||
        config.SMTP_PORT === 465)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['SMTP_ALLOW_INSECURE_LOCAL'],
        message: 'Unencrypted SMTP is only available for an unauthenticated local test relay.',
      });
    }
    if (
      config.NOTIFICATION_ORGANIZATION_DELETION_ENABLED &&
      (config.ORGANIZATION_SERVICE_URL === undefined || config.IDENTITY_SERVICE_URL === undefined)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['NOTIFICATION_ORGANIZATION_DELETION_ENABLED'],
        message:
          'The deletion of organizations requires ORGANIZATION_SERVICE_URL, IDENTITY_SERVICE_URL and INTERNAL_TOKEN_PRIVATE_JWK.',
      });
    }
    if (config.ORGANIZATION_SERVICE_URL && !config.IDENTITY_SERVICE_URL) {
      context.addIssue({
        code: 'custom',
        path: ['ORGANIZATION_SERVICE_URL'],
        message:
          'Quota recipient delivery also requires IDENTITY_SERVICE_URL and INTERNAL_TOKEN_PRIVATE_JWK.',
      });
    }
  });

/**
 * Interface MigrationConfig
 *
 * @description
 * Variable the one-off migration container reads (`node dist/migrate.js`). The running service
 * never reads it: only the migrator role may change the structure of the database.
 */
export interface MigrationConfig {
  // #region Properties
  /**
   * Property MIGRATION_DATABASE_URL
   *
   * @description
   * Connection string of the migrator role (`notification_migrator`), which owns the tables and
   * runs the DDL. A secret; cadenway-ops passes it from
   * `NOTIFICATION_SERVICE_MIGRATION_DATABASE_URL`.
   *
   * @type {string}
   * @readonly
   */
  readonly MIGRATION_DATABASE_URL: string;
  // #endregion
}

/**
 * Constant migrationConfigSchema
 *
 * @description
 * Zod schema of `MigrationConfig`: a `postgres://` or `postgresql://` URL, like `DATABASE_URL`.
 *
 * @type {z.ZodType<MigrationConfig>}
 */
export const migrationConfigSchema: z.ZodType<MigrationConfig> = z.object({
  MIGRATION_DATABASE_URL: z.url({
    protocol: /^postgres(?:ql)?$/u,
    error: 'Expected the postgres:// URL of the migrator role.',
  }),
});
