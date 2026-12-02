/**
 * What the reconciliation of the stops applies to the deletion state of one organization, state
 * only (`asyncapi/organization-service.yaml`, "Reconciliation of the stops"): a pending deletion as
 * a missed scheduling, a release as a missed cancellation, or a final deletion as the terminal
 * fence. Instants are epoch milliseconds.
 */
export type OrganizationStopReconciliation =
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
