/**
 * `applied` when the state changed (a stop applied or released, or the fence recorded), `stale`
 * when the state held is as recent or already fenced, `dropped` after the tombstone or, for a
 * scheduling or a release, behind the fence.
 */
export type ReconcileOrganizationDeletionOutput = 'applied' | 'stale' | 'dropped';
