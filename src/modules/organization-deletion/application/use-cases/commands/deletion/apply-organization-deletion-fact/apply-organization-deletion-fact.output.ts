/**
 * `applied` when the fact changed the deletion state and its side effects were staged, `stale`
 * when it was not newer than the applied `deletionSequence`, `dropped` after the tombstone.
 */
export type ApplyOrganizationDeletionFactOutput = 'applied' | 'stale' | 'dropped';
