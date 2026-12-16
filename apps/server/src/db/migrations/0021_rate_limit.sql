CREATE TABLE "rate_limit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
-- Better Auth's rate-limit counts (storage: 'database'), so a deploy or restart no longer
-- resets them (#129). Like Better Auth's other tables it has no row-level security: it holds
-- IP addresses, paths and counts, no Staff data, and Better Auth reaches it as ping_app with
-- no app.staff_id set. ping_app prunes old rows, so it needs DELETE. ping_system and
-- ping_reader get nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON "rate_limit" TO ping_app;
