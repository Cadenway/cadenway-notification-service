import type { RenderedEmail } from '../../../../models/code-email/rendered-email.model.js';
import type { SalesRequestEmailMessage } from '../../../../models/sales-request/sales-request-email-message.model.js';

/** Renders the English e-mail that hands one Enterprise sales request to the sales team. */
export interface SalesRequestRenderer {
  // #region Methods
  /** Lists every member of the request; the HTML part escapes them. */
  renderSalesRequest(message: SalesRequestEmailMessage): RenderedEmail;
  // #endregion
}
