/**
 * What an attempt did: the e-mail left; the delivery was already settled or erased; an earlier
 * attempt claimed it and ended without an SMTP answer, so it is settled `unconfirmed` and not sent
 * again; or SMTP refused it, and the delivery waits for a retry or, on the last attempt, failed.
 * `failureCode` holds SMTP codes or an error class only.
 */
export type DeliverSalesRequestOutput =
  | { readonly outcome: 'sent' }
  | { readonly outcome: 'already-settled' }
  | { readonly outcome: 'unconfirmed' }
  | { readonly outcome: 'retry'; readonly failureCode: string }
  | { readonly outcome: 'failed'; readonly failureCode: string };
