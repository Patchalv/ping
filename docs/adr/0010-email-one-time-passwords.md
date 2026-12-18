# Sign-in asks for a One-time password by email, behind a flag

**Status:** accepted

Doug asked for more security at sign-in, "like a code received by email". Staff sign in with `@sparklanguages.com` or free Gmail addresses, so Spark can't enforce anything at the mail provider. Patrick refined the design on 16 Dec 2026 ([#129](https://github.com/sparklanguages/ping/issues/129)).

## Decision

- **Email only.** After a correct password, Better Auth's `twoFactor` plugin emails a 6-digit One-time password, and the Staff member enters it. There is no authenticator app, no backup codes and no setup screen. Every Staff member's email is already verified, so `user.two_factor_enabled` is true for everyone, and nobody is exempt.
- **Behind `SIGN_IN_CODES`.** The plugin is registered only when it's `on`. Off, sign-in is the password alone, as before, so the flag is also the kill switch. Switching is a config change and a restart. Sessions open at switch-on keep working until they expire.
- **Recovery only through a CLI.** A Staff member who lost their inbox can't get a One-time password or a reset link. Patrick moves them to a new address with `pnpm staff:change-email`, which signs them out, forgets their Trusted devices and sends nothing. There is no command that turns One-time passwords off for one person.
- **What Ping adds to the plugin.** The plugin leaves gaps, which Ping fills in `apps/server/src/auth/`:
  - Its unused routes (enable, disable, TOTP, backup codes) stay mounted even with TOTP off, so they're in `disabledPaths`.
  - It has no gap between sends and no limit per challenge, so Ping allows 60 seconds and 3 sends.
  - It accepts send and verify from a signed-in session, so Ping requires a sign-in challenge.
  - Better Auth keeps a Trusted device after a password change or reset, so Ping deletes it.
  - The sign-in audit moves into a Ping plugin listed after `twoFactor`. Better Auth runs the `hooks.after` option before plugin hooks, where a correct password would look like a finished sign-in.
- **Limits.** A One-time password works for 10 minutes, stored hashed, with 5 guesses. The account lockout stays on (10 failures, 15 minutes), with a `two_factor` row per Staff member so it works. Better Auth's database-backed rate limiter adds per-IP limits on sending and verifying, which survive a restart.

## Consequences

- **`BETTER_AUTH_SECRET` matters more than before.** It signs the challenge and Trusted device cookies. Rotating it without keeping the old secret ends every Trusted device, so everyone gets a One-time password at their next sign-in. Without backup codes nothing is encrypted with it, so a rotation loses nothing else.
- **Losing the inbox means asking Patrick.** That's acceptable for a staff of Spark's size, and it is the only way around the step, which is the point.
- **A failed send looks like a success.** The plugin logs a `sendOTP` failure and still answers that it sent. "Send a new one-time password" is the fallback.
- **Invite accept goes through the step too.** The invite link already proves the inbox, but making it an exception would be the only one.

## Considered options

- **Authenticator apps and backup codes**: rejected. Doug chose email only, and backup codes need storing, showing and regenerating, for people who already have their inbox.
- **Signing everyone out at switch-on**: rejected. It adds a runbook step for little gain, since sessions last 7 days at most.
- **Better Auth's `emailOTP` plugin**: rejected. It replaces the password rather than following it.
