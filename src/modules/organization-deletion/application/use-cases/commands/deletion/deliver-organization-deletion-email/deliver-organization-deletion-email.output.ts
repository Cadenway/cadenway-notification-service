/**
 * `sent`; `skipped` when the owner's account has no current verified address; `already-handled`
 * when the staged content is gone (an earlier attempt sent or gave it up).
 */
export type DeliverOrganizationDeletionEmailOutput = 'sent' | 'skipped' | 'already-handled';
