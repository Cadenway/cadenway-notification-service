/** What an attempt did: the e-mail left, or the delivery was already settled or erased. */
export type DeliverSalesRequestOutput =
  { readonly outcome: 'sent' } | { readonly outcome: 'already-settled' };
