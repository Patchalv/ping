-- ping_reader: a read-only role for the Thread reader CLI. See Patchalv/ping#118 for why this
-- role exists. It lets a person read Threads from a hosted environment without write access.
--
-- It connects with app.staff_id set to one Staff member and sees what that Staff member would
-- see in Ping. It reuses ping_app's SELECT rules (the same helper functions, so the same
-- Deactivated and unset checks) and holds no INSERT, UPDATE or DELETE grant. It gets no
-- password here: `pnpm db:migrate` sets a local one, and each hosted environment sets its own.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ping_reader') THEN
    CREATE ROLE ping_reader LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO ping_reader', current_database());
END
$$;--> statement-breakpoint
-- Defence in depth for raw-URL sessions: transactions start read only unless a session overrides it.
ALTER ROLE ping_reader SET default_transaction_read_only = on;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO ping_reader;--> statement-breakpoint

GRANT SELECT ON "channel", "thread", "thread_response", "staff_member", "attachment" TO ping_reader;--> statement-breakpoint
-- No channel_member: the reader doesn't list members, and channel_member_select has no
-- Deactivated check, so a Deactivated READER_STAFF_ID could list every Public channel's members.
-- Names only: no email, and none of the auth columns.
GRANT SELECT ("id", "name") ON "user" TO ping_reader;--> statement-breakpoint

-- The two helpers the SELECT policies call that are revoked from PUBLIC. current_staff_id()
-- is not revoked, so it needs no grant.
GRANT EXECUTE ON FUNCTION public.current_staff_is_active() TO ping_reader;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.current_staff_channel_ids() TO ping_reader;--> statement-breakpoint

-- Policies that are FOR SELECT only gain ping_reader. Their expressions don't change.
ALTER POLICY channel_select ON "channel" TO ping_app, ping_reader;--> statement-breakpoint
ALTER POLICY staff_member_select ON "staff_member" TO ping_app, ping_reader;--> statement-breakpoint
ALTER POLICY attachment_visible ON "attachment" TO ping_app, ping_reader;--> statement-breakpoint

-- thread_visible and thread_response_visible are FOR ALL, so ping_reader gets its own SELECT
-- policies, with the same expressions, rather than a share in a policy that also allows writes.
CREATE POLICY thread_reader_select ON "thread" FOR SELECT TO ping_reader
  USING (
    (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
  );--> statement-breakpoint
CREATE POLICY thread_response_reader_select ON "thread_response" FOR SELECT TO ping_reader
  USING (
    (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
  );
