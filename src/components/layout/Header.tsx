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

  const handleShowShortcuts = useCallback(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }));
  }, []);

  return (
    <header className="fixed top-0 left-0 right-0 z-[60] bg-background-base/90 backdrop-blur-sm border-b border-foreground/[0.06]">
      <nav className="container mx-auto px-4 py-3 flex items-center justify-between">
        {/* Logo */}
        <Link
          href="/"
          className="flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background-base focus-visible:outline-none rounded-lg"
        >
          <span className="text-lg font-semibold text-foreground hover:text-foreground/80 transition-colors duration-200">
            Flowtime
          </span>
        </Link>

        {/* Navigation items */}
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            asChild
            className={`text-foreground-muted hover:text-foreground gap-1.5 group ${
              isHistoryPage ? 'text-foreground bg-foreground/[0.06]' : ''
            }`}
          >
            <Link href="/history" aria-label="View session history">
              <BarChart3 className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none" aria-hidden="true" />
              <span>History</span>
            </Link>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            asChild
            className={`text-foreground-muted hover:text-foreground gap-1.5 group ${
              isSettingsPage ? 'text-foreground bg-foreground/[0.06]' : ''
            }`}
          >
            <Link href="/settings" aria-label="Settings">
              <Settings className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none" aria-hidden="true" />
              <span>Settings</span>
            </Link>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleShowShortcuts}
            className="text-foreground-muted hover:text-foreground gap-1.5 group"
            title="Keyboard shortcuts (?)"
            aria-label="Show keyboard shortcuts"
          >
            <Keyboard className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none" aria-hidden="true" />
          </Button>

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
