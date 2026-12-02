/**
 * One e-mail of the deletion of an organization to its owner, as its job carries it: the step,
 * the owner's account (the actor of the scheduling and of the cancellation, `ownerUserId` of the
 * final deletion), the name of the organization and, for the scheduling, its dates (epoch
 * milliseconds). No address: it is read from Identity when the e-mail leaves.
 */
export type OrganizationDeletionEmail =
  | {
      readonly kind: 'scheduled';
      readonly recipientUserId: string;
      readonly organizationName: string;
      readonly scheduledAt: number;
      readonly deleteAt: number;
    }
  | {
      readonly kind: 'cancelled';
      readonly recipientUserId: string;
      readonly organizationName: string | null;
    }
  | {
      readonly kind: 'deleted';
      readonly recipientUserId: string;
      readonly organizationName: string;
    };
