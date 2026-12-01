/**
 * What an attempt did: the e-mail left; the delivery was already settled or erased, or another
 * attempt holds it; the e-mail may have left without SMTP confirming it, so the delivery is settled
 * `unconfirmed` and never sent again; or the server provably refused it, and the delivery waits for
 * a retry or, on the last attempt, failed. `failureCode` holds SMTP codes or an error class only.
 */
export type DeliverSalesRequestOutput =
  | { readonly outcome: 'sent' }
  | { readonly outcome: 'already-settled' }
  | { readonly outcome: 'contended' }
  | { readonly outcome: 'unconfirmed'; readonly failureCode: string }
  | { readonly outcome: 'retry'; readonly failureCode: string }
  | { readonly outcome: 'failed'; readonly failureCode: string };
