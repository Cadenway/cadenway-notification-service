/** Base class for the rules enforced by the organization lifecycle domain. */
abstract class DomainError extends Error {}

/** A deletion state or transition that the contract does not allow. */
export class OrganizationDeletionError extends DomainError {
  // #region Constructor
  /** Builds a refusal that quotes no identifier or name. */
  public constructor(message: string) {
    super(message);
    this.name = 'OrganizationDeletionError';
  }
  // #endregion
}
