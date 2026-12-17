// The app shell's frame, shared by the signed-in app (AppShell) and the skeleton App shows
// while the first session check runs. Neither needs the router here, so the skeleton can
// draw the same chrome before the router exists, and swapping one for the other moves nothing.
import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import type { ComponentProps, ReactNode } from 'react';
import { SidebarProvider } from '#/components/ui/sidebar';
import { cn } from '#/lib/utils';
import { EnvironmentBadge } from './EnvironmentBadge';
import { PingMark } from './PingMark';

/**
 * The navy page: the top bar's row, then the sidebar and inset panel's row. One column,
 * held to the viewport: a wide Thread panel shrinks the feed beside it instead of pushing
 * the page past the window's edge.
 */
export function ShellFrame({ className, ...props }: ComponentProps<typeof SidebarProvider>) {
  return (
    <SidebarProvider
      className={cn(
        'grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-chrome',
        className,
      )}
      {...props}
    />
  );
}

/** The dark bar across the top, 44px tall. */
export function TopBarFrame({ children }: { children: ReactNode }) {
  return (
    <header className="flex h-11 items-center gap-2 px-2 text-chrome-foreground md:px-3">
      {children}
    </header>
  );
}

/**
 * The logo mark and the "Ping" wordmark, as a span. AppShell renders it as its link home
 * with `render`.
 */
export function Wordmark({
  className,
  render,
  ...props
}: useRender.ComponentProps<'span'> & ComponentProps<'span'>) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>(
      {
        className: cn('flex items-center gap-1.5 text-lg font-bold tracking-tight', className),
        children: (
          <>
            <PingMark className="size-6" />
            Ping
          </>
        ),
      },
      props,
    ),
    render,
  });
}

/** The logo's slot in the top bar: the wordmark, then "Staging" on staging. */
export function TopBarLogo({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 px-1">
      {children}
      <EnvironmentBadge />
    </span>
  );
}
