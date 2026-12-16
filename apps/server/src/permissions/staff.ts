// Staff members (permissions.md › Company roles). Inviting, Resend, Cancel and seeing
// Invited Staff members are for Admins only.
import { STAFF_EMAIL_MESSAGES, type StaffRole, type StaffState } from '@ping/shared';
import type { Actor } from './actor';
import { allow, type Decision, deny, requireAllowed } from './decision';

/** Invite someone, and Resend or Cancel an invite. */
export function canManageInvites(actor: Actor): Decision {
  if (actor.role === 'admin') return allow();
  return deny({ kind: 'refused', message: 'Only Admins can invite Staff members.' });
}

/** The Admins' Staff members screen, which lists Invited people too. */
export function canListStaffMembers(actor: Actor): Decision {
  if (actor.role === 'admin') return allow();
  return deny({ kind: 'refused', message: 'Only Admins can manage Staff members.' });
}

/** Anyone can read their own role, so the SPA knows which controls to show. */
export function canReadOwnStaffMember(_actor: Actor): Decision {
  return allow();
}

/**
 * Change a display name or email in your profile: your own only, Admins included
 * (permissions.md › Staff members). An Admin changes a Member's email through
 * canChangeStaffEmail instead.
 */
export function canChangeProfile(actor: Actor, targetStaffId: string): Decision {
  if (actor.staffId === targetStaffId) return allow();
  return deny({ kind: 'refused', message: 'You can only change your own name and email.' });
}

/** What an Admin is doing to a Staff member, and what the decision needs to know. */
export type StaffManagement = {
  action: 'changeRole' | 'deactivate' | 'reactivate';
  targetStaffId: string;
  /** Read under the staff-management lock, so it can't be stale. */
  activeAdminIds: readonly string[];
};

const ONLY_ACTIVE_ADMIN = (what: string) =>
  `You’re the only active Admin, so you can’t ${what}. Make someone else an Admin first.`;

/**
 * Change a Staff member's role, Deactivate or reactivate them: Admins only (permissions.md
 * › Staff members). `activeAdminIds` is read under the staff-management lock, so an Admin
 * demoted by a request that committed first is refused, and two Admins can't demote each
 * other, or themselves, at once. On their own row an Admin may only demote themself, and
 * not as the last active Admin, which keeps Spark from having none. Row-level security
 * enforces the same.
 */
export function canManageStaffMember(actor: Actor, input: StaffManagement): Decision {
  if (actor.role !== 'admin' || !input.activeAdminIds.includes(actor.staffId)) {
    return deny({ kind: 'refused', message: 'Only Admins can manage Staff members.' });
  }
  if (input.targetStaffId !== actor.staffId) return allow();
  const lastAdmin = input.activeAdminIds.length <= 1;
  switch (input.action) {
    case 'changeRole':
      if (!lastAdmin) return allow();
      return deny({ kind: 'refused', message: ONLY_ACTIVE_ADMIN('change your own role') });
    case 'deactivate':
      return deny({
        kind: 'refused',
        message: lastAdmin
          ? ONLY_ACTIVE_ADMIN('Deactivate yourself')
          : 'Ask another Admin to Deactivate you.',
      });
    case 'reactivate':
      // Unreachable through the app (a Deactivated Staff member can't sign in), but total.
      return deny({ kind: 'refused', message: 'You’re already active.' });
  }
}

/** An Admin changing someone else's email, and what the decision needs to know. */
export type StaffEmailChange = {
  /** Read under the staff-management lock, so it can't be stale. */
  activeAdminIds: readonly string[];
  /** Undefined when there's no such Staff member. A Member is refused whoever it is. */
  target: { id: string; role: StaffRole; state: StaffState } | undefined;
};

/**
 * Change another Staff member's email, for someone who has lost their inbox (#147): an
 * active Admin, on an active Member only. ADR 0004's amendment of 2026-12-16 accepts that
 * an Admin could use it to take an account over, and lists what makes that noisy. Admins
 * change their own email in their profile; a Deactivated Staff member is reactivated
 * first; a wrong invite is cancelled and sent again.
 */
export function canChangeStaffEmail(actor: Actor, input: StaffEmailChange): Decision {
  if (actor.role !== 'admin' || !input.activeAdminIds.includes(actor.staffId)) {
    return deny({ kind: 'refused', message: 'Only Admins can change a Staff member’s email.' });
  }
  const { target } = input;
  if (!target) return deny({ kind: 'hidden' });
  const refused = (message: string) => deny({ kind: 'refused', message });
  if (target.id === actor.staffId) return refused('Change your own email from your profile.');
  if (target.state === 'invited') {
    return refused('They haven’t joined yet. Cancel their invite and send a new one.');
  }
  if (target.state === 'deactivated') return refused(STAFF_EMAIL_MESSAGES.deactivatedTarget);
  if (target.role === 'admin') return refused(STAFF_EMAIL_MESSAGES.adminTarget);
  return allow();
}

/**
 * Whether a link an Admin asked for may still change the email when it's opened (#147):
 * only while that Admin is still an active Admin and the Staff member still an active
 * Member. `undefined` is someone who isn't active. A refused link is dead (404), like any
 * other used or replaced link.
 */
export function canUseAdminEmailChangeLink(input: {
  admin: { role: StaffRole } | undefined;
  member: { role: StaffRole } | undefined;
}): Decision {
  if (input.admin?.role === 'admin' && input.member?.role === 'member') return allow();
  return deny({ kind: 'hidden' });
}

export function requireCanChangeStaffEmail(actor: Actor, input: StaffEmailChange): void {
  requireAllowed(canChangeStaffEmail(actor, input));
}

export function requireCanManageStaffMember(actor: Actor, input: StaffManagement): void {
  requireAllowed(canManageStaffMember(actor, input));
}

export function requireCanChangeProfile(actor: Actor, targetStaffId: string): void {
  requireAllowed(canChangeProfile(actor, targetStaffId));
}

export function requireCanManageInvites(actor: Actor): void {
  requireAllowed(canManageInvites(actor));
}

export function requireCanListStaffMembers(actor: Actor): void {
  requireAllowed(canListStaffMembers(actor));
}

export function requireCanReadOwnStaffMember(actor: Actor): void {
  requireAllowed(canReadOwnStaffMember(actor));
}
