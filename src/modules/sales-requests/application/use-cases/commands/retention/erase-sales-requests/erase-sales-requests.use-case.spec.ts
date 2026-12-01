import { describe, expect, it } from 'vitest';

import { EraseSalesRequests } from './erase-sales-requests.use-case.js';

describe('EraseSalesRequests', () => {
  it('fails the deliveries pending for two days, then erases the requests settled 30 days ago', async () => {
    const calls: string[] = [];

    const output = await new EraseSalesRequests({
      failPendingOlderThan: (hours) => {
        calls.push(`fail ${String(hours)}h`);
        return Promise.resolve(2);
      },
      eraseSettledOlderThan: (days) => {
        calls.push(`erase ${String(days)}d`);
        return Promise.resolve(3);
      },
    }).execute();

    expect(calls).toEqual(['fail 48h', 'erase 30d']);
    expect(output).toEqual({ failed: 2, erased: 3 });
  });
});
