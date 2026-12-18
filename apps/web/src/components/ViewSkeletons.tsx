// The shapes a screen shows while its data loads (DESIGN.md › Loading states): a Thread
// card, a row of a bordered list, and the open Thread. Each is drawn to the size of the
// content that replaces it, so nothing moves when the data arrives. Screens compose them
// inside a LoadingRegion, which announces the load once and hides the blocks from screen
// readers.
import type { ReactNode } from 'react';
import { Skeleton } from '#/components/ui/skeleton';
import { cn } from '#/lib/utils';

/**
 * A loading region: screen readers hear `label` once, as a status, and skip the blocks.
 * `className` lays out the blocks; the status adds no box of its own, so the blocks sit
 * where the content will.
 */
export function LoadingRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <span role="status" className="sr-only">
        {label}
      </span>
      <div aria-hidden="true" className={className}>
        {children}
      </div>
    </>
  );
}

/**
 * A bar in place of one line of text. `className` sets the text size the line would have
 * (`text-small`, `text-lg`), so the line is exactly as tall; `width` sets the bar's width.
 */
export function SkeletonLine({ className, width }: { className?: string; width: string }) {
  return (
    <div className={cn('flex items-center', className)}>
      {/* A zero-width space-holder gives the line its text's height. */}
      <span className="w-0 overflow-hidden">{'\u00a0'}</span>
      <Skeleton className={cn('h-[0.7em]', width)} />
    </div>
  );
}

const AVATAR_SIZE = { sm: 'size-6', default: 'size-8' } as const;

/** A Staff member's avatar, at StaffAvatar's sizes. */
export function AvatarSkeleton({ size = 'default' }: { size?: keyof typeof AVATAR_SIZE }) {
  return <Skeleton className={cn('shrink-0 rounded-full', AVATAR_SIZE[size])} />;
}

const BUTTON_SIZE = {
  default: 'h-8 max-md:h-10',
  sm: 'h-7',
} as const;

/** A button, at Button's heights. `width` matches the label it will have. */
export function ButtonSkeleton({
  size = 'default',
  width,
}: {
  size?: keyof typeof BUTTON_SIZE;
  width: string;
}) {
  return <Skeleton className={cn('shrink-0 rounded-lg', BUTTON_SIZE[size], width)} />;
}

/** A bordered list, such as Browse channels or Staff members, whose rows are TableRowSkeletons. */
export function TableSkeleton({ children }: { children: ReactNode }) {
  return <div className="divide-y rounded-lg border bg-background">{children}</div>;
}

/**
 * A row of a bordered list, padded and wrapping like the real rows. Compose its cells as
 * `children`, with the real cells' widths and flex basis, so it wraps where they do.
 */
export function TableRowSkeleton({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3', className)}>
      {children}
    </div>
  );
}

type ThreadCardWidths = { title: string; preview: string; byline: string };

/** The widths of a few Thread cards, so a list of them looks like Threads, not a grid. */
export const THREAD_CARD_WIDTHS: ThreadCardWidths[] = [
  { byline: 'w-28', title: 'w-2/3', preview: 'w-11/12' },
  { byline: 'w-36', title: 'w-1/2', preview: 'w-3/4' },
  { byline: 'w-24', title: 'w-3/5', preview: 'w-5/6' },
  { byline: 'w-32', title: 'w-2/5', preview: 'w-2/3' },
];

/**
 * A Thread card as the feed, Pings, Saved and search show it: the author and time, the
 * title, a line of preview, and the footer. The `across-channels` variant adds the
 * Channel name above, as Pings, Saved and search do.
 */
export function ThreadCardSkeleton({
  widths,
  variant = 'feed',
}: {
  widths: ThreadCardWidths;
  variant?: 'feed' | 'across-channels';
}) {
  return (
    <div className="rounded-lg bg-card px-4 py-3">
      {variant === 'across-channels' ? (
        <SkeletonLine className="mb-1 text-xs" width="w-20" />
      ) : null}
      <div className="flex items-center gap-2">
        <AvatarSkeleton size="sm" />
        <SkeletonLine className="text-small" width={widths.byline} />
      </div>
      <SkeletonLine className="mt-1.5 text-base" width={widths.title} />
      <SkeletonLine className="mt-0.5 text-sm" width={widths.preview} />
      {/* The footer: the Thread Response count, then Save, which drops under it on a phone. */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex h-7 items-center">
          <SkeletonLine className="text-xs" width="w-24" />
        </div>
        <div className="max-md:w-full md:ml-auto">
          <Skeleton className="h-7 w-16 md:w-7" />
        </div>
      </div>
    </div>
  );
}

/** A list of Thread cards: the feed, Pings and Saved. */
export function ThreadCardsSkeleton({
  label,
  variant,
}: {
  label: string;
  variant?: 'feed' | 'across-channels';
}) {
  return (
    <LoadingRegion label={label} className="grid gap-2">
      {THREAD_CARD_WIDTHS.map((widths) => (
        <ThreadCardSkeleton key={widths.title} widths={widths} variant={variant} />
      ))}
    </LoadingRegion>
  );
}

const RESPONSE_WIDTHS = [
  { byline: 'w-28', lines: ['w-11/12', 'w-2/3'] },
  { byline: 'w-36', lines: ['w-3/4'] },
];

/**
 * The open Thread under its panel header: the author, the title, a few lines of text, the
 * first Thread Responses, and the composer at the bottom.
 */
export function ThreadPanelSkeleton() {
  return (
    <LoadingRegion label="Loading Thread" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-hidden px-4 py-4 md:px-5">
        <div className="flex h-7 items-center gap-2">
          <AvatarSkeleton size="sm" />
          <SkeletonLine className="text-small" width="w-40" />
        </div>
        <SkeletonLine className="mt-2 text-lg" width="w-3/5" />
        <div className="mt-2 grid">
          <SkeletonLine className="text-base" width="w-full" />
          <SkeletonLine className="text-base" width="w-11/12" />
          <SkeletonLine className="text-base" width="w-4/5" />
        </div>
        <Skeleton className="mt-2 size-7 rounded-lg" />
        <div className="mt-5 border-t pt-4">
          <SkeletonLine className="text-small" width="w-32" />
          <div className="mt-3 grid gap-4">
            {RESPONSE_WIDTHS.map((response) => (
              <div key={response.byline}>
                <div className="flex items-center gap-2">
                  <AvatarSkeleton size="sm" />
                  <SkeletonLine className="text-small" width={response.byline} />
                </div>
                <div className="mt-1 grid">
                  {response.lines.map((width) => (
                    <SkeletonLine key={width} className="text-base" width={width} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="shrink-0 border-t px-4 py-3 md:px-5">
        <SkeletonLine className="text-sm" width="w-28" />
        <Skeleton className="mt-2 h-36 rounded-lg" />
        <div className="mt-3 flex items-center justify-between">
          <ButtonSkeleton size="sm" width="w-28" />
          <ButtonSkeleton width="w-16" />
        </div>
      </div>
    </LoadingRegion>
  );
}
