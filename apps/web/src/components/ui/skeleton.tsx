// shadcn's Skeleton, adapted to Ping (DESIGN.md › Loading states): the panel's accent tone
// by default (pass bg-sidebar-accent on the navy chrome), and a static block, not a pulse,
// for a Staff member who has reduce motion on.
import type { ComponentProps } from 'react';
import { cn } from '#/lib/utils';

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-accent motion-reduce:animate-none', className)}
      {...props}
    />
  );
}
