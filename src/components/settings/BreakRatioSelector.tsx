'use client';

import { useState, useEffect } from 'react';
import { BREAK_RATIO_OPTIONS, DEFAULT_BREAK_RATIO } from '@/lib/constants';
import { getBreakRatio, setBreakRatio } from '@/lib/storage';

/**
 * Segmented control for selecting break ratio
 * Includes live preview of break times for common focus durations
 */
export function BreakRatioSelector() {
  const [selectedRatio, setSelectedRatio] = useState(DEFAULT_BREAK_RATIO);

  // Load saved ratio on mount
  useEffect(() => {
    setSelectedRatio(getBreakRatio());
  }, []);

  const handleSelect = (ratio: number) => {
    setSelectedRatio(ratio);
    setBreakRatio(ratio);
  };

  // Calculate preview break time (rounded up to nearest minute)
  const calculateBreakMinutes = (focusMinutes: number, ratio: number) => {
    return Math.ceil(focusMinutes / ratio);
  };

  return (
    <div className="space-y-6">
      {/* Ratio selector */}
      <div>
        <label className="block text-sm font-medium text-foreground-muted mb-3">
          Break Ratio
        </label>
        <div
          className="inline-flex rounded-lg bg-[rgba(240,228,208,0.04)] p-1"
          role="radiogroup"
          aria-label="Select break ratio"
        >
          {BREAK_RATIO_OPTIONS.map((ratio) => {
            const isSelected = selectedRatio === ratio;
            return (
              <button
                key={ratio}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelect(ratio)}
                className={`
                  px-4 py-2 text-sm font-medium rounded-md transition-all duration-200
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent
                  ${
                    isSelected
                      ? 'bg-accent text-white shadow-sm'
                      : 'text-foreground-muted hover:text-foreground hover:bg-[rgba(240,228,208,0.04)]'
                  }
                `}
              >
                ÷{ratio}
              </button>
            );
          })}
        </div>
      </div>

      {/* Preview section */}
      <div className="bg-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-xl p-4">
        <p className="text-sm font-medium text-foreground-muted mb-3">Preview</p>
        <div className="space-y-2">
          {[30, 60, 90].map((focusMinutes) => (
            <div
              key={focusMinutes}
              className="flex items-center justify-between text-sm"
            >
              <span className="text-foreground-muted">
                {focusMinutes} min focus
              </span>
              <span className="text-foreground font-medium">
                → {calculateBreakMinutes(focusMinutes, selectedRatio)} min break
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Explanation */}
      <p className="text-xs text-foreground-muted/70">
        Lower ratio = longer breaks • Higher ratio = shorter breaks
      </p>
    </div>
  );
}
