import { OrganizationDeletionError } from '../../errors/deletion/organization-deletion.error.js';
import type { OrganizationDeletionSnapshot } from '../../value-objects/deletion/organization-deletion-snapshot.value-object.js';
import type { OrganizationDeletionOutcome } from '../../value-objects/deletion/organization-deletion-outcome.value-object.js';
import type { OrganizationDeletionReconciliation } from '../../value-objects/deletion/organization-deletion-reconciliation.value-object.js';
import type { OrganizationDeletionTransition } from '../../value-objects/deletion/organization-deletion-transition.value-object.js';

/** Largest sequence the database column holds. */
const MAX_SEQUENCE = 2_147_483_647;

/**
 * The deletion state of one organization, ordered by `deletionSequence` as
 * `asyncapi/organization-service.yaml` ("Ordering of the deletion events") requires: a scheduling
 * or a cancellation applies only when its sequence is greater than the highest applied one, and
 * `organization.deleted.v1` is final, wins whatever was applied, and drops every later fact. The
 * reconciliation of the stops ("Reconciliation of the stops") applies the same state from the
 * exports of organization-service, and records the terminal fence of a final deletion observed
 * before its tombstone. The e-mails of the scheduling and of the cancellation follow their own
 * sequence (`x-consumers` of notification-service): each goes out once, for an event at least as
 * recent as the applied state and newer than the last e-mailed one, and never behind the fence.
 */
export class OrganizationDeletionState {
  // #region Properties
  /** Immutable persisted state. */
  public readonly snapshot: OrganizationDeletionSnapshot;
  // #endregion

  // #region Constructor
  /** Accepts only a consistent state. */
  private constructor(snapshot: OrganizationDeletionSnapshot) {
    validate(snapshot);
    this.snapshot = Object.freeze({ ...snapshot });
  }
  // #endregion

  // #region Methods
  /** The state of an organization whose deletion events this service never applied. */
  public static initial(organizationId: string): OrganizationDeletionState {
    return new OrganizationDeletionState({
      organizationId,
      status: 'active',
      appliedSequence: 0,
      emailedSequence: 0,
      terminalFence: false,
      finalSequence: null,
      deletionId: null,
      organizationName: null,
      deleteAt: null,
      deletedAt: null,
    });
  }

  /** Reconstitutes a persisted state. */
  public static restore(snapshot: OrganizationDeletionSnapshot): OrganizationDeletionState {
    return new OrganizationDeletionState(snapshot);
  }

  /**
   * Applies one event. A scheduling makes the organization `pending` and keeps the name its
   * e-mails show; a cancellation makes it `active` again and keeps that name only when it cancels
   * the same deletion; the final deletion makes it `deleted`, forgets the name and keeps the
   * highest sequence seen. `emailDue` tells whether the e-mail of a scheduling or a cancellation
   * goes out, `organizationName` the name a cancellation e-mail shows. A scheduling not newer than
   * the state still gives its name to the reconciled scheduling of the same deletion.
   */
  public apply(transition: OrganizationDeletionTransition): {
    readonly state: OrganizationDeletionState;
    readonly outcome: OrganizationDeletionOutcome;
    readonly emailDue: boolean;
    readonly organizationName: string | null;
  } {
    const current = this.snapshot;
    if (current.status === 'deleted') return this.unchanged('dropped');
    if (transition.kind === 'deleted') {
      requireSequence(transition.deletionSequence, 0);
      return {
        state: new OrganizationDeletionState({
          ...current,
          status: 'deleted',
          appliedSequence: Math.max(current.appliedSequence, transition.deletionSequence ?? 0),
          deletionId: transition.deletionId ?? current.deletionId,
          organizationName: null,
          deleteAt: null,
          deletedAt: transition.deletedAt,
        }),
        outcome: 'applied',
        emailDue: true,
        organizationName: null,
      };
    }
    if (current.terminalFence) return this.unchanged('dropped');
    const sequence = transition.deletionSequence;
    requireSequence(sequence, 1);
    const emailDue = sequence >= current.appliedSequence && sequence > current.emailedSequence;
    const emailedSequence = emailDue ? sequence : current.emailedSequence;
    let next: OrganizationDeletionSnapshot;
    let outcome: OrganizationDeletionOutcome = 'applied';
    if (sequence <= current.appliedSequence) {
      outcome = 'stale';
      const named =
        transition.kind === 'scheduled' &&
        current.status === 'pending' &&
        current.deletionId === transition.deletionId &&
        current.organizationName === null;
      next = {
        ...current,
        emailedSequence,
        organizationName: named ? transition.organizationName : current.organizationName,
      };
    } else if (transition.kind === 'scheduled') {
      next = {
        ...current,
        status: 'pending',
        appliedSequence: sequence,
        emailedSequence,
        deletionId: transition.deletionId,
        organizationName: transition.organizationName,
        deleteAt: transition.deleteAt,
      };
    } else {
      next = {
        ...current,
        status: 'active',
        appliedSequence: sequence,
        emailedSequence,
        deletionId: transition.deletionId,
        organizationName:
          current.deletionId === transition.deletionId ? current.organizationName : null,
        deleteAt: null,
      };
    }
    const state =
      outcome === 'stale' &&
      next.emailedSequence === current.emailedSequence &&
      next.organizationName === current.organizationName
        ? this
        : new OrganizationDeletionState(next);
    return {
      state,
      outcome,
      emailDue,
      organizationName:
        transition.kind === 'scheduled'
          ? transition.organizationName
          : state.snapshot.deletionId === transition.deletionId
            ? state.snapshot.organizationName
            : null,
    };
  }

  /**
   * Applies what the reconciliation of the stops learned, against the sequence held now, so an
   * event applied meanwhile wins ("Reconciliation of the stops"):
   *
   * - a pending deletion newer than the state stops the organization (or keeps it stopped) and
   *   records its `deleteAt`, deletion and sequence, so a late older event is stale;
   * - a release, at least as recent as the state, starts a stopped organization again and records
   *   its sequence as the cancellation; on an organization already active, a newer release only
   *   advances the applied sequence (`stale`: nothing to start again);
   * - a final deletion records the terminal fence, whatever the sequence, and keeps the status: the
   *   tombstone comes only from `organization.deleted.v1` or the tombstone export.
   *
   * Nothing applies after the tombstone (`dropped`), nor, but the fence, behind the fence.
   */
  public reconcile(reconciliation: OrganizationDeletionReconciliation): {
    readonly state: OrganizationDeletionState;
    readonly outcome: OrganizationDeletionOutcome;
  } {
    const current = this.snapshot;
    if (current.status === 'deleted') return { state: this, outcome: 'dropped' };
    if (reconciliation.kind === 'deleted') {
      requireSequence(reconciliation.deletionSequence, 0);
      if (current.terminalFence) return { state: this, outcome: 'stale' };
      return {
        state: new OrganizationDeletionState({
          ...current,
          terminalFence: true,
          finalSequence: reconciliation.deletionSequence,
        }),
        outcome: 'applied',
      };
    }
    if (current.terminalFence) return { state: this, outcome: 'dropped' };
    if (reconciliation.kind === 'scheduled') {
      requireSequence(reconciliation.deletionSequence, 1);
      if (reconciliation.deletionSequence <= current.appliedSequence) {
        return { state: this, outcome: 'stale' };
      }
      return {
        state: new OrganizationDeletionState({
          ...current,
          status: 'pending',
          appliedSequence: reconciliation.deletionSequence,
          deletionId: reconciliation.deletionId,
          organizationName:
            current.deletionId === reconciliation.deletionId ? current.organizationName : null,
          deleteAt: reconciliation.deleteAt,
        }),
        outcome: 'applied',
      };
    }
    requireSequence(reconciliation.deletionSequence, 0);
    if (current.status !== 'pending') {
      // Already active (a cancellation applied meanwhile): nothing to release, but the newer
      // authoritative sequence is kept, so a delayed event between the two stays stale.
      if (reconciliation.deletionSequence <= current.appliedSequence) {
        return { state: this, outcome: 'stale' };
      }
      return {
        state: new OrganizationDeletionState({
          ...current,
          appliedSequence: reconciliation.deletionSequence,
        }),
        outcome: 'stale',
      };
    }
    if (reconciliation.deletionSequence < current.appliedSequence) {
      return { state: this, outcome: 'stale' };
    }
    return {
      state: new OrganizationDeletionState({
        ...current,
        status: 'active',
        appliedSequence: reconciliation.deletionSequence,
        deleteAt: null,
      }),
      outcome: 'applied',
    };
  }

  /** The result of an event that changes nothing and sends nothing. */
  private unchanged(outcome: OrganizationDeletionOutcome): {
    readonly state: OrganizationDeletionState;
    readonly outcome: OrganizationDeletionOutcome;
    readonly emailDue: boolean;
    readonly organizationName: string | null;
  } {
    return { state: this, outcome, emailDue: false, organizationName: null };
  }
  // #endregion
}

/** Refuses a sequence the contract cannot produce. */
function requireSequence(sequence: number | null, minimum: number): void {
  if (
    sequence !== null &&
    (!Number.isSafeInteger(sequence) || sequence < minimum || sequence > MAX_SEQUENCE)
  ) {
    throw new OrganizationDeletionError('Invalid deletion sequence.');
  }
}

/** Refuses a state whose fields contradict its status. */
function validate(snapshot: OrganizationDeletionSnapshot): void {
  requireSequence(snapshot.appliedSequence, 0);
  requireSequence(snapshot.emailedSequence, 0);
  requireSequence(snapshot.finalSequence, 0);
  const deleted = snapshot.status === 'deleted';
  if (
    snapshot.emailedSequence > snapshot.appliedSequence ||
    (!snapshot.terminalFence && snapshot.finalSequence !== null) ||
    deleted !== (snapshot.deletedAt !== null) ||
    (snapshot.status === 'pending') !== (snapshot.deleteAt !== null) ||
    (deleted && snapshot.organizationName !== null) ||
    (snapshot.organizationName !== null &&
      (snapshot.organizationName.length < 1 || snapshot.organizationName.length > 120))
  ) {
    throw new OrganizationDeletionError('Invalid organization deletion state.');
  }
}
