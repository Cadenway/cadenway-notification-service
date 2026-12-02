import { describe, expect, it, vi } from 'vitest';

import type { DeletedOrganizationTombstone } from '../../../../models/recovery/deleted-organization-tombstone.model.js';
import type { DeletedOrganizationsReader } from '../../../../ports/outbound/organization/recovery/deleted-organizations-reader.port.js';
import type { RecoveryCursorStore } from '../../../../ports/outbound/persistence/recovery/recovery-cursor-store.port.js';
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
const day = 24 * 60 * 60_000;

type Page = Awaited<ReturnType<DeletedOrganizationsReader['readPage']>>;

/** A page of the export. */
function page(items: readonly DeletedOrganizationTombstone[], nextCursor: string | null): Page {
  return { kind: 'page', items, nextCursor };
}

function setup(
  pages: ReadonlyMap<string | null, Page>,
  kept: Awaited<ReturnType<RecoveryCursorStore['read']>>,
  applied: ReadonlySet<string> = new Set(),
) {
  const readPage = vi.fn<DeletedOrganizationsReader['readPage']>((cursor) => {
    const found = pages.get(cursor);
    return found === undefined ? Promise.reject(new Error('unavailable')) : Promise.resolve(found);
  });
  const cursors = {
    read: vi.fn(() => Promise.resolve(kept)),
    saveCursor: vi.fn<RecoveryCursorStore['saveCursor']>().mockResolvedValue(),
    saveScan: vi.fn<RecoveryCursorStore['saveScan']>().mockResolvedValue(),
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
const recentScan = { scanCursor: null, scannedAt: now - 60_000 };

describe('RecoverDeletedOrganizations', () => {
  it('applies every tombstone from the kept cursor and keeps the cursor of each next page', async () => {
    const { useCase, readPage, cursors, record } = setup(
      new Map([
        ['c1', page([studioPivot], 'c2')],
        ['c2', page([atelierNord], null)],
      ]),
      { cursor: 'c1', ...recentScan },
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
    expect(cursors.saveCursor).toHaveBeenCalledExactlyOnceWith('c2');
    expect(cursors.saveScan).not.toHaveBeenCalled();
  });

  it('resumes the unfinished erasures first, even when the export is unavailable', async () => {
    const { useCase, listUnerased, resumeErasure } = setup(new Map(), {
      cursor: 'c1',
      ...recentScan,
    });

    await expect(useCase.execute({ signal })).rejects.toThrow('unavailable');

    expect(listUnerased).toHaveBeenCalledExactlyOnceWith(now - 3_600_000, 100);
    expect(resumeErasure).toHaveBeenCalledExactlyOnceWith(
      studioPivot.organizationId,
      `resume:${String(Math.floor(now / 3_600_000))}`,
    );
  });

  it('starts again from the first page when organization-service refuses the kept cursor', async () => {
    const { useCase, readPage, cursors } = setup(
      new Map<string | null, Page>([
        ['stale', { kind: 'cursor-rejected' }],
        [null, page([atelierNord], null)],
      ]),
      { cursor: 'stale', ...recentScan },
    );

    await expect(useCase.execute({ signal })).resolves.toMatchObject({ recovered: 1 });

    expect(readPage.mock.calls.map(([cursor]) => cursor)).toEqual(['stale', null]);
    expect(cursors.saveCursor).toHaveBeenCalledExactlyOnceWith(null);
    // Reading from the first page to the end is a full scan.
    expect(cursors.saveScan).toHaveBeenCalledExactlyOnceWith(null, now);
  });

  it('reads the whole export again once a day, on a cursor of its own', async () => {
    const { useCase, readPage, cursors, record } = setup(
      new Map([
        ['c9', page([], null)],
        [null, page([studioPivot], 's1')],
        ['s1', page([atelierNord], null)],
      ]),
      { cursor: 'c9', scanCursor: null, scannedAt: now - day },
      new Set([studioPivot.organizationId]),
    );

    await expect(useCase.execute({ signal })).resolves.toEqual({
      pages: 3,
      recovered: 1,
      resumed: 1,
    });

    expect(readPage.mock.calls.map(([cursor]) => cursor)).toEqual(['c9', null, 's1']);
    expect(record).toHaveBeenCalledTimes(2);
    expect(cursors.saveCursor).not.toHaveBeenCalled();
    expect(cursors.saveScan.mock.calls).toEqual([
      ['s1', now - day],
      [null, now],
    ]);
  });

  it('continues a full rescan where the previous run stopped', async () => {
    const { useCase, readPage, cursors } = setup(
      new Map([
        ['c9', page([], null)],
        ['s7', page([atelierNord], null)],
      ]),
      { cursor: 'c9', scanCursor: 's7', scannedAt: null },
    );

    await useCase.execute({ signal });

    expect(readPage.mock.calls.map(([cursor]) => cursor)).toEqual(['c9', 's7']);
    expect(cursors.saveScan).toHaveBeenCalledExactlyOnceWith(null, now);
  });
});
