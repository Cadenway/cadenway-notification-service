import type { TenantTransactionRunner } from '@cadenway/nest-common/database';

import { eraseOrganizationRows } from '../../../../../../../infrastructure/persistence/erase-organization-rows.js';
import type { RemindersOrganizationErasure } from '../../../../../application/ports/outbound/persistence/erasure/reminders-organization-erasure.port.js';
import { reminderAuthorizationAttempts } from '../../schemas/reminder/reminder-authorization-attempts.schema.js';
import { reminderGenerations } from '../../schemas/reminder/reminder-generations.schema.js';
import { reminders } from '../../schemas/reminder/reminders.schema.js';

/** Deletes the reminders, their generations and their authorization attempts of an organization, children first, in its tenant transaction. */
export class DrizzleRemindersOrganizationErasure implements RemindersOrganizationErasure {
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
        [reminderAuthorizationAttempts, reminders, reminderGenerations],
        organizationId,
        limit,
      ),
    );
  }
  // #endregion
}
