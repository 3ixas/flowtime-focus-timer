'use client';

import { Button } from '@/components/ui/button';
import { Play, CheckCircle } from 'lucide-react';

interface BreakCompleteScreenProps {
  onStartNewSession: () => void;
  onReset: () => void;
}

export function BreakCompleteScreen({
  onStartNewSession,
  onReset,
}: BreakCompleteScreenProps) {
  return (
    <div className="flex flex-col items-center gap-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Success indicator */}
      <div className="flex items-center justify-center w-16 h-16 rounded-full bg-accent/10 border border-accent/20">
        <CheckCircle className="w-8 h-8 text-accent" />
      </div>

      {/* Completion message */}
      <div className="text-center">
        <h2 className="text-3xl sm:text-4xl md:text-5xl font-semibold text-gradient tracking-tight mb-4">
          Break Complete!
        </h2>
        <p className="text-lg sm:text-xl text-foreground-muted max-w-md">
          Feeling refreshed? Ready to dive back into focused work?
        </p>
      </div>

      {/* Action buttons */}
      <div className="flex flex-col sm:flex-row items-center gap-4 mt-4">
        <Button
          size="lg"
          onClick={onStartNewSession}
          className="min-w-[200px]"
        >
          <Play className="w-4 h-4 mr-2" />
          Start New Session
        </Button>

        <Button
          variant="secondary"
          size="lg"
          onClick={onReset}
        >
          Done for Now
        </Button>
      </div>

      {/* Subtle glow effect */}
      <div
        className="absolute inset-0 -z-10 blur-3xl opacity-10 motion-reduce:opacity-5"
        style={{
          background: 'radial-gradient(circle at center, rgba(196, 131, 90, 0.25) 0%, transparent 50%)',
        }}
        aria-hidden="true"
      />
    </div>
  );
}
