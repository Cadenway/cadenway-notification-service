import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import type { OrganizationDeletionStatus } from '../../../../../domain/value-objects/deletion/organization-deletion-status.value-object.js';

/**
 * The deletion state of each organization whose deletion events this service applied: the highest
 * `deletionSequence` applied, the highest whose scheduling or cancellation e-mail was staged, the
 * pending deletion with the name its e-mails show (none when reconciled from an export), the
 * terminal fence of a final deletion the lookup of organization-service answered, and, once
 * `organization.deleted.v1` or the tombstone export of organization-service is applied, the
 * tombstone itself (`status = 'deleted'`), which is never removed, with `erased_at` once every
 * module erased the organization. A row holds no personal data. Owned by its organization, behind
 * the organization policy of the kit, which also admits the system runner of the account jobs and
 * of the erasure sweep; row-level security is forced by the migration.
 */
export const organizationDeletionStates = pgTable(
  'organization_deletion_states',
  {
    organizationId: uuid('organization_id').primaryKey(),
    status: text('status').$type<OrganizationDeletionStatus>().notNull(),
    appliedSequence: integer('applied_sequence').notNull(),
    emailedSequence: integer('emailed_sequence').notNull().default(0),
    terminalFence: boolean('terminal_fence').notNull().default(false),
    finalSequence: integer('final_sequence'),
    deletionId: uuid('deletion_id'),
    organizationName: text('organization_name'),
    deleteAt: timestamp('delete_at', { withTimezone: true, precision: 3 }),
    deletedAt: timestamp('deleted_at', { withTimezone: true, precision: 3 }),
    erasedAt: timestamp('erased_at', { withTimezone: true, precision: 3 }),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (table) => [
    // The sweep resumes, across organizations, the erasures that did not finish.
    index('organization_deletion_states_unerased_index')
      .on(table.deletedAt, table.organizationId)
      .where(sql`${table.status} = 'deleted' and ${table.erasedAt} is null`),
    // The reconciliation of the stops pages the pending deletions across organizations.
    index('organization_deletion_states_overdue_index')
      .on(table.deleteAt, table.organizationId)
      .where(sql`${table.status} = 'pending'`),
    check(
      'organization_deletion_states_status_check',
      sql`${table.status} in ('active', 'pending', 'deleted')`,
    ),
    check('organization_deletion_states_sequence_check', sql`${table.appliedSequence} >= 0`),
    check(
      'organization_deletion_states_emailed_sequence_check',
      sql`${table.emailedSequence} between 0 and ${table.appliedSequence}`,
    ),
    check(
      'organization_deletion_states_fence_check',
      sql`(${table.terminalFence} or ${table.finalSequence} is null) and (${table.finalSequence} is null or ${table.finalSequence} >= 0)`,
    ),
    check(
      'organization_deletion_states_pending_check',
      sql`(${table.status} = 'pending') = (${table.deleteAt} is not null)`,
    ),
    check(
      'organization_deletion_states_deleted_check',
      sql`(${table.status} = 'deleted') = (${table.deletedAt} is not null) and (${table.status} = 'deleted' or ${table.erasedAt} is null)`,
    ),
    check(
      'organization_deletion_states_name_check',
      sql`${table.organizationName} is null or char_length(${table.organizationName}) between 1 and 120`,
    ),
    organizationPolicy('organization_deletion_states_organization_isolation'),
  ],
);
