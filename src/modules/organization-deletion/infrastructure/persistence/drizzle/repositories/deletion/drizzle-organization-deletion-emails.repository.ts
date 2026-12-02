import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import { and, eq } from 'drizzle-orm';

import type { OrganizationDeletionEmail } from '../../../../../application/models/deletion/organization-deletion-email.model.js';
import type { OrganizationDeletionEmails } from '../../../../../application/ports/outbound/persistence/deletion/organization-deletion-emails.port.js';
import { organizationDeletionEmails as emails } from '../../schemas/deletion/organization-deletion-emails.schema.js';

/** Refuses a transaction of another organization. */
function requireTenant(scope: TransactionScope, organizationId: string): string {
  const tenant = organizationId.toLowerCase();
  if (scope.kind !== 'tenant' || scope.organizationId?.toLowerCase() !== tenant) {
    throw new Error('A deletion e-mail is kept in the transaction of its organization.');
  }
  return tenant;
}

/**
 * Inserts the content of a deletion e-mail once per organization and occurrence key, in the
 * caller's tenant transaction.
 *
 * @returns The id of the new row, or `null` when the e-mail was already staged.
 */
export async function stageOrganizationDeletionEmail(
  scope: TransactionScope,
  organizationId: string,
  occurrenceKey: string,
  email: OrganizationDeletionEmail,
): Promise<string | null> {
  const tenant = requireTenant(scope, organizationId);
  const rows = await scope.db
    .insert(emails)
    .values({
      organizationId: tenant,
      occurrenceKey,
      kind: email.kind,
      recipientUserId: email.recipientUserId,
      organizationName: email.organizationName,
      scheduledAt: email.kind === 'scheduled' ? new Date(email.scheduledAt) : null,
      deleteAt: email.kind === 'scheduled' ? new Date(email.deleteAt) : null,
    })
    .onConflictDoNothing({ target: [emails.organizationId, emails.occurrenceKey] })
    .returning({ id: emails.id });
  return rows[0]?.id ?? null;
}

/** Reads and discards the staged deletion e-mails in tenant transactions of the job's context. */
export class DrizzleOrganizationDeletionEmails implements OrganizationDeletionEmails {
  // #region Constructor
  /** Binds the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Maps the row back to the e-mail it stages. */
  public find(organizationId: string, emailId: string): Promise<OrganizationDeletionEmail | null> {
    return this.tenant.run(async (scope) => {
      const tenant = requireTenant(scope, organizationId);
      const [row] = await scope.db
        .select()
        .from(emails)
        .where(and(eq(emails.organizationId, tenant), eq(emails.id, emailId)));
      if (row === undefined) return null;
      const { kind, recipientUserId, organizationName, scheduledAt, deleteAt } = row;
      if (
        kind === 'scheduled' &&
        organizationName !== null &&
        scheduledAt !== null &&
        deleteAt !== null
      ) {
        return {
          kind,
          recipientUserId,
          organizationName,
          scheduledAt: scheduledAt.getTime(),
          deleteAt: deleteAt.getTime(),
        };
      }
      if (kind === 'cancelled') return { kind, recipientUserId, organizationName };
      if (kind === 'deleted' && organizationName !== null) {
        return { kind, recipientUserId, organizationName };
      }
      throw new Error('Invalid staged organization deletion e-mail.');
    });
  }

  /** Deletes the row. */
  public async discard(organizationId: string, emailId: string): Promise<void> {
    await this.tenant.run(async (scope) => {
      const tenant = requireTenant(scope, organizationId);
      await scope.db
        .delete(emails)
        .where(and(eq(emails.organizationId, tenant), eq(emails.id, emailId)));
    });
  }
  // #endregion
}
