import type { SalesRequest } from './sales-request.model.js';

/**
 * What claiming a delivery for one attempt found: the request, now `sending` and owned by this
 * attempt; a delivery an earlier attempt claimed and never settled, whose e-mail may have left; or
 * a delivery already settled or erased.
 */
export type SalesRequestClaim =
  | { readonly status: 'claimed'; readonly request: SalesRequest }
  | { readonly status: 'in-doubt' }
  | { readonly status: 'settled' };
