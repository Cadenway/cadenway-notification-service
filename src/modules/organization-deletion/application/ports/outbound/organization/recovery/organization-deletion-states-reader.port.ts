import type { OrganizationDeletionStateAnswer } from '../../../../models/recovery/organization-deletion-state-answer.model.js';
import type { PendingOrganizationDeletion } from '../../../../models/recovery/pending-organization-deletion.model.js';

/**
 * The two reads of organization-service behind the reconciliation of the stops:
 * `listPendingOrganizationDeletionsInternal` and `getOrganizationDeletionStatesInternal`.
 */
export interface OrganizationDeletionStatesReader {
  // #region Methods
  /**
   * One page of the pending deletions, by ascending organization id, strictly after the opaque
   * cursor (`null` for the first page); only `nextCursor: null` marks the end of the export. A
   * cursor organization-service no longer accepts (`400 request.invalid`) gives
   * `cursor-rejected`, from which the caller walks again from the first page.
   *
   * @throws {Error} When organization-service cannot answer, refuses otherwise or answers
   * something the contract does not allow.
   */
  readPendingPage(
    cursor: string | null,
    signal: AbortSignal,
  ): Promise<
    | {
        readonly kind: 'page';
        readonly items: readonly PendingOrganizationDeletion[];
        readonly nextCursor: string | null;
      }
    | { readonly kind: 'cursor-rejected' }
  >;

  /**
   * The current deletion state of 1 to 100 organizations, each requested id answered once, in
   * `items` or in `unknown` (lower-case).
   *
   * @throws {Error} When organization-service cannot answer (`404` of a release that does not
   * serve the lookup yet, `503`, a timeout) or answers something the contract does not allow.
   */
  lookup(
    organizationIds: readonly string[],
    signal: AbortSignal,
  ): Promise<{
    readonly items: readonly OrganizationDeletionStateAnswer[];
    readonly unknown: readonly string[];
  }>;
  // #endregion
}
