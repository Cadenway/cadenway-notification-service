import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletionState } from '../../../../../domain/aggregates/deletion/organization-deletion-state.aggregate.js';
import type { OrganizationDeletionStore } from '../../../../ports/outbound/transactions/deletion/organization-deletion-store.port.js';
import type { OrganizationLifecycleUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import { ReactivateOverdueOrganization } from './reactivate-overdue-organization.use-case.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const deleteAt = Date.parse('2027-01-01T10:00:00Z');

function setup(state: OrganizationDeletionState) {
  const store = {
    lock: vi.fn(() => Promise.resolve(state)),
    save: vi.fn<OrganizationDeletionStore['save']>().mockResolvedValue(),
    readStatus: vi.fn(),
    markErased: vi.fn(),
  } satisfies OrganizationDeletionStore;
  const work: OrganizationLifecycleUnitOfWork = { run: (_id, run) => run(store) };
  return { store, useCase: new ReactivateOverdueOrganization(work) };
}

const pending = OrganizationDeletionState.initial(atelierNord).apply({
  kind: 'scheduled',
  deletionSequence: 1,
  deletionId: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11',
  organizationName: 'Atelier Nord',
  deleteAt,
}).state;

describe('ReactivateOverdueOrganization', () => {
  it('makes a pending organization overdue at the instant active again, keeping its sequence', async () => {
    const { store, useCase } = setup(pending);

    await expect(
      useCase.execute({ organizationId: atelierNord, deleteBefore: deleteAt + 1 }),
    ).resolves.toEqual({ reactivated: true });

    const [saved] = store.save.mock.calls[0] ?? [];
    expect(saved?.snapshot).toMatchObject({ status: 'active', appliedSequence: 1, deleteAt: null });
  });

  it('leaves a deletion not yet overdue, and any organization no longer pending, unchanged', async () => {
    const early = setup(pending);
    await expect(
      early.useCase.execute({ organizationId: atelierNord, deleteBefore: deleteAt }),
    ).resolves.toEqual({ reactivated: false });
    expect(early.store.save).not.toHaveBeenCalled();

    const deleted = pending.apply({
      kind: 'deleted',
      deletionSequence: 2,
      deletionId: null,
      deletedAt: deleteAt,
    }).state;
    const tombstone = setup(deleted);
    await expect(
      tombstone.useCase.execute({ organizationId: atelierNord, deleteBefore: deleteAt + 1 }),
    ).resolves.toEqual({ reactivated: false });
    expect(tombstone.store.save).not.toHaveBeenCalled();
  });

  it('still applies a later deletion fact by its sequence after the reactivation', () => {
    const { state } = pending.expireIfOverdue(deleteAt + 1);
    expect(
      state.apply({
        kind: 'deleted',
        deletionSequence: 2,
        deletionId: null,
        deletedAt: deleteAt,
      }).outcome,
    ).toBe('applied');
  });
});
