import type { Job } from '@cadenway/nest-jobs';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { EraseSalesRequests } from '../../../../application/use-cases/commands/retention/erase-sales-requests/erase-sales-requests.use-case.js';
import { EraseSalesRequestsHandler } from './erase-sales-requests.handler.js';

/** A job of the sweep queue. */
function jobOf(payload: unknown, organizationId: string | null): Job {
  return {
    id: '019a7005-0000-7000-8000-000000000002',
    queue: 'sales-request.erase',
    payload,
    organizationId,
    attempt: 1,
    signal: new AbortController().signal,
  };
}

describe('EraseSalesRequestsHandler', () => {
  beforeAll(() => {
    // The handler logs each sweep; the console of the test run stays quiet.
    Logger.overrideLogger(false);
  });

  afterAll(() => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']);
  });

  it('schedules the sweep every hour in UTC and registers its worker', async () => {
    const schedule = vi.fn().mockResolvedValue(undefined);
    const work = vi.fn().mockResolvedValue(undefined);
    const handler = new EraseSalesRequestsHandler(
      { schedule, work },
      { execute: vi.fn() },
      'sales-request.erase',
      '0 * * * *',
    );

    await handler.onApplicationBootstrap();

    expect(schedule).toHaveBeenCalledWith('sales-request.erase', '0 * * * *', { timeZone: 'UTC' });
    expect(work).toHaveBeenCalledWith('sales-request.erase', expect.any(Function));
  });

  it('runs the sweep for a scheduled system job', async () => {
    const execute = vi
      .fn<EraseSalesRequests['execute']>()
      .mockResolvedValue({ failed: 0, unconfirmed: 0, erased: 1 });
    const handler = new EraseSalesRequestsHandler(
      { schedule: vi.fn(), work: vi.fn() },
      { execute },
      'q',
      '0 * * * *',
    );

    await handler.handle(jobOf(null, null));

    expect(execute).toHaveBeenCalledOnce();
  });

  it('refuses a job scoped to an organization or carrying a payload', async () => {
    const execute = vi.fn<EraseSalesRequests['execute']>();
    const handler = new EraseSalesRequestsHandler(
      { schedule: vi.fn(), work: vi.fn() },
      { execute },
      'q',
      '0 * * * *',
    );

    await expect(
      handler.handle(jobOf(null, '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f')),
    ).rejects.toThrow('Invalid sales request sweep job.');
    await expect(handler.handle(jobOf({}, null))).rejects.toThrow(
      'Invalid sales request sweep job.',
    );
    expect(execute).not.toHaveBeenCalled();
  });
});
