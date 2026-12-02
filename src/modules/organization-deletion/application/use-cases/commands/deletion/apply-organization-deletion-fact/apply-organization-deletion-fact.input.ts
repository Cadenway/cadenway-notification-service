import type { OrganizationDeletionFact } from '../../../../models/deletion/organization-deletion-fact.model.js';

/** A deletion fact of an organization, with who its e-mail goes to. */
export interface ApplyOrganizationDeletionFactInput {
  // #region Properties
  /** The organization of the fact, that of the open tenant context. */
  readonly organizationId: string;

  /** The fact. */
  readonly fact: OrganizationDeletionFact;

  /** When the fact was committed (epoch milliseconds), from which the e-mail counts the delay. */
  readonly occurredAt: number;

  /**
   * The owner's account the e-mail of the step goes to: the user actor of the scheduling or of the
   * cancellation, `ownerUserId` of the final deletion; `null` sends no e-mail.
   */
  readonly recipientUserId: string | null;

  /** Name of the organization the final deletion e-mail shows; ignored for the other steps. */
  readonly deletedOrganizationName: string | null;
  // #endregion
}
