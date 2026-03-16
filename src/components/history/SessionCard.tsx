'use client';

import { ChevronDown } from 'lucide-react';
import type { CompletedSession } from '@/types';
import { formatDurationShort, formatRelativeDate } from '@/lib/stats';
import { getTagById } from '@/lib/storage';
import { TagBadge } from '@/components/tags';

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

  // Resolve tag IDs to tag objects (filtering out deleted tags)
  const sessionTags = (session.tagIds || [])
    .map((id) => getTagById(id))
    .filter((tag): tag is NonNullable<typeof tag> => tag !== undefined);

  return (
    <div
      className={`bg-gradient-to-b from-[rgba(240,228,208,0.06)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-xl overflow-hidden transition-all duration-200 ease-expo-out ${
        isExpanded ? 'shadow-card-hover' : 'shadow-card hover:border-foreground/10'
      }`}
    >
      {/* Main row - always visible */}
      <button
        onClick={onToggle}
        className="w-full px-4 py-3 flex items-center gap-4 text-left focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background-base focus-visible:outline-none"
        aria-expanded={isExpanded}
        aria-controls={`session-details-${session.id}`}
      >
        {/* Task name and tags */}
        <div className="flex-1 min-w-0">
          <p className="text-foreground font-medium truncate">{displayName}</p>
          <p className="text-xs text-foreground-muted">{timestampDisplay}</p>
          {sessionTags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {sessionTags.map((tag) => (
                <TagBadge key={tag.id} tag={tag} size="sm" />
              ))}
            </div>
          )}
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
          <div className="px-4 pb-3 pt-1 border-t border-foreground/[0.04] space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-foreground-muted">Break taken</span>
              <span className="text-foreground tabular-nums">
                {breakDisplay || '0m'}
              </span>
            </div>
            {session.notes && (
              <div className="pt-1">
                <p className="text-xs text-foreground-muted mb-1">Notes</p>
                <p className="text-sm text-foreground/80 whitespace-pre-wrap">
                  {session.notes}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
