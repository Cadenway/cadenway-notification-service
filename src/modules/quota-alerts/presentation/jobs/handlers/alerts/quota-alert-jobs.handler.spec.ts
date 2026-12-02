import { describe, expect, it, vi } from 'vitest';

import type { PlanQuotaAlertPage } from '../../../../application/use-cases/commands/alerts/plan-quota-alert-page/plan-quota-alert-page.use-case.js';
import type { SendQuotaAlert } from '../../../../application/use-cases/commands/alerts/send-quota-alert/send-quota-alert.use-case.js';
import { QuotaAlertJobsHandler } from './quota-alert-jobs.handler.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const camilleMartin = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const eventId = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d40';

/** Binds lightweight commands to the worker of one queue and returns a job runner. */
function setup(shape: 'v1' | 'v2') {
  const plan = vi.fn<PlanQuotaAlertPage['execute']>().mockResolvedValue(undefined);
  const send = vi.fn<SendQuotaAlert['execute']>().mockResolvedValue(undefined);
  const handler = new QuotaAlertJobsHandler(
    { work: vi.fn() },
    { execute: plan },
    { execute: send },
    { execute: vi.fn() },
    shape === 'v1' ? 'quota.alert' : 'quota.alert.v2',
    shape,
  );
  const run = (payload: unknown): Promise<void> =>
    handler.handle({
      id: '019a7006-0000-7000-8000-000000000001',
      queue: 'quota.alert',
      payload,
      organizationId: atelierNord,
      attempt: 1,
      signal: new AbortController().signal,
    });
  return { plan, send, run };
}

describe('QuotaAlertJobsHandler', () => {
  it('reads a quota.alert page job of any release as a stock crossing without a month', async () => {
    const { plan, run } = setup('v1');

    await run({
      kind: 'page',
      alert: { eventId, metric: 'seats', thresholdPercent: 80, used: 8, limit: 10 },
      cursor: null,
    });

    expect(plan).toHaveBeenCalledWith(
      {
        organizationId: atelierNord,
        cursor: null,
        alert: {
          eventId,
          metric: 'seats',
          thresholdPercent: 80,
          used: 8,
          limit: 10,
          periodStart: null,
        },
      },
      expect.any(AbortSignal),
    );
  });

  it('reads a monthly allowance alert with its month on the quota.alert.v2 queue', async () => {
    const { send, run } = setup('v2');
    const alert = {
      eventId,
      metric: 'automation-runs',
      thresholdPercent: 80,
      used: 8_000,
      limit: 10_000,
      periodStart: '2026-12-01T00:00:00Z',
    };

    await run({ kind: 'deliver', alert, userId: camilleMartin });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: atelierNord, userId: camilleMartin, alert }),
      expect.any(AbortSignal),
    );
  });

  it.each([
    ['v1', { eventId, metric: 'api-calls', thresholdPercent: 80, used: 8, limit: 10 }],
    [
      'v2',
      {
        eventId,
        metric: 'ai-credits',
        thresholdPercent: 80,
        used: 8,
        limit: 10,
        periodStart: null,
      },
    ],
  ] as const)('refuses a %s job for a metric its queue cannot carry', async (shape, alert) => {
    const { send, run } = setup(shape);

    await expect(run({ kind: 'deliver', alert, userId: camilleMartin })).rejects.toThrow(
      'The quota alert job has an invalid organization or payload.',
    );
    expect(send).not.toHaveBeenCalled();
  });
});
