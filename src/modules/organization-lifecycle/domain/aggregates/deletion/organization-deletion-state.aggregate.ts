import { OrganizationDeletionError } from '../../errors/deletion/organization-deletion.error.js';
import type { OrganizationDeletionSnapshot } from '../../value-objects/deletion/organization-deletion-snapshot.value-object.js';
import type { OrganizationDeletionOutcome } from '../../value-objects/deletion/organization-deletion-outcome.value-object.js';
import type { OrganizationDeletionTransition } from '../../value-objects/deletion/organization-deletion-transition.value-object.js';

/** Largest sequence the database column holds. */
const MAX_SEQUENCE = 2_147_483_647;

/**
 * The deletion state of one organization, ordered by `deletionSequence` as
 * `asyncapi/organization-service.yaml` ("Ordering of the deletion events") requires: a scheduling
 * or a cancellation applies only when its sequence is greater than the highest applied one, and
 * `organization.deleted.v1` is final, wins whatever was applied, and drops every later fact.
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
   * Applies one transition. A scheduling makes the organization `pending` and keeps the name its
   * e-mails show; a cancellation makes it `active` again and keeps that name only when it cancels
   * the same deletion; the final deletion makes it `deleted`, forgets the name and keeps the
   * highest sequence seen.
   */
  public apply(transition: OrganizationDeletionTransition): {
    readonly state: OrganizationDeletionState;
    readonly outcome: OrganizationDeletionOutcome;
  } {
    const current = this.snapshot;
    if (current.status === 'deleted') return { state: this, outcome: 'dropped' };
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
      };
    }
    requireSequence(transition.deletionSequence, 1);
    if (transition.deletionSequence <= current.appliedSequence) {
      return { state: this, outcome: 'stale' };
    }
    if (transition.kind === 'scheduled') {
      return {
        state: new OrganizationDeletionState({
          ...current,
          status: 'pending',
          appliedSequence: transition.deletionSequence,
          deletionId: transition.deletionId,
          organizationName: transition.organizationName,
          deleteAt: transition.deleteAt,
        }),
        outcome: 'applied',
      };
    }
    return {
      state: new OrganizationDeletionState({
        ...current,
        status: 'active',
        appliedSequence: transition.deletionSequence,
        deletionId: transition.deletionId,
        organizationName:
          current.deletionId === transition.deletionId ? current.organizationName : null,
        deleteAt: null,
      }),
      outcome: 'applied',
    };
  }

  /**
   * Makes a pending organization active again when its deletion was due before the given instant
   * (epoch milliseconds): the deletion was neither carried out (no tombstone in a full scan of the
   * export of organization-service) nor seen cancelled, so its cancellation was missed, and its
   * reminders and digests must not wait forever (decision of the organization deletion review).
   * The applied sequence is kept, so any later fact of the organization still applies by it, and
   * the final deletion still wins.
   */
  public expireIfOverdue(deleteBefore: number): {
    readonly state: OrganizationDeletionState;
    readonly expired: boolean;
  } {
    const current = this.snapshot;
    if (
      current.status !== 'pending' ||
      current.deleteAt === null ||
      current.deleteAt >= deleteBefore
    ) {
      return { state: this, expired: false };
    }
    return {
      state: new OrganizationDeletionState({ ...current, status: 'active', deleteAt: null }),
      expired: true,
    };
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
  const deleted = snapshot.status === 'deleted';
  if (
    deleted !== (snapshot.deletedAt !== null) ||
    (snapshot.status === 'pending') !== (snapshot.deleteAt !== null) ||
    (deleted && snapshot.organizationName !== null) ||
    (snapshot.status === 'pending' && snapshot.organizationName === null) ||
    (snapshot.organizationName !== null &&
      (snapshot.organizationName.length < 1 || snapshot.organizationName.length > 120))
  ) {
    throw new OrganizationDeletionError('Invalid organization deletion state.');
  }
}
