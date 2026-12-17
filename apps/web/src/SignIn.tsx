import { type SignInBody, signInBody } from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useState } from 'react';
import { useAppForm } from '#/components/form';
import { buttonVariants } from '#/components/ui/button';
import { AuthPage } from './components/AuthPage';
import { FormError } from './components/FormError';
import { OneTimePasswordStep, sendOneTimePassword } from './components/OneTimePasswordStep';
import { FORGOT_PASSWORD_PATH } from './features/password-reset/ForgotPasswordPage';
import { OFFLINE_MESSAGE } from './lib/api-client';
import { authClient } from './lib/auth-client';
import { signInErrorMessage } from './lib/sign-in-error';

const defaultValues: SignInBody = { email: '', password: '' };

/** Where sign-in is: the password, or the One-time password step after it (#129). */
type Step = { step: 'password' } | { step: 'one-time-password'; sendError: string | null };

export function SignIn() {
  const [step, setStep] = useState<Step>({ step: 'password' });
  // Better Auth's refusal: one message for the whole form, never which field was wrong.
  const [error, setError] = useState<string | null>(null);

  if (step.step === 'one-time-password') {
    return (
      <AuthPage>
        <OneTimePasswordStep
          initialError={step.sendError}
          // Better Auth's client refetches the session, and App shows the signed-in app.
          onRestart={(message) => {
            setError(message ?? null);
            setStep({ step: 'password' });
          }}
        />
      </AuthPage>
    );
  }

  return <PasswordStep error={error} setError={setError} onOneTimePassword={setStep} />;
}

function PasswordStep({
  error,
  setError,
  onOneTimePassword,
}: {
  error: string | null;
  setError(error: string | null): void;
  onOneTimePassword(step: Step): void;
}) {
  const form = useAppForm({
    formId: 'sign-in',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: signInBody },
    onSubmit: async ({ value }) => {
      setError(null);
      try {
        const { data, error: refused } = await authClient.signIn.email(signInBody.parse(value));
        if (refused) {
          setError(signInErrorMessage(refused));
          return;
        }
        // With SIGN_IN_CODES on, a correct password asks for a One-time password next.
        if ('twoFactorRedirect' in data && data.twoFactorRedirect) {
          const sendError = await sendOneTimePassword();
          onOneTimePassword({ step: 'one-time-password', sendError });
        }
      } catch {
        // Better Auth's client throws when the request never reaches Ping.
        setError(OFFLINE_MESSAGE);
      }
    },
  });

  return (
    <AuthPage>
      <form.AppForm>
        <form.Form className="grid gap-4">
          <h1 className="text-xl font-bold">Sign in to Ping</h1>
          <form.AppField name="email">
            {(field) => <field.TextField label="Email" type="email" autoComplete="username" />}
          </form.AppField>
          <form.AppField name="password">
            {(field) => (
              <field.TextField label="Password" type="password" autoComplete="current-password" />
            )}
          </form.AppField>
          {error ? <FormError>{error}</FormError> : null}
          <form.SubmitButton size="lg" pending="Signing in…">
            Sign in
          </form.SubmitButton>
          <a className={buttonVariants({ variant: 'link' })} href={FORGOT_PASSWORD_PATH}>
            Forgot password?
          </a>
        </form.Form>
      </form.AppForm>
    </AuthPage>
  );
}
