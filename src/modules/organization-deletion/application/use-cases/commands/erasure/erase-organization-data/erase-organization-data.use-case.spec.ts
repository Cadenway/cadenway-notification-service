import { describe, expect, it, vi } from 'vitest';

import type { OrganizationDataEraser } from '../../../../ports/outbound/erasure/erasure/organization-data-eraser.port.js';
import type { OrganizationErasureUnitOfWork } from '../../../../ports/outbound/transactions/erasure/organization-erasure-unit-of-work.port.js';
import { EraseOrganizationData } from './erase-organization-data.use-case.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/** An eraser of a module that holds a given number of rows of the organization. */
function eraser(name: string, rows: number): OrganizationDataEraser & { remaining: () => number } {
  let left = rows;
  return {
    name,
    remaining: () => left,
    eraseBatch: vi.fn((_organizationId: string, limit: number) => {
      const deleted = Math.min(limit, left);
      left -= deleted;
      return Promise.resolve(deleted);
    }),
  };
}

/**
 * A unit of work that serializes its passes as the advisory lock does, and records whether a pass
 * ever ran while another one held the lock.
 */
function lockedWork(): OrganizationErasureUnitOfWork & {
  readonly passes: () => number;
  readonly overlapped: () => boolean;
} {
  let tail: Promise<unknown> = Promise.resolve();
  let holders = 0;
  let passes = 0;
  let overlapped = false;
  return {
    passes: () => passes,
    overlapped: () => overlapped,
    run<TResult>(_organizationId: string, work: () => Promise<TResult>): Promise<TResult> {
      const next = tail.then(async () => {
        holders += 1;
        passes += 1;
        if (holders > 1) overlapped = true;
        try {
          await Promise.resolve();
          return await work();
        } finally {
          holders -= 1;
        }
      });
      tail = next.catch(() => undefined);
      return next;
    },
  };
}

function setup(erasers: readonly OrganizationDataEraser[]) {
  const markErased = vi.fn<(organizationId: string) => Promise<void>>().mockResolvedValue();
  const continueErasure = vi
    .fn<(organizationId: string, chain: string, round: number) => Promise<void>>()
    .mockResolvedValue();
  const work = lockedWork();
  return {
    work,
    markErased,
    continueErasure,
    useCase: new EraseOrganizationData(erasers, work, { markErased }, { continueErasure }),
  };
}

const signal = new AbortController().signal;

describe('EraseOrganizationData', () => {
  it('erases every module, then records the end in a pass that found nothing left', async () => {
    const inbox = eraser('inbox', 1_200);
    const reminders = eraser('reminders', 3);
    const { useCase, markErased, continueErasure, work } = setup([inbox, reminders]);

    await expect(
      useCase.execute({ organizationId: atelierNord, chain: 'initial', round: 1, signal }),
    ).resolves.toEqual({ erased: 1_203, finished: true });

    expect(inbox.remaining()).toBe(0);
    expect(reminders.remaining()).toBe(0);
    expect(work.passes()).toBe(4);
    expect(markErased).toHaveBeenCalledExactlyOnceWith(atelierNord);
    expect(continueErasure).not.toHaveBeenCalled();
  });

  it('hands over to the next round once its budget is spent, and resumes where it stopped', async () => {
    const inbox = eraser('inbox', 50 * 500 + 10);
    const { useCase, markErased, continueErasure } = setup([inbox]);

    await expect(
      useCase.execute({ organizationId: atelierNord, chain: 'initial', round: 1, signal }),
    ).resolves.toEqual({ erased: 25_000, finished: false });
    expect(continueErasure).toHaveBeenCalledExactlyOnceWith(atelierNord, 'initial', 2);
    expect(markErased).not.toHaveBeenCalled();

    await expect(
      useCase.execute({ organizationId: atelierNord, chain: 'initial', round: 2, signal }),
    ).resolves.toEqual({ erased: 10, finished: true });
    expect(markErased).toHaveBeenCalledOnce();
  });

  it('serializes overlapping jobs of the organization and records the end only once nothing is left', async () => {
    const inbox = eraser('inbox', 2_000);
    const { useCase, markErased, work } = setup([inbox]);

    const results = await Promise.all([
      useCase.execute({ organizationId: atelierNord, chain: 'initial', round: 1, signal }),
      useCase.execute({ organizationId: atelierNord, chain: 'resume:1', round: 1, signal }),
    ]);

    expect(work.overlapped()).toBe(false);
    expect(results.every(({ finished }) => finished)).toBe(true);
    expect(results.reduce((sum, { erased }) => sum + erased, 0)).toBe(2_000);
    expect(inbox.remaining()).toBe(0);
    // Each job records the end in its own pass that found nothing left.
    expect(markErased).toHaveBeenCalledTimes(2);
  });

  it('stops before a pass when the attempt is aborted', async () => {
    const inbox = eraser('inbox', 10);
    const { useCase } = setup([inbox]);

    await expect(
      useCase.execute({
        organizationId: atelierNord,
        chain: 'initial',
        round: 1,
        signal: AbortSignal.abort(new Error('shutdown')),
      }),
    ).rejects.toThrow('shutdown');
    expect(inbox.remaining()).toBe(10);
  });
});
