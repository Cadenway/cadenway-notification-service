import type { JobQueueDeclaration } from '@cadenway/nest-jobs';

/** Delivers one previously accepted Contact submission by its UUID. */
export const SEND_SITE_CONTACT_EMAIL_QUEUE = 'email.send-site-contact';

/** Attempts before the Contact delivery is marked failed and dead-lettered. */
export const SEND_SITE_CONTACT_EMAIL_MAX_ATTEMPTS = 5;

/** System sweep for expired Contact receipts and pending submissions whose original jobs vanished. */
export const RECOVER_SITE_CONTACT_QUEUE = 'site.recover-contact';

/** Checks a bounded batch of eligible Contact submissions at most every 15 minutes. */
export const RECOVER_SITE_CONTACT_CRON = '*/15 * * * *';

/**
 * Constant SEND_CODE_EMAIL_QUEUE
 *
 * @description
 * Queue of the e-mails that carry a single-use code (address confirmation, sign-in). One job per
 * e-mail, whose payload is the id of its row in `code_email_deliveries` and whose occurrence key
 * is that same id, so the same e-mail is never enqueued twice.
 *
 * @type {string}
 */
export const SEND_CODE_EMAIL_QUEUE: string = 'email.send-code';

/** Keeps reauthentication deliveries on a worker that knows their template during rollouts. */
export const SEND_REAUTHENTICATION_CODE_EMAIL_QUEUE = 'email.send-reauthentication-code';

/**
 * Constant SEND_CODE_EMAIL_MAX_ATTEMPTS
 *
 * @description
 * Attempts a code e-mail gets, the first one included: `retryLimit + 1` of its queue. The handler
 * marks the delivery `failed` when the last one fails.
 *
 * @type {number}
 */
export const SEND_CODE_EMAIL_MAX_ATTEMPTS: number = 5;

/**
 * Constant EXPIRE_CODE_EMAILS_QUEUE
 *
 * @description
 * Queue of the sweep that settles the code e-mails whose code expired before they could leave:
 * whatever happened to their job (deleted unstarted, last attempt failed by a crash or a timeout),
 * the delivery becomes `skipped` and its code and address are deleted. Scheduled by
 * `EXPIRE_CODE_EMAILS_CRON`; its jobs carry no payload.
 *
 * @type {string}
 */
export const EXPIRE_CODE_EMAILS_QUEUE: string = 'email.expire-codes';

/**
 * Constant EXPIRE_CODE_EMAILS_CRON
 *
 * @description
 * When the sweep runs: every 5 minutes, in UTC. A code and an address outlive the expiry of the
 * code by 5 minutes at most, plus the 40 seconds pg-boss takes to evaluate a schedule.
 *
 * @type {string}
 */
export const EXPIRE_CODE_EMAILS_CRON: string = '*/5 * * * *';

/**
 * Constant SEND_INVITATION_EMAIL_QUEUE
 *
 * @description
 * Queue of the invitation e-mails. One job per e-mail, enqueued in the tenant transaction of the
 * organization, whose payload is the id of its row in `invitation_email_deliveries` and whose
 * occurrence key is that same id, so the same e-mail is never enqueued twice.
 *
 * @type {string}
 */
export const SEND_INVITATION_EMAIL_QUEUE: string = 'email.send-invitation';

/**
 * Constant SEND_INVITATION_EMAIL_MAX_ATTEMPTS
 *
 * @description
 * Attempts an invitation e-mail gets, the first one included: `retryLimit + 1` of its queue. The
 * handler marks the delivery `failed` when the last one fails.
 *
 * @type {number}
 */
export const SEND_INVITATION_EMAIL_MAX_ATTEMPTS: number = 5;

/**
 * Constant EXPIRE_INVITATION_EMAILS_QUEUE
 *
 * @description
 * Queue of the sweep that settles the invitation e-mails whose invitation expired while they were
 * still `queued` (a last attempt failed by a crash) and deletes their address and names. Scheduled
 * by `EXPIRE_INVITATION_EMAILS_CRON`; its jobs carry no payload.
 *
 * @type {string}
 */
export const EXPIRE_INVITATION_EMAILS_QUEUE: string = 'email.expire-invitations';

/**
 * Constant EXPIRE_INVITATION_EMAILS_CRON
 *
 * @description
 * When the sweep of the invitation e-mails runs: every hour, in UTC. An invitation is valid 7
 * days, so an address outlives its invitation by an hour at most, plus the 40 seconds pg-boss takes
 * to evaluate a schedule.
 *
 * @type {string}
 */
export const EXPIRE_INVITATION_EMAILS_CRON: string = '0 * * * *';

/**
 * Constant SEND_SECURITY_EMAIL_QUEUE
 *
 * @description
 * Queue of the security e-mails of the account events of identity-service (reset link, password
 * changed, address changed, new sign-in, deletion scheduled or cancelled). One job per e-mail,
 * whose payload is the id of its row in `security_email_deliveries` and whose occurrence key is
 * that same id, so the same e-mail is never enqueued twice.
 *
 * @type {string}
 */
export const SEND_SECURITY_EMAIL_QUEUE: string = 'email.send-security';

/**
 * Constant SEND_SECURITY_EMAIL_MAX_ATTEMPTS
 *
 * @description
 * Attempts a security e-mail gets, the first one included: `retryLimit + 1` of its queue. The
 * handler marks the delivery `failed` when the last one fails.
 *
 * @type {number}
 */
export const SEND_SECURITY_EMAIL_MAX_ATTEMPTS: number = 5;

/**
 * Constant SEND_SIGN_IN_PROVIDER_EMAIL_QUEUE
 *
 * @description
 * Queue of the security e-mails of a sign-in provider linked or unlinked
 * (`sign-in-provider-linked`, `sign-in-provider-unlinked`): the same work and payload as
 * `email.send-security`, on a queue of its own so that only the releases that know these templates
 * claim their jobs. A release before them works `email.send-security` only and would fail every
 * attempt of a delivery whose template it cannot read.
 *
 * @type {string}
 */
export const SEND_SIGN_IN_PROVIDER_EMAIL_QUEUE: string = 'email.send-sign-in-provider';

/**
 * Constant SEND_SIGN_IN_PROVIDER_EMAIL_MAX_ATTEMPTS
 *
 * @description
 * Attempts an e-mail of a sign-in provider gets, the first one included, as a security e-mail.
 *
 * @type {number}
 */
export const SEND_SIGN_IN_PROVIDER_EMAIL_MAX_ATTEMPTS: number = SEND_SECURITY_EMAIL_MAX_ATTEMPTS;

/**
 * Constant EXPIRE_SECURITY_EMAILS_QUEUE
 *
 * @description
 * Queue of the sweep that settles the security e-mails whose window closed before they could
 * leave, and deletes their address, device and reset token. Scheduled by
 * `EXPIRE_SECURITY_EMAILS_CRON`; its jobs carry no payload.
 *
 * @type {string}
 */
export const EXPIRE_SECURITY_EMAILS_QUEUE: string = 'email.expire-security';

/**
 * Constant EXPIRE_SECURITY_EMAILS_CRON
 *
 * @description
 * When the sweep of the security e-mails runs: every 5 minutes, in UTC, as for the codes. A reset
 * token outlives the expiry of its link by 5 minutes at most, plus the 40 seconds pg-boss takes to
 * evaluate a schedule.
 *
 * @type {string}
 */
export const EXPIRE_SECURITY_EMAILS_CRON: string = '*/5 * * * *';

/** Queue for the authorization check of a specific personal reminder schedule. */
export const REQUEST_REMINDER_AUTHORIZATION_QUEUE: string = 'reminder.request-authorization';

/** Queue for an Inbox authorization watchdog tied to one opaque correlation. */
export const RETRY_INBOX_DELIVERY_AUTHORIZATION_QUEUE: string =
  'inbox.retry-delivery-authorization';

/** Plans one bounded page of pending activity candidates for an account. */
export const PLAN_ACTIVITY_EMAIL_QUEUE: string = 'activity.plan-email';

/** Stages email candidates from a redacted, committed Task audience. */
export const STAGE_ACTIVITY_EMAIL_QUEUE: string = 'activity.stage-email';

/** Rechecks and dispatches one generation of a scheduled activity email occurrence. */
export const SEND_ACTIVITY_EMAIL_QUEUE: string = 'activity.send-email';

/**
 * Discovers a bounded quota recipient page or delivers to one current administrator, for the
 * crossings of `quota.threshold-reached.v1`. Its payloads keep the shape of the releases before
 * v2, so a rollback still works them.
 */
export const QUOTA_ALERT_QUEUE: string = 'quota.alert';

/**
 * The same work as `quota.alert` for the crossings of `quota.threshold-reached.v2`, whose alerts
 * carry the measured month of a monthly allowance. Only releases that consume v2 work it.
 */
export const QUOTA_ALERT_V2_QUEUE: string = 'quota.alert.v2';

/** System sweep that erases the quota crossing receipts past their retention. */
export const ERASE_QUOTA_CROSSINGS_QUEUE: string = 'quota.erase-crossings';

/** Runs the quota crossing sweep every hour, at half past, in UTC. */
export const ERASE_QUOTA_CROSSINGS_CRON: string = '30 * * * *';

/**
 * Sends one recorded Enterprise sales request to the sales mailbox. The payload is the id of its
 * row in `sales_request_emails`, which is also the occurrence key, enqueued in the tenant
 * transaction of the event's organization.
 */
export const SEND_SALES_REQUEST_EMAIL_QUEUE: string = 'email.send-sales-request';

/** Attempts a sales request e-mail gets, the first one included: `retryLimit + 1` of its queue. */
export const SEND_SALES_REQUEST_EMAIL_MAX_ATTEMPTS: number = 5;

/**
 * System sweep that settles the sales requests whose job can no longer run (`failed` when never
 * claimed, `unconfirmed` when claimed) and erases every request 30 days after its outcome. Its
 * jobs carry no payload.
 */
export const ERASE_SALES_REQUESTS_QUEUE: string = 'sales-request.erase';

/** Runs the sales request sweep every hour, in UTC. */
export const ERASE_SALES_REQUESTS_CRON: string = '0 * * * *';

/**
 * Sends one e-mail of the deletion of an organization to its owner (scheduled, cancelled or
 * deleted). The payload is the id of its row in `organization_deletion_emails`, which is also the
 * occurrence key, enqueued in the tenant transaction that applies the step.
 */
export const SEND_ORGANIZATION_DELETION_EMAIL_QUEUE: string = 'organization-deletion.send-email';

/** Attempts a deletion e-mail gets, the first one included: `retryLimit + 1` of its queue. */
export const SEND_ORGANIZATION_DELETION_EMAIL_MAX_ATTEMPTS: number = 5;

/**
 * Erases, in bounded batches, the data every module keeps of an organization deleted for good. The
 * payload is the round number; the organization is that of the job. A round that runs out of its
 * budget enqueues the next one.
 */
export const ERASE_ORGANIZATION_QUEUE: string = 'organization-deletion.erase';

/**
 * Pages the tombstone export of organization-service (`GET /internal/v1/deleted-organizations`) to
 * apply the deletions this service missed, and resumes the erasures that did not finish. A system
 * job without payload.
 */
export const RECOVER_DELETED_ORGANIZATIONS_QUEUE: string = 'organization-deletion.recover';

/** Runs the recovery every 15 minutes, in UTC. */
export const RECOVER_DELETED_ORGANIZATIONS_CRON: string = '*/15 * * * *';

/**
 * Constant jobQueues
 *
 * @description
 * Every queue of this service, given as is to `provisionJobs` (`src/migrate.ts`, as the migrator
 * role) and to `JobsModule` (`src/app.module.ts`, as the application role): a queue missing from
 * the database stops the start-up, and a changed declaration reaches the database at the next
 * migration run. Payloads carry IDs or redacted routing metadata, never a code nor an address.
 *
 * `email.send-code` is tuned to a code that stops working 10 minutes after it was issued:
 *
 * - 4 retries with backoff from 10 seconds, capped at 2 minutes: the last attempt starts within
 *   about 5 minutes, and the handler skips a code that expired in between;
 * - an attempt is failed after 120 seconds, well above the SMTP timeouts of the sender (10 seconds
 *   to connect, 10 to greet, 30 of silence), so an attempt is not retried while it still sends;
 * - a job that waited 15 minutes without starting is deleted: its code would be expired, and the
 *   sweep settles its delivery;
 * - finished rows are deleted after an hour and dead letters after a day.
 *
 * `email.expire-codes` runs a short statement: two retries, a minute each.
 *
 * `email.send-invitation` is tuned to an invitation valid 7 days, which nobody waits for on a
 * screen:
 *
 * - 4 retries with backoff from 30 seconds, capped at 10 minutes: the last attempt starts within
 *   about 15 minutes, which outlasts a short outage of the SMTP server;
 * - an attempt is failed after 120 seconds, as for the code e-mails;
 * - a job that waited 7 days without starting is deleted: its invitation would be expired, and the
 *   sweep settles its delivery;
 * - finished rows are deleted after an hour and dead letters after a day.
 *
 * `email.expire-invitations` runs a short statement, like `email.expire-codes`.
 *
 * `email.send-security` is tuned to its two kinds of e-mails: the reset link, waited for on a
 * screen and valid 30 minutes, and the notices, sent within a day of their event:
 *
 * - 4 retries with backoff from 10 seconds, capped at 2 minutes, as for the codes;
 * - an attempt is failed after 120 seconds, as for the codes;
 * - a job that waited a day without starting is deleted: its window would be closed, and the sweep
 *   settles its delivery;
 * - finished rows are deleted after an hour and dead letters after a day.
 *
 * `email.send-sign-in-provider` is tuned as `email.send-security`, whose notices it shares.
 *
 * `email.expire-security` runs a short statement, like `email.expire-codes`.
 *
 * `email.send-sales-request` is tuned like the invitation e-mails, since nobody waits for it on a
 * screen: 4 retries with backoff from 30 seconds, capped at 10 minutes, 120 seconds per attempt; a
 * job that waited a day without starting is deleted, and the hourly `sales-request.erase` sweep
 * then settles its request, once pg-boss holds no waiting, retrying or running job for it.
 *
 * The `organization-deletion.*` queues: the owner e-mails retry like the invitation e-mails and
 * keep their finished rows a week; an erasure round gets 10 minutes and ten retries with backoff,
 * since it is resumable and also resumed by the recovery sweep; the recovery runs a few short HTTP
 * pages and statements.
 *
 * @type {readonly JobQueueDeclaration[]}
 */
export const jobQueues: readonly JobQueueDeclaration[] = [
  {
    name: SEND_SITE_CONTACT_EMAIL_QUEUE,
    retryLimit: SEND_SITE_CONTACT_EMAIL_MAX_ATTEMPTS - 1,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: RECOVER_SITE_CONTACT_QUEUE,
    retryLimit: 2,
    retryDelaySeconds: 30,
    retryBackoff: false,
    expireInSeconds: 60,
    retentionSeconds: 900,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  ...[SEND_CODE_EMAIL_QUEUE, SEND_REAUTHENTICATION_CODE_EMAIL_QUEUE].map(
    (name): JobQueueDeclaration => ({
      name,
      retryLimit: SEND_CODE_EMAIL_MAX_ATTEMPTS - 1,
      retryDelaySeconds: 10,
      retryBackoff: true,
      retryDelayMaxSeconds: 120,
      expireInSeconds: 120,
      retentionSeconds: 900,
      deleteAfterSeconds: 3_600,
      deadLetterRetentionSeconds: 86_400,
    }),
  ),
  {
    name: EXPIRE_CODE_EMAILS_QUEUE,
    retryLimit: 2,
    retryDelaySeconds: 30,
    retryBackoff: false,
    expireInSeconds: 60,
    retentionSeconds: 900,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: SEND_INVITATION_EMAIL_QUEUE,
    retryLimit: SEND_INVITATION_EMAIL_MAX_ATTEMPTS - 1,
    retryDelaySeconds: 30,
    retryBackoff: true,
    retryDelayMaxSeconds: 600,
    expireInSeconds: 120,
    retentionSeconds: 604_800,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: EXPIRE_INVITATION_EMAILS_QUEUE,
    retryLimit: 2,
    retryDelaySeconds: 30,
    retryBackoff: false,
    expireInSeconds: 60,
    retentionSeconds: 900,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: SEND_SECURITY_EMAIL_QUEUE,
    retryLimit: SEND_SECURITY_EMAIL_MAX_ATTEMPTS - 1,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: SEND_SIGN_IN_PROVIDER_EMAIL_QUEUE,
    retryLimit: SEND_SIGN_IN_PROVIDER_EMAIL_MAX_ATTEMPTS - 1,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: EXPIRE_SECURITY_EMAILS_QUEUE,
    retryLimit: 2,
    retryDelaySeconds: 30,
    retryBackoff: false,
    expireInSeconds: 60,
    retentionSeconds: 900,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: RETRY_INBOX_DELIVERY_AUTHORIZATION_QUEUE,
    retryLimit: 4,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 60,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: REQUEST_REMINDER_AUTHORIZATION_QUEUE,
    retryLimit: 4,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 60,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: STAGE_ACTIVITY_EMAIL_QUEUE,
    retryLimit: 4,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 60,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: PLAN_ACTIVITY_EMAIL_QUEUE,
    retryLimit: 4,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 60,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: SEND_ACTIVITY_EMAIL_QUEUE,
    retryLimit: 11,
    retryDelaySeconds: 5,
    retryBackoff: false,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: SEND_SALES_REQUEST_EMAIL_QUEUE,
    retryLimit: SEND_SALES_REQUEST_EMAIL_MAX_ATTEMPTS - 1,
    retryDelaySeconds: 30,
    retryBackoff: true,
    retryDelayMaxSeconds: 600,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: ERASE_SALES_REQUESTS_QUEUE,
    retryLimit: 2,
    retryDelaySeconds: 30,
    retryBackoff: false,
    expireInSeconds: 60,
    retentionSeconds: 900,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: QUOTA_ALERT_QUEUE,
    retryLimit: 4,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 604_800,
    deadLetterRetentionSeconds: 604_800,
  },
  {
    name: QUOTA_ALERT_V2_QUEUE,
    retryLimit: 4,
    retryDelaySeconds: 10,
    retryBackoff: true,
    retryDelayMaxSeconds: 120,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 604_800,
    deadLetterRetentionSeconds: 604_800,
  },
  {
    name: ERASE_QUOTA_CROSSINGS_QUEUE,
    retryLimit: 2,
    retryDelaySeconds: 30,
    retryBackoff: false,
    expireInSeconds: 60,
    retentionSeconds: 900,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
  {
    name: SEND_ORGANIZATION_DELETION_EMAIL_QUEUE,
    retryLimit: SEND_ORGANIZATION_DELETION_EMAIL_MAX_ATTEMPTS - 1,
    retryDelaySeconds: 30,
    retryBackoff: true,
    retryDelayMaxSeconds: 600,
    expireInSeconds: 120,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 604_800,
    deadLetterRetentionSeconds: 604_800,
  },
  {
    name: ERASE_ORGANIZATION_QUEUE,
    retryLimit: 10,
    retryDelaySeconds: 30,
    retryBackoff: true,
    retryDelayMaxSeconds: 600,
    expireInSeconds: 600,
    retentionSeconds: 86_400,
    deleteAfterSeconds: 604_800,
    deadLetterRetentionSeconds: 604_800,
  },
  {
    name: RECOVER_DELETED_ORGANIZATIONS_QUEUE,
    retryLimit: 2,
    retryDelaySeconds: 30,
    retryBackoff: false,
    expireInSeconds: 300,
    retentionSeconds: 900,
    deleteAfterSeconds: 3_600,
    deadLetterRetentionSeconds: 86_400,
  },
];
