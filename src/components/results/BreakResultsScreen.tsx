'use client';

import { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { DurationEditor } from './DurationEditor';
import { NotesInput } from './NotesInput';
import { CelebrationEffect } from './CelebrationEffect';
import type { BreakCalculation } from '@/types';

interface BreakResultsScreenProps {
  taskName: string;
  breakCalculation: BreakCalculation;
  notes: string;
  onNotesChange: (notes: string) => void;
  onStartBreak: () => void;
  onUpdateDuration: (minutes: number) => void;
}

/**
 * Format seconds into human-readable duration
 * e.g., 3661 -> "1 hour 1 minute" or 125 -> "2 minutes"
 */
function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  if (hours > 0 && minutes > 0) {
    return `${hours} hour${hours !== 1 ? 's' : ''} ${minutes} minute${minutes !== 1 ? 's' : ''}`;
  } else if (hours > 0) {
    return `${hours} hour${hours !== 1 ? 's' : ''}`;
  } else if (minutes > 0) {
    return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
  } else {
    return 'less than a minute';
  }
}

/**
 * Format seconds to minutes for display
 */
function formatBreakMinutes(totalSeconds: number): number {
  return Math.ceil(totalSeconds / 60);
}

export function BreakResultsScreen({
  taskName,
  breakCalculation,
  notes,
  onNotesChange,
  onStartBreak,
  onUpdateDuration,
}: BreakResultsScreenProps) {
  const [isEditing, setIsEditing] = useState(false);

  // Use edited duration if available, otherwise use original
  const effectiveFocusDuration = breakCalculation.editedFocusDuration ?? breakCalculation.focusDuration;
  const focusDurationDisplay = useMemo(() => formatDuration(effectiveFocusDuration), [effectiveFocusDuration]);
  const breakMinutes = formatBreakMinutes(breakCalculation.calculatedBreak);

  const handleSaveEdit = (minutes: number) => {
    onUpdateDuration(minutes);
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
  };

  return (
    <CelebrationEffect>
      <div className="flex flex-col items-center gap-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        {/* Task name if provided */}
      {taskName && (
        <p className="text-sm text-foreground-muted uppercase tracking-widest">
          {taskName}
        </p>
      )}

      {/* Focus duration - celebratory display */}
      <div className="text-center">
        <p className="text-lg sm:text-xl text-foreground-muted mb-2">
          You focused for
        </p>
        <p className="text-4xl sm:text-5xl md:text-6xl font-semibold text-gradient tracking-tight">
          {focusDurationDisplay}
        </p>
      </div>

      {/* Break duration */}
      <div className="text-center">
        <p className="text-lg sm:text-xl text-foreground-muted mb-2">
          Take a
        </p>
        <p className="text-5xl sm:text-6xl md:text-7xl font-semibold text-gradient-accent tracking-tight">
          {breakMinutes} minute{breakMinutes !== 1 ? 's' : ''}
        </p>
        <p className="text-lg sm:text-xl text-foreground-muted mt-2">
          break
        </p>
      </div>

      {/* Edit duration section */}
      {isEditing ? (
        <DurationEditor
          initialMinutes={Math.round(effectiveFocusDuration / 60)}
          onSave={handleSaveEdit}
          onCancel={handleCancelEdit}
        />
      ) : (
        <button
          onClick={() => setIsEditing(true)}
          className="text-sm text-foreground-muted hover:text-foreground underline underline-offset-4 transition-colors duration-200"
        >
          Edit duration
        </button>
      )}

      {/* Session notes */}
      <NotesInput value={notes} onChange={onNotesChange} />

      {/* Start Break button */}
      <div className="mt-4">
        <Button
          size="lg"
          onClick={onStartBreak}
          className="text-lg px-8 py-6"
        >
          Start Break
        </Button>
      </div>

        {/* Subtle glow effect */}
        <div
          className="absolute inset-0 -z-10 blur-3xl opacity-15 motion-reduce:opacity-10"
          style={{
            background: 'radial-gradient(circle at center, rgba(196, 131, 90, 0.3) 0%, transparent 60%)',
          }}
          aria-hidden="true"
        />
      </div>
    </CelebrationEffect>
  );
}
