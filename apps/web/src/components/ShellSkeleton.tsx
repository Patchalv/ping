// The skeleton rows App shows inside the shell's frame while the first session check runs
// (DESIGN.md › Loading states), and the Channel-list rows AppShell keeps until they load. They match the real rows' heights, so nothing moves when
// the signed-in app replaces them.
import { BellIcon, BookmarkIcon, CompassIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from '#/components/ui/sidebar';
import { Skeleton } from '#/components/ui/skeleton';
import { cn } from '#/lib/utils';

const CHANNEL_ROW_WIDTHS = ['w-28', 'w-36', 'w-24', 'w-32', 'w-20'];

/** The sidebar's fixed rows as they will read, and skeleton rows for the Channel list. */
export function SidebarSkeleton() {
  return (
    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu>
          <SkeletonNavRow icon={<BellIcon />} label="Pings" />
          <SkeletonNavRow icon={<BookmarkIcon />} label="Saved" />
        </SidebarMenu>
      </SidebarGroup>
      <SidebarSeparator />
      <ChannelListSkeleton />
      <SidebarSeparator />
      <SidebarGroup>
        <SidebarMenu>
          <SkeletonNavRow
            icon={<PlusIcon />}
            label="New section"
            className="text-sidebar-muted-foreground"
          />
          <SkeletonNavRow
            icon={<CompassIcon />}
            label="Browse channels"
            className="text-sidebar-muted-foreground"
          />
          <SkeletonNavRow
            icon={<PlusIcon />}
            label="Create channel"
            className="text-sidebar-muted-foreground"
          />
        </SidebarMenu>
      </SidebarGroup>
    </SidebarContent>
  );
}

/**
 * Skeleton rows for the sidebar's Channel list: a Section heading, then Channel rows. Shown
 * while the first session check runs, and again by the signed-in sidebar until its
 * Channels and Sections arrive, so the rows never empty out between the two.
 */
export function ChannelListSkeleton() {
  return (
    <SidebarGroup aria-hidden="true">
      <div className="flex h-7 items-center px-2">
        <Skeleton className="h-3 w-16 bg-sidebar-accent" />
      </div>
      <SidebarMenu>
        {CHANNEL_ROW_WIDTHS.map((width) => (
          <li key={width} className="flex h-7 items-center gap-2 px-2 max-md:h-10 max-md:px-3">
            <Skeleton className="size-4 bg-sidebar-accent" />
            <Skeleton className={cn('h-3 bg-sidebar-accent', width)} />
          </li>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}

/** A sidebar row that never changes, drawn as the real one but not a link or a button. */
function SkeletonNavRow({
  icon,
  label,
  className,
}: {
  icon: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton render={<div />} className={className}>
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** Skeleton rows for whichever screen loads: a title, then a few cards. */
export function ScreenSkeleton() {
  return (
    <div className="grid gap-4 px-4 py-4 md:px-6">
      <Skeleton className="h-6 w-48" />
      <div className="grid gap-2">
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
      </div>
    </div>
  );
}
