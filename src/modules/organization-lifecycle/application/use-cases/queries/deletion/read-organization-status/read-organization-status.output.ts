/**
 * `active`, `pending` (deletion scheduled: reminders and digests wait) or `deleted` (tombstone:
 * every fact of the organization is dropped).
 */
export type ReadOrganizationStatusOutput = 'active' | 'pending' | 'deleted';
