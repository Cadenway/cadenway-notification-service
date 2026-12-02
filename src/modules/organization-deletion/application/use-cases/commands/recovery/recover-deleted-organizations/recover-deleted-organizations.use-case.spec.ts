import { describe, expect, it, vi } from 'vitest';

import type { DeletedOrganizationTombstone } from '../../../../models/recovery/deleted-organization-tombstone.model.js';
import type { OrganizationStop } from '../../../../models/recovery/organization-stop.model.js';
import type { OrganizationStops } from '../../../../ports/outbound/lifecycle/recovery/organization-stops.port.js';
import type { DeletedOrganizationsReader } from '../../../../ports/outbound/organization/recovery/deleted-organizations-reader.port.js';
import type { OrganizationDeletionStatesReader } from '../../../../ports/outbound/organization/recovery/organization-deletion-states-reader.port.js';
import type { ReconciliationProgressStore } from '../../../../ports/outbound/persistence/recovery/reconciliation-progress-store.port.js';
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
const releasedOrganization = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b99';
const rescheduledOrganization = '019a5f41-3c7e-7f2b-9d4a-6e8f0a2b4c61';
const deletedOrganization = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c51';
const unknownOrganization = '019a5f42-4d8f-7a3c-8e5b-7f9a1b3c5d72';
const deletionId = '019a7b20-3c4d-7e5f-8a6b-7c8d9e0f1a22';
const deleteAt = Date.parse('2027-01-04T09:00:00Z');
const now = Date.parse('2026-12-02T10:00:00Z');
const day = 24 * 60 * 60_000;

type Page = Awaited<ReturnType<DeletedOrganizationsReader['readPage']>>;
type Kept = Awaited<ReturnType<RecoveryCursorStore['read']>>;

type Progress = Awaited<ReturnType<ReconciliationProgressStore['read']>>;

/**
 * The durable progress of the reconciliation in memory, with the conditional writes of the
 * repository: each write after `request` applies only against the generation and position given.
 */
class MemoryReconciliations implements ReconciliationProgressStore {
  // #region Properties
  /** The progress as stored. */
  public progress: Progress;

  /** The listings of each generation. */
  public readonly listings = new Map<number, Set<string>>();

  /** Whether a full scan queued a generation behind the one in progress. */
  public queued = false;
  // #endregion

  // #region Constructor
  /** Starts from the given progress, generation 0 by default. */
  public constructor(progress: Partial<Progress> = {}) {
    this.progress = {
      generation: 0,
      reconciledGeneration: 0,
      pendingCursor: null,
      pendingComplete: false,
      stopsAfter: null,
      ...progress,
    };
  }
  // #endregion

  // #region Methods
  /** The progress. */
  public read(): Promise<Progress> {
    return Promise.resolve(this.progress);
  }

  /** As the repository: request. */
  public request(): Promise<number> {
    if (this.progress.generation !== this.progress.reconciledGeneration) {
      this.queued = true;
      return Promise.resolve(this.progress.generation);
    }
    const generation = this.progress.generation + 1;
    this.progress = {
      ...this.progress,
      generation,
      pendingCursor: null,
      pendingComplete: false,
      stopsAfter: null,
    };
    for (const kept of [...this.listings.keys()]) {
      if (kept < generation) this.listings.delete(kept);
    }
    return Promise.resolve(generation);
  }

  /** As the repository: advancePending. */
  public advancePending(
    generation: number,
    from: string | null,
    listed: readonly string[],
    next: string | null,
  ): Promise<boolean> {
    const current = this.progress;
    if (
      current.generation !== generation ||
      current.pendingComplete ||
      current.pendingCursor !== from
    ) {
      return Promise.resolve(false);
    }
    this.progress = { ...current, pendingCursor: next, pendingComplete: next === null };
    const kept = this.listings.get(generation) ?? new Set<string>();
    for (const organizationId of listed) kept.add(organizationId);
    this.listings.set(generation, kept);
    return Promise.resolve(true);
  }

  /** As the repository: restartPending. */
  public restartPending(generation: number, from: string): Promise<boolean> {
    if (this.progress.generation !== generation || this.progress.pendingCursor !== from) {
      return Promise.resolve(false);
    }
    this.progress = { ...this.progress, pendingCursor: null };
    this.listings.delete(generation);
    return Promise.resolve(true);
  }

  /** As the repository: listed. */
  public listed(generation: number): Promise<ReadonlySet<string>> {
    return Promise.resolve(new Set(this.listings.get(generation)));
  }

  /** As the repository: advanceStops. */
  public advanceStops(
    generation: number,
    from: OrganizationStop | null,
    next: OrganizationStop,
  ): Promise<boolean> {
    const current = this.progress;
    if (
      current.generation !== generation ||
      !current.pendingComplete ||
      current.stopsAfter?.organizationId !== from?.organizationId
    ) {
      return Promise.resolve(false);
    }
    this.progress = { ...current, stopsAfter: next };
    return Promise.resolve(true);
  }

  /** As the repository: complete. */
  public complete(generation: number, from: OrganizationStop | null): Promise<boolean> {
    const current = this.progress;
    if (
      current.generation !== generation ||
      !current.pendingComplete ||
      current.reconciledGeneration === generation ||
      current.stopsAfter?.organizationId !== from?.organizationId
    ) {
      return Promise.resolve(false);
    }
    this.progress = { ...current, reconciledGeneration: generation };
    this.listings.delete(generation);
    if (this.queued) {
      this.queued = false;
      this.progress = {
        ...this.progress,
        generation: generation + 1,
        pendingCursor: null,
        pendingComplete: false,
        stopsAfter: null,
      };
    }
    return Promise.resolve(true);
  }
  // #endregion
}

/** A page of the export. */
function page(items: readonly DeletedOrganizationTombstone[], nextCursor: string | null): Page {
  return { kind: 'page', items, nextCursor };
}

function setup(
  pages: ReadonlyMap<string | null, Page>,
  kept: Kept,
  applied: ReadonlySet<string> = new Set(),
  reconciliations: MemoryReconciliations = new MemoryReconciliations(),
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
  const states = {
    readPendingPage: vi
      .fn<OrganizationDeletionStatesReader['readPendingPage']>()
      .mockResolvedValue({ kind: 'page', items: [], nextCursor: null }),
    lookup: vi
      .fn<OrganizationDeletionStatesReader['lookup']>()
      .mockResolvedValue({ items: [], unknown: [] }),
  };
  const stops = {
    list: vi.fn<OrganizationStops['list']>().mockResolvedValue([]),
    reconcile: vi.fn<OrganizationStops['reconcile']>().mockResolvedValue('applied'),
  };
  return {
    readPage,
    cursors,
    record,
    listUnerased,
    resumeErasure,
    states,
    stops,
    reconciliations,
    useCase: new RecoverDeletedOrganizations(
      { readPage },
      cursors,
      reconciliations,
      { record },
      { listUnerased },
      { resumeErasure },
      states,
      stops,
      () => now,
    ),
  };
}

const signal = new AbortController().signal;
const recentScan = { scanCursor: null, scannedAt: now - 60_000, scanStartedAt: null };

describe('RecoverDeletedOrganizations', () => {
  it('applies every tombstone from the kept cursor and keeps the cursor of each next page', async () => {
    const { useCase, readPage, cursors, record, states } = setup(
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
      resumeFailures: 0,
      reconciliation: null,
    });

    expect(readPage.mock.calls.map(([cursor]) => cursor)).toEqual(['c1', 'c2']);
    expect(record.mock.calls.map(([tombstone]) => tombstone.organizationName)).toEqual([
      'Studio Pivot',
      'Atelier Nord',
    ]);
    // The last page is read again by the next run: its cursor is the one kept.
    expect(cursors.saveCursor).toHaveBeenCalledExactlyOnceWith('c2');
    expect(cursors.saveScan).not.toHaveBeenCalled();
    // The stops are reconciled only after a full scan of the tombstones.
    expect(states.readPendingPage).not.toHaveBeenCalled();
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

  it('keeps resuming the other erasures when one cannot be enqueued', async () => {
    const { useCase, listUnerased, resumeErasure } = setup(new Map([['c1', page([], null)]]), {
      cursor: 'c1',
      ...recentScan,
    });
    listUnerased.mockResolvedValue([studioPivot.organizationId, atelierNord.organizationId]);
    resumeErasure.mockRejectedValueOnce(new Error('database')).mockResolvedValueOnce();

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      resumed: 1,
      resumeFailures: 1,
    });
    expect(resumeErasure).toHaveBeenCalledTimes(2);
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
    expect(cursors.saveScan).toHaveBeenCalledExactlyOnceWith({
      scanCursor: null,
      scannedAt: now,
      scanStartedAt: null,
    });
  });

  it('reads the whole export again once a day, on a cursor of its own', async () => {
    const { useCase, readPage, cursors, record } = setup(
      new Map([
        ['c9', page([], null)],
        [null, page([studioPivot], 's1')],
        ['s1', page([atelierNord], null)],
      ]),
      { cursor: 'c9', scanCursor: null, scannedAt: now - day, scanStartedAt: null },
      new Set([studioPivot.organizationId]),
    );

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      pages: 3,
      recovered: 1,
    });

    expect(readPage.mock.calls.map(([cursor]) => cursor)).toEqual(['c9', null, 's1']);
    expect(record).toHaveBeenCalledTimes(2);
    expect(cursors.saveCursor).not.toHaveBeenCalled();
    expect(cursors.saveScan.mock.calls).toEqual([
      [{ scanCursor: 's1', scannedAt: now - day, scanStartedAt: now }],
      [{ scanCursor: null, scannedAt: now, scanStartedAt: null }],
    ]);
  });

  /** A full scan of the tombstones, from the first page, which requests a generation. */
  function fullScan(reconciliations?: MemoryReconciliations) {
    return setup(
      new Map([[null, page([atelierNord], null)]]),
      { cursor: null, ...recentScan },
      new Set(),
      reconciliations,
    );
  }

  /** A run that scans no tombstones in full: it only continues a pending generation. */
  function laterRun(reconciliations: MemoryReconciliations) {
    return setup(
      new Map([['c1', page([], null)]]),
      { cursor: 'c1', ...recentScan },
      new Set(),
      reconciliations,
    );
  }

  function stop(organizationId: string): OrganizationStop {
    return { organizationId, deleteAt };
  }

  function pendingPage(
    items: readonly { organizationId: string; deletionSequence: number }[],
    nextCursor: string | null,
  ) {
    return {
      kind: 'page' as const,
      items: items.map((item) => ({ ...item, deletionId, deleteAt })),
      nextCursor,
    };
  }

  it('applies every listed pending deletion, then looks up only the stops the walk did not list', async () => {
    const { useCase, states, stops, cursors, reconciliations } = fullScan();
    states.readPendingPage
      .mockResolvedValueOnce(
        pendingPage([{ organizationId: atelierNord.organizationId, deletionSequence: 3 }], 'p2'),
      )
      .mockResolvedValueOnce(
        pendingPage([{ organizationId: studioPivot.organizationId, deletionSequence: 1 }], null),
      );
    stops.list.mockResolvedValueOnce([
      stop(atelierNord.organizationId),
      stop(releasedOrganization),
      stop(rescheduledOrganization),
      stop(deletedOrganization),
      stop(unknownOrganization),
    ]);
    stops.reconcile.mockResolvedValueOnce('applied').mockResolvedValueOnce('stale');
    states.lookup.mockResolvedValueOnce({
      items: [
        { organizationId: releasedOrganization, status: 'active', deletionSequence: 4 },
        {
          organizationId: rescheduledOrganization,
          status: 'pending-deletion',
          deletionSequence: 6,
          deletionId,
          deleteAt: deleteAt + day,
        },
        { organizationId: deletedOrganization, status: 'deleted', deletionSequence: null },
      ],
      unknown: [unknownOrganization],
    });

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: {
        generation: 1,
        status: 'complete',
        scheduled: 2,
        released: [releasedOrganization],
        fenced: [deletedOrganization],
        unknown: [unknownOrganization],
      },
    });

    expect(states.readPendingPage.mock.calls.map(([cursor]) => cursor)).toEqual([null, 'p2']);
    expect(stops.list).toHaveBeenCalledExactlyOnceWith(null, 100);
    expect(states.lookup).toHaveBeenCalledExactlyOnceWith(
      [releasedOrganization, rescheduledOrganization, deletedOrganization, unknownOrganization],
      signal,
    );
    expect(stops.reconcile.mock.calls).toEqual([
      [
        atelierNord.organizationId,
        { kind: 'scheduled', deletionSequence: 3, deletionId, deleteAt },
      ],
      [
        studioPivot.organizationId,
        { kind: 'scheduled', deletionSequence: 1, deletionId, deleteAt },
      ],
      [releasedOrganization, { kind: 'released', deletionSequence: 4 }],
      [
        rescheduledOrganization,
        { kind: 'scheduled', deletionSequence: 6, deletionId, deleteAt: deleteAt + day },
      ],
      [deletedOrganization, { kind: 'deleted', deletionSequence: null }],
    ]);
    expect(reconciliations.progress).toMatchObject({ generation: 1, reconciledGeneration: 1 });
    expect(reconciliations.listings.size).toBe(0);
    expect(cursors.saveScan).toHaveBeenCalledExactlyOnceWith({
      scanCursor: null,
      scannedAt: now,
      scanStartedAt: null,
    });
  });

  it('does not count an answer the state already held or that arrived behind the fence', async () => {
    const { useCase, states, stops } = fullScan();
    stops.list.mockResolvedValueOnce([stop(releasedOrganization), stop(deletedOrganization)]);
    stops.reconcile.mockResolvedValue('stale');
    states.lookup.mockResolvedValueOnce({
      items: [
        { organizationId: releasedOrganization, status: 'active', deletionSequence: 1 },
        { organizationId: deletedOrganization, status: 'deleted', deletionSequence: 4 },
      ],
      unknown: [],
    });

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { status: 'complete', scheduled: 0, released: [], fenced: [], unknown: [] },
    });
  });

  it('keeps the generation pending when the walk fails, and resumes it at the next run from the kept cursor', async () => {
    const reconciliations = new MemoryReconciliations();
    const first = fullScan(reconciliations);
    first.states.readPendingPage
      .mockResolvedValueOnce(
        pendingPage([{ organizationId: atelierNord.organizationId, deletionSequence: 3 }], 'p2'),
      )
      .mockRejectedValueOnce(new Error('503'));

    await expect(first.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 1, status: 'pending-export-failed', scheduled: 1 },
    });
    expect(first.stops.list).not.toHaveBeenCalled();
    expect(first.states.lookup).not.toHaveBeenCalled();
    expect(reconciliations.progress).toMatchObject({
      generation: 1,
      reconciledGeneration: 0,
      pendingCursor: 'p2',
      pendingComplete: false,
    });

    // The next scheduled run, without a new full scan, resumes the walk at the kept page and
    // still excludes the organization listed by the earlier run from the lookup.
    const next = laterRun(reconciliations);
    next.states.readPendingPage.mockResolvedValueOnce(pendingPage([], null));
    next.stops.list.mockResolvedValueOnce([
      stop(atelierNord.organizationId),
      stop(releasedOrganization),
    ]);
    next.states.lookup.mockResolvedValueOnce({
      items: [{ organizationId: releasedOrganization, status: 'active', deletionSequence: 2 }],
      unknown: [],
    });

    await expect(next.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 1, status: 'complete', released: [releasedOrganization] },
    });
    expect(next.states.readPendingPage).toHaveBeenCalledExactlyOnceWith('p2', signal);
    expect(next.states.lookup).toHaveBeenCalledExactlyOnceWith([releasedOrganization], signal);
    expect(reconciliations.progress.reconciledGeneration).toBe(1);
  });

  it('keeps the stops and the generation pending when the lookup fails, and retries at the next run', async () => {
    const reconciliations = new MemoryReconciliations();
    const first = fullScan(reconciliations);
    const firstPage = Array.from({ length: 100 }, (_, index) =>
      stop(`019a5f3c-8d2e-7c4a-9b1f-${String(index).padStart(12, '0')}`),
    );
    first.stops.list
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce([stop(releasedOrganization)]);
    first.states.lookup
      .mockImplementationOnce((ids) => Promise.resolve({ items: [], unknown: [...ids] }))
      .mockRejectedValueOnce(new Error('404'));

    await expect(first.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { status: 'lookup-failed', released: [] },
    });
    expect(first.stops.reconcile).not.toHaveBeenCalled();
    expect(reconciliations.progress).toMatchObject({
      reconciledGeneration: 0,
      pendingComplete: true,
      stopsAfter: firstPage.at(-1),
    });

    const next = laterRun(reconciliations);
    next.stops.list.mockResolvedValueOnce([stop(releasedOrganization)]);
    next.states.lookup.mockResolvedValueOnce({
      items: [{ organizationId: releasedOrganization, status: 'active', deletionSequence: 2 }],
      unknown: [],
    });

    await expect(next.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { status: 'complete', released: [releasedOrganization] },
    });
    // The walk is not read again: step 1 ended in this generation; the lookup resumes after the
    // last stop recorded.
    expect(next.states.readPendingPage).not.toHaveBeenCalled();
    expect(next.stops.list).toHaveBeenCalledExactlyOnceWith(firstPage.at(-1), 100);
  });

  it('spends a bounded budget per run and continues the walk at the next run', async () => {
    const reconciliations = new MemoryReconciliations();
    const first = fullScan(reconciliations);
    first.states.readPendingPage.mockImplementation((cursor) =>
      Promise.resolve(pendingPage([], `p${String(Number((cursor ?? 'p0').slice(1)) + 1)}`)),
    );

    await expect(first.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { status: 'in-progress' },
    });
    expect(first.states.readPendingPage).toHaveBeenCalledTimes(20);
    expect(reconciliations.progress).toMatchObject({
      pendingCursor: 'p20',
      reconciledGeneration: 0,
    });

    const next = laterRun(reconciliations);
    next.states.readPendingPage.mockResolvedValueOnce(pendingPage([], null));
    await expect(next.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { status: 'complete' },
    });
    expect(next.states.readPendingPage).toHaveBeenCalledExactlyOnceWith('p20', signal);
  });

  it('walks again from the first page, with fresh listings, when organization-service refuses the kept cursor', async () => {
    const reconciliations = new MemoryReconciliations({
      generation: 2,
      reconciledGeneration: 1,
      pendingCursor: 'expired',
    });
    // Listed by the refused walk, no longer listed by the new one: it must be looked up.
    reconciliations.listings.set(2, new Set([studioPivot.organizationId]));
    const { useCase, states, stops } = laterRun(reconciliations);
    states.readPendingPage
      .mockResolvedValueOnce({ kind: 'cursor-rejected' })
      .mockResolvedValueOnce(pendingPage([], null));
    stops.list.mockResolvedValueOnce([stop(studioPivot.organizationId)]);

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 2, status: 'complete' },
    });
    expect(states.readPendingPage.mock.calls.map(([cursor]) => cursor)).toEqual(['expired', null]);
    expect(states.lookup).toHaveBeenCalledExactlyOnceWith([studioPivot.organizationId], signal);
  });

  it('stops without overwriting when another run moved the walk meanwhile', async () => {
    const reconciliations = new MemoryReconciliations({ generation: 3, reconciledGeneration: 2 });
    const { useCase, states } = laterRun(reconciliations);
    states.readPendingPage.mockImplementationOnce(async () => {
      // An overlapping run read the same page and recorded it first.
      await reconciliations.advancePending(3, null, [studioPivot.organizationId], 'p2');
      return pendingPage(
        [{ organizationId: atelierNord.organizationId, deletionSequence: 3 }],
        null,
      );
    });

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 3, status: 'superseded' },
    });
    expect(reconciliations.progress).toMatchObject({
      generation: 3,
      reconciledGeneration: 2,
      pendingCursor: 'p2',
      pendingComplete: false,
    });
    expect([...(reconciliations.listings.get(3) ?? [])]).toEqual([studioPivot.organizationId]);
  });

  it('never marks the generation reconciled from a stop position another run moved', async () => {
    const reconciliations = new MemoryReconciliations({
      generation: 3,
      reconciledGeneration: 2,
      pendingComplete: true,
    });
    const { useCase, stops } = laterRun(reconciliations);
    stops.list.mockImplementationOnce(async () => {
      await reconciliations.advanceStops(3, null, stop(releasedOrganization));
      return [];
    });

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 3, status: 'superseded' },
    });
    expect(reconciliations.progress).toMatchObject({ generation: 3, reconciledGeneration: 2 });
  });

  it('queues a newer full scan behind the generation in progress instead of restarting its walk', async () => {
    const reconciliations = new MemoryReconciliations({
      generation: 3,
      reconciledGeneration: 2,
      pendingCursor: 'p7',
    });
    reconciliations.listings.set(3, new Set([studioPivot.organizationId]));
    const first = fullScan(reconciliations);
    first.states.readPendingPage.mockRejectedValueOnce(new Error('503'));

    await expect(first.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 3, status: 'pending-export-failed' },
    });
    expect(first.states.readPendingPage).toHaveBeenCalledExactlyOnceWith('p7', signal);
    expect(reconciliations.progress).toMatchObject({ generation: 3, pendingCursor: 'p7' });
    expect(reconciliations.queued).toBe(true);
    expect(reconciliations.listings.get(3)?.has(studioPivot.organizationId)).toBe(true);

    // Once generation 3 is reconciled, the queued generation starts from the first page.
    const next = laterRun(reconciliations);
    next.states.readPendingPage.mockResolvedValueOnce(pendingPage([], null));
    await expect(next.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 3, status: 'complete' },
    });
    expect(reconciliations.progress).toMatchObject({
      generation: 4,
      reconciledGeneration: 3,
      pendingCursor: null,
      pendingComplete: false,
    });
    expect(reconciliations.queued).toBe(false);
  });

  it('continues a due generation when the tombstone export fails, then fails the run', async () => {
    const reconciliations = new MemoryReconciliations({ generation: 2, reconciledGeneration: 1 });
    const { useCase, states } = setup(
      new Map(),
      { cursor: 'c1', ...recentScan },
      new Set(),
      reconciliations,
    );

    await expect(useCase.execute({ signal })).rejects.toThrow('unavailable');

    expect(states.readPendingPage).toHaveBeenCalledOnce();
    expect(reconciliations.progress).toMatchObject({ generation: 2, reconciledGeneration: 2 });
  });

  it('bounds a run whose stops are all listed, and continues after the last recorded stop', async () => {
    const reconciliations = new MemoryReconciliations({
      generation: 1,
      pendingComplete: true,
    });
    const listedStops = Array.from({ length: 100 }, (_, index) =>
      stop(`019a5f3c-8d2e-7c4a-9b1f-${String(index).padStart(12, '0')}`),
    );
    reconciliations.listings.set(
      1,
      new Set(listedStops.map(({ organizationId }) => organizationId)),
    );
    const first = laterRun(reconciliations);
    first.stops.list.mockResolvedValue(listedStops);

    await expect(first.useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { status: 'in-progress' },
    });
    expect(first.stops.list).toHaveBeenCalledTimes(20);
    expect(first.states.lookup).not.toHaveBeenCalled();
    expect(reconciliations.progress.stopsAfter).toEqual(listedStops.at(-1));
  });

  it('does nothing when no generation is pending', async () => {
    const reconciliations = new MemoryReconciliations({ generation: 2, reconciledGeneration: 2 });
    const { useCase, states } = laterRun(reconciliations);

    await expect(useCase.execute({ signal })).resolves.toMatchObject({ reconciliation: null });
    expect(states.readPendingPage).not.toHaveBeenCalled();
  });

  it('fails the run when it is aborted during the reconciliation', async () => {
    const { useCase, states } = fullScan();
    const controller = new AbortController();
    states.readPendingPage.mockImplementationOnce(() => {
      controller.abort();
      return Promise.reject(new Error('aborted'));
    });

    await expect(useCase.execute({ signal: controller.signal })).rejects.toThrow();
  });

  it('requests a generation when a rescan begun in an earlier run reaches the end', async () => {
    const startedEarlier = now - 3 * 60 * 60_000;
    const { useCase, states, cursors, reconciliations } = setup(
      new Map([
        ['c9', page([], null)],
        ['s7', page([atelierNord], null)],
      ]),
      { cursor: 'c9', scanCursor: 's7', scannedAt: null, scanStartedAt: startedEarlier },
    );

    await expect(useCase.execute({ signal })).resolves.toMatchObject({
      reconciliation: { generation: 1, status: 'complete' },
    });

    expect(states.readPendingPage).toHaveBeenCalledOnce();
    expect(reconciliations.progress.reconciledGeneration).toBe(1);
    expect(cursors.saveScan).toHaveBeenCalledExactlyOnceWith({
      scanCursor: null,
      scannedAt: now,
      scanStartedAt: null,
    });
  });

  it('requests no generation while the rescan has not reached the end', async () => {
    const { useCase, states, reconciliations } = setup(
      new Map([
        ['c9', page([], null)],
        [null, page([atelierNord], 's1')],
      ]),
      { cursor: 'c9', scanCursor: null, scannedAt: null, scanStartedAt: null },
    );

    await expect(useCase.execute({ signal })).rejects.toThrow('unavailable');
    expect(states.readPendingPage).not.toHaveBeenCalled();
    expect(reconciliations.progress.generation).toBe(0);
  });
});
