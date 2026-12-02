import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { Module } from '@nestjs/common';

import { EmailModule } from '../email/email.module.js';
import { InboxModule } from '../inbox/inbox.module.js';
import { NotificationPreferencesModule } from '../notification-preferences/notification-preferences.module.js';
import { OrganizationLifecycleModule } from '../organization-lifecycle/organization-lifecycle.module.js';
import { EraseQuotaAlertsOrganizationData } from './application/use-cases/commands/erasure/erase-quota-alerts-organization-data/erase-quota-alerts-organization-data.use-case.js';
import { quotaAlertRuntimeProvider } from './composition/providers/adapters/alerts/quota-alert-runtime.provider.js';
import { eraseQuotaCrossingsHandlerProvider } from './composition/providers/adapters/retention/erase-quota-crossings-handler.provider.js';
import { DrizzleQuotaAlertsOrganizationErasure } from './infrastructure/persistence/drizzle/repositories/erasure/drizzle-quota-alerts-organization-erasure.repository.js';

/**
 * Composes organization quota email processing, the retention of its crossing receipts and their
 * erasure when an organization is deleted for good.
 */
@Module({
  imports: [EmailModule, InboxModule, NotificationPreferencesModule, OrganizationLifecycleModule],
  providers: [
    quotaAlertRuntimeProvider,
    eraseQuotaCrossingsHandlerProvider,
    {
      provide: EraseQuotaAlertsOrganizationData,
      inject: [TenantTransactionRunner],
      useFactory: (tenant: TenantTransactionRunner): EraseQuotaAlertsOrganizationData =>
        new EraseQuotaAlertsOrganizationData(new DrizzleQuotaAlertsOrganizationErasure(tenant)),
    },
  ],
  exports: [EraseQuotaAlertsOrganizationData],
})
export class QuotaAlertsModule {}
