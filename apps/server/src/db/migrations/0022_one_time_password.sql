CREATE TABLE "two_factor" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"secret" text DEFAULT '' NOT NULL,
	"backup_codes" text DEFAULT '' NOT NULL,
	"user_id" uuid NOT NULL,
	"verified" boolean DEFAULT true NOT NULL,
	"failed_verification_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	CONSTRAINT "two_factor_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "audit_event" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "audit_event" ADD COLUMN "trusted_device" boolean;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "two_factor_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- One-time passwords at sign-in (#129). user.two_factor_enabled is true for everyone, existing
-- rows included (the column default fills them): no one is exempt. The plugin only asks for a
-- One-time password once SIGN_IN_CODES=on registers it.
--
-- two_factor is Better Auth's table and, like its others, has no row-level security: it holds
-- the account lockout's counts and no Staff data, and Better Auth reaches it as ping_app with
-- no app.staff_id set, and never deletes a row (/two-factor/disable is switched off; deleting a
-- user cascades). ping_system inserts the row when an invite is accepted. ping_reader gets
-- nothing. Every existing user gets their row here, since the lockout needs it.
INSERT INTO "two_factor" ("user_id") SELECT "id" FROM "user" ON CONFLICT ("user_id") DO NOTHING;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "two_factor" TO ping_app;--> statement-breakpoint
GRANT INSERT ON "two_factor" TO ping_system;
