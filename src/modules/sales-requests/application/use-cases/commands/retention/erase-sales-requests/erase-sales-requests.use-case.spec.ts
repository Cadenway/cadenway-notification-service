import { describe, expect, it } from 'vitest';

import { EraseSalesRequests } from './erase-sales-requests.use-case.js';

describe('EraseSalesRequests', () => {
  it('settles the stranded deliveries, then erases the requests settled 30 days ago', async () => {
    const calls: string[] = [];

    const output = await new EraseSalesRequests({
      settleStranded: () => {
        calls.push('settle stranded');
        return Promise.resolve({ failed: 2, unconfirmed: 1 });
      },
      eraseSettledOlderThan: (days) => {
        calls.push(`erase ${String(days)}d`);
        return Promise.resolve(3);
      },
    }).execute();

    expect(calls).toEqual(['settle stranded', 'erase 30d']);
    expect(output).toEqual({ failed: 2, unconfirmed: 1, erased: 3 });
  });
});
