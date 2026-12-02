/**
 * What the reconciliation of the stops learned from organization-service
 * (`asyncapi/organization-service.yaml`, "Reconciliation of the stops"), applied to the state only:
 *
 * - `scheduled`: a pending deletion, listed by `GET /internal/v1/pending-organization-deletions` or
 *   answered `pending-deletion` by the lookup, applied as a missed scheduling;
 * - `released`: the lookup answered `active` with no pending deletion, applied as a missed
 *   cancellation of the stop;
 * - `deleted`: the lookup answered `deleted`, recorded as the terminal fence, not as the tombstone
 *   (`deletionSequence` is `null` when the tombstone of organization-service predates it).
 *
 * Instants are epoch milliseconds.
 */
export type OrganizationDeletionReconciliation =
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
