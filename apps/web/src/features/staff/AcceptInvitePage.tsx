import { acceptInviteBody, type InviteView, PASSWORD_MIN } from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useState } from 'react';
import { showServerIssues, useAppForm } from '#/components/form';
import { buttonVariants } from '#/components/ui/button';
import { Field, FieldLabel } from '#/components/ui/field';
import { Input } from '#/components/ui/input';
import { Skeleton } from '#/components/ui/skeleton';
import { LoadingRegion, SkeletonLine } from '#/components/ViewSkeletons';
import { AuthPage } from '../../components/AuthPage';
import { FormError } from '../../components/FormError';
import { OneTimePasswordStep, sendOneTimePassword } from '../../components/OneTimePasswordStep';
import { ApiError } from '../../lib/api-client';
import { useAcceptInvite, useInvite } from './api';

const passwordForm = acceptInviteBody.pick({ password: true });

/**
 * The set-password page an invite link opens (screens.md › Other flows): the name, the
 * email read-only, and a password. Submitting signs the person in; `onAccepted` then
 * takes them into the app. With One-time passwords on, nobody is exempt: the One-time
 * password step comes first (#129).
 */
export function AcceptInvitePage({ token, onAccepted }: { token: string; onAccepted(): void }) {
  const invite = useInvite(token);
  // Kept above the invite lookup, which no longer finds the used invite.
  const [oneTimePassword, setOneTimePassword] = useState<{ sendError: string | null } | null>(null);
  if (oneTimePassword) {
    return (
      <AuthPage>
        <OneTimePasswordStep
          initialError={oneTimePassword.sendError}
          onSignedIn={onAccepted}
          // The invite is used: starting again means the normal sign-in page.
          onRestart={() => window.location.assign('/')}
        />
      </AuthPage>
    );
  }
  return (
    <AuthPage>
      {invite.isPending ? (
        <SetPasswordFormSkeleton />
      ) : invite.isError ? (
        <>
          <h1 className="text-xl font-bold">This invite can’t be used</h1>
          <p role="alert">{invite.error.message}</p>
          {/* A plain link: leaving reloads the app at its home, signed in or not. */}
          <a className={buttonVariants({ variant: 'outline' })} href="/">
            Go to Ping
          </a>
        </>
      ) : (
        <SetPasswordForm
          token={token}
          invite={invite.data}
          onAccepted={onAccepted}
          onOneTimePassword={async () => {
            setOneTimePassword({ sendError: await sendOneTimePassword() });
          }}
        />
      )}
    </AuthPage>
  );
}

function SetPasswordForm({
  token,
  invite,
  onAccepted,
  onOneTimePassword,
}: {
  token: string;
  invite: InviteView;
  onAccepted(): void;
  onOneTimePassword(): Promise<void>;
}) {
  const accept = useAcceptInvite();
  // A refusal no field explains: a dead link, or the network.
  const [error, setError] = useState<string | null>(null);

  const form = useAppForm({
    formId: 'accept-invite',
    defaultValues: { password: '' },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: passwordForm },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      try {
        const accepted = await accept.mutateAsync({ token, password: value.password });
        if (accepted.oneTimePassword) await onOneTimePassword();
        else onAccepted();
      } catch (failure) {
        if (!(failure instanceof ApiError)) throw failure;
        // A breached password comes back as an issue on the password field.
        if (!showServerIssues(formApi, failure.issues)) setError(failure.message);
      }
    },
  });

  return (
    <form.AppForm>
      <form.Form className="grid gap-4">
        <div className="grid gap-1">
          <h1 className="text-xl font-bold">Welcome to Ping, {invite.name}</h1>
          <p className="text-muted-foreground">Choose a password to finish joining.</p>
        </div>
        <Field>
          <FieldLabel htmlFor="accept-invite-email">Email</FieldLabel>
          <Input
            id="accept-invite-email"
            type="email"
            value={invite.email}
            autoComplete="username"
            className="bg-muted text-muted-foreground"
            readOnly
          />
        </Field>
        <form.AppField name="password">
          {(field) => (
            <field.TextField
              label="Password"
              type="password"
              autoComplete="new-password"
              description={`At least ${PASSWORD_MIN} characters, and not one that has appeared in a known data breach.`}
            />
          )}
        </form.AppField>
        {error ? <FormError>{error}</FormError> : null}
        <form.SubmitButton size="lg" pending="Joining…">
          Set password and join
        </form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}

/** SetPasswordForm's shape, drawn while the invite is checked: Field's gaps and Input's height. */
function SetPasswordFormSkeleton() {
  return (
    <LoadingRegion label="Checking your invite" className="grid gap-4">
      <div className="grid gap-1">
        <SkeletonLine className="text-xl" width="w-64" />
        <SkeletonLine className="text-base" width="w-56" />
      </div>
      <div className="grid gap-3">
        <SkeletonLine className="text-sm leading-snug" width="w-10" />
        <Skeleton className="h-8 rounded-lg" />
      </div>
      <div className="grid gap-3">
        <SkeletonLine className="text-sm leading-snug" width="w-16" />
        <Skeleton className="h-8 rounded-lg" />
        <div className="grid">
          <SkeletonLine className="text-sm leading-normal" width="w-full" />
          <SkeletonLine className="text-sm leading-normal" width="w-2/3" />
        </div>
      </div>
      <Skeleton className="h-9 rounded-lg max-md:h-11" />
    </LoadingRegion>
  );
}
