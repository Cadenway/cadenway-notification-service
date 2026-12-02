import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import type { JobsService } from '@cadenway/nest-jobs';
import { describe, expect, it, vi } from 'vitest';

import { QUOTA_ALERT_QUEUE } from '../../../../../../config/job-queues.js';
import type { QuotaAlert } from '../../../../application/models/alerts/quota-alert.model.js';
import { JobsQuotaAlertQueue } from './jobs-quota-alert-queue.adapter.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const camilleMartin = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';

/** The v1 event of the contract example: Atelier Nord reaches eight of its ten seats. */
const seatsV1: QuotaAlert = {
  eventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d40',
  metric: 'seats',
  thresholdPercent: 80,
  used: 8,
  limit: 10,
  version: 4,
  periodStart: null,
};

/** Its v2 twin: another event of the same crossing, with the same version. */
const seatsV2: QuotaAlert = { ...seatsV1, eventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d82' };

/** Records the occurrence keys the adapter enqueues in Atelier Nord's transaction. */
function setup(): { readonly queue: JobsQuotaAlertQueue; readonly keys: () => string[] } {
  const scope = { kind: 'tenant', organizationId: atelierNord } as unknown as TransactionScope;
  const tenant = {
    run: <T>(work: (current: TransactionScope) => Promise<T>): Promise<T> => work(scope),
  } as unknown as TenantTransactionRunner;
  const enqueue = vi
    .fn<JobsService['enqueue']>()
    .mockResolvedValue({ jobId: 'job', duplicate: false });
  return {
    queue: new JobsQuotaAlertQueue(tenant, { enqueue }),
    keys: () =>
      enqueue.mock.calls.map(([, queue, , options]) => {
        expect(queue).toBe(QUOTA_ALERT_QUEUE);
        return options?.occurrenceKey ?? '';
      }),
  };
}

describe('JobsQuotaAlertQueue', () => {
  it('stages the v1 and v2 events of one seat crossing under the same occurrence keys', async () => {
    const first = setup();
    const second = setup();

    await first.queue.request(atelierNord, seatsV1);
    await first.queue.stagePage(atelierNord, seatsV1, [camilleMartin], 'next');
    await second.queue.request(atelierNord, seatsV2);
    await second.queue.stagePage(atelierNord, seatsV2, [camilleMartin], 'next');

    expect(first.keys()).toEqual([
      'crossing:seats:4:page:',
      `crossing:seats:4:recipient:${camilleMartin}`,
      `crossing:seats:4:in-app:${camilleMartin}`,
      'crossing:seats:4:page:next',
    ]);
    expect(second.keys()).toEqual(first.keys());
  });

  it('keeps distinct keys for another metric or a later crossing of the same metric', async () => {
    const { queue, keys } = setup();

    await queue.request(atelierNord, { ...seatsV1, metric: 'automation-runs' });
    await queue.request(atelierNord, { ...seatsV1, version: 5 });

    expect(keys()).toEqual(['crossing:automation-runs:4:page:', 'crossing:seats:5:page:']);
  });

  it('keeps the event keys of a job staged by an earlier release without a version', async () => {
    const { queue, keys } = setup();

    await queue.stagePage(atelierNord, { ...seatsV1, version: null }, [camilleMartin], null);

    expect(keys()).toEqual([
      `${seatsV1.eventId}:recipient:${camilleMartin}`,
      `${seatsV1.eventId}:in-app:${camilleMartin}`,
    ]);
  });
});
