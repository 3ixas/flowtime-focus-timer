'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HelpCircle, BarChart3, Keyboard, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FlowtimeDrawer } from '@/components/flowtime-drawer/FlowtimeDrawer';
import { useState, useCallback } from 'react';

export function Header() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();

  const isHistoryPage = pathname === '/history';
  const isSettingsPage = pathname === '/settings';

  // Trigger keyboard shortcuts modal via synthetic event
  const handleShowShortcuts = useCallback(() => {
    // Dispatch a '?' key event that the useKeyboardShortcuts hook will catch
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }));
  }, []);

  return (
    <header className="fixed top-0 left-0 right-0 z-[60] bg-background-base/80 backdrop-blur-md border-b border-white/[0.06]">
      <nav className="container mx-auto px-4 py-4 flex items-center justify-between">
        {/* Logo - links to home */}
        <Link
          href="/"
          className="flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background-base focus-visible:outline-none rounded-lg"
        >
          <span className="text-lg font-semibold text-foreground hover:text-foreground/80 transition-colors duration-200">
            Flowtime
          </span>
        </Link>

        {/* Navigation items */}
        <div className="flex items-center gap-2">
          {/* History link */}
          <Button
            variant="ghost"
            size="sm"
            asChild
            className={`text-foreground-muted hover:text-foreground gap-1.5 group ${
              isHistoryPage ? 'text-foreground bg-white/[0.06]' : ''
            }`}
          >
            <Link href="/history" aria-label="View session history">
              <BarChart3 className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none" aria-hidden="true" />
              <span className="hidden sm:inline">History</span>
            </Link>
          </Button>

          {/* Settings link */}
          <Button
            variant="ghost"
            size="sm"
            asChild
            className={`text-foreground-muted hover:text-foreground gap-1.5 group ${
              isSettingsPage ? 'text-foreground bg-white/[0.06]' : ''
            }`}
          >
            <Link href="/settings" aria-label="Settings">
              <Settings className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 group-hover:rotate-45 motion-reduce:transform-none" aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </Link>
          </Button>

          {/* Keyboard shortcuts button */}
          <Button
            variant="ghost"
            size="sm"
            onClick={handleShowShortcuts}
            className="text-foreground-muted hover:text-foreground gap-1.5 group"
            title="Keyboard shortcuts (?)"
            aria-label="Show keyboard shortcuts"
          >
            <Keyboard className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none" aria-hidden="true" />
            <span className="hidden sm:inline text-xs opacity-70">?</span>
          </Button>

          {/* Help drawer trigger */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDrawerOpen(true)}
            className="text-foreground-muted hover:text-foreground gap-1.5 group"
          >
            <HelpCircle className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">What is Flowtime?</span>
            <span className="sm:hidden" aria-hidden="true">Help</span>
          </Button>
        </div>
      </nav>

      <FlowtimeDrawer open={drawerOpen} onOpenChange={setDrawerOpen} />
    </header>
  );
}
