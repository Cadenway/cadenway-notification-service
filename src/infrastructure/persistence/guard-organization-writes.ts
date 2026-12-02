import { ProblemException } from '@cadenway/nest-common';
import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';

/** The part of the tenant runner a unit of work uses. */
export type TenantRunner = Pick<TenantTransactionRunner, 'run'>;

/**
 * Wraps the tenant runner of the units of work that HTTP routes write through, so every
 * transaction that may write for an organization first reads its deletion status, in that same
 * transaction and under the shared lock that orders it with the tombstone
 * (`organization-lifecycle`), and refuses an organization deleted for good with
 * `404 organization.not-found`. A read-only transaction is not checked. The membership proof of
 * organization-service already refuses a pending or deleted organization at the gateway: this
 * closes the window of a request in flight when the tombstone commits, so nothing is written after
 * the erasure.
 *
 * @param runner - The tenant runner of the service.
 * @param isDeleted - Reads the status in the open transaction (it joins it).
 * @returns A runner with the same contract.
 */
export function guardOrganizationWrites(
  runner: TenantRunner,
  isDeleted: (organizationId: string) => Promise<boolean>,
): TenantRunner {
  return {
    run<TResult>(
      work: (scope: TransactionScope) => Promise<TResult>,
      options?: Parameters<TenantTransactionRunner['run']>[1],
    ): Promise<TResult> {
      return runner.run(async (scope) => {
        if (
          options?.readOnly !== true &&
          scope.organizationId !== null &&
          (await isDeleted(scope.organizationId))
        ) {
          throw new ProblemException({
            status: 404,
            code: 'organization.not-found',
            detail: 'The organization was not found.',
          });
        }
        return work(scope);
      }, options);
    },
  };
}
