import type { ActivityEmailUnitOfWork } from '../../../../ports/outbound/transactions/digest/activity-email-unit-of-work.port.js';
import type { ResumeOrganizationDigestsInput } from './resume-organization-digests.input.js';
import type { ResumeOrganizationDigestsOutput } from './resume-organization-digests.output.js';

/** Accounts one resumption plans at once; the quarter-hour recheck of planning covers the rest. */
const MAX_RECIPIENTS = 1_000;

/**
 * Plans again, at the cancellation of the deletion of an organization, every account with
 * candidates of it left unassigned while the deletion was pending (planning held them, delivery
 * released them, or reopened their individual occurrence), so they go out without waiting for the
 * next recheck. Runs in the tenant transaction of the cancellation, which it joins.
 */
export class ResumeOrganizationDigests {
  // #region Constructor
  /** Binds the activity unit of work and the clock. */
  public constructor(
    private readonly work: ActivityEmailUnitOfWork,
    private readonly clock: () => number,
  ) {}
  // #endregion

  // #region Methods
  /** Enqueues an immediate planning job per account. */
  public execute(input: ResumeOrganizationDigestsInput): Promise<ResumeOrganizationDigestsOutput> {
    return this.work.runTenant(input.organizationId, async (store) => {
      const recipients = await store.listUnassignedRecipients(input.organizationId, MAX_RECIPIENTS);
      const now = this.clock();
      for (const recipientId of recipients) await store.enqueuePlan(recipientId, now);
      return { planned: recipients.length };
    });
  }
  // #endregion
}
