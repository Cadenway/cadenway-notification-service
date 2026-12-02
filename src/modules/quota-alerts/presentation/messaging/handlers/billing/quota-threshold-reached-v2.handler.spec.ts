import {
  eventSchemas,
  QUOTA_THRESHOLD_REACHED_V2,
  type QuotaThresholdReachedV2,
} from '@cadenway/contracts/events/billing-service';
import type { EventConsumers, EventContext } from '@cadenway/nest-messaging';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { RequestQuotaAlert } from '../../../../application/use-cases/commands/alerts/request-quota-alert/request-quota-alert.use-case.js';
import { QuotaThresholdReachedV2Handler } from './quota-threshold-reached-v2.handler.js';

type Subscription = Parameters<EventConsumers['subscribe']>[0];

/** The contract example: Atelier Nord reaches 400,000 of its 500,000 API calls of December 2026. */
const atelierNordApiCalls: QuotaThresholdReachedV2 = eventSchemas[QUOTA_THRESHOLD_REACHED_V2].parse(
  {
    id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d81',
    occurredAt: '2026-12-22T08:15:00Z',
    organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
    actor: { type: 'system', id: 'billing-service' },
    version: 1,
    metric: 'api-calls',
    thresholdPercent: 80,
    used: 400_120,
    limit: 500_000,
    periodStart: '2026-12-01T00:00:00Z',
  },
);

/** Subscribes the handler and returns the registered delivery callback. */
async function setup(status: 'active' | 'pending' | 'deleted' = 'active'): Promise<{
  readonly subscription: Subscription;
  readonly execute: ReturnType<typeof vi.fn<RequestQuotaAlert['execute']>>;
  readonly deliver: (event: QuotaThresholdReachedV2) => Promise<void>;
}> {
  const subscribe = vi.fn<EventConsumers['subscribe']>().mockResolvedValue(undefined);
  const execute = vi.fn<RequestQuotaAlert['execute']>().mockResolvedValue('staged');
  await new QuotaThresholdReachedV2Handler(
    { subscribe },
    { execute },
    { execute: () => Promise.resolve(status) },
  ).onApplicationBootstrap();
  const [call] = subscribe.mock.calls;
  if (call === undefined) throw new Error('The handler did not subscribe.');
  const [subscription] = call;
  const context = { signal: new AbortController().signal } as unknown as EventContext;
  return {
    subscription,
    execute,
    deliver: (event) =>
      (
        subscription.handle as (
          payload: QuotaThresholdReachedV2,
          context: EventContext,
        ) => Promise<void>
      )(event, context),
  };
}

describe('QuotaThresholdReachedV2Handler', () => {
  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  afterAll(() => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']);
  });

  it('subscribes its own durable consumer to new v2 events with the contract schemas', async () => {
    const { subscription } = await setup();

    expect(subscription).toMatchObject({
      handler: 'notify-quota-threshold-v2',
      event: 'quota.threshold-reached.v2',
      schemas: eventSchemas,
      deliverPolicy: 'new',
    });
  });

  it('drops a crossing of an organization deleted for good', async () => {
    const { execute, deliver } = await setup('deleted');

    await deliver(atelierNordApiCalls);

    expect(execute).not.toHaveBeenCalled();
  });

  it('stages a monthly allowance crossing with its month and Billing quota version', async () => {
    const { execute, deliver } = await setup();

    await deliver(atelierNordApiCalls);

    expect(execute).toHaveBeenCalledExactlyOnceWith({
      organizationId: atelierNordApiCalls.organizationId,
      quotaVersion: 1,
      alert: {
        eventId: atelierNordApiCalls.id,
        metric: 'api-calls',
        thresholdPercent: 80,
        used: 400_120,
        limit: 500_000,
        periodStart: '2026-12-01T00:00:00Z',
      },
    });
  });

  it('acknowledges a metric this release cannot describe without staging an alert', async () => {
    const { execute, deliver } = await setup();

    await expect(
      deliver({ ...atelierNordApiCalls, metric: 'ai-credits', periodStart: null }),
    ).resolves.toBeUndefined();

    expect(execute).not.toHaveBeenCalled();
  });

  it('ignores a crossing that the Billing system actor did not confirm', async () => {
    const { execute, deliver } = await setup();

    await deliver({ ...atelierNordApiCalls, actor: { type: 'user', id: 'camille-martin' } });

    expect(execute).not.toHaveBeenCalled();
  });
});
