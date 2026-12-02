/**
 * The given organizations that are being deleted, lower-case: `pending` while the deletion is
 * scheduled (their activity waits), `deleted` once it is final (their activity is dropped).
 */
export type ListInactiveOrganizationsOutput = readonly {
  readonly organizationId: string;
  readonly status: 'pending' | 'deleted';
}[];
