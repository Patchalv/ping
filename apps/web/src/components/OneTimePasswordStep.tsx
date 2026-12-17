import {
  ONE_TIME_PASSWORD_LENGTH,
  ONE_TIME_PASSWORD_MINUTES,
  ONE_TIME_PASSWORD_SEND_GAP_SECONDS,
  type OneTimePasswordBody,
  oneTimePasswordBody,
  stripOneTimePassword,
} from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useEffect, useState } from 'react';
import { FormError } from '#/components/FormError';
import { useAppForm } from '#/components/form';
import { Button } from '#/components/ui/button';
import { OFFLINE_MESSAGE } from '#/lib/api-client';
import { authClient } from '#/lib/auth-client';
import { oneTimePasswordError } from '#/lib/sign-in-error';

const defaultValues: OneTimePasswordBody = { code: '', trustDevice: true };

/**
 * Emails a One-time password for the open sign-in challenge. Resolves to a refusal to show,
 * or null when it was sent.
 */
export async function sendOneTimePassword(): Promise<string | null> {
  try {
    const { error } = await authClient.twoFactor.sendOtp();
    return error ? oneTimePasswordError(error).message : null;
  } catch {
    return OFFLINE_MESSAGE;
  }
}

/**
 * Whole seconds of the send gap left before `until` (a time in ms), ticking each second, and
 * 0 once it's past. `now` stops ticking at 0, so a new `until` would measure from a stale
 * `now`: capping at the gap keeps the first second right.
 */
function useSecondsUntil(until: number): number {
  const [now, setNow] = useState(Date.now);
  const left = Math.max(
    0,
    Math.min(ONE_TIME_PASSWORD_SEND_GAP_SECONDS, Math.ceil((until - now) / 1000)),
  );
  const running = left > 0;
  // eslint-disable-next-line no-restricted-syntax -- syncs with the clock, outside React: ticks once a second while the countdown runs.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return left;
}

/**
 * The One-time password step after a correct password (screens.md › Sign-in, #129). The
 * caller has already sent the first One-time password. A correct one signs the Staff member
 * in: Better Auth's client then refetches the session. `onRestart` goes back to the
 * password step, with a message when the sign-in challenge is gone.
 */
export function OneTimePasswordStep({
  initialError,
  onSignedIn,
  onRestart,
}: {
  /** Why the first send failed, if it did. */
  initialError: string | null;
  /** After a correct One-time password, beyond the session refetch. */
  onSignedIn?(): void;
  onRestart(message?: string): void;
}) {
  const [error, setError] = useState<string | null>(initialError);
  // No countdown when the first send failed: there is nothing to wait for. The server
  // refuses a send that comes too soon either way.
  const [lastSentAt, setLastSentAt] = useState(() => (initialError ? 0 : Date.now()));
  const [sending, setSending] = useState(false);
  const waitSeconds = useSecondsUntil(lastSentAt + ONE_TIME_PASSWORD_SEND_GAP_SECONDS * 1000);

  const form = useAppForm({
    formId: 'one-time-password',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: oneTimePasswordBody },
    onSubmit: async ({ value }) => {
      setError(null);
      try {
        const { error: refused } = await authClient.twoFactor.verifyOtp(
          oneTimePasswordBody.parse(value),
        );
        if (!refused) {
          onSignedIn?.();
          return;
        }
        const refusal = oneTimePasswordError(refused);
        if (refusal.restart) onRestart(refusal.message);
        else setError(refusal.message);
      } catch {
        setError(OFFLINE_MESSAGE);
      }
    },
  });

  async function sendAnother() {
    setSending(true);
    setError(null);
    const refused = await sendOneTimePassword();
    setSending(false);
    if (refused) {
      setError(refused);
      return;
    }
    setLastSentAt(Date.now());
    form.setFieldValue('code', '');
  }

  return (
    <form.AppForm>
      <form.Form className="grid gap-4">
        <div className="grid gap-1">
          <h1 className="text-xl font-bold">Check your email</h1>
          <p className="text-muted-foreground">
            We sent you a one-time password. It works for {ONE_TIME_PASSWORD_MINUTES} minutes.
          </p>
        </div>
        <form.AppField
          name="code"
          listeners={{
            // Submits once all 6 digits are in, typed or pasted.
            onChange: ({ value }) => {
              if (stripOneTimePassword(value).length === ONE_TIME_PASSWORD_LENGTH) {
                void form.handleSubmit();
              }
            },
          }}
        >
          {(field) => (
            <field.TextField
              label="One-time password"
              autoComplete="one-time-code"
              inputMode="numeric"
              autoFocus
            />
          )}
        </form.AppField>
        <form.AppField name="trustDevice">
          {(field) => <field.CheckboxField label="Trust this device for 30 days" />}
        </form.AppField>
        {error ? <FormError>{error}</FormError> : null}
        <form.SubmitButton size="lg" pending="Checking…">
          Sign in
        </form.SubmitButton>
        <div className="grid justify-items-center gap-1">
          <Button
            type="button"
            variant="link"
            disabled={waitSeconds > 0 || sending}
            onClick={() => void sendAnother()}
          >
            {waitSeconds > 0
              ? `Send a new one-time password in ${waitSeconds} s`
              : sending
                ? 'Sending…'
                : 'Send a new one-time password'}
          </Button>
          <Button type="button" variant="link" onClick={() => onRestart()}>
            Use a different account
          </Button>
        </div>
      </form.Form>
    </form.AppForm>
  );
}
