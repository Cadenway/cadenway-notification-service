import { getOrganizationContext } from '@cadenway/nest-common';
import type { Job } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { DeliverSalesRequest } from '../../../../application/use-cases/commands/sales/deliver-sales-request/deliver-sales-request.use-case.js';
import { DeliverSalesRequestJobHandler } from './deliver-sales-request-job.handler.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const deliveryId = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d70';

/** A job of `email.send-sales-request` at a given attempt. */
function jobOf(payload: unknown, attempt: number, organizationId: string | null): Job {
  return {
    id: '019a7005-0000-7000-8000-000000000001',
    queue: 'email.send-sales-request',
    payload,
    organizationId,
    attempt,
    signal: new AbortController().signal,
  };
}

describe('DeliverSalesRequestJobHandler', () => {
  beforeAll(() => {
    // The handler logs each attempt; the console of the test run stays quiet.
    Logger.overrideLogger(false);
  });

  afterAll(() => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']);
  });

  it('runs the attempt in the organization of the job and flags the last one', async () => {
    const seen: (string | null | undefined)[] = [];
    const execute = vi.fn<DeliverSalesRequest['execute']>().mockImplementation(() => {
      seen.push(getOrganizationContext()?.organizationId);
      return Promise.resolve({ outcome: 'sent' });
    });
    const handler = new DeliverSalesRequestJobHandler(
      { work: vi.fn() },
      { execute },
      'email.send-sales-request',
      5,
    );

    await handler.handle(jobOf({ deliveryId }, 5, atelierNordId));

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ deliveryId, organizationId: atelierNordId, lastAttempt: true }),
    );
    expect(seen).toEqual([atelierNordId]);
  });

  it.each([
    [{ outcome: 'retry', failureCode: 'code ETIMEDOUT' }, 'rejects'],
    [{ outcome: 'failed', failureCode: 'code EENVELOPE, reply 550' }, 'rejects'],
    [{ outcome: 'contended' }, 'rejects'],
    [{ outcome: 'unconfirmed', failureCode: 'code ECONNECTION, command CONN' }, 'resolves'],
    [{ outcome: 'already-settled' }, 'resolves'],
  ] as const)('fails the job only for a refused attempt: %o %s', async (output, settles) => {
    const handler = new DeliverSalesRequestJobHandler(
      { work: vi.fn() },
      { execute: vi.fn<DeliverSalesRequest['execute']>().mockResolvedValue(output) },
      'email.send-sales-request',
      5,
    );

    const attempt = handler.handle(jobOf({ deliveryId }, 1, atelierNordId));

    if (settles === 'rejects') {
      await expect(attempt).rejects.toThrow(/^Sales request delivery failed\.$/u);
    } else {
      await expect(attempt).resolves.toBeUndefined();
    }
  });

  it.each([
    ['a job without organization', { deliveryId }, null],
    ['a job without delivery id', {}, atelierNordId],
    ['a job carrying more than the delivery id', { deliveryId, email: 'x@y.test' }, atelierNordId],
  ])('refuses %s', async (_case, payload, organizationId) => {
    const execute = vi.fn<DeliverSalesRequest['execute']>();
    const handler = new DeliverSalesRequestJobHandler({ work: vi.fn() }, { execute }, 'q', 5);

    await expect(handler.handle(jobOf(payload, 1, organizationId))).rejects.toThrow(
      'Invalid sales request delivery job.',
    );
    expect(execute).not.toHaveBeenCalled();
  });
});
