'use client';

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getBreakRatio } from '@/lib/storage';
import { DEFAULT_BREAK_RATIO } from '@/lib/constants';

interface DurationEditorProps {
  initialMinutes: number;
  onSave: (minutes: number) => void;
  onCancel: () => void;
}

/**
 * Inline editor for manually adjusting focus duration
 * Shows real-time break calculation as user types
 */
export function DurationEditor({
  initialMinutes,
  onSave,
  onCancel,
}: DurationEditorProps) {
  const [minutes, setMinutes] = useState(initialMinutes.toString());
  const [breakRatio, setBreakRatio] = useState(DEFAULT_BREAK_RATIO);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load break ratio and focus input on mount
  useEffect(() => {
    setBreakRatio(getBreakRatio());
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Calculate break time from current input using user's ratio
  const numericMinutes = parseInt(minutes, 10) || 0;
  const calculatedBreak = Math.ceil(numericMinutes / breakRatio);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (numericMinutes > 0) {
      onSave(numericMinutes);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onCancel();
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col items-center gap-4 p-4 rounded-lg bg-surface border border-border-default animate-in fade-in zoom-in-95 duration-200"
    >
      <label className="text-sm text-foreground-muted">
        Adjust focus time (minutes)
      </label>

      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          type="number"
          min="1"
          max="480"
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          onKeyDown={handleKeyDown}
          className="w-24 text-center text-lg"
          aria-label="Focus duration in minutes"
        />
        <span className="text-foreground-muted">min</span>
      </div>

      {/* Real-time break calculation preview */}
      <p className="text-sm text-foreground-muted">
        Break time:{' '}
        <span className="text-foreground font-medium">
          {calculatedBreak} minute{calculatedBreak !== 1 ? 's' : ''}
        </span>
      </p>

      <div className="flex gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={numericMinutes <= 0}
        >
          Save
        </Button>
      </div>
    </form>
  );
}
