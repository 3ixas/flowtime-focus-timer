'use client';

import { ChevronDown } from 'lucide-react';
import type { CompletedSession } from '@/types';
import { formatDurationShort, formatRelativeDate } from '@/lib/stats';

interface SessionCardProps {
  session: CompletedSession;
  isExpanded: boolean;
  onToggle: () => void;
}

/**
 * Expandable card displaying a single completed session
 * Shows task name, duration, and timestamp; expands to show break duration
 */
export function SessionCard({ session, isExpanded, onToggle }: SessionCardProps) {
  const displayName = session.taskName || 'Untitled session';
  const durationDisplay = formatDurationShort(session.duration);
  const timestampDisplay = formatRelativeDate(session.timestamp);
  const breakDisplay = formatDurationShort(session.breakDuration);

  return (
    <div
      className={`bg-gradient-to-b from-white/[0.06] to-white/[0.02] border border-white/[0.06] rounded-xl overflow-hidden transition-all duration-200 ease-expo-out ${
        isExpanded ? 'shadow-card-hover' : 'shadow-card hover:border-white/10'
      }`}
    >
      {/* Main row - always visible */}
      <button
        onClick={onToggle}
        className="w-full px-4 py-3 flex items-center gap-4 text-left focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background-base focus-visible:outline-none"
        aria-expanded={isExpanded}
        aria-controls={`session-details-${session.id}`}
      >
        {/* Task name */}
        <div className="flex-1 min-w-0">
          <p className="text-foreground font-medium truncate">{displayName}</p>
          <p className="text-xs text-foreground-muted">{timestampDisplay}</p>
        </div>

        {/* Duration */}
        <span className="text-lg font-semibold text-gradient-accent tabular-nums">
          {durationDisplay}
        </span>

        {/* Expand chevron */}
        <ChevronDown
          className={`w-4 h-4 text-foreground-muted transition-transform duration-200 ease-expo-out ${
            isExpanded ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {/* Expanded details */}
      <div
        id={`session-details-${session.id}`}
        className={`grid transition-all duration-200 ease-expo-out ${
          isExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        }`}
      >
        <div className="overflow-hidden">
          <div className="px-4 pb-3 pt-1 border-t border-white/[0.04]">
            <div className="flex items-center justify-between text-sm">
              <span className="text-foreground-muted">Break taken</span>
              <span className="text-foreground tabular-nums">
                {breakDisplay || '0m'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
