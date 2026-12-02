import type { RemindersOrganizationErasure } from '../../../../ports/outbound/persistence/erasure/reminders-organization-erasure.port.js';
import type { EraseRemindersOrganizationDataInput } from './erase-reminders-organization-data.input.js';
import type { EraseRemindersOrganizationDataOutput } from './erase-reminders-organization-data.output.js';

/**
 * Erases one batch of the reminders, their generations and their authorization attempts of an organization deleted for good
 * (`organization.deleted.v1`), in one tenant transaction. Idempotent and resumable: the caller
 * repeats it until it erases nothing.
 */
export class EraseRemindersOrganizationData {
  // #region Constructor
  /** Binds the erasure port. */
  public constructor(private readonly erasure: RemindersOrganizationErasure) {}
  // #endregion

  // #region Methods
  /** Deletes at most `limit` rows. */
  public async execute(
    input: EraseRemindersOrganizationDataInput,
  ): Promise<EraseRemindersOrganizationDataOutput> {
    return { erased: await this.erasure.eraseBatch(input.organizationId, input.limit) };
  }
  // #endregion
}
