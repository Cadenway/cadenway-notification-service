-- Existing rows already satisfy the narrower check; avoid scanning the table under the DDL lock.
SET LOCAL lock_timeout = '2s';
--> statement-breakpoint
ALTER TABLE "code_email_deliveries" DROP CONSTRAINT "code_email_deliveries_purpose_check";--> statement-breakpoint
ALTER TABLE "code_email_deliveries" ADD CONSTRAINT "code_email_deliveries_purpose_check" CHECK ("code_email_deliveries"."purpose" in ('email-verification', 'sign-in', 'email-change', 'reauthentication')) NOT VALID;
