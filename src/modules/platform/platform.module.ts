import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { ErasePlatformOrganizationData } from './application/use-cases/commands/erasure/erase-platform-organization-data/erase-platform-organization-data.use-case.js';
import { OwnerStateUnavailableInterceptor } from './infrastructure/adapters/http/owner-state-unavailable.interceptor.js';
import { DrizzlePlatformOrganizationErasure } from './infrastructure/persistence/drizzle/repositories/erasure/drizzle-platform-organization-erasure.repository.js';

/**
 * Class PlatformModule
 *
 * @description
 * Owner, inside this service, of the tables the service kit stores in the service's own database:
 * the outbox, processed-ids and versions tables of `@cadenway/nest-messaging/outbox` and the
 * `Idempotency-Key` table of `@cadenway/nest-common/database`. Its persistence layer re-exports them
 * so that drizzle-kit, which reads `src/modules/<module>/infrastructure/persistence/*.schema.ts`
 * only, writes them into the migrations of the service.
 *
 * A global HTTP interceptor maps recognized database availability failures to the documented
 * owner-state problem. The tables are used through the shared kit modules in `AppModule`. It also
 * erases, for the deletion of an organization, its outbox rows that will never be relayed again.
 */
@Module({
  providers: [
    { provide: APP_INTERCEPTOR, useClass: OwnerStateUnavailableInterceptor },
    {
      provide: ErasePlatformOrganizationData,
      inject: [TenantTransactionRunner],
      useFactory: (tenant: TenantTransactionRunner): ErasePlatformOrganizationData =>
        new ErasePlatformOrganizationData(new DrizzlePlatformOrganizationErasure(tenant)),
    },
  ],
  exports: [ErasePlatformOrganizationData],
})
export class PlatformModule {}
