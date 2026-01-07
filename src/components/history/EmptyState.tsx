'use client';

import Link from 'next/link';
import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Empty state shown when no sessions exist in history
 * Provides a friendly message and CTA to start first session
 */
export function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">
      {/* Icon */}
      <div className="p-4 rounded-2xl bg-accent/10 mb-6">
        <Clock className="w-8 h-8 text-accent" aria-hidden="true" />
      </div>

      {/* Message */}
      <h2 className="text-xl font-semibold text-foreground mb-2">
        No sessions yet
      </h2>
      <p className="text-foreground-muted mb-8 max-w-sm">
        Start your first focus session to begin tracking your progress and building
        your streak.
      </p>

      {/* CTA */}
      <Button asChild size="lg">
        <Link href="/">Start Focus Session</Link>
      </Button>

      {/* Subtle glow effect */}
      <div
        className="absolute inset-0 -z-10 blur-3xl opacity-10 motion-reduce:opacity-5"
        style={{
          background:
            'radial-gradient(circle at center, rgba(94, 106, 210, 0.3) 0%, transparent 60%)',
        }}
        aria-hidden="true"
      />
    </div>
  );
}
