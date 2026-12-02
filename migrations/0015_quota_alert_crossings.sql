CREATE TABLE "quota_alert_crossings" (
	"organization_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"quota_version" bigint NOT NULL,
	"source_event_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quota_alert_crossings_pkey" PRIMARY KEY("organization_id","metric","quota_version"),
	CONSTRAINT "quota_alert_crossings_quota_version_check" CHECK ("quota_alert_crossings"."quota_version" >= 1),
	CONSTRAINT "quota_alert_crossings_metric_check" CHECK ("quota_alert_crossings"."metric" ~ '^[a-z][a-z0-9-]{0,63}$')
);
--> statement-breakpoint
ALTER TABLE "quota_alert_crossings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "quota_alert_crossings_created_at_index" ON "quota_alert_crossings" USING btree ("created_at");--> statement-breakpoint
CREATE POLICY "quota_alert_crossings_organization_isolation" ON "quota_alert_crossings" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Added by hand: drizzle-kit enables row-level security but does not force it, and without FORCE the
-- owner of the table (the migrator role) would bypass its policy. The receipts belong to the
-- organization of their event: the organization policy of the kit admits its tenant transactions
-- and the system runner of the hourly retention sweep only.
ALTER TABLE "quota_alert_crossings" FORCE ROW LEVEL SECURITY;
