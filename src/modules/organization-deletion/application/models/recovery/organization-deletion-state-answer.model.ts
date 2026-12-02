/**
 * The current deletion state of one organization, as
 * `POST /internal/v1/organization-deletion-states/lookup` answers it: `active` with no pending
 * deletion, `pending-deletion` with its deletion and `deleteAt` (epoch milliseconds), or `deleted`
 * with the sequence of the final deletion, `null` when the tombstone of organization-service
 * predates it. The organization id is lower-case.
 */
export type OrganizationDeletionStateAnswer =
  | {
      readonly organizationId: string;
      readonly status: 'active';
      readonly deletionSequence: number;
    }
  | {
      readonly organizationId: string;
      readonly status: 'pending-deletion';
      readonly deletionSequence: number;
      readonly deletionId: string;
      readonly deleteAt: number;
    }
  | {
      readonly organizationId: string;
      readonly status: 'deleted';
      readonly deletionSequence: number | null;
    };
