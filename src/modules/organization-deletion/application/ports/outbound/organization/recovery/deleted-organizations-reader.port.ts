import type { DeletedOrganizationTombstone } from '../../../../models/recovery/deleted-organization-tombstone.model.js';

/** The tombstone export of organization-service, `listDeletedOrganizationsInternal`. */
export interface DeletedOrganizationsReader {
  // #region Methods
  /**
   * One page, in the order of deletion, starting strictly after the opaque cursor (`null` for the
   * first page); `nextCursor: null` marks the end of the tombstones known at the time of the read.
   * A cursor organization-service no longer accepts (`400 request.invalid`) gives
   * `cursor-rejected`, from which the caller starts again from the first page.
   *
   * @throws {Error} When organization-service cannot answer or refuses otherwise: the job retries.
   */
  readPage(
    cursor: string | null,
    signal: AbortSignal,
  ): Promise<
    | {
        readonly kind: 'page';
        readonly items: readonly DeletedOrganizationTombstone[];
        readonly nextCursor: string | null;
      }
    | { readonly kind: 'cursor-rejected' }
  >;
  // #endregion
}
