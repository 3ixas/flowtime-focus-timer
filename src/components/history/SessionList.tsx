'use client';

import { useState } from 'react';
import { SessionCard } from './SessionCard';
import type { CompletedSession } from '@/types';

interface SessionListProps {
  sessions: CompletedSession[];
}

/**
 * List of session cards with expand/collapse state management
 * Sessions are displayed in chronological order (most recent first)
 */
export function SessionList({ sessions }: SessionListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleToggle = (id: string) => {
    setExpandedId((current) => (current === id ? null : id));
  };

  return (
    <div className="space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-150 motion-reduce:animate-none">
      <h2 className="text-sm font-medium text-foreground-muted uppercase tracking-wider">
        Recent Sessions
      </h2>

      <div className="space-y-2">
        {sessions.map((session) => (
          <SessionCard
            key={session.id}
            session={session}
            isExpanded={expandedId === session.id}
            onToggle={() => handleToggle(session.id)}
          />
        ))}
      </div>
    </div>
  );
}
