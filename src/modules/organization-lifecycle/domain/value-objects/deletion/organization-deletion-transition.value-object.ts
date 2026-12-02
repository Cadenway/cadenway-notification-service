/**
 * One deletion fact of organization-service: a scheduling (`organization.deletion-scheduled.v1`),
 * a cancellation (`organization.deletion-cancelled.v1`) or the final deletion
 * (`organization.deleted.v1`, or its tombstone in `GET /internal/v1/deleted-organizations`, which
 * carries no sequence). Instants are epoch milliseconds.
 */
export type OrganizationDeletionTransition =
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
