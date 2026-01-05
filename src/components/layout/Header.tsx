'use client';

import { HelpCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FlowtimeDrawer } from '@/components/flowtime-drawer/FlowtimeDrawer';
import { useState } from 'react';

export function Header() {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <header className="fixed top-0 left-0 right-0 z-50">
      <nav className="container mx-auto px-4 py-4 flex items-center justify-between">
        {/* Logo */}
        <div className="flex items-center gap-2">
          <span className="text-lg font-semibold text-foreground">
            Flowtime
          </span>
        </div>

        {/* Navigation */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDrawerOpen(true)}
          className="text-foreground-muted hover:text-foreground gap-1.5"
        >
          <HelpCircle className="w-4 h-4" />
          <span className="hidden sm:inline">What is Flowtime?</span>
          <span className="sm:hidden">Learn</span>
        </Button>
      </nav>

      <FlowtimeDrawer open={drawerOpen} onOpenChange={setDrawerOpen} />
    </header>
  );
}
