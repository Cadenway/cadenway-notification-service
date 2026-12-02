/**
 * What applying a deletion transition did: `applied` changed the state, `stale` was not newer
 * than the highest applied `deletionSequence` and changed nothing, `dropped` arrived after the
 * tombstone of `organization.deleted.v1` and changed nothing.
 */
export type OrganizationDeletionOutcome = 'applied' | 'stale' | 'dropped';
