/**
 * One deletion fact to apply to the state of its organization: a scheduling
 * (`organization.deletion-scheduled.v1`), a cancellation (`organization.deletion-cancelled.v1`)
 * or the final deletion (`organization.deleted.v1`, or a tombstone of
 * `GET /internal/v1/deleted-organizations`, which carries no sequence nor deletion id). Instants
 * are epoch milliseconds.
 */
export interface ApplyOrganizationDeletionInput {
  // #region Properties
  /** The organization of the fact, that of the open tenant transaction. */
  readonly organizationId: string;

  /** The scheduling, the cancellation or the final deletion. */
  readonly transition:
    | {
        readonly kind: 'scheduled';
        readonly deletionSequence: number;
        readonly deletionId: string;
        readonly organizationName: string;
        readonly deleteAt: number;
      }
    | {
        readonly kind: 'cancelled';
        readonly deletionSequence: number;
        readonly deletionId: string;
      }
    | {
        readonly kind: 'deleted';
        readonly deletionSequence: number | null;
        readonly deletionId: string | null;
        readonly deletedAt: number;
      };
  // #endregion
}
