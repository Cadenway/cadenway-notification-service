import type { OrganizationDeletionUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import type { ApplyOrganizationDeletionFactInput } from './apply-organization-deletion-fact.input.js';
import type { ApplyOrganizationDeletionFactOutput } from './apply-organization-deletion-fact.output.js';

/**
 * Applies a deletion fact of an organization and stages its side effects in the same tenant
 * transaction (`asyncapi/organization-service.yaml`, `x-consumers` of notification-service):
 *
 * - a scheduling newer than the applied `deletionSequence` pauses the reminders and digests (the
 *   status every module reads);
 * - a newer cancellation starts them again and plans at once the digests it held;
 * - a scheduling or a cancellation e-mails the owner exactly once when its sequence is at least the
 *   applied one and greater than the last e-mailed one: so the event of a transition the
 *   reconciliation of the stops already applied, with the same sequence, still sends its e-mail;
 * - the final deletion, whatever the sequence and even behind the terminal fence, writes the
 *   tombstone, e-mails the owner once per organization and stages the erasure;
 * - an older fact changes nothing and sends nothing; any fact after the tombstone, and any
 *   scheduling or cancellation behind the terminal fence, is dropped.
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
      const { outcome, emailDue, organizationName } = await store.apply(fact);
      switch (fact.kind) {
        case 'scheduled':
          if (emailDue && recipientUserId !== null) {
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
          if (outcome === 'applied') await store.resumeActivity();
          if (emailDue && recipientUserId !== null) {
            await store.stageEmail(`${fact.deletionId}:cancelled`, {
              kind: 'cancelled',
              recipientUserId,
              organizationName,
            });
          }
          break;
        case 'deleted':
          if (outcome !== 'applied') break;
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
      return outcome;
    });
  }
  // #endregion
}
