CREATE TABLE "organization_deletion_emails" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"occurrence_key" text NOT NULL,
	"kind" text NOT NULL,
	"recipient_user_id" uuid NOT NULL,
	"organization_name" text,
	"scheduled_at" timestamp (3) with time zone,
	"delete_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_deletion_emails_occurrence_unique" UNIQUE("organization_id","occurrence_key"),
	CONSTRAINT "organization_deletion_emails_kind_check" CHECK ("organization_deletion_emails"."kind" in ('scheduled', 'cancelled', 'deleted')),
	CONSTRAINT "organization_deletion_emails_content_check" CHECK (("organization_deletion_emails"."kind" = 'scheduled') = ("organization_deletion_emails"."scheduled_at" is not null and "organization_deletion_emails"."delete_at" is not null)
        and ("organization_deletion_emails"."kind" = 'cancelled' or "organization_deletion_emails"."organization_name" is not null)),
	CONSTRAINT "organization_deletion_emails_name_check" CHECK ("organization_deletion_emails"."organization_name" is null or char_length("organization_deletion_emails"."organization_name") between 1 and 120),
	CONSTRAINT "organization_deletion_emails_occurrence_key_check" CHECK (char_length("organization_deletion_emails"."occurrence_key") between 1 and 64)
);
--> statement-breakpoint
ALTER TABLE "organization_deletion_emails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_deletion_recovery" (
	"source" text PRIMARY KEY NOT NULL,
	"cursor" text,
	"scan_cursor" text,
	"scanned_at" timestamp (3) with time zone,
	"scan_started_at" timestamp (3) with time zone,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_deletion_recovery_source_check" CHECK ("organization_deletion_recovery"."source" = 'deleted-organizations'),
	CONSTRAINT "organization_deletion_recovery_cursor_check" CHECK ("organization_deletion_recovery"."cursor" is null or char_length("organization_deletion_recovery"."cursor") between 1 and 1024),
	CONSTRAINT "organization_deletion_recovery_scan_cursor_check" CHECK ("organization_deletion_recovery"."scan_cursor" is null or char_length("organization_deletion_recovery"."scan_cursor") between 1 and 1024)
);
--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_deletion_states" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"applied_sequence" integer NOT NULL,
	"deletion_id" uuid,
	"organization_name" text,
	"delete_at" timestamp (3) with time zone,
	"deleted_at" timestamp (3) with time zone,
	"erased_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_deletion_states_status_check" CHECK ("organization_deletion_states"."status" in ('active', 'pending', 'deleted')),
	CONSTRAINT "organization_deletion_states_sequence_check" CHECK ("organization_deletion_states"."applied_sequence" >= 0),
	CONSTRAINT "organization_deletion_states_pending_check" CHECK (("organization_deletion_states"."status" = 'pending') = ("organization_deletion_states"."delete_at" is not null and "organization_deletion_states"."organization_name" is not null)),
	CONSTRAINT "organization_deletion_states_deleted_check" CHECK (("organization_deletion_states"."status" = 'deleted') = ("organization_deletion_states"."deleted_at" is not null) and ("organization_deletion_states"."status" = 'deleted' or "organization_deletion_states"."erased_at" is null)),
	CONSTRAINT "organization_deletion_states_name_check" CHECK ("organization_deletion_states"."organization_name" is null or char_length("organization_deletion_states"."organization_name") between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "organization_deletion_states" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "organization_deletion_states_unerased_index" ON "organization_deletion_states" USING btree ("deleted_at","organization_id") WHERE "organization_deletion_states"."status" = 'deleted' and "organization_deletion_states"."erased_at" is null;--> statement-breakpoint
CREATE INDEX "organization_deletion_states_overdue_index" ON "organization_deletion_states" USING btree ("delete_at","organization_id") WHERE "organization_deletion_states"."status" = 'pending';--> statement-breakpoint
CREATE POLICY "organization_deletion_emails_organization_isolation" ON "organization_deletion_emails" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_deletion_recovery_system_access" ON "organization_deletion_recovery" AS PERMISSIVE FOR ALL TO public USING (current_setting('app.system_access', true) = 'on') WITH CHECK (current_setting('app.system_access', true) = 'on');--> statement-breakpoint
CREATE POLICY "organization_deletion_states_organization_isolation" ON "organization_deletion_states" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Added by hand: drizzle-kit enables row-level security but does not force it, and without FORCE the
-- owner of the tables (the migrator role) would bypass their policies. A deletion state and a staged
-- deletion e-mail belong to their organization: the organization policy of the kit admits its tenant
-- transactions and the system runner of the account jobs and of the recovery. The recovery cursors
-- belong to no organization: only the system runner of the recovery job reads and writes them.
ALTER TABLE "organization_deletion_states" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_deletion_emails" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" FORCE ROW LEVEL SECURITY;
