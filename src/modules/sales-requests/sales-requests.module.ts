import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { Module } from '@nestjs/common';

import { EmailModule } from '../email/email.module.js';
import { OrganizationLifecycleModule } from '../organization-lifecycle/organization-lifecycle.module.js';
import { EraseSalesRequestsOrganizationData } from './application/use-cases/commands/erasure/erase-sales-requests-organization-data/erase-sales-requests-organization-data.use-case.js';
import { DrizzleSalesRequestsOrganizationErasure } from './infrastructure/persistence/drizzle/repositories/erasure/drizzle-sales-requests-organization-erasure.repository.js';
import { eraseSalesRequestsHandlerProvider } from './composition/providers/adapters/retention/erase-sales-requests-handler.provider.js';
import { salesRequestRuntimeProvider } from './composition/providers/adapters/sales/sales-request-runtime.provider.js';

/**
 * E-mails each Enterprise sales request of billing-service to the sales mailbox of the
 * configuration (`SALES_CONTACT_EMAIL`), and erases it 30 days after the outcome. See its
 * `MODULE.md`.
 */
@Module({
  imports: [EmailModule, OrganizationLifecycleModule],
  providers: [
    salesRequestRuntimeProvider,
    eraseSalesRequestsHandlerProvider,
    {
      provide: EraseSalesRequestsOrganizationData,
      inject: [TenantTransactionRunner],
      useFactory: (tenant: TenantTransactionRunner): EraseSalesRequestsOrganizationData =>
        new EraseSalesRequestsOrganizationData(new DrizzleSalesRequestsOrganizationErasure(tenant)),
    },
  ],
  exports: [EraseSalesRequestsOrganizationData],
})
export class SalesRequestsModule {}
