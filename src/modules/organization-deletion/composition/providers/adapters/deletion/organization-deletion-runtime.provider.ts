import { CONFIG, InternalTokenSigner, runWithOrganizationContext } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { JobsService } from '@cadenway/nest-jobs';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { FactoryProvider, OnApplicationBootstrap } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import {
  ERASE_ORGANIZATION_QUEUE,
  RECOVER_DELETED_ORGANIZATIONS_CRON,
  RECOVER_DELETED_ORGANIZATIONS_QUEUE,
  SEND_ORGANIZATION_DELETION_EMAIL_MAX_ATTEMPTS,
  SEND_ORGANIZATION_DELETION_EMAIL_QUEUE,
} from '../../../../../../config/job-queues.js';
import { createNotificationRecipientReader } from '../../../../../../infrastructure/http/notification-recipient-reader.js';
import { ResumeOrganizationDigests } from '../../../../../activity-digests/public/digest/resume-organization-digests.js';
import { EraseActivityDigestsOrganizationData } from '../../../../../activity-digests/public/erasure/erase-activity-digests-organization-data.js';
import { EraseInvitationEmailOrganizationData } from '../../../../../email/public/erasure/erase-invitation-email-organization-data.js';
import { SendOrganizationDeletionEmail } from '../../../../../email/public/organization-deletion/send-organization-deletion-email.js';
import { EraseInboxOrganizationData } from '../../../../../inbox/public/erasure/erase-inbox-organization-data.js';
import { ApplyOrganizationDeletion } from '../../../../../organization-lifecycle/public/deletion/apply-organization-deletion.js';
import { ListOrganizationStops } from '../../../../../organization-lifecycle/public/deletion/list-organization-stops.js';
import { ListUnerasedOrganizations } from '../../../../../organization-lifecycle/public/deletion/list-unerased-organizations.js';
import { MarkOrganizationErased } from '../../../../../organization-lifecycle/public/deletion/mark-organization-erased.js';
import { ReconcileOrganizationDeletion } from '../../../../../organization-lifecycle/public/deletion/reconcile-organization-deletion.js';
import { ErasePlatformOrganizationData } from '../../../../../platform/public/erasure/erase-platform-organization-data.js';
import { EraseQuotaAlertsOrganizationData } from '../../../../../quota-alerts/public/erasure/erase-quota-alerts-organization-data.js';
import { EraseRemindersOrganizationData } from '../../../../../reminders/public/erasure/erase-reminders-organization-data.js';
import { EraseSalesRequestsOrganizationData } from '../../../../../sales-requests/public/erasure/erase-sales-requests-organization-data.js';
import type { OrganizationDataEraser } from '../../../../application/ports/outbound/erasure/erasure/organization-data-eraser.port.js';
import type { ErasureQueue } from '../../../../application/ports/outbound/jobs/erasure/erasure-queue.port.js';
import type { ErasureProgress } from '../../../../application/ports/outbound/lifecycle/erasure/erasure-progress.port.js';
import type { OrganizationStops } from '../../../../application/ports/outbound/lifecycle/recovery/organization-stops.port.js';
import type { TombstoneRecorder } from '../../../../application/ports/outbound/transactions/recovery/tombstone-recorder.port.js';
import { ApplyOrganizationDeletionFact } from '../../../../application/use-cases/commands/deletion/apply-organization-deletion-fact/apply-organization-deletion-fact.use-case.js';
import { DeliverOrganizationDeletionEmail } from '../../../../application/use-cases/commands/deletion/deliver-organization-deletion-email/deliver-organization-deletion-email.use-case.js';
import { EraseOrganizationData } from '../../../../application/use-cases/commands/erasure/erase-organization-data/erase-organization-data.use-case.js';
import { RecoverDeletedOrganizations } from '../../../../application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';
import { createOrganizationDeletedOrganizations } from '../../../../infrastructure/adapters/organization/recovery/organization-deleted-organizations.adapter.js';
import { createOrganizationDeletionStatesReader } from '../../../../infrastructure/adapters/organization/recovery/organization-deletion-states.adapter.js';
import { JobsOrganizationDeletionQueue } from '../../../../infrastructure/jobs/pg-boss/erasure/jobs-organization-deletion-queue.adapter.js';
import { DrizzleOrganizationDeletionEmails } from '../../../../infrastructure/persistence/drizzle/repositories/deletion/drizzle-organization-deletion-emails.repository.js';
import { DrizzleReconciliationProgress } from '../../../../infrastructure/persistence/drizzle/repositories/recovery/drizzle-reconciliation-progress.repository.js';
import { DrizzleRecoveryCursor } from '../../../../infrastructure/persistence/drizzle/repositories/recovery/drizzle-recovery-cursor.repository.js';
import { TenantOrganizationErasureUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/erasure/tenant-organization-erasure.unit-of-work.js';
import { TenantOrganizationDeletionUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/deletion/tenant-organization-deletion.unit-of-work.js';
import { DeliverOrganizationDeletionEmailHandler } from '../../../../presentation/jobs/handlers/deletion/deliver-organization-deletion-email.handler.js';
import { EraseOrganizationDataHandler } from '../../../../presentation/jobs/handlers/erasure/erase-organization-data.handler.js';
import { RecoverDeletedOrganizationsHandler } from '../../../../presentation/jobs/handlers/recovery/recover-deleted-organizations.handler.js';
import { OrganizationDeletionEventsHandler } from '../../../../presentation/messaging/handlers/organization/organization-deletion-events.handler.js';

/** Token of the runtime, resolved only for its bootstrap hook. */
const ORGANIZATION_DELETION_RUNTIME: unique symbol = Symbol('ORGANIZATION_DELETION_RUNTIME');

/** Runs work in the tenant context of an organization, as a system actor. */
function inOrganization<TResult>(
  organizationId: string,
  work: () => Promise<TResult>,
): Promise<TResult> {
  return runWithOrganizationContext(
    { organizationId, actor: { type: 'system', id: null }, role: null, scopes: [] },
    work,
  );
}

/**
 * Starts the deletion of organizations when `NOTIFICATION_ORGANIZATION_DELETION_ENABLED` is set
 * (the configuration then requires Identity, Organization and the signer), and nothing otherwise:
 * no consumer or worker, the stored recovery schedule is removed, and every organization reads
 * `active`. The workers start first,
 * then the consumers of the three events, then the recovery, which therefore subscribes to
 * `organization.deleted.v1` before it reads its first page of tombstones.
 */
export const organizationDeletionRuntimeProvider: FactoryProvider<OnApplicationBootstrap | null> = {
  provide: ORGANIZATION_DELETION_RUNTIME,
  inject: [
    CONFIG,
    TenantTransactionRunner,
    SystemTransactionRunner,
    JobsService,
    EventConsumers,
    ApplyOrganizationDeletion,
    MarkOrganizationErased,
    ListUnerasedOrganizations,
    SendOrganizationDeletionEmail,
    EraseInboxOrganizationData,
    EraseRemindersOrganizationData,
    EraseActivityDigestsOrganizationData,
    EraseInvitationEmailOrganizationData,
    EraseQuotaAlertsOrganizationData,
    EraseSalesRequestsOrganizationData,
    ErasePlatformOrganizationData,
    ResumeOrganizationDigests,
    ListOrganizationStops,
    ReconcileOrganizationDeletion,
  ],
  useFactory: async (
    config: AppConfig,
    tenant: TenantTransactionRunner,
    system: SystemTransactionRunner,
    jobs: JobsService,
    consumers: EventConsumers,
    applyDeletion: ApplyOrganizationDeletion,
    markErased: MarkOrganizationErased,
    listUnerased: ListUnerasedOrganizations,
    email: SendOrganizationDeletionEmail,
    inbox: EraseInboxOrganizationData,
    reminders: EraseRemindersOrganizationData,
    activity: EraseActivityDigestsOrganizationData,
    invitations: EraseInvitationEmailOrganizationData,
    quotas: EraseQuotaAlertsOrganizationData,
    sales: EraseSalesRequestsOrganizationData,
    platform: ErasePlatformOrganizationData,
    digests: ResumeOrganizationDigests,
    listStops: ListOrganizationStops,
    reconcileDeletion: ReconcileOrganizationDeletion,
  ): Promise<OnApplicationBootstrap | null> => {
    const {
      NOTIFICATION_ORGANIZATION_DELETION_ENABLED: enabled,
      ORGANIZATION_SERVICE_URL: organizationUrl,
      IDENTITY_SERVICE_URL: identityUrl,
      INTERNAL_TOKEN_PRIVATE_JWK: privateJwk,
    } = config;
    if (
      !enabled ||
      organizationUrl === undefined ||
      identityUrl === undefined ||
      privateJwk === undefined
    ) {
      // A schedule stays in the database until removed: turning the flag off stops the recovery.
      return {
        async onApplicationBootstrap(): Promise<void> {
          await jobs.unschedule(RECOVER_DELETED_ORGANIZATIONS_QUEUE);
        },
      };
    }
    const signer = await InternalTokenSigner.create({ issuer: 'notification-service', privateJwk });
    const profiles = createNotificationRecipientReader({ baseUrl: identityUrl, signer });
    const queue = new JobsOrganizationDeletionQueue(jobs, {
      email: SEND_ORGANIZATION_DELETION_EMAIL_QUEUE,
      erase: ERASE_ORGANIZATION_QUEUE,
    });
    const applyFact = new ApplyOrganizationDeletionFact(
      new TenantOrganizationDeletionUnitOfWork(
        tenant,
        (organizationId, transition) => applyDeletion.execute({ organizationId, transition }),
        queue,
        async (organizationId) => {
          await digests.execute({ organizationId });
        },
      ),
    );
    const erasureQueue: ErasureQueue = {
      continueErasure: (organizationId, chain, round) =>
        tenant.run((scope) => queue.stageErasure(scope, chain, round)),
      resumeErasure: (organizationId, chain) =>
        inOrganization(organizationId, () =>
          tenant.run((scope) => queue.stageErasure(scope, chain, 1)),
        ),
    };
    const progress: ErasureProgress = {
      markErased: (organizationId) => markErased.execute({ organizationId }),
      listUnerased: (deletedBefore, limit) => listUnerased.execute({ deletedBefore, limit }),
    };
    // Children of an organization's data before what they point to; each module erases its own.
    const erasers: readonly OrganizationDataEraser[] = [
      { name: 'inbox', use: inbox },
      { name: 'reminders', use: reminders },
      { name: 'activity-digests', use: activity },
      { name: 'invitation-email', use: invitations },
      { name: 'quota-alerts', use: quotas },
      { name: 'sales-requests', use: sales },
      { name: 'platform', use: platform },
    ].map(({ name, use }) => ({
      name,
      eraseBatch: async (organizationId: string, limit: number) =>
        (await use.execute({ organizationId, limit })).erased,
    }));
    // Each answer of the reconciliation in its own tenant transaction; a release that applied
    // plans the held digests again in it, as a cancellation does.
    const stops: OrganizationStops = {
      list: (after, limit) => listStops.execute({ after, limit }),
      reconcile: (organizationId, reconciliation) =>
        inOrganization(organizationId, () =>
          tenant.run(async () => {
            const outcome = await reconcileDeletion.execute({ organizationId, reconciliation });
            if (outcome === 'applied' && reconciliation.kind === 'released') {
              await digests.execute({ organizationId });
            }
            return outcome;
          }),
        ),
    };
    const recorder: TombstoneRecorder = {
      record: (tombstone) =>
        inOrganization(tombstone.organizationId, () =>
          applyFact.execute({
            organizationId: tombstone.organizationId,
            fact: {
              kind: 'deleted',
              deletionSequence: null,
              deletionId: null,
              deletedAt: tombstone.deletedAt,
            },
            occurredAt: tombstone.deletedAt,
            recipientUserId: tombstone.ownerUserId,
            deletedOrganizationName: tombstone.organizationName,
          }),
        ),
    };

    const runtimes: readonly OnApplicationBootstrap[] = [
      new DeliverOrganizationDeletionEmailHandler(
        jobs,
        new DeliverOrganizationDeletionEmail(
          new DrizzleOrganizationDeletionEmails(tenant),
          {
            findCurrent: async (userId, signal) => {
              const profile = await profiles.findCurrent(userId, signal);
              return profile === null
                ? null
                : {
                    address: profile.email,
                    language: profile.language,
                    timeZone: profile.timeZone,
                  };
            },
          },
          {
            send: (sendId, { address, language, timeZone }, message) => {
              const common = { sendId, address, language, timeZone };
              switch (message.kind) {
                case 'scheduled':
                  return email.execute({
                    ...common,
                    kind: 'scheduled',
                    organizationName: message.organizationName,
                    scheduledAt: new Date(message.scheduledAt),
                    deleteAt: new Date(message.deleteAt),
                  });
                case 'cancelled':
                  return email.execute({
                    ...common,
                    kind: 'cancelled',
                    organizationName: message.organizationName,
                  });
                case 'deleted':
                  return email.execute({
                    ...common,
                    kind: 'deleted',
                    organizationName: message.organizationName,
                  });
              }
            },
          },
        ),
        SEND_ORGANIZATION_DELETION_EMAIL_QUEUE,
        SEND_ORGANIZATION_DELETION_EMAIL_MAX_ATTEMPTS,
      ),
      new EraseOrganizationDataHandler(
        jobs,
        new EraseOrganizationData(
          erasers,
          new TenantOrganizationErasureUnitOfWork(tenant),
          progress,
          erasureQueue,
        ),
        ERASE_ORGANIZATION_QUEUE,
      ),
      new OrganizationDeletionEventsHandler(consumers, applyFact),
      new RecoverDeletedOrganizationsHandler(
        jobs,
        new RecoverDeletedOrganizations(
          createOrganizationDeletedOrganizations({ baseUrl: organizationUrl, signer }),
          new DrizzleRecoveryCursor(system),
          new DrizzleReconciliationProgress(system),
          recorder,
          progress,
          erasureQueue,
          createOrganizationDeletionStatesReader({ baseUrl: organizationUrl, signer }),
          stops,
          Date.now,
        ),
        RECOVER_DELETED_ORGANIZATIONS_QUEUE,
        RECOVER_DELETED_ORGANIZATIONS_CRON,
      ),
    ];
    return {
      async onApplicationBootstrap(): Promise<void> {
        for (const runtime of runtimes) await runtime.onApplicationBootstrap();
      },
    };
  },
};
