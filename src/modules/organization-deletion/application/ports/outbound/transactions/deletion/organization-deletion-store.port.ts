import type { OrganizationDeletionEmail } from '../../../../models/deletion/organization-deletion-email.model.js';
import type { OrganizationDeletionFact } from '../../../../models/deletion/organization-deletion-fact.model.js';

/** The writes of one deletion fact, in the tenant transaction of its organization. */
export interface OrganizationDeletionStore {
  // #region Methods
  /**
   * Applies the fact to the deletion state of the organization (organization lifecycle):
   * `applied` only when the state changed; `emailDue` when the e-mail of the step goes out (a
   * scheduling or a cancellation once, at least as recent as the state and newer than the last
   * e-mailed one, never behind the terminal fence), with the name a cancellation e-mail may show.
   */
  apply(fact: OrganizationDeletionFact): Promise<{
    readonly outcome: 'applied' | 'stale' | 'dropped';
    readonly emailDue: boolean;
    readonly organizationName: string | null;
  }>;

  /** Stages the e-mail job, once per occurrence key. */
  stageEmail(occurrenceKey: string, email: OrganizationDeletionEmail): Promise<void>;

  /**
   * Plans again the accounts whose digest items of the organization waited for the deletion, at
   * its cancellation (activity digests).
   */
  resumeActivity(): Promise<void>;

  /** Stages the first round of the erasure of the organization. */
  stageErasure(): Promise<void>;
  // #endregion
}
