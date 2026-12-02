import { Module } from '@nestjs/common';

import { ActivityDigestsModule } from '../activity-digests/activity-digests.module.js';
import { EmailModule } from '../email/email.module.js';
import { InboxModule } from '../inbox/inbox.module.js';
import { OrganizationLifecycleModule } from '../organization-lifecycle/organization-lifecycle.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { QuotaAlertsModule } from '../quota-alerts/quota-alerts.module.js';
import { RemindersModule } from '../reminders/reminders.module.js';
import { SalesRequestsModule } from '../sales-requests/sales-requests.module.js';
import { organizationDeletionRuntimeProvider } from './composition/providers/adapters/deletion/organization-deletion-runtime.provider.js';

/**
 * Applies the deletion of organizations: the three deletion events of organization-service and
 * its tombstone export, the e-mails to the owner, and the erasure of the data every module keeps
 * of a deleted organization. See its `MODULE.md`.
 */
@Module({
  imports: [
    OrganizationLifecycleModule,
    EmailModule,
    InboxModule,
    RemindersModule,
    ActivityDigestsModule,
    QuotaAlertsModule,
    SalesRequestsModule,
    PlatformModule,
  ],
  providers: [organizationDeletionRuntimeProvider],
})
export class OrganizationDeletionModule {}
