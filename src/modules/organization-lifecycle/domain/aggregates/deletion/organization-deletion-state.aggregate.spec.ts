import { describe, expect, it } from 'vitest';

import { OrganizationDeletionError } from '../../errors/deletion/organization-deletion.error.js';
import { OrganizationDeletionState } from './organization-deletion-state.aggregate.js';

/** Atelier Nord, the organization of the mockup, and the deletions of the contract examples. */
const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const deletionA = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11';
const deletionB = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f12';
const deleteAt = Date.parse('2027-01-01T10:00:00Z');
const deletedAt = Date.parse('2027-01-01T10:00:05Z');

function schedule(deletionSequence: number, deletionId: string = deletionA) {
  return {
    kind: 'scheduled' as const,
    deletionSequence,
    deletionId,
    organizationName: 'Atelier Nord',
    deleteAt,
  };
}

function cancel(deletionSequence: number, deletionId: string = deletionA) {
  return { kind: 'cancelled' as const, deletionSequence, deletionId };
}

describe('OrganizationDeletionState', () => {
  it('makes the organization pending at a scheduling, active again at its cancellation', () => {
    const scheduled = OrganizationDeletionState.initial(atelierNord).apply(schedule(1));
    expect(scheduled.outcome).toBe('applied');
    expect(scheduled.state.snapshot).toMatchObject({
      status: 'pending',
      appliedSequence: 1,
      organizationName: 'Atelier Nord',
      deleteAt,
    });

    const cancelled = scheduled.state.apply(cancel(2));
    expect(cancelled.outcome).toBe('applied');
    expect(cancelled.state.snapshot).toMatchObject({
      status: 'active',
      appliedSequence: 2,
      organizationName: 'Atelier Nord',
      deleteAt: null,
    });
  });

  it('ignores a scheduling that arrives after its own cancellation', () => {
    const cancelled = OrganizationDeletionState.initial(atelierNord).apply(cancel(2));
    expect(cancelled.outcome).toBe('applied');
    expect(cancelled.state.snapshot).toMatchObject({ status: 'active', organizationName: null });

    const late = cancelled.state.apply(schedule(1));
    expect(late.outcome).toBe('stale');
    expect(late.state).toBe(cancelled.state);
  });

  it('ignores the cancellation of a deletion that arrives after the scheduling of a newer one', () => {
    const state = OrganizationDeletionState.initial(atelierNord)
      .apply(schedule(1, deletionA))
      .state.apply(schedule(3, deletionB)).state;

    const late = state.apply(cancel(2, deletionA));
    expect(late.outcome).toBe('stale');
    expect(late.state.snapshot).toMatchObject({ status: 'pending', deletionId: deletionB });
  });

  it('forgets the name when the cancellation is not that of the scheduling it saw', () => {
    const state = OrganizationDeletionState.initial(atelierNord).apply(
      schedule(1, deletionA),
    ).state;
    expect(state.apply(cancel(4, deletionB)).state.snapshot.organizationName).toBeNull();
  });

  it('applies the final deletion whatever was applied, and drops every later fact', () => {
    const pending = OrganizationDeletionState.initial(atelierNord).apply(schedule(5)).state;
    const deleted = pending.apply({
      kind: 'deleted',
      deletionSequence: 2,
      deletionId: deletionA,
      deletedAt,
    });
    expect(deleted.outcome).toBe('applied');
    expect(deleted.state.snapshot).toMatchObject({
      status: 'deleted',
      appliedSequence: 5,
      organizationName: null,
      deleteAt: null,
      deletedAt,
    });

    for (const fact of [
      schedule(9),
      cancel(10),
      { kind: 'deleted' as const, deletionSequence: null, deletionId: null, deletedAt },
    ]) {
      const late = deleted.state.apply(fact);
      expect(late.outcome).toBe('dropped');
      expect(late.state).toBe(deleted.state);
    }
  });

  it('applies a tombstone of the export, which carries no sequence, before any event', () => {
    const recovered = OrganizationDeletionState.initial(atelierNord).apply({
      kind: 'deleted',
      deletionSequence: null,
      deletionId: null,
      deletedAt,
    });
    expect(recovered.outcome).toBe('applied');
    expect(recovered.state.snapshot).toMatchObject({ status: 'deleted', appliedSequence: 0 });
  });

  it('refuses a sequence the contract cannot produce and an inconsistent state', () => {
    expect(() => OrganizationDeletionState.initial(atelierNord).apply(schedule(0))).toThrow(
      OrganizationDeletionError,
    );
    expect(() =>
      OrganizationDeletionState.restore({
        organizationId: atelierNord,
        status: 'pending',
        appliedSequence: 1,
        deletionId: deletionA,
        organizationName: null,
        deleteAt,
        deletedAt: null,
      }),
    ).toThrow(OrganizationDeletionError);
  });
});
