import type { RenderedEmail } from '../../../../models/code-email/rendered-email.model.js';
import type { QuotaAlertEmailMessage } from '../../../../models/quota-alert/quota-alert-email-message.model.js';

/** Renders the breached quota from the Billing crossing snapshot. */
export interface QuotaAlertRenderer {
  // #region Methods
  /** Formats the usage and limit without organization or account details. */
  renderQuotaAlert(message: QuotaAlertEmailMessage): RenderedEmail;
  // #endregion
}
