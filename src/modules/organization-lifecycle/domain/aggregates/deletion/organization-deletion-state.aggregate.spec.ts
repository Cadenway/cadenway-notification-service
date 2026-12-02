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

  it('e-mails a scheduling and a cancellation once each, and never an older event', () => {
    const scheduled = OrganizationDeletionState.initial(atelierNord).apply(schedule(1));
    expect(scheduled).toMatchObject({ emailDue: true, organizationName: 'Atelier Nord' });
    expect(scheduled.state.snapshot.emailedSequence).toBe(1);

    const again = scheduled.state.apply(schedule(1));
    expect(again).toMatchObject({ outcome: 'stale', emailDue: false });
    expect(again.state).toBe(scheduled.state);

    const cancelled = scheduled.state.apply(cancel(2));
    expect(cancelled).toMatchObject({
      outcome: 'applied',
      emailDue: true,
      organizationName: 'Atelier Nord',
    });
    expect(cancelled.state.snapshot.emailedSequence).toBe(2);
    expect(cancelled.state.apply(schedule(1))).toMatchObject({ outcome: 'stale', emailDue: false });
  });

  it('records the terminal fence of a final deletion observed by the lookup, keeping the stop', () => {
    for (const sequence of [null, 8]) {
      const pending = OrganizationDeletionState.initial(atelierNord).apply(schedule(1)).state;
      const fenced = pending.reconcile({ kind: 'deleted', deletionSequence: sequence });
      expect(fenced.outcome).toBe('applied');
      expect(fenced.state.snapshot).toMatchObject({
        status: 'pending',
        terminalFence: true,
        finalSequence: sequence,
        deletedAt: null,
      });
      expect(fenced.state.reconcile({ kind: 'deleted', deletionSequence: 8 })).toMatchObject({
        outcome: 'stale',
        state: fenced.state,
      });
    }
  });

  it('drops every later scheduling or cancellation behind the fence, whatever its sequence, without e-mail', () => {
    const fenced = OrganizationDeletionState.initial(atelierNord)
      .apply(schedule(1))
      .state.reconcile({ kind: 'deleted', deletionSequence: null }).state;
    for (const fact of [schedule(9), cancel(10), cancel(1)]) {
      const late = fenced.apply(fact);
      expect(late).toMatchObject({ outcome: 'dropped', emailDue: false });
      expect(late.state).toBe(fenced);
    }
    for (const reconciliation of [
      { kind: 'released' as const, deletionSequence: 12 },
      { kind: 'scheduled' as const, deletionSequence: 12, deletionId: deletionB, deleteAt },
    ]) {
      expect(fenced.reconcile(reconciliation)).toMatchObject({
        outcome: 'dropped',
        state: fenced,
      });
    }
  });

  it('still applies the final deletion behind the fence, then drops the reconciliation', () => {
    const fenced = OrganizationDeletionState.initial(atelierNord)
      .apply(schedule(1))
      .state.reconcile({ kind: 'deleted', deletionSequence: 3 }).state;
    const deleted = fenced.apply({
      kind: 'deleted',
      deletionSequence: 3,
      deletionId: deletionA,
      deletedAt,
    });
    expect(deleted.outcome).toBe('applied');
    expect(deleted.state.snapshot).toMatchObject({ status: 'deleted', appliedSequence: 3 });
    expect(deleted.state.reconcile({ kind: 'deleted', deletionSequence: 3 }).outcome).toBe(
      'dropped',
    );
  });

  it('applies a newer listed scheduling as a missed one, so a late older cancellation is stale', () => {
    const active = OrganizationDeletionState.initial(atelierNord);
    const reconciled = active.reconcile({
      kind: 'scheduled',
      deletionSequence: 3,
      deletionId: deletionB,
      deleteAt,
    });
    expect(reconciled.outcome).toBe('applied');
    expect(reconciled.state.snapshot).toMatchObject({
      status: 'pending',
      appliedSequence: 3,
      emailedSequence: 0,
      deletionId: deletionB,
      organizationName: null,
      deleteAt,
    });
    expect(reconciled.state.apply(cancel(2))).toMatchObject({ outcome: 'stale', emailDue: false });
    expect(
      reconciled.state.reconcile({
        kind: 'scheduled',
        deletionSequence: 3,
        deletionId: deletionB,
        deleteAt,
      }).outcome,
    ).toBe('stale');
  });

  it('still e-mails, once, the event of a reconciled scheduling and takes its name', () => {
    const reconciled = OrganizationDeletionState.initial(atelierNord).reconcile({
      kind: 'scheduled',
      deletionSequence: 3,
      deletionId: deletionB,
      deleteAt,
    }).state;
    const event = reconciled.apply(schedule(3, deletionB));
    expect(event).toMatchObject({
      outcome: 'stale',
      emailDue: true,
      organizationName: 'Atelier Nord',
    });
    expect(event.state.snapshot).toMatchObject({
      status: 'pending',
      appliedSequence: 3,
      emailedSequence: 3,
      organizationName: 'Atelier Nord',
    });
    expect(event.state.apply(schedule(3, deletionB))).toMatchObject({ emailDue: false });
  });

  it('keeps the name when the reconciled scheduling is the one already applied', () => {
    const pending = OrganizationDeletionState.initial(atelierNord).apply(schedule(1)).state;
    const later = pending.reconcile({
      kind: 'scheduled',
      deletionSequence: 4,
      deletionId: deletionA,
      deleteAt: deleteAt + 1,
    });
    expect(later.state.snapshot).toMatchObject({
      appliedSequence: 4,
      organizationName: 'Atelier Nord',
      deleteAt: deleteAt + 1,
    });
  });

  it('releases a stop at least as recent as the state, and e-mails the cancellation event later', () => {
    const pending = OrganizationDeletionState.initial(atelierNord).apply(schedule(1)).state;
    expect(pending.reconcile({ kind: 'released', deletionSequence: 0 })).toMatchObject({
      outcome: 'stale',
      state: pending,
    });
    const released = pending.reconcile({ kind: 'released', deletionSequence: 2 });
    expect(released.outcome).toBe('applied');
    expect(released.state.snapshot).toMatchObject({
      status: 'active',
      appliedSequence: 2,
      emailedSequence: 1,
      deleteAt: null,
    });
    expect(released.state.reconcile({ kind: 'released', deletionSequence: 2 }).outcome).toBe(
      'stale',
    );
    const event = released.state.apply(cancel(2));
    expect(event).toMatchObject({
      outcome: 'stale',
      emailDue: true,
      organizationName: 'Atelier Nord',
    });
    expect(event.state.snapshot).toMatchObject({ status: 'active', emailedSequence: 2 });
  });

  it('keeps a newer release sequence on an organization already active, so a delayed scheduling stays stale', () => {
    const active = OrganizationDeletionState.initial(atelierNord)
      .apply(schedule(1))
      .state.apply(cancel(2)).state;
    const released = active.reconcile({ kind: 'released', deletionSequence: 4 });
    expect(released.outcome).toBe('stale');
    expect(released.state.snapshot).toMatchObject({
      status: 'active',
      appliedSequence: 4,
      emailedSequence: 2,
      deletionId: deletionA,
      deleteAt: null,
    });
    expect(released.state.apply(schedule(3, deletionB))).toMatchObject({
      outcome: 'stale',
      emailDue: false,
    });
    expect(released.state.reconcile({ kind: 'released', deletionSequence: 4 }).state).toBe(
      released.state,
    );
  });
  it('releases a stop whose sequence equals the applied one', () => {
    const pending = OrganizationDeletionState.initial(atelierNord).apply(schedule(1)).state;
    expect(pending.reconcile({ kind: 'released', deletionSequence: 1 }).outcome).toBe('applied');
  });

  it('refuses a sequence the contract cannot produce and an inconsistent state', () => {
    expect(() => OrganizationDeletionState.initial(atelierNord).apply(schedule(0))).toThrow(
      OrganizationDeletionError,
    );
    expect(() =>
      OrganizationDeletionState.initial(atelierNord).reconcile({
        kind: 'released',
        deletionSequence: -1,
      }),
    ).toThrow(OrganizationDeletionError);
    const valid = {
      organizationId: atelierNord,
      status: 'pending' as const,
      appliedSequence: 1,
      emailedSequence: 1,
      terminalFence: false,
      finalSequence: null,
      deletionId: deletionA,
      organizationName: null,
      deleteAt,
      deletedAt: null,
    };
    expect(OrganizationDeletionState.restore(valid).snapshot.organizationName).toBeNull();
    for (const invalid of [
      { ...valid, deleteAt: null },
      { ...valid, emailedSequence: 2 },
      { ...valid, finalSequence: 1 },
    ]) {
      expect(() => OrganizationDeletionState.restore(invalid)).toThrow(OrganizationDeletionError);
    }
  });
});
