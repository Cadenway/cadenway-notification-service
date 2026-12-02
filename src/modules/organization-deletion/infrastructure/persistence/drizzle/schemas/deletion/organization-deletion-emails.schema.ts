import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

/**
 * The content of each e-mail of the deletion of an organization not sent yet: the step, the
 * owner's account, the organization name and the dates of the scheduling, so that the job carries
 * the id of its row only. One row per organization and occurrence key (the deletion and the step,
 * or the final deletion), which keeps an e-mail from being staged twice. The job deletes the row
 * once the e-mail left, was skipped, or failed its last attempt; the erasure of the organization
 * leaves it to the job, so the last e-mail still goes out. No address. Owned by its organization,
 * behind the organization policy of the kit; row-level security is forced by the migration.
 */
export const organizationDeletionEmails = pgTable(
  'organization_deletion_emails',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    organizationId: uuid('organization_id').notNull(),
    occurrenceKey: text('occurrence_key').notNull(),
    kind: text('kind').$type<'scheduled' | 'cancelled' | 'deleted'>().notNull(),
    recipientUserId: uuid('recipient_user_id').notNull(),
    organizationName: text('organization_name'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true, precision: 3 }),
    deleteAt: timestamp('delete_at', { withTimezone: true, precision: 3 }),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (table) => [
    unique('organization_deletion_emails_occurrence_unique').on(
      table.organizationId,
      table.occurrenceKey,
    ),
    check(
      'organization_deletion_emails_kind_check',
      sql`${table.kind} in ('scheduled', 'cancelled', 'deleted')`,
    ),
    check(
      'organization_deletion_emails_content_check',
      sql`(${table.kind} = 'scheduled') = (${table.scheduledAt} is not null and ${table.deleteAt} is not null)
        and (${table.kind} = 'cancelled' or ${table.organizationName} is not null)`,
    ),
    check(
      'organization_deletion_emails_name_check',
      sql`${table.organizationName} is null or char_length(${table.organizationName}) between 1 and 120`,
    ),
    check(
      'organization_deletion_emails_occurrence_key_check',
      sql`char_length(${table.occurrenceKey}) between 1 and 64`,
    ),
    organizationPolicy('organization_deletion_emails_organization_isolation'),
  ],
);
