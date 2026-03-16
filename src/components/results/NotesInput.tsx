'use client';

import { useCallback, type ChangeEvent } from 'react';

interface NotesInputProps {
  value: string;
  onChange: (value: string) => void;
}

/**
 * Optional notes textarea for session reflection
 * Shown on the results screen after a focus session ends
 */
export function NotesInput({ value, onChange }: NotesInputProps) {
  const handleChange = useCallback(
    (e: ChangeEvent<HTMLTextAreaElement>) => {
      onChange(e.target.value);
    },
    [onChange]
  );

  return (
    <div className="w-full max-w-md">
      <label className="block text-sm text-foreground-muted mb-2 text-center">
        Session notes <span className="text-foreground-muted/60">(optional)</span>
      </label>
      <textarea
        value={value}
        onChange={handleChange}
        placeholder="What did you accomplish? Any thoughts to capture?"
        className="w-full bg-surface border border-foreground/10 text-foreground placeholder:text-foreground-muted/60 text-sm rounded-xl px-4 py-3 min-h-[80px] resize-none focus:border-accent focus:ring-2 focus:ring-accent/20 focus:outline-none transition-colors duration-200"
        aria-label="Session notes"
        maxLength={500}
        rows={3}
      />
    </div>
  );
}
