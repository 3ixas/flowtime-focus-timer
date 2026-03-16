'use client';

import { useState, useMemo } from 'react';
import { Filter, X } from 'lucide-react';
import { SessionCard } from './SessionCard';
import type { CompletedSession } from '@/types';
import { getTags } from '@/lib/storage';

interface SessionListProps {
  sessions: CompletedSession[];
}

/**
 * Get a display label for a date (TODAY, YESTERDAY, or formatted date)
 */
function getDateLabel(date: Date): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const sessionDate = new Date(date);
  sessionDate.setHours(0, 0, 0, 0);

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (sessionDate.getTime() === today.getTime()) {
    return 'TODAY';
  } else if (sessionDate.getTime() === yesterday.getTime()) {
    return 'YESTERDAY';
  } else {
    // Format as "JANUARY 7" for older dates
    return sessionDate
      .toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
      .toUpperCase();
  }
}

/**
 * Group sessions by their date label
 * Returns a Map to preserve insertion order (most recent first)
 */
function groupSessionsByDate(
  sessions: CompletedSession[]
): Map<string, CompletedSession[]> {
  const groups = new Map<string, CompletedSession[]>();

  sessions.forEach((session) => {
    const dateLabel = getDateLabel(new Date(session.timestamp));

    if (!groups.has(dateLabel)) {
      groups.set(dateLabel, []);
    }
    groups.get(dateLabel)!.push(session);
  });

  return groups;
}

/**
 * List of session cards with expand/collapse state management
 * Sessions are displayed in chronological order (most recent first)
 * Includes tag filtering functionality
 */
export function SessionList({ sessions }: SessionListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filterTagId, setFilterTagId] = useState<string | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  // Load all tags for the filter dropdown
  const allTags = useMemo(() => getTags(), []);

  // Filter sessions based on selected tag
  const filteredSessions = useMemo(() => {
    if (!filterTagId) return sessions;
    return sessions.filter((session) =>
      (session.tagIds || []).includes(filterTagId)
    );
  }, [sessions, filterTagId]);

  // Group filtered sessions by date
  const groupedSessions = useMemo(
    () => groupSessionsByDate(filteredSessions),
    [filteredSessions]
  );

  const handleToggle = (id: string) => {
    setExpandedId((current) => (current === id ? null : id));
  };

  const selectedTag = allTags.find((t) => t.id === filterTagId);

  return (
    <div className="space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-150 motion-reduce:animate-none">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-foreground-muted uppercase tracking-wider">
          Recent Sessions
        </h2>

        {/* Tag filter */}
        {allTags.length > 0 && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className={`
                flex items-center gap-1.5 px-2 py-1 rounded-md text-xs
                transition-colors duration-150
                ${filterTagId
                  ? 'bg-accent/20 text-accent hover:bg-accent/30'
                  : 'text-foreground-muted hover:text-foreground hover:bg-foreground/[0.06]'
                }
              `}
              aria-expanded={isFilterOpen}
              aria-haspopup="listbox"
            >
              <Filter className="w-3.5 h-3.5" />
              {selectedTag ? (
                <>
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: selectedTag.color }}
                  />
                  <span className="max-w-[80px] truncate">{selectedTag.name}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterTagId(null);
                    }}
                    className="p-0.5 hover:bg-foreground/10 rounded"
                    aria-label="Clear filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              ) : (
                <span>Filter</span>
              )}
            </button>

            {/* Filter dropdown */}
            {isFilterOpen && (
              <>
                {/* Backdrop to close */}
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsFilterOpen(false)}
                />
                <div
                  className="
                    absolute right-0 mt-1 z-50
                    min-w-[150px] py-1
                    bg-[#1E160F] border border-foreground/10 rounded-lg
                    shadow-lg
                  "
                  role="listbox"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setFilterTagId(null);
                      setIsFilterOpen(false);
                    }}
                    className={`
                      w-full px-3 py-1.5 text-left text-sm
                      hover:bg-foreground/[0.06] transition-colors
                      ${!filterTagId ? 'text-accent' : 'text-foreground-muted'}
                    `}
                    role="option"
                    aria-selected={!filterTagId}
                  >
                    All sessions
                  </button>
                  {allTags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => {
                        setFilterTagId(tag.id);
                        setIsFilterOpen(false);
                      }}
                      className={`
                        w-full px-3 py-1.5 text-left text-sm
                        flex items-center gap-2
                        hover:bg-foreground/[0.06] transition-colors
                        ${filterTagId === tag.id ? 'text-accent' : 'text-foreground'}
                      `}
                      role="option"
                      aria-selected={filterTagId === tag.id}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: tag.color }}
                      />
                      <span className="truncate">{tag.name}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Session list grouped by date */}
      <div className="space-y-4">
        {filteredSessions.length === 0 ? (
          <p className="text-sm text-foreground-muted py-4 text-center">
            {filterTagId
              ? 'No sessions with this tag'
              : 'No sessions yet'
            }
          </p>
        ) : (
          Array.from(groupedSessions.entries()).map(([dateLabel, dateSessions]) => (
            <div key={dateLabel} className="space-y-2">
              {/* Date header */}
              <h3 className="text-xs font-medium text-foreground-muted/70 tracking-wider pl-1">
                {dateLabel}
              </h3>
              {/* Sessions for this date */}
              <div className="space-y-2">
                {dateSessions.map((session) => (
                  <SessionCard
                    key={session.id}
                    session={session}
                    isExpanded={expandedId === session.id}
                    onToggle={() => handleToggle(session.id)}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
