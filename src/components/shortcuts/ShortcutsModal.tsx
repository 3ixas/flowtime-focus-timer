'use client';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { SHORTCUTS } from '@/hooks/useKeyboardShortcuts';
import { Keyboard } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Renders a keyboard key badge
 */
function KeyBadge({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[2rem] h-7 px-2 rounded-lg bg-surface border border-foreground/[0.1] text-sm font-mono font-medium text-foreground shadow-sm">
      {children}
    </kbd>
  );
}

/**
 * Groups shortcuts by context for organized display
 */
function groupShortcutsByContext() {
  const groups: Record<string, typeof SHORTCUTS[number][]> = {};

  for (const shortcut of SHORTCUTS) {
    if (!groups[shortcut.context]) {
      groups[shortcut.context] = [];
    }
    groups[shortcut.context].push(shortcut);
  }

  return groups;
}

export function ShortcutsModal({ open, onOpenChange }: ShortcutsModalProps) {
  const groupedShortcuts = groupShortcutsByContext();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="bg-background-elevated border-l border-foreground/[0.06] w-full sm:max-w-md overflow-y-auto">
        <SheetHeader className="text-left">
          <SheetTitle className="text-2xl font-semibold text-foreground flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-surface flex items-center justify-center border border-foreground/[0.06]">
              <Keyboard className="w-5 h-5 text-accent" />
            </div>
            Keyboard Shortcuts
          </SheetTitle>
          <SheetDescription className="text-foreground-muted text-base">
            Navigate and control the timer without touching your mouse.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-8 space-y-6">
          {Object.entries(groupedShortcuts).map(([context, shortcuts]) => (
            <div key={context}>
              {/* Context header */}
              <h3 className="text-xs font-semibold text-foreground-muted uppercase tracking-wider mb-3">
                {context}
              </h3>

              {/* Shortcuts list */}
              <div className="space-y-2">
                {shortcuts.map((shortcut) => (
                  <div
                    key={shortcut.key}
                    className="flex items-center justify-between py-2 px-3 rounded-xl bg-surface/50 border border-foreground/[0.04]"
                  >
                    <span className="text-sm text-foreground">
                      {shortcut.description}
                    </span>
                    <KeyBadge>{shortcut.key}</KeyBadge>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Pro tip */}
        <div className="mt-8 p-4 rounded-2xl bg-accent/10 border border-accent/20">
          <p className="text-sm text-foreground-muted leading-relaxed">
            <span className="font-semibold text-accent">Pro tip:</span>{' '}
            Press <KeyBadge>?</KeyBadge> anytime to show this menu.
            Shortcuts won&apos;t trigger while you&apos;re typing in the task name field.
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
