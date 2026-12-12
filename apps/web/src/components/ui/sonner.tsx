// shadcn's sonner, adapted: the theme comes from lib/theme.ts (no next-themes), and the
// colours from the popover tokens.
import { CircleCheckIcon, OctagonXIcon } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useThemeChoice } from '#/lib/theme';

export function Toaster(props: ToasterProps) {
  const theme = useThemeChoice();
  return (
    <Sonner
      theme={theme}
      // Top centre: at the bottom it would cover the composer's Send button.
      position="top-center"
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" aria-hidden="true" />,
        error: <OctagonXIcon className="size-4 text-destructive" aria-hidden="true" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as CSSProperties
      }
      {...props}
    />
  );
}
