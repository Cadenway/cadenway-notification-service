import { Module } from '@nestjs/common';

import { EmailModule } from '../email/email.module.js';
import { InboxModule } from '../inbox/inbox.module.js';
import { NotificationPreferencesModule } from '../notification-preferences/notification-preferences.module.js';
import { quotaAlertRuntimeProvider } from './composition/providers/adapters/alerts/quota-alert-runtime.provider.js';
import { eraseQuotaCrossingsHandlerProvider } from './composition/providers/adapters/retention/erase-quota-crossings-handler.provider.js';

/** Composes organization quota email processing and the retention of its crossing receipts. */
@Module({
  imports: [EmailModule, InboxModule, NotificationPreferencesModule],
  providers: [quotaAlertRuntimeProvider, eraseQuotaCrossingsHandlerProvider],
})
export class QuotaAlertsModule {}
