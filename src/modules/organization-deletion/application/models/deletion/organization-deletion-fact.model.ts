/**
 * One deletion fact of organization-service, as this module applies it: a scheduling, a
 * cancellation, or the final deletion (from `organization.deleted.v1`, or from the tombstone export,
 * which carries no sequence nor deletion id). Instants are epoch milliseconds.
 */
export type OrganizationDeletionFact =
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
