import type { FactoryProvider } from '@nestjs/common';

import type { EmailSender } from '../../../../application/ports/outbound/smtp/code-email/email-sender.port.js';
import type { OrganizationDeletionRenderer } from '../../../../application/ports/outbound/templates/organization-deletion/organization-deletion-renderer.port.js';
import { SendOrganizationDeletionEmail } from '../../../../application/use-cases/commands/organization-deletion/send-organization-deletion-email/send-organization-deletion-email.use-case.js';
import { EMAIL_RENDERER } from '../../../tokens/code-email/email-renderer.token.js';
import { EMAIL_SENDER } from '../../../tokens/code-email/email-sender.token.js';

/** Exposes the e-mails of the deletion of an organization through the Email runtime. */
export const sendOrganizationDeletionEmailProvider: FactoryProvider<SendOrganizationDeletionEmail> =
  {
    provide: SendOrganizationDeletionEmail,
    inject: [EMAIL_RENDERER, EMAIL_SENDER],
    useFactory: (renderer: OrganizationDeletionRenderer, sender: EmailSender) =>
      new SendOrganizationDeletionEmail(renderer, sender),
  };
