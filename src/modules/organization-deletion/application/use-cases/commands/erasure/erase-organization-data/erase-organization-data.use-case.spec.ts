import { describe, expect, it, vi } from 'vitest';

import type { OrganizationDataEraser } from '../../../../ports/outbound/erasure/erasure/organization-data-eraser.port.js';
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

function setup(erasers: readonly OrganizationDataEraser[]) {
  const markErased = vi.fn<(organizationId: string) => Promise<void>>().mockResolvedValue();
  const continueErasure = vi
    .fn<(organizationId: string, chain: string, round: number) => Promise<void>>()
    .mockResolvedValue();
  return {
    markErased,
    continueErasure,
    useCase: new EraseOrganizationData(erasers, { markErased }, { continueErasure }),
  };
}

const signal = new AbortController().signal;

describe('EraseOrganizationData', () => {
  it('erases every module in order, then records the end of the erasure', async () => {
    const inbox = eraser('inbox', 1_200);
    const reminders = eraser('reminders', 3);
    const { useCase, markErased, continueErasure } = setup([inbox, reminders]);

    await expect(
      useCase.execute({ organizationId: atelierNord, chain: 'initial', round: 1, signal }),
    ).resolves.toEqual({ erased: 1_203, finished: true });

    expect(inbox.remaining()).toBe(0);
    expect(reminders.remaining()).toBe(0);
    expect(markErased).toHaveBeenCalledExactlyOnceWith(atelierNord);
    expect(continueErasure).not.toHaveBeenCalled();
  });

  it('hands over to the next round once its budget is spent, and resumes where it stopped', async () => {
    const inbox = eraser('inbox', 100 * 500 + 10);
    const { useCase, markErased, continueErasure } = setup([inbox]);

    await expect(
      useCase.execute({ organizationId: atelierNord, chain: 'initial', round: 1, signal }),
    ).resolves.toEqual({ erased: 50_000, finished: false });
    expect(continueErasure).toHaveBeenCalledExactlyOnceWith(atelierNord, 'initial', 2);
    expect(markErased).not.toHaveBeenCalled();

    await expect(
      useCase.execute({ organizationId: atelierNord, chain: 'initial', round: 2, signal }),
    ).resolves.toEqual({ erased: 10, finished: true });
    expect(markErased).toHaveBeenCalledOnce();
  });

  it('erases nothing more when run again after the end', async () => {
    const inbox = eraser('inbox', 0);
    const { useCase, markErased } = setup([inbox]);

    await expect(
      useCase.execute({ organizationId: atelierNord, chain: 'resume:1', round: 1, signal }),
    ).resolves.toEqual({ erased: 0, finished: true });
    expect(markErased).toHaveBeenCalledOnce();
  });

  it('stops before a batch when the attempt is aborted', async () => {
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
