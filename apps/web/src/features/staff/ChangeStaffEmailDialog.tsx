import {
  type ChangeStaffEmailBody,
  changeStaffEmailBody,
  type StaffMemberView,
} from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useState } from 'react';
import { showServerIssues, useAppForm } from '#/components/form';
import { Button } from '#/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog';
import { toast } from '#/components/ui/toast';
import { FormError } from '../../components/FormError';
import { ApiError } from '../../lib/api-client';
import { useChangeStaffEmail } from './api';

const defaultValues: ChangeStaffEmailBody = { email: '' };

/**
 * An Admin changes a Member's email, for someone who has lost their inbox (#147). A link
 * goes to the new address and a notice to the old one; the email changes when the link is
 * opened, and the Member is signed out everywhere.
 */
export function ChangeStaffEmailDialog({
  person,
  onClose,
}: {
  person: StaffMemberView;
  onClose(): void;
}) {
  const change = useChangeStaffEmail();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useAppForm({
    formId: 'change-staff-email',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: changeStaffEmailBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      const body = changeStaffEmailBody.parse(value);
      try {
        await change.mutateAsync({ staffId: person.id, ...body });
        toast.add({
          title: `Link sent to ${body.email}`,
          description: 'Their email changes when they open it.',
          type: 'success',
        });
        onClose();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (!showServerIssues(formApi, error.issues)) setFormError(error.message);
      }
    },
  });

  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form.AppForm>
          <form.Form className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Change {person.name}’s email</DialogTitle>
              <DialogDescription className="[overflow-wrap:anywhere]">
                Their email is {person.email}. Only do this after you’ve talked to {person.name}.
              </DialogDescription>
            </DialogHeader>
            <form.AppField name="email">
              {(field) => (
                <field.TextField
                  label="New email"
                  type="email"
                  autoComplete="off"
                  description="We’ll send a link to the new address and tell their old one. Their email changes when the link is opened, and they’re signed out everywhere."
                />
              )}
            </form.AppField>
            {formError ? <FormError>{formError}</FormError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <form.SubmitButton pending="Sending…">Send link</form.SubmitButton>
            </DialogFooter>
          </form.Form>
        </form.AppForm>
      </DialogContent>
    </Dialog>
  );
}
