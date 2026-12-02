import type { OrganizationDeletionUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import type { ApplyOrganizationDeletionFactInput } from './apply-organization-deletion-fact.input.js';
import type { ApplyOrganizationDeletionFactOutput } from './apply-organization-deletion-fact.output.js';

/**
 * Applies a deletion fact of an organization and stages its side effects in the same tenant
 * transaction (`asyncapi/organization-service.yaml`, `x-consumers` of notification-service):
 *
 * - a scheduling newer than the applied `deletionSequence` pauses the reminders and digests (the
 *   status every module reads) and e-mails the owner, once per deletion;
 * - a newer cancellation starts them again, plans at once the digests it held, and e-mails the
 *   owner, once per deletion;
 * - the final deletion, whatever the sequence, writes the tombstone, e-mails the owner once per
 *   organization and stages the erasure;
 * - an older fact changes nothing and sends nothing; any fact after the tombstone is dropped.
 *
 * Idempotent: a fact applied again is stale or dropped, and each job has its occurrence key.
 */
export class ApplyOrganizationDeletionFact {
  // #region Constructor
  /** Binds the tenant unit of work. */
  public constructor(private readonly work: OrganizationDeletionUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Applies the fact and stages its e-mail and, for the final deletion, its erasure. */
  public execute(
    input: ApplyOrganizationDeletionFactInput,
  ): Promise<ApplyOrganizationDeletionFactOutput> {
    const { fact, recipientUserId } = input;
    return this.work.run(input.organizationId, async (store) => {
      const { outcome, organizationName } = await store.apply(fact);
      if (outcome !== 'applied') return outcome;
      switch (fact.kind) {
        case 'scheduled':
          if (recipientUserId !== null) {
            await store.stageEmail(`${fact.deletionId}:scheduled`, {
              kind: 'scheduled',
              recipientUserId,
              organizationName: fact.organizationName,
              scheduledAt: input.occurredAt,
              deleteAt: fact.deleteAt,
            });
          }
          break;
        case 'cancelled':
          await store.resumeActivity();
          if (recipientUserId !== null) {
            await store.stageEmail(`${fact.deletionId}:cancelled`, {
              kind: 'cancelled',
              recipientUserId,
              organizationName,
            });
          }
          break;
        case 'deleted':
          if (recipientUserId !== null && input.deletedOrganizationName !== null) {
            await store.stageEmail('deleted', {
              kind: 'deleted',
              recipientUserId,
              organizationName: input.deletedOrganizationName,
            });
          }
          await store.stageErasure();
          break;
      }
      return 'applied';
    });
  }
  // #endregion
}
