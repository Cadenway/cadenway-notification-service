import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletionState } from '../../../../../domain/aggregates/deletion/organization-deletion-state.aggregate.js';
import type { OrganizationDeletionStore } from '../../../../ports/outbound/transactions/deletion/organization-deletion-store.port.js';
import type { OrganizationLifecycleUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-lifecycle-unit-of-work.port.js';
import { ReconcileOrganizationDeletion } from './reconcile-organization-deletion.use-case.js';

/** Atelier Nord and the deletion of the contract example. */
const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const deletionId = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11';
const deleteAt = Date.parse('2027-01-01T10:00:00Z');

function fixture(current: OrganizationDeletionState) {
  const store = {
    lock: vi.fn<OrganizationDeletionStore['lock']>().mockResolvedValue(current),
    save: vi.fn<OrganizationDeletionStore['save']>().mockResolvedValue(undefined),
    readStatus: vi.fn<OrganizationDeletionStore['readStatus']>(),
    markErased: vi.fn<OrganizationDeletionStore['markErased']>(),
  } satisfies OrganizationDeletionStore;
  const work: OrganizationLifecycleUnitOfWork = { run: (_id, run) => run(store) };
  return { store, useCase: new ReconcileOrganizationDeletion(work) };
}

const pending = OrganizationDeletionState.initial(atelierNord).apply({
  kind: 'scheduled',
  deletionSequence: 1,
  deletionId,
  organizationName: 'Atelier Nord',
  deleteAt,
}).state;

describe('ReconcileOrganizationDeletion', () => {
  it('saves a released stop', async () => {
    const { store, useCase } = fixture(pending);

    await expect(
      useCase.execute({
        organizationId: atelierNord,
        reconciliation: { kind: 'released', deletionSequence: 2 },
      }),
    ).resolves.toBe('applied');
    expect(store.lock).toHaveBeenCalledExactlyOnceWith(atelierNord);
    expect(store.save.mock.calls[0]?.[0].snapshot).toMatchObject({
      status: 'active',
      appliedSequence: 2,
    });
  });

  it('saves the newer sequence of a release on an organization already active, as stale', async () => {
    const active = pending.apply({ kind: 'cancelled', deletionSequence: 2, deletionId }).state;
    const { store, useCase } = fixture(active);

    await expect(
      useCase.execute({
        organizationId: atelierNord,
        reconciliation: { kind: 'released', deletionSequence: 5 },
      }),
    ).resolves.toBe('stale');
    expect(store.save.mock.calls[0]?.[0].snapshot).toMatchObject({
      status: 'active',
      appliedSequence: 5,
    });
  });

  it('saves nothing for an answer the state already holds', async () => {
    const { store, useCase } = fixture(pending);

    await expect(
      useCase.execute({
        organizationId: atelierNord,
        reconciliation: { kind: 'scheduled', deletionSequence: 1, deletionId, deleteAt },
      }),
    ).resolves.toBe('stale');
    expect(store.save).not.toHaveBeenCalled();
  });
});
