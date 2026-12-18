# How row-level security is enforced: per-transaction identity, an app role and a system role, and no auth admin plugin

**Status:** accepted

ADR 0002 makes Postgres row-level security a backstop behind the server's permission checks. This ADR records how that backstop actually works on Neon, and one auth choice made to protect it.

## Decision

- **One visibility rule for everyone.** A row in a channel-scoped table is visible when its Channel is Public or the current Staff member is a member of it. Admins get no exception: "Private means private, even to Admins." Every child row carries a copy of `channel_id`, so each policy is a single lookup. Ping, Saved and mute rows also restrict reads to their owner.
- **Migrations** run as `neondb_owner`. On Neon that role belongs to `neon_superuser` and bypasses RLS, so the app never connects as it.
- **The app** connects through Neon's pooler as `ping_app`, a role created in SQL that owns no tables.
- **Identity per request.** Every request runs in one transaction that begins with `set_config('app.staff_id', <id>, true)`. That setting is local to the transaction, which is safe with PgBouncer's transaction mode. A plain `SET` is not safe there, because a session setting could leak into another person's request on a shared connection. Policies return nothing when `app.staff_id` is unset, so a forgotten wrapper fails closed.
- **System actions** use a separate `ping_system` role with its own small pool:
  - deactivation clean-up, automatic Channel admin promotion and automatic archiving;
  - the sweeper that deletes Attachment files;
  - the sweeper that removes uploads never posted.

  Policies allow `ping_system` explicitly, so it needs no BYPASSRLS attribute. Only one system-actions module may use it.
- **Belt and braces:**
  - `FORCE ROW LEVEL SECURITY` is added in raw SQL, because Drizzle doesn't emit it.
  - A test fails if `ping_app` can bypass RLS.
- **Staff member is its own table.** `staff_member` shares its primary key with Better Auth's `user` table and holds Ping's role and Deactivated state. Better Auth's **admin plugin is not used**: its impersonation and set-password features would let a company Admin sign in as someone else and read their Private channels. Deactivation is done by a session hook that refuses sign-in, plus deleting the person's sessions.

## Considered options

- **Session-level `SET` on a direct connection:** rejected. One missed reset leaks one person's identity into the next request.
- **A Postgres role per Staff member** (`SET ROLE`): rejected. Roles would have to be kept in sync with Staff members.
- **Neon's own RLS (`pg_session_jwt`, `auth.user_id()`):** rejected. It is Neon-specific, which goes against ADR 0001's portability, and it is built for browsers querying the database directly.
- **An `app.system` flag set through `set_config`:** rejected, because any code path could set it.
- **`SECURITY DEFINER` functions for system actions:** not chosen for now. They avoid a second credential but move logic into plpgsql. They stay the fallback if `ping_system` proves awkward.
- **Better Auth's admin plugin with impersonation locked down by access control:** rejected. It is a liability we would have to keep closed. Extending `user` directly was also rejected, so that changing auth library touches only the auth tables.

## Consequences

- Two database credentials to store and rotate.
- No transaction may stay open on a long-lived SSE stream.
- Neon doesn't document that `set_config(..., true)` works through its pooler. The foundation slice [Staging and prod deploy pipeline](https://github.com/sparklanguages/ping/issues/30) must prove it with a test.
- Tests must exercise both permission layers, as ADR 0002 already requires.

## Amendment (2026-11-13): what `ping_system` does

Writing the MVP spec showed that owner-only rows for Pings, Saved Threads and mutes mean `ping_app` can't touch anyone else's. Several ordinary actions need to, so `ping_system`'s job is wider than the list above:

- **Ping fan-out.** Posting a Thread, Thread Response or Mention reads other people's mutes and Saved Threads and creates or bumps their Pings. The server authorises the post as `ping_app`, then the system-actions module does the fan-out as `ping_system`.
- **The losing-access clean-up** when someone leaves or is removed from a Channel, or a Channel turns Private, because it deletes other people's Ping, Saved and mute rows.
- **Invite acceptance and `bootstrap-admin`,** because nobody is signed in when they run.
- **The `audit_event` retention sweeper.**

The rule that only one system-actions module may use `ping_system` still holds. `SECURITY DEFINER` functions remain the fallback. The full policy table is in `docs/spec/permissions.md`.

## Amendment (2026-11-14): system functions replace most of `ping_system`'s work

The first amendment had the Ping fan-out and the losing-access clean-up run as `ping_system`. A review before the build found that this can't work as written. `ping_system` uses a second connection, and two connections can't share a transaction:

- The fan-out can't see a Thread that the post's transaction hasn't committed yet, so it would have to run after the commit. A failure there loses Pings, against the principle "Nothing gets lost".
- The spec promised that a Channel turning Private drops non-members' rows "in the same transaction", which two connections can't do.

**Decision.** The steps that act for a signed-in Staff member but touch other people's rows are `SECURITY DEFINER` functions, owned by the table owner and called by `ping_app` inside the request's transaction. This is the fallback the ADR already named, now the main route.

- **System functions:** the Ping fan-out, the losing-access clean-up, the Deactivation clean-up (with automatic Channel admin promotion, automatic archiving and their System threads), and Channel creation. Channel creation is here because a plain insert of a Private channel fails the visibility rule: its creator isn't a member yet.
- **`ping_system` keeps** only the work with no signed-in Staff member: invite acceptance, `bootstrap-admin` and the three sweepers.
- **Rules for each function:** it reads the acting Staff member from `app.staff_id` and never from an argument, pins its `search_path`, and does one fixed job. Only the system-actions module calls it.
- **Guard:** the catalog guard fails CI if a `SECURITY DEFINER` function is missing from an explicit allowlist or has no pinned `search_path`.

**Considered instead:**

- **Run the whole mutation as `ping_system`** once the server has authorised it. Rejected, because row-level security would stop backing up any write.
- **Keep two transactions and add an outbox table with a retry worker.** Rejected as more moving parts than about 20 Staff members need.

**Cost:** some logic now lives in plpgsql, which the first version of this ADR tried to avoid. The functions stay small, and the RLS suite tests each one. The full list is in `docs/spec/permissions.md`.

Also settled in the same review: company Admins can't change anyone's email. An Admin who could would reset that person's password and sign in as them, which is the same hole that ruled out Better Auth's admin plugin.

## Amendment (2026-12-11): a read-only `ping_reader` role

[#118](https://github.com/sparklanguages/ping/issues/118) lets a Claude session read a Thread Patrick links, through the CLI `pnpm thread:read`. That needs a database credential on Patrick's laptop, and it must not be one that can write or read the auth tables.

**Decision.** A third role, `ping_reader`, used only by that CLI and never by the app server.

- **Role:** LOGIN, NOBYPASSRLS, NOINHERIT, no password in the migration, and `default_transaction_read_only = on`. The CLI also reads in a READ ONLY transaction.
- **Access:** SELECT on `channel`, `thread`, `thread_response`, `staff_member` and `attachment` (not `channel_member`, whose read policy has no Deactivated check); SELECT on `id` and `name` of `user`; EXECUTE on the two policy helpers. Its policies are SELECT only, and copy the `ping_app` read rules.
- **Guard:** the catalog guard pins the role's policies, copied quals, privileges and executable `SECURITY DEFINER` functions, so a later migration can't widen it unnoticed.

**Considered instead:**

- **Reuse `ping_app` with read-only transactions.** Rejected: it can write, and has full access to `session` and `account`, so the credential would let anyone who holds it sign in as anyone.
- **The Neon owner or the Neon connector.** Rejected: they bypass RLS, so a bug in the CLI would show private Channels.
- **A Channel allowlist for the reader.** Deferred. It stays the way to tighten the role later.

**Accepted risk.** The role relies on `app.staff_id`, and whoever holds the URL can set any value, so it can read as any Staff member. `.worktreeinclude` copies `.env.local`, and so the URL, into every worktree. Patrick chose this over the allowlist, because the credential never leaves his machine and is read-only.

## Amendment (2026-12-16): Admins can change a Member's email

The amendment of 2026-11-14 said company Admins can't change anyone's email, because an Admin who could would reset that person's password and sign in as them. [#147](https://github.com/sparklanguages/ping/issues/147) reverses that for one case: a Member who has lost their inbox. Without it, they can't reset a forgotten password, and once the sign-in codes of [#129](https://github.com/sparklanguages/ping/issues/129) ship, they can't sign in on a new device either. Until now only Patrick could fix that.

**Decision.** An active Admin can change an active Member's email from the Staff members screen. Never another Admin's, their own (that stays in the profile), a Deactivated Staff member's or an Invited person's.

**The risk, accepted.** An Admin could set a Member's email to an inbox the Admin controls, then use "Forgot password" and sign in as them, reading their Private channels and posting as them. Nothing here prevents that:

- the confirmation link goes to the new address, which the Admin would own;
- #129's sign-in code goes to the new inbox too;
- approval from the old address would prevent it, but the feature exists for people whose old inbox is gone.

**What makes an abuse noisy instead:**

- The old address is emailed when the link is sent, naming the Admin and the new address. In an attack, the victim's old inbox still works.
- When the link is opened, the Member is signed out everywhere and every device they trusted for #129's One-time passwords is forgotten, so they notice.
- Every other active Admin is emailed, naming who changed whose email. Abusing it unnoticed takes two Admins acting together.
- `audit_event` records `admin_email_change_requested` and `admin_changed_email`, with the Admin as actor. Nothing reads it in the app, so the emails are the real witnesses.
- The link works only while the Admin is still an active Admin and the Member still an active Member. Opening it takes the staff-management lock, so no role change or Deactivation lands between that check and the change. If the email changes but the sign-out can't be recorded with it, Ping signs the Member out again on its own and reports the failure, so the change is never quiet.

There is no delay before the change takes effect: a cancel window would only slow down someone who has genuinely lost their inbox, and the emails already reach everyone who could object.

**Considered instead:**

- **Keep it with Patrick only**, through #129's recovery CLI. Rejected as the only route: it makes Patrick a single point of failure for a routine fix. The CLI stays for Admins and anyone this can't reach.
- **Approval from the old address.** Rejected: it closes the hole, but can't help the person this is for.
- **A delay with a cancel link sent to the old address.** Rejected, for the reason above.

Spark has about 20 Staff and a handful of Admins, Doug among them. Patrick accepts that an Admin abusing this would be found out quickly, and judges that enough.
