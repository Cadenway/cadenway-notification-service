import { CONFIG } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { Module } from '@nestjs/common';

import type { AppConfig } from '../../config/app-config.js';
import { ApplyOrganizationDeletion } from './application/use-cases/commands/deletion/apply-organization-deletion/apply-organization-deletion.use-case.js';
import { MarkOrganizationErased } from './application/use-cases/commands/deletion/mark-organization-erased/mark-organization-erased.use-case.js';
import { ReactivateOverdueOrganization } from './application/use-cases/commands/deletion/reactivate-overdue-organization/reactivate-overdue-organization.use-case.js';
import { ListOverdueOrganizations } from './application/use-cases/queries/deletion/list-overdue-organizations/list-overdue-organizations.use-case.js';
import { ListInactiveOrganizations } from './application/use-cases/queries/deletion/list-inactive-organizations/list-inactive-organizations.use-case.js';
import { ListUnerasedOrganizations } from './application/use-cases/queries/deletion/list-unerased-organizations/list-unerased-organizations.use-case.js';
import { ReadOrganizationStatus } from './application/use-cases/queries/deletion/read-organization-status/read-organization-status.use-case.js';
import { DrizzleOrganizationDeletionDirectory } from './infrastructure/persistence/drizzle/repositories/deletion/drizzle-organization-deletion-directory.repository.js';
import { TenantOrganizationLifecycleUnitOfWork } from './infrastructure/persistence/drizzle/transactions/deletion/tenant-organization-lifecycle.unit-of-work.js';

/**
 * The deletion state of the organizations, ordered by `deletionSequence`, and their tombstones.
 * Every module that acts for an organization reads its status here; the organization deletion
 * module applies the deletion facts. See its `MODULE.md`.
 */
@Module({
  providers: [
    {
      provide: TenantOrganizationLifecycleUnitOfWork,
      inject: [TenantTransactionRunner],
      useFactory: (tenant: TenantTransactionRunner): TenantOrganizationLifecycleUnitOfWork =>
        new TenantOrganizationLifecycleUnitOfWork(tenant),
    },
    {
      provide: DrizzleOrganizationDeletionDirectory,
      inject: [SystemTransactionRunner],
      useFactory: (system: SystemTransactionRunner): DrizzleOrganizationDeletionDirectory =>
        new DrizzleOrganizationDeletionDirectory(system),
    },
    {
      provide: ApplyOrganizationDeletion,
      inject: [TenantOrganizationLifecycleUnitOfWork],
      useFactory: (work: TenantOrganizationLifecycleUnitOfWork): ApplyOrganizationDeletion =>
        new ApplyOrganizationDeletion(work),
    },
    {
      provide: MarkOrganizationErased,
      inject: [TenantOrganizationLifecycleUnitOfWork],
      useFactory: (work: TenantOrganizationLifecycleUnitOfWork): MarkOrganizationErased =>
        new MarkOrganizationErased(work, Date.now),
    },
    {
      provide: ReadOrganizationStatus,
      inject: [CONFIG, TenantOrganizationLifecycleUnitOfWork],
      useFactory: (
        config: AppConfig,
        work: TenantOrganizationLifecycleUnitOfWork,
      ): ReadOrganizationStatus =>
        new ReadOrganizationStatus(work, config.NOTIFICATION_ORGANIZATION_DELETION_ENABLED),
    },
    {
      provide: ListInactiveOrganizations,
      inject: [CONFIG, DrizzleOrganizationDeletionDirectory],
      useFactory: (
        config: AppConfig,
        directory: DrizzleOrganizationDeletionDirectory,
      ): ListInactiveOrganizations =>
        new ListInactiveOrganizations(directory, config.NOTIFICATION_ORGANIZATION_DELETION_ENABLED),
    },
    {
      provide: ReactivateOverdueOrganization,
      inject: [TenantOrganizationLifecycleUnitOfWork],
      useFactory: (work: TenantOrganizationLifecycleUnitOfWork): ReactivateOverdueOrganization =>
        new ReactivateOverdueOrganization(work),
    },
    {
      provide: ListOverdueOrganizations,
      inject: [DrizzleOrganizationDeletionDirectory],
      useFactory: (directory: DrizzleOrganizationDeletionDirectory): ListOverdueOrganizations =>
        new ListOverdueOrganizations(directory),
    },
    {
      provide: ListUnerasedOrganizations,
      inject: [DrizzleOrganizationDeletionDirectory],
      useFactory: (directory: DrizzleOrganizationDeletionDirectory): ListUnerasedOrganizations =>
        new ListUnerasedOrganizations(directory),
    },
  ],
  exports: [
    ApplyOrganizationDeletion,
    MarkOrganizationErased,
    ReadOrganizationStatus,
    ListInactiveOrganizations,
    ListUnerasedOrganizations,
    ListOverdueOrganizations,
    ReactivateOverdueOrganization,
  ],
})
export class OrganizationLifecycleModule {}
