CREATE TABLE "organization_deletion_reconciliation_listings" (
	"generation" integer NOT NULL,
	"organization_id" uuid NOT NULL,
	CONSTRAINT "organization_deletion_reconciliation_listings_pkey" PRIMARY KEY("generation","organization_id"),
	CONSTRAINT "organization_deletion_reconciliation_listings_generation_check" CHECK ("organization_deletion_reconciliation_listings"."generation" > 0)
);
--> statement-breakpoint
ALTER TABLE "organization_deletion_reconciliation_listings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_deletion_states" DROP CONSTRAINT "organization_deletion_states_pending_check";--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "reconciliation_generation" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "reconciled_generation" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "reconciliation_queued" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "pending_cursor" text;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "pending_complete" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "stops_after_delete_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "stops_after_organization_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_deletion_states" ADD COLUMN "emailed_sequence" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletion_states" ADD COLUMN "terminal_fence" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletion_states" ADD COLUMN "final_sequence" integer;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD CONSTRAINT "organization_deletion_recovery_generation_check" CHECK ("organization_deletion_recovery"."reconciled_generation" between 0 and "organization_deletion_recovery"."reconciliation_generation");--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD CONSTRAINT "organization_deletion_recovery_pending_cursor_check" CHECK ("organization_deletion_recovery"."pending_cursor" is null or (char_length("organization_deletion_recovery"."pending_cursor") between 1 and 1024 and not "organization_deletion_recovery"."pending_complete"));--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD CONSTRAINT "organization_deletion_recovery_stops_check" CHECK (("organization_deletion_recovery"."stops_after_delete_at" is null) = ("organization_deletion_recovery"."stops_after_organization_id" is null));--> statement-breakpoint
ALTER TABLE "organization_deletion_states" ADD CONSTRAINT "organization_deletion_states_emailed_sequence_check" CHECK ("organization_deletion_states"."emailed_sequence" between 0 and "organization_deletion_states"."applied_sequence");--> statement-breakpoint
ALTER TABLE "organization_deletion_states" ADD CONSTRAINT "organization_deletion_states_fence_check" CHECK (("organization_deletion_states"."terminal_fence" or "organization_deletion_states"."final_sequence" is null) and ("organization_deletion_states"."final_sequence" is null or "organization_deletion_states"."final_sequence" >= 0));--> statement-breakpoint
ALTER TABLE "organization_deletion_states" ADD CONSTRAINT "organization_deletion_states_pending_check" CHECK (("organization_deletion_states"."status" = 'pending') = ("organization_deletion_states"."delete_at" is not null));--> statement-breakpoint
CREATE POLICY "organization_deletion_reconciliation_listings_system_access" ON "organization_deletion_reconciliation_listings" AS PERMISSIVE FOR ALL TO public USING (current_setting('app.system_access', true) = 'on') WITH CHECK (current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Added by hand: drizzle-kit enables row-level security but does not force it, and without FORCE the
-- owner of the table (the migrator role) would bypass its policy. The listings of the reconciliation
-- belong to no organization: only the system runner of the recovery job reads and writes them.
ALTER TABLE "organization_deletion_reconciliation_listings" FORCE ROW LEVEL SECURITY;
