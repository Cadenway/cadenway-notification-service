import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import { eraseOrganizationRows } from '../../../../../../../infrastructure/persistence/erase-organization-rows.js';
import type { ActivityDigestsOrganizationErasure } from '../../../../../application/ports/outbound/persistence/erasure/activity-digests-organization-erasure.port.js';
import { activityEmailAuthorizationAttempts } from '../../schemas/digest/activity-email-authorization-attempts.schema.js';
import { activityEmailCandidates } from '../../schemas/digest/activity-email-candidates.schema.js';

/** Deletes the activity e-mail candidates and their authorization attempts (the account-owned occurrences stay and find no candidate of the organization) of an organization, children first, in its tenant transaction. */
export class DrizzleActivityDigestsOrganizationErasure implements ActivityDigestsOrganizationErasure {
  // #region Constructor
  /** Binds the tenant runner of the job's organization context. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows of the organization. */
  public eraseBatch(organizationId: string, limit: number): Promise<number> {
    return this.tenant.run((scope) =>
      eraseOrganizationRows(
        scope,
        [activityEmailAuthorizationAttempts, activityEmailCandidates],
        organizationId,
        limit,
      ),
    );
  }
  // #endregion
}
