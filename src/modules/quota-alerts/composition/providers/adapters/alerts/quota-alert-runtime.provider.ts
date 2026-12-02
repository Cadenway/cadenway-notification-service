import { CONFIG, InternalTokenSigner } from '@cadenway/nest-common';
import { TenantTransactionRunner, type TransactionScope } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { FactoryProvider, OnApplicationBootstrap } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { QUOTA_ALERT_QUEUE, QUOTA_ALERT_V2_QUEUE } from '../../../../../../config/job-queues.js';
import { createNotificationRecipientReader } from '../../../../../../infrastructure/http/notification-recipient-reader.js';
import { SendQuotaAlertEmail } from '../../../../../email/public/quota-alert/send-quota-alert-email.js';
import { RecordBillingNotice } from '../../../../../inbox/public/inbox/record-billing-notice.js';
import { ReadActivityPreferences } from '../../../../../notification-preferences/public/preferences/read-activity-preferences.js';
import { PlanQuotaAlertPage } from '../../../../application/use-cases/commands/alerts/plan-quota-alert-page/plan-quota-alert-page.use-case.js';
import { RequestQuotaAlert } from '../../../../application/use-cases/commands/alerts/request-quota-alert/request-quota-alert.use-case.js';
import { SendQuotaAlert } from '../../../../application/use-cases/commands/alerts/send-quota-alert/send-quota-alert.use-case.js';
import { SendQuotaInboxAlert } from '../../../../application/use-cases/commands/alerts/send-quota-inbox-alert/send-quota-inbox-alert.use-case.js';
import { createOrganizationQuotaRecipients } from '../../../../infrastructure/adapters/organization/alerts/organization-quota-recipients.adapter.js';
import { JobsQuotaAlertQueue } from '../../../../infrastructure/jobs/pg-boss/alerts/jobs-quota-alert-queue.adapter.js';
import { TenantQuotaAlertIntakeUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/alerts/tenant-quota-alert-intake.unit-of-work.js';
import { QuotaAlertJobsHandler } from '../../../../presentation/jobs/handlers/alerts/quota-alert-jobs.handler.js';
import { QuotaThresholdReachedV2Handler } from '../../../../presentation/messaging/handlers/billing/quota-threshold-reached-v2.handler.js';
import { QuotaThresholdReachedHandler } from '../../../../presentation/messaging/handlers/billing/quota-threshold-reached.handler.js';

const QUOTA_ALERT_RUNTIME = Symbol('QUOTA_ALERT_RUNTIME');

/**
 * Enables quota delivery when both sources of current authority are configured, with the
 * `quota.threshold-reached.v2` consumer beside the v1 one when `QUOTA_ALERTS_V2_ENABLED` is set.
 */
export const quotaAlertRuntimeProvider: FactoryProvider<OnApplicationBootstrap | null> = {
  provide: QUOTA_ALERT_RUNTIME,
  inject: [
    CONFIG,
    TenantTransactionRunner,
    JobsService,
    EventConsumers,
    ReadActivityPreferences,
    SendQuotaAlertEmail,
    RecordBillingNotice,
  ],
  useFactory: async (
    config: AppConfig,
    tenant: TenantTransactionRunner,
    jobs: JobsService,
    consumers: EventConsumers,
    preferences: ReadActivityPreferences<TransactionScope>,
    email: SendQuotaAlertEmail,
    inbox: RecordBillingNotice,
  ): Promise<OnApplicationBootstrap | null> => {
    const {
      ORGANIZATION_SERVICE_URL: organizationUrl,
      IDENTITY_SERVICE_URL: identityUrl,
      INTERNAL_TOKEN_PRIVATE_JWK: privateJwk,
    } = config;
    if (organizationUrl === undefined || identityUrl === undefined || privateJwk === undefined) {
      return null;
    }

    const signer = await InternalTokenSigner.create({ issuer: 'notification-service', privateJwk });
    const recipients = createOrganizationQuotaRecipients({ baseUrl: organizationUrl, signer });
    const profiles = createNotificationRecipientReader({ baseUrl: identityUrl, signer });
    const send = new SendQuotaAlert(recipients, {
      isEnabled: (userId) =>
        tenant.run(async (scope) => {
          const { channels } = await preferences.execute(scope, userId);
          return channels.billing.email;
        }),
      resolve: async (userId, signal) => {
        const profile = await profiles.findCurrent(userId, signal);
        return profile === null ? null : { address: profile.email, language: profile.language };
      },
      send: (
        occurrenceId,
        { address, language },
        { metric, thresholdPercent, used, limit, periodStart },
      ) =>
        email.execute({
          occurrenceId,
          address,
          language,
          metric,
          thresholdPercent,
          used,
          limit,
          periodStart,
        }),
    });
    const inboxAlert = new SendQuotaInboxAlert(recipients, (input) => inbox.execute(input));
    /** The queue, its worker and the intake of one event version. */
    const pipeline = (queueName: string, shape: 'v1' | 'v2') => {
      const queue = new JobsQuotaAlertQueue(tenant, jobs, queueName, shape);
      return {
        worker: new QuotaAlertJobsHandler(
          jobs,
          new PlanQuotaAlertPage(recipients, queue),
          send,
          inboxAlert,
          queueName,
          shape,
        ),
        request: new RequestQuotaAlert(
          new TenantQuotaAlertIntakeUnitOfWork(tenant, (scope, alert) =>
            queue.enqueueFirstPage(scope, alert),
          ),
        ),
      };
    };
    // v1 keeps running when v2 is enabled: Billing still publishes seat and storage crossings in v1,
    // and both consumers claim a crossing in quota_alert_crossings, so the twins alert once. The v1
    // queue keeps the job payloads of earlier releases; v2 jobs go to their own queue.
    const v1 = pipeline(QUOTA_ALERT_QUEUE, 'v1');
    const v2 = config.QUOTA_ALERTS_V2_ENABLED ? pipeline(QUOTA_ALERT_V2_QUEUE, 'v2') : null;
    const runtimes: readonly OnApplicationBootstrap[] = [
      v1.worker,
      new QuotaThresholdReachedHandler(consumers, v1.request),
      ...(v2 === null
        ? []
        : [v2.worker, new QuotaThresholdReachedV2Handler(consumers, v2.request)]),
    ];
    return {
      async onApplicationBootstrap() {
        for (const runtime of runtimes) await runtime.onApplicationBootstrap();
      },
    };
  },
};
