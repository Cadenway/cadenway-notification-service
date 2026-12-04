import { CONFIG } from '@cadenway/nest-common';
import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { EventConsumers } from '@cadenway/nest-messaging';
import { Module } from '@nestjs/common';
import type { AppConfig } from '../../config/app-config.js';
import { OrganizationLifecycleModule } from '../organization-lifecycle/organization-lifecycle.module.js';
import { ReadOrganizationStatus } from '../organization-lifecycle/public/deletion/read-organization-status.js';
import { ReadOrganizationActivity } from './application/use-cases/queries/lifecycle/read-organization-activity/read-organization-activity.use-case.js';
import { EraseInvitationEmailOrganizationData } from './application/use-cases/commands/erasure/erase-invitation-email-organization-data/erase-invitation-email-organization-data.use-case.js';
import { DrizzleInvitationEmailOrganizationErasure } from './infrastructure/persistence/drizzle/repositories/erasure/drizzle-invitation-email-organization-erasure.repository.js';
import { OneTimeCodeIssuedHandler } from './presentation/messaging/handlers/identity/one-time-code-issued.handler.js';
import { InvitationIssuedHandler } from './presentation/messaging/handlers/organization/invitation-issued.handler.js';
import { clockProvider } from './composition/providers/adapters/code-email/clock.provider.js';
import { codeEmailUnitOfWorkProvider } from './composition/providers/adapters/code-email/code-email-unit-of-work.provider.js';
import { codeEmailDeliveriesProvider } from './composition/providers/adapters/code-email/code-email-deliveries.provider.js';
import { codeEmailQueueProvider } from './composition/providers/adapters/code-email/code-email-queue.provider.js';
import { emailRendererProvider } from './composition/providers/adapters/code-email/email-renderer.provider.js';
import { emailSenderProvider } from './composition/providers/adapters/code-email/email-sender.provider.js';
import { requestCodeEmailProvider } from './composition/providers/use-cases/code-email/request-code-email.provider.js';
import { sendCodeEmailProvider } from './composition/providers/use-cases/code-email/send-code-email.provider.js';
import { expireCodeEmailsProvider } from './composition/providers/use-cases/code-email/expire-code-emails.provider.js';
import {
  sendCodeEmailHandlerProvider,
  sendReauthenticationCodeEmailHandlerProvider,
} from './composition/providers/adapters/code-email/send-code-email-handler.provider.js';
import { expireCodeEmailsHandlerProvider } from './composition/providers/adapters/code-email/expire-code-emails-handler.provider.js';
import { invitationEmailUnitOfWorkProvider } from './composition/providers/adapters/invitation-email/invitation-email-unit-of-work.provider.js';
import { invitationEmailSweepUnitOfWorkProvider } from './composition/providers/adapters/invitation-email/invitation-email-sweep-unit-of-work.provider.js';
import { invitationEmailDeliveriesProvider } from './composition/providers/adapters/invitation-email/invitation-email-deliveries.provider.js';
import { invitationEmailQueueProvider } from './composition/providers/adapters/invitation-email/invitation-email-queue.provider.js';
import { invitationEmailRendererProvider } from './composition/providers/adapters/invitation-email/invitation-email-renderer.provider.js';
import { requestInvitationEmailProvider } from './composition/providers/use-cases/invitation-email/request-invitation-email.provider.js';
import { sendInvitationEmailProvider } from './composition/providers/use-cases/invitation-email/send-invitation-email.provider.js';
import { expireInvitationEmailsProvider } from './composition/providers/use-cases/invitation-email/expire-invitation-emails.provider.js';
import { sendInvitationEmailHandlerProvider } from './composition/providers/adapters/invitation-email/send-invitation-email-handler.provider.js';
import { expireInvitationEmailsHandlerProvider } from './composition/providers/adapters/invitation-email/expire-invitation-emails-handler.provider.js';
import { AccountSecurityEventsHandler } from './presentation/messaging/handlers/identity/account-security-events.handler.js';
import { SignInProviderEventsHandler } from './presentation/messaging/handlers/identity/sign-in-provider-events.handler.js';
import { RequestSecurityEmail } from './application/use-cases/commands/security-email/request-security-email/request-security-email.use-case.js';
import { securityEmailUnitOfWorkProvider } from './composition/providers/adapters/security-email/security-email-unit-of-work.provider.js';
import { securityEmailDeliveriesProvider } from './composition/providers/adapters/security-email/security-email-deliveries.provider.js';
import { securityEmailQueueProvider } from './composition/providers/adapters/security-email/security-email-queue.provider.js';
import { securityEmailRendererProvider } from './composition/providers/adapters/security-email/security-email-renderer.provider.js';
import { requestSecurityEmailProvider } from './composition/providers/use-cases/security-email/request-security-email.provider.js';
import { sendSecurityEmailProvider } from './composition/providers/use-cases/security-email/send-security-email.provider.js';
import { expireSecurityEmailsProvider } from './composition/providers/use-cases/security-email/expire-security-emails.provider.js';
import { sendSecurityEmailHandlerProvider } from './composition/providers/adapters/security-email/send-security-email-handler.provider.js';
import { sendSignInProviderEmailHandlerProvider } from './composition/providers/adapters/security-email/send-sign-in-provider-email-handler.provider.js';
import { expireSecurityEmailsHandlerProvider } from './composition/providers/adapters/security-email/expire-security-emails-handler.provider.js';
import { sendActivityNoticeProvider } from './composition/providers/use-cases/activity-notice/send-activity-notice.provider.js';
import { SendActivityNotice } from './application/use-cases/commands/activity-notice/send-activity-notice/send-activity-notice.use-case.js';
import { SendQuotaAlertEmail } from './application/use-cases/commands/quota-alert/send-quota-alert-email/send-quota-alert-email.use-case.js';
import { sendQuotaAlertEmailProvider } from './composition/providers/use-cases/quota-alert/send-quota-alert-email.provider.js';
import { SendSalesRequestEmail } from './application/use-cases/commands/sales-request/send-sales-request-email/send-sales-request-email.use-case.js';
import { sendSalesRequestEmailProvider } from './composition/providers/use-cases/sales-request/send-sales-request-email.provider.js';
import { SendOrganizationDeletionEmail } from './application/use-cases/commands/organization-deletion/send-organization-deletion-email/send-organization-deletion-email.use-case.js';
import { sendOrganizationDeletionEmailProvider } from './composition/providers/use-cases/organization-deletion/send-organization-deletion-email.provider.js';
import { EMAIL_SENDER } from './composition/tokens/code-email/email-sender.token.js';
import type { SiteContactEmailSender } from './application/ports/outbound/smtp/site-contact/site-contact-email-sender.port.js';
import { SendSiteContactEmail } from './application/use-cases/commands/site-contact/send-site-contact-email/send-site-contact-email.use-case.js';

/**
 * Class EmailModule
 *
 * @description
 * The e-mails of the service. In this version:
 *
 * - the three e-mails that carry a single-use code: `one-time-code.issued.v1` of identity-service,
 *   read from `EVENTS_RESTRICTED`, becomes a delivery of the send log and a durable job, which
 *   renders the template compiled at build time and sends it through the SMTP server of the
 *   configuration; a scheduled sweep settles the deliveries whose code expired before they could
 *   leave;
 * - the "Invitation" e-mail: `invitation.issued.v1` of organization-service, read from `EVENTS`,
 *   follows the same path in the tenant transactions of its organization, with its own send log,
 *   job and hourly sweep;
 * - the security e-mails of the account events of identity-service (reset link, password changed,
 *   address changed, new sign-in, deletion scheduled or cancelled): one consumer per event, the
 *   reset link read from `EVENTS_RESTRICTED` and the others from `EVENTS`, the same path in system
 *   transactions, with their own send log, job and sweep; with `SIGN_IN_PROVIDER_EMAILS_ENABLED`,
 *   the links of the sign-in providers made or removed follow the same path.
 *
 * See its `MODULE.md`. It relies on the global modules of `AppModule`: `CONFIG`, `DatabaseModule`
 * (tenant and system transaction runners), `MessagingModule` and `OutboxModule` (consumers and
 * deduplicator) and `JobsModule`. The templates are loaded when the module is built: missing ones
 * stop the start-up.
 */
@Module({
  imports: [OrganizationLifecycleModule],
  providers: [
    {
      provide: ReadOrganizationActivity,
      inject: [ReadOrganizationStatus],
      useFactory: (status: ReadOrganizationStatus): ReadOrganizationActivity =>
        new ReadOrganizationActivity({
          read: (organizationId) => status.execute({ organizationId }),
        }),
    },
    {
      provide: EraseInvitationEmailOrganizationData,
      inject: [TenantTransactionRunner],
      useFactory: (tenant: TenantTransactionRunner): EraseInvitationEmailOrganizationData =>
        new EraseInvitationEmailOrganizationData(
          new DrizzleInvitationEmailOrganizationErasure(tenant),
        ),
    },
    clockProvider,
    codeEmailUnitOfWorkProvider,
    codeEmailDeliveriesProvider,
    codeEmailQueueProvider,
    emailRendererProvider,
    emailSenderProvider,
    requestCodeEmailProvider,
    sendCodeEmailProvider,
    expireCodeEmailsProvider,
    OneTimeCodeIssuedHandler,
    sendCodeEmailHandlerProvider,
    sendReauthenticationCodeEmailHandlerProvider,
    expireCodeEmailsHandlerProvider,
    invitationEmailUnitOfWorkProvider,
    invitationEmailSweepUnitOfWorkProvider,
    invitationEmailDeliveriesProvider,
    invitationEmailQueueProvider,
    invitationEmailRendererProvider,
    requestInvitationEmailProvider,
    sendInvitationEmailProvider,
    expireInvitationEmailsProvider,
    InvitationIssuedHandler,
    sendInvitationEmailHandlerProvider,
    expireInvitationEmailsHandlerProvider,
    securityEmailUnitOfWorkProvider,
    securityEmailDeliveriesProvider,
    securityEmailQueueProvider,
    securityEmailRendererProvider,
    requestSecurityEmailProvider,
    sendSecurityEmailProvider,
    expireSecurityEmailsProvider,
    AccountSecurityEventsHandler,
    {
      provide: SignInProviderEventsHandler,
      inject: [EventConsumers, RequestSecurityEmail, CONFIG],
      useFactory: (
        consumers: EventConsumers,
        requestSecurityEmail: RequestSecurityEmail,
        config: AppConfig,
      ): SignInProviderEventsHandler =>
        new SignInProviderEventsHandler(
          consumers,
          requestSecurityEmail,
          config.SIGN_IN_PROVIDER_EMAILS_ENABLED,
        ),
    },
    sendSecurityEmailHandlerProvider,
    sendSignInProviderEmailHandlerProvider,
    expireSecurityEmailsHandlerProvider,
    sendActivityNoticeProvider,
    sendQuotaAlertEmailProvider,
    sendSalesRequestEmailProvider,
    sendOrganizationDeletionEmailProvider,
    {
      provide: SendSiteContactEmail,
      inject: [EMAIL_SENDER],
      useFactory: (sender: SiteContactEmailSender) => new SendSiteContactEmail(sender),
    },
  ],
  exports: [
    SendActivityNotice,
    SendQuotaAlertEmail,
    SendSiteContactEmail,
    SendSalesRequestEmail,
    SendOrganizationDeletionEmail,
    EraseInvitationEmailOrganizationData,
  ],
})
export class EmailModule {}
