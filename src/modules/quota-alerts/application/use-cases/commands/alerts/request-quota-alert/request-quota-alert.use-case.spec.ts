import { describe, expect, it, vi } from 'vitest';

import type { QuotaAlert } from '../../../../models/alerts/quota-alert.model.js';
import type { QuotaAlertIntakeStore } from '../../../../ports/outbound/transactions/alerts/quota-alert-intake-store.port.js';
import { RequestQuotaAlert } from './request-quota-alert.use-case.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/** The contract example: Atelier Nord reaches eight of its ten seats, quota version 4. */
const seats: QuotaAlert = {
  eventId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d40',
  metric: 'seats',
  thresholdPercent: 80,
  used: 8,
  limit: 10,
  periodStart: null,
};

/** Runs the use case on a store whose crossing receipt is new or already recorded. */
function setup(claimed: boolean) {
  const store = {
    claimCrossing: vi.fn<QuotaAlertIntakeStore['claimCrossing']>().mockResolvedValue(claimed),
    stageFirstPage: vi.fn<QuotaAlertIntakeStore['stageFirstPage']>().mockResolvedValue(undefined),
  };
  const run = vi.fn(
    (organizationId: string, work: (current: QuotaAlertIntakeStore) => Promise<unknown>) =>
      work(store),
  );
  const command = new RequestQuotaAlert({
    run: run as <T>(
      organizationId: string,
      work: (current: QuotaAlertIntakeStore) => Promise<T>,
    ) => Promise<T>,
  });
  return { store, run, command };
}

describe('RequestQuotaAlert', () => {
  it('claims a new crossing and stages its first page in the same organization transaction', async () => {
    const { store, run, command } = setup(true);

    await expect(
      command.execute({ organizationId: atelierNord, quotaVersion: 4, alert: seats }),
    ).resolves.toBe('staged');

    expect(run).toHaveBeenCalledExactlyOnceWith(atelierNord, expect.any(Function));
    expect(store.claimCrossing).toHaveBeenCalledWith(seats, 4);
    expect(store.claimCrossing).toHaveBeenCalledBefore(store.stageFirstPage);
    expect(store.stageFirstPage).toHaveBeenCalledWith(seats);
  });

  it('stages nothing for the twin of a crossing already claimed', async () => {
    const { store, command } = setup(false);

    await expect(
      command.execute({ organizationId: atelierNord, quotaVersion: 4, alert: seats }),
    ).resolves.toBe('duplicate');

    expect(store.stageFirstPage).not.toHaveBeenCalled();
  });
});
