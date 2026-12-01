/**
 * What recording a sales request did: a new delivery and its job, or nothing for an event already
 * recorded.
 */
export type RecordSalesRequestOutput =
  { readonly outcome: 'queued'; readonly deliveryId: string } | { readonly outcome: 'duplicate' };
