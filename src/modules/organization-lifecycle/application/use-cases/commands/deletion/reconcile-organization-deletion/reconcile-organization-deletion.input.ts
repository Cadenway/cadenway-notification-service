/**
 * What the reconciliation of the stops learned about one organization from organization-service
 * (`asyncapi/organization-service.yaml`, "Reconciliation of the stops"): a pending deletion to
 * apply as a missed scheduling, a release to apply as a missed cancellation, or a final deletion
 * to record as the terminal fence. Instants are epoch milliseconds.
 */
export interface ReconcileOrganizationDeletionInput {
  // #region Properties
  /** The organization, that of the open tenant transaction. */
  readonly organizationId: string;

  /** The state organization-service gave. */
  readonly reconciliation:
    | {
        readonly kind: 'scheduled';
        readonly deletionSequence: number;
        readonly deletionId: string;
        readonly deleteAt: number;
      }
    | {
        readonly kind: 'released';
        readonly deletionSequence: number;
      }
    | {
        readonly kind: 'deleted';
        readonly deletionSequence: number | null;
      };
  // #endregion
}
