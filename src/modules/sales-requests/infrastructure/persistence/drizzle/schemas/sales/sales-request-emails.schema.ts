import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  json,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * The Enterprise sales requests of billing-service waiting for, or done with, their e-mail to the
 * sales team: one row per `sales-request.submitted.v1` event (unique `event_id` in its
 * organization), with every member of the payload, addresses and message included, as the
 * contract asks to keep them until the delivery succeeded or definitively failed.
 *
 * `status` is `pending` until the job settles it `sent` or `failed`; `settled_at` exists exactly
 * when it is settled and starts the 30 days after which the hourly sweep deletes the row. Owned by
 * the organization of the event, behind the organization policy of the kit, which also admits the
 * system runner of the sweep; row-level security is forced by the migration. `message` is JSON
 * so the exact text of the event survives even with code units PostgreSQL `text` refuses.
 */
export const salesRequestEmails = pgTable(
  'sales_request_emails',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    organizationId: uuid('organization_id').notNull(),
    eventId: uuid('event_id').notNull(),
    salesRequestId: uuid('sales_request_id').notNull(),
    requesterId: text('requester_id').notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
    plan: text('plan').notNull(),
    currentPlan: text('current_plan').notNull(),
    seatQuantity: bigint('seat_quantity', { mode: 'number' }),
    seatsInUse: bigint('seats_in_use', { mode: 'number' }).notNull(),
    teamSize: integer('team_size'),
    message: json('message').$type<{ readonly text: string } | null>(),
    contactEmail: text('contact_email'),
    requesterEmail: text('requester_email'),
    status: text('status').notNull().default('pending'),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sales_request_emails_organization_id_event_id_unique').on(
      table.organizationId,
      table.eventId,
    ),
    // The sweep settles, across organizations, the pending rows past their deadline.
    index('sales_request_emails_pending_created_at_index')
      .on(table.createdAt, table.id)
      .where(sql`${table.status} = 'pending'`),
    // The sweep erases, across organizations, the rows settled 30 days ago.
    index('sales_request_emails_settled_at_index')
      .on(table.settledAt, table.id)
      .where(sql`${table.status} in ('sent', 'failed')`),
    check(
      'sales_request_emails_status_check',
      sql`${table.status} in ('pending', 'sent', 'failed')`,
    ),
    check(
      'sales_request_emails_settled_at_check',
      sql`(${table.status} = 'pending') = (${table.settledAt} is null)`,
    ),
    check('sales_request_emails_seats_in_use_check', sql`${table.seatsInUse} >= 0`),
    check(
      'sales_request_emails_seat_quantity_check',
      sql`${table.seatQuantity} is null or ${table.seatQuantity} >= 1`,
    ),
    check(
      'sales_request_emails_team_size_check',
      sql`${table.teamSize} is null or ${table.teamSize} between 1 and 1000000`,
    ),
    organizationPolicy('sales_request_emails_organization_isolation'),
  ],
);
