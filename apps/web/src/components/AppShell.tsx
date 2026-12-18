// The signed-in app, as the router's root: dark top bar, dark sidebar, and the current
// route in an inset panel (screens.md › Laptop). On a phone the sidebar is the home
// screen, and any other route replaces it.
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import {
  BellIcon,
  BookmarkIcon,
  CompassIcon,
  PlusIcon,
  UserPenIcon,
  UsersIcon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { DropdownMenuItem, DropdownMenuLinkItem } from '#/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarResizeHandle,
  SidebarSeparator,
  SidebarTrigger,
} from '#/components/ui/sidebar';
import { useMyChannels } from '../features/channel/api';
import { CreateChannelDialog } from '../features/channel/CreateChannelDialog';
import { TopBarSearch } from '../features/search/TopBarSearch';
import { useSections } from '../features/section/api';
import { NewSectionButton, SidebarSections } from '../features/section/SidebarSections';
import { useCurrentStaffMember } from '../features/staff/api';
import { ProfileDialog } from '../features/staff/ProfileDialog';
import { usePingSummary } from '../features/thread/api';
import { authClient } from '../lib/auth-client';
import { AvatarMenu } from './AvatarMenu';
import { ShellFrame, TopBarFrame, TopBarLogo, Wordmark } from './ShellFrame';
import { ChannelListSkeleton } from './ShellSkeleton';

export function AppShell() {
  const { data: session, refetch: refetchSession } = authClient.useSession();
  // Only to hide the Admin screens' link; the server decides who may use them.
  const me = useCurrentStaffMember();
  const navigate = useNavigate();
  const isHome = useRouterState({ select: (state) => state.location.pathname === '/' });
  const [creating, setCreating] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);

  return (
    <ShellFrame>
      <TopBar>
        {session ? (
          <AvatarMenu user={session.user}>
            <DropdownMenuItem onClick={() => setEditingProfile(true)}>
              <UserPenIcon aria-hidden="true" />
              Edit profile
            </DropdownMenuItem>
            {me.data?.role === 'admin' ? (
              <DropdownMenuLinkItem render={<Link to="/staff" />}>
                <UsersIcon aria-hidden="true" />
                Staff members
              </DropdownMenuLinkItem>
            ) : null}
          </AvatarMenu>
        ) : null}
      </TopBar>

      <div className="flex min-h-0">
        <Sidebar className={isHome ? undefined : 'max-md:hidden'}>
          <ChannelNav onCreate={() => setCreating(true)} />
          <SidebarResizeHandle />
        </Sidebar>
        <SidebarInset className={isHome ? 'max-md:hidden' : undefined}>
          <Outlet />
        </SidebarInset>
      </div>

      {creating ? (
        <CreateChannelDialog
          onClose={() => setCreating(false)}
          onCreated={(channel) => {
            setCreating(false);
            void navigate({ to: '/channels/$channelId', params: { channelId: channel.id } });
          }}
        />
      ) : null}
      {editingProfile && session ? (
        <ProfileDialog
          me={session.user}
          onNameChanged={() => void refetchSession()}
          onClose={() => setEditingProfile(false)}
        />
      ) : null}
    </ShellFrame>
  );
}

/** The dark bar across the top: sidebar toggle, the logo (a link home), search and the avatar. */
function TopBar({ children }: { children: ReactNode }) {
  return (
    <TopBarFrame>
      <SidebarTrigger />
      <TopBarLogo>
        <Wordmark
          render={<Link to="/" />}
          aria-label="Ping home"
          className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </TopBarLogo>
      <TopBarSearch />
      {children}
    </TopBarFrame>
  );
}

function ChannelNav({ onCreate }: { onCreate(): void }) {
  const channels = useMyChannels();
  // Asked for here, beside Channels, not by SidebarSections once Channels arrive: every
  // request the sidebar needs goes out together, and the list waits for the first answer
  // to both, so no Channel jumps into its Section after it shows. isFetched, not
  // isPending: a later retry of a failed load must not empty the list again.
  const sections = useSections();
  const summary = usePingSummary();
  const countIn = (channelId: string) =>
    summary.data?.channels.find((c) => c.channelId === channelId)?.count ?? 0;
  return (
    <nav aria-label="Channels" className="flex min-h-0 flex-1 flex-col">
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                render={<Link to="/pings" activeProps={{ 'aria-current': 'page' }} />}
              >
                <BellIcon aria-hidden="true" />
                <span>Pings</span>
                {summary.data && summary.data.threadCount > 0 ? (
                  <span className="ml-auto rounded-full bg-ping px-1.5 text-xs font-semibold text-white">
                    {summary.data.threadCount}
                    <span className="sr-only">
                      {summary.data.threadCount === 1
                        ? ' Thread with a Ping'
                        : ' Threads with Pings'}
                    </span>
                  </span>
                ) : null}
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                render={<Link to="/saved" activeProps={{ 'aria-current': 'page' }} />}
              >
                <BookmarkIcon aria-hidden="true" />
                <span>Saved</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarSeparator />
        {/* The Staff member's own Sections, then the default Channels section. */}
        {channels.isError ? (
          <p className="px-4 py-1 text-sm text-sidebar-muted-foreground" role="alert">
            {channels.error.message}
          </p>
        ) : channels.data && sections.isFetched ? (
          <SidebarSections
            channels={channels.data}
            sections={sections.data}
            sectionsError={sections.error}
            pingCountIn={countIn}
          />
        ) : (
          <>
            <span role="status" className="sr-only">
              Loading Channels
            </span>
            <ChannelListSkeleton />
          </>
        )}
        <SidebarSeparator />
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <NewSectionButton />
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                className="text-sidebar-muted-foreground"
                render={<Link to="/browse" activeProps={{ 'aria-current': 'page' }} />}
              >
                <CompassIcon aria-hidden="true" />
                <span>Browse channels</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton className="text-sidebar-muted-foreground" onClick={onCreate}>
                <PlusIcon aria-hidden="true" />
                <span>Create channel</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
    </nav>
  );
}
