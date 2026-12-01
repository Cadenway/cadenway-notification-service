import type { FactoryProvider } from '@nestjs/common';

import type { EmailSender } from '../../../../application/ports/outbound/smtp/code-email/email-sender.port.js';
import type { SalesRequestRenderer } from '../../../../application/ports/outbound/templates/sales-request/sales-request-renderer.port.js';
import { SendSalesRequestEmail } from '../../../../application/use-cases/commands/sales-request/send-sales-request-email/send-sales-request-email.use-case.js';
import { EMAIL_RENDERER } from '../../../tokens/code-email/email-renderer.token.js';
import { EMAIL_SENDER } from '../../../tokens/code-email/email-sender.token.js';

/** Exposes the sales request e-mail through the existing Email runtime. */
export const sendSalesRequestEmailProvider: FactoryProvider<SendSalesRequestEmail> = {
  provide: SendSalesRequestEmail,
  inject: [EMAIL_RENDERER, EMAIL_SENDER],
  useFactory: (renderer: SalesRequestRenderer, sender: EmailSender) =>
    new SendSalesRequestEmail(renderer, sender),
};
