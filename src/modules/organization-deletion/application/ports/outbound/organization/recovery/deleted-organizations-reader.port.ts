import type { DeletedOrganizationTombstone } from '../../../../models/recovery/deleted-organization-tombstone.model.js';

/** The tombstone export of organization-service, `listDeletedOrganizationsInternal`. */
export interface DeletedOrganizationsReader {
  // #region Methods
  /**
   * One page, in the order of deletion, starting strictly after the opaque cursor (`null` for the
   * first page); `nextCursor: null` marks the end of the tombstones known at the time of the read.
   *
   * @throws {Error} When organization-service cannot answer or refuses: the job retries.
   */
  readPage(
    cursor: string | null,
    signal: AbortSignal,
  ): Promise<{
    readonly items: readonly DeletedOrganizationTombstone[];
    readonly nextCursor: string | null;
  }>;
  // #endregion
}
