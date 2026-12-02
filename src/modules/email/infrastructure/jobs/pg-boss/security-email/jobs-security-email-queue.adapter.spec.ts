import type { SystemTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import type { JobsService } from '@cadenway/nest-jobs';
import { describe, expect, it, vi } from 'vitest';
import type { SecurityEmailTemplate } from '../../../../domain/value-objects/security-email/security-email-template.value-object.js';
import { JobsSecurityEmailQueue, queueOf } from './jobs-security-email-queue.adapter.js';

/**
 * The templates of `security_email_deliveries` the previous release reads, copied from it: its
 * worker of `email.send-security` fails every attempt of a delivery with another template.
 */
const previousReleaseTemplates: readonly SecurityEmailTemplate[] = [
  'password-reset',
  'password-changed',
  'email-changed',
  'new-device',
  'deletion-scheduled',
  'deletion-cancelled',
  'two-step-enabled',
  'two-step-disabled',
  'authenticator-app-replaced',
  'backup-codes-regenerated',
  'security-key-added',
  'security-key-removed',
];

/** Every queue the previous release works, copied from its `src/config/job-queues.ts`. */
const previousReleaseQueues: readonly string[] = [
  'email.send-site-contact',
  'site.recover-contact',
  'email.send-code',
  'email.expire-codes',
  'email.send-invitation',
  'email.expire-invitations',
  'email.send-security',
  'email.expire-security',
  'reminder.request-authorization',
  'inbox.retry-delivery-authorization',
  'activity.plan-email',
  'activity.stage-email',
  'activity.send-email',
  'quota.alert',
  'quota.alert.v2',
  'quota.erase-crossings',
  'email.send-sales-request',
  'sales-request.erase',
  'organization-deletion.send-email',
  'organization-deletion.erase',
  'organization-deletion.recover',
];

/**
 * Builds the adapter over a system runner that runs its work at once and a recording `enqueue`.
 *
 * @returns The adapter and the recorded `enqueue`.
 */
function setup(): {
  readonly queue: JobsSecurityEmailQueue;
  readonly enqueue: ReturnType<typeof vi.fn<JobsService['enqueue']>>;
} {
  const scope = { kind: 'system' } as unknown as TransactionScope;
  const system = {
    run: <T>(work: (current: TransactionScope) => Promise<T>): Promise<T> => work(scope),
  } as unknown as SystemTransactionRunner;
  const enqueue = vi
    .fn<JobsService['enqueue']>()
    .mockResolvedValue({ jobId: 'job', duplicate: false });
  return {
    queue: new JobsSecurityEmailQueue(system, { enqueue } as unknown as JobsService),
    enqueue,
  };
}

describe('JobsSecurityEmailQueue', () => {
  it.each(previousReleaseTemplates)(
    'keeps %s on email.send-security, which both releases work',
    async (template) => {
      const { queue, enqueue } = setup();

      await queue.enqueue('019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e01', template);

      expect(enqueue).toHaveBeenCalledWith(
        { kind: 'system' },
        'email.send-security',
        { deliveryId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e01' },
        { occurrenceKey: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e01' },
      );
    },
  );

  it.each<SecurityEmailTemplate>(['sign-in-provider-linked', 'sign-in-provider-unlinked'])(
    'enqueues %s on email.send-sign-in-provider, with the delivery id only',
    async (template) => {
      const { queue, enqueue } = setup();

      await queue.enqueue('019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e10', template);

      expect(enqueue).toHaveBeenCalledWith(
        { kind: 'system' },
        'email.send-sign-in-provider',
        { deliveryId: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e10' },
        { occurrenceKey: '019a6b44-0a1b-7c2d-8e3f-4a5b6c7d8e10' },
      );
    },
  );

  it('keeps the e-mails of the sign-in providers off every queue the previous release works', () => {
    for (const template of ['sign-in-provider-linked', 'sign-in-provider-unlinked'] as const) {
      expect(previousReleaseQueues).not.toContain(queueOf(template));
    }
  });
});
