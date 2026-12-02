import { quotaThresholdReachedV1Schema } from '@cadenway/contracts/events/billing-service';
import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import type { JobsService } from '@cadenway/nest-jobs';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { QUOTA_ALERT_QUEUE, QUOTA_ALERT_V2_QUEUE } from '../../../../../../config/job-queues.js';
import type { QuotaAlert } from '../../../../application/models/alerts/quota-alert.model.js';
import { JobsQuotaAlertQueue } from './jobs-quota-alert-queue.adapter.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const camilleMartin = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';

/** The contract example: Atelier Nord reaches eight of its ten seats. */
const seats: QuotaAlert = {
  eventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d40',
  metric: 'seats',
  thresholdPercent: 80,
  used: 8,
  limit: 10,
  periodStart: null,
};

/** The contract example: Atelier Nord reaches 8,000 of its 10,000 automation runs of December. */
const automationRuns: QuotaAlert = {
  eventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d80',
  metric: 'automation-runs',
  thresholdPercent: 80,
  used: 8_000,
  limit: 10_000,
  periodStart: '2026-12-01T00:00:00Z',
};

/**
 * The `quota.alert` job payload as the worker of the releases before v2 reads it, copied from that
 * release: a rollback leaves the jobs of this release to it.
 */
const previousReleaseAlert = quotaThresholdReachedV1Schema
  .pick({ metric: true, thresholdPercent: true, used: true, limit: true })
  .extend({ eventId: z.uuid() });
const previousReleasePayload = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('page'),
    alert: previousReleaseAlert,
    cursor: z.string().min(1).max(1_024).nullable(),
  }),
  z.strictObject({ kind: z.literal('deliver'), alert: previousReleaseAlert, userId: z.uuid() }),
  z.strictObject({ kind: z.literal('in-app'), sourceEventId: z.uuid(), userId: z.uuid() }),
]);

/** Records the jobs the adapter enqueues in Atelier Nord's transaction. */
function setup(queueName: string, shape: 'v1' | 'v2') {
  const scope = { kind: 'tenant', organizationId: atelierNord } as unknown as TransactionScope;
  const tenant = {
    run: <T>(work: (current: TransactionScope) => Promise<T>): Promise<T> => work(scope),
  } as unknown as TenantTransactionRunner;
  const enqueue = vi
    .fn<JobsService['enqueue']>()
    .mockResolvedValue({ jobId: 'job', duplicate: false });
  return {
    scope,
    queue: new JobsQuotaAlertQueue(tenant, { enqueue }, queueName, shape),
    jobs: () =>
      enqueue.mock.calls.map(([, queue, payload, options]) => ({
        queue,
        payload,
        key: options?.occurrenceKey,
      })),
  };
}

describe('JobsQuotaAlertQueue', () => {
  it('keeps the quota.alert payloads and keys of the releases before v2', async () => {
    const { scope, queue, jobs } = setup(QUOTA_ALERT_QUEUE, 'v1');

    await queue.enqueueFirstPage(scope, seats);
    await queue.stagePage(atelierNord, seats, [camilleMartin], 'next');

    const alert = {
      eventId: seats.eventId,
      metric: 'seats',
      thresholdPercent: 80,
      used: 8,
      limit: 10,
    };
    expect(jobs()).toEqual([
      {
        queue: QUOTA_ALERT_QUEUE,
        payload: { kind: 'page', alert, cursor: null },
        key: `${seats.eventId}:page:`,
      },
      {
        queue: QUOTA_ALERT_QUEUE,
        payload: { kind: 'deliver', alert, userId: camilleMartin },
        key: `${seats.eventId}:recipient:${camilleMartin}`,
      },
      {
        queue: QUOTA_ALERT_QUEUE,
        payload: { kind: 'in-app', sourceEventId: seats.eventId, userId: camilleMartin },
        key: `${seats.eventId}:in-app:${camilleMartin}`,
      },
      {
        queue: QUOTA_ALERT_QUEUE,
        payload: { kind: 'page', alert, cursor: 'next' },
        key: `${seats.eventId}:page:next`,
      },
    ]);
    for (const { payload } of jobs()) {
      expect(previousReleasePayload.safeParse(payload).success).toBe(true);
    }
  });

  it('carries the month of a monthly allowance on the quota.alert.v2 queue only', async () => {
    const { scope, queue, jobs } = setup(QUOTA_ALERT_V2_QUEUE, 'v2');

    await queue.enqueueFirstPage(scope, automationRuns);

    expect(jobs()).toEqual([
      {
        queue: QUOTA_ALERT_V2_QUEUE,
        payload: { kind: 'page', alert: automationRuns, cursor: null },
        key: `${automationRuns.eventId}:page:`,
      },
    ]);
    expect(previousReleasePayload.safeParse(jobs()[0]?.payload).success).toBe(false);
  });

  it('refuses a monthly allowance on the quota.alert payload, which cannot carry its month', async () => {
    const { scope, queue, jobs } = setup(QUOTA_ALERT_QUEUE, 'v1');

    await expect(queue.enqueueFirstPage(scope, automationRuns)).rejects.toThrow(
      'Only seat and storage alerts use the quota.alert payload.',
    );
    expect(jobs()).toEqual([]);
  });

  it('refuses to stage a page outside its organization transaction', async () => {
    const { queue } = setup(QUOTA_ALERT_QUEUE, 'v1');

    await expect(
      queue.stagePage('019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b99', seats, [camilleMartin], null),
    ).rejects.toThrow('Quota alert jobs require their organization transaction.');
  });
});
