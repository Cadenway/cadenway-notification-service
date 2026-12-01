CREATE TABLE "sales_request_emails" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"event_version" integer NOT NULL,
	"sales_request_id" uuid NOT NULL,
	"requester_type" text NOT NULL,
	"requester_id" text NOT NULL,
	"submitted_at" timestamp with time zone NOT NULL,
	"plan" text NOT NULL,
	"current_plan" text NOT NULL,
	"seat_quantity" bigint,
	"seats_in_use" bigint NOT NULL,
	"team_size" integer,
	"message" json,
	"contact_email" text,
	"requester_email" text,
	"job_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"sending_at" timestamp with time zone,
	"failure_code" text,
	"settled_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_request_emails_organization_id_event_id_unique" UNIQUE("organization_id","event_id"),
	CONSTRAINT "sales_request_emails_status_check" CHECK ("sales_request_emails"."status" in ('pending', 'sending', 'sent', 'failed', 'unconfirmed')),
	CONSTRAINT "sales_request_emails_settled_at_check" CHECK (("sales_request_emails"."status" in ('pending', 'sending')) = ("sales_request_emails"."settled_at" is null)),
	CONSTRAINT "sales_request_emails_sending_at_check" CHECK (("sales_request_emails"."status" = 'sending') = ("sales_request_emails"."sending_at" is not null)),
	CONSTRAINT "sales_request_emails_failure_code_check" CHECK ("sales_request_emails"."failure_code" is null or "sales_request_emails"."failure_code" ~ '^[A-Za-z0-9_., -]{1,64}$'),
	CONSTRAINT "sales_request_emails_event_version_check" CHECK ("sales_request_emails"."event_version" >= 1),
	CONSTRAINT "sales_request_emails_seats_in_use_check" CHECK ("sales_request_emails"."seats_in_use" >= 0),
	CONSTRAINT "sales_request_emails_seat_quantity_check" CHECK ("sales_request_emails"."seat_quantity" is null or "sales_request_emails"."seat_quantity" >= 1),
	CONSTRAINT "sales_request_emails_team_size_check" CHECK ("sales_request_emails"."team_size" is null or "sales_request_emails"."team_size" between 1 and 1000000)
);
--> statement-breakpoint
ALTER TABLE "sales_request_emails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "sales_request_emails_open_created_at_index" ON "sales_request_emails" USING btree ("created_at","id") WHERE "sales_request_emails"."status" in ('pending', 'sending');--> statement-breakpoint
CREATE INDEX "sales_request_emails_settled_at_index" ON "sales_request_emails" USING btree ("settled_at","id") WHERE "sales_request_emails"."status" in ('sent', 'failed', 'unconfirmed');--> statement-breakpoint
CREATE POLICY "sales_request_emails_organization_isolation" ON "sales_request_emails" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Added by hand: drizzle-kit enables row-level security but does not force it, and without FORCE the
-- owner of the table (the migrator role) would bypass its policy. The rows belong to the
-- organization of their event: the organization policy of the kit admits its tenant transactions
-- and the system runner of the hourly retention sweep only.
ALTER TABLE "sales_request_emails" FORCE ROW LEVEL SECURITY;