import { describe, expect, it, vi } from 'vitest';

import type { DeletedOrganizationTombstone } from '../../../../models/recovery/deleted-organization-tombstone.model.js';
import type { DeletedOrganizationsReader } from '../../../../ports/outbound/organization/recovery/deleted-organizations-reader.port.js';
import { RecoverDeletedOrganizations } from './recover-deleted-organizations.use-case.js';

/** Studio Pivot, the deleted organization of the contract example, and Atelier Nord. */
const studioPivot: DeletedOrganizationTombstone = {
  organizationId: '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50',
  deletedAt: Date.parse('2026-11-20T03:00:00Z'),
  ownerUserId: '019a5f3c-a1b2-7c3d-8e4f-5a6b7c8d9e32',
  organizationName: 'Studio Pivot',
};
const atelierNord: DeletedOrganizationTombstone = {
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  deletedAt: Date.parse('2026-11-21T03:00:00Z'),
  ownerUserId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  organizationName: 'Atelier Nord',
};
const now = Date.parse('2026-12-02T10:00:00Z');

function setup(
  pages: ReadonlyMap<string | null, Awaited<ReturnType<DeletedOrganizationsReader['readPage']>>>,
  kept: string | null,
  applied: ReadonlySet<string> = new Set(),
) {
  const readPage = vi.fn<DeletedOrganizationsReader['readPage']>((cursor) => {
    const page = pages.get(cursor);
    return page === undefined ? Promise.reject(new Error('unknown cursor')) : Promise.resolve(page);
  });
  const cursors = {
    read: vi.fn(() => Promise.resolve(kept)),
    save: vi.fn<(cursor: string) => Promise<void>>().mockResolvedValue(),
  };
  const record = vi.fn((tombstone: DeletedOrganizationTombstone) =>
    Promise.resolve(
      applied.has(tombstone.organizationId) ? ('dropped' as const) : ('applied' as const),
    ),
  );
  const listUnerased = vi
    .fn<(deletedBefore: number, limit: number) => Promise<readonly string[]>>()
    .mockResolvedValue([studioPivot.organizationId]);
  const resumeErasure = vi
    .fn<(organizationId: string, chain: string) => Promise<void>>()
    .mockResolvedValue();
  return {
    readPage,
    cursors,
    record,
    listUnerased,
    resumeErasure,
    useCase: new RecoverDeletedOrganizations(
      { readPage },
      cursors,
      { record },
      { listUnerased },
      { resumeErasure },
      () => now,
    ),
  };
}

const signal = new AbortController().signal;

describe('RecoverDeletedOrganizations', () => {
  it('applies every tombstone from the kept cursor and keeps the cursor of each next page', async () => {
    const { useCase, readPage, cursors, record } = setup(
      new Map([
        ['c1', { items: [studioPivot], nextCursor: 'c2' }],
        ['c2', { items: [atelierNord], nextCursor: null }],
      ]),
      'c1',
      new Set([studioPivot.organizationId]),
    );

    await expect(useCase.execute({ signal })).resolves.toEqual({
      pages: 2,
      recovered: 1,
      resumed: 1,
    });

    expect(readPage.mock.calls.map(([cursor]) => cursor)).toEqual(['c1', 'c2']);
    expect(record.mock.calls.map(([tombstone]) => tombstone.organizationName)).toEqual([
      'Studio Pivot',
      'Atelier Nord',
    ]);
    // The last page is read again by the next run: its cursor is the one kept.
    expect(cursors.save).toHaveBeenCalledExactlyOnceWith('c2');
  });

  it('starts from the first page before any cursor is kept', async () => {
    const { useCase, readPage, cursors } = setup(
      new Map([[null, { items: [], nextCursor: null }]]),
      null,
    );

    await useCase.execute({ signal });

    expect(readPage).toHaveBeenCalledExactlyOnceWith(null, signal);
    expect(cursors.save).not.toHaveBeenCalled();
  });

  it('enqueues again, once per hour, the erasures not finished an hour after the deletion', async () => {
    const { useCase, listUnerased, resumeErasure } = setup(
      new Map([[null, { items: [], nextCursor: null }]]),
      null,
    );

    await useCase.execute({ signal });

    expect(listUnerased).toHaveBeenCalledExactlyOnceWith(now - 3_600_000, 100);
    expect(resumeErasure).toHaveBeenCalledExactlyOnceWith(
      studioPivot.organizationId,
      `resume:${String(Math.floor(now / 3_600_000))}`,
    );
  });

  it('keeps the cursor of the pages applied before a failure', async () => {
    const { useCase, cursors } = setup(
      new Map([['c1', { items: [studioPivot], nextCursor: 'c2' }]]),
      'c1',
    );

    await expect(useCase.execute({ signal })).rejects.toThrow('unknown cursor');
    expect(cursors.save).toHaveBeenCalledExactlyOnceWith('c2');
  });
});
