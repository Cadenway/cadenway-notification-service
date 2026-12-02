import { JobsService } from '@cadenway/nest-jobs';
import type { FactoryProvider } from '@nestjs/common';
import {
  SEND_SIGN_IN_PROVIDER_EMAIL_MAX_ATTEMPTS,
  SEND_SIGN_IN_PROVIDER_EMAIL_QUEUE,
} from '../../../../../../config/job-queues.js';
import { SendSecurityEmail } from '../../../../application/use-cases/commands/security-email/send-security-email/send-security-email.use-case.js';
import { SEND_SIGN_IN_PROVIDER_EMAIL_HANDLER } from '../../../tokens/security-email/send-sign-in-provider-email-handler.token.js';
import { SendSecurityEmailHandler } from '../../../../presentation/jobs/handlers/security-email/send-security-email.handler.js';

/**
 * Constant sendSignInProviderEmailHandlerProvider
 *
 * @description
 * Registers the worker of `email.send-sign-in-provider`, the queue of the e-mails of the sign-in
 * providers, whatever `SIGN_IN_PROVIDER_EMAILS_ENABLED` says: jobs already accepted drain even when
 * the consumers are switched off. The work is that of `email.send-security`.
 *
 * @type {FactoryProvider<SendSecurityEmailHandler>}
 */
export const sendSignInProviderEmailHandlerProvider: FactoryProvider<SendSecurityEmailHandler> = {
  provide: SEND_SIGN_IN_PROVIDER_EMAIL_HANDLER,
  inject: [JobsService, SendSecurityEmail],
  useFactory: (jobs: JobsService, useCase: SendSecurityEmail): SendSecurityEmailHandler =>
    new SendSecurityEmailHandler(
      jobs,
      useCase,
      SEND_SIGN_IN_PROVIDER_EMAIL_QUEUE,
      SEND_SIGN_IN_PROVIDER_EMAIL_MAX_ATTEMPTS,
    ),
};
