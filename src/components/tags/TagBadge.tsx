'use client';

import type { Tag } from '@/types';
import { X } from 'lucide-react';

interface TagBadgeProps {
  tag: Tag;
  /** Show remove button */
  removable?: boolean;
  /** Called when remove button is clicked */
  onRemove?: () => void;
  /** Size variant */
  size?: 'sm' | 'md';
}

/**
 * A small pill/badge component for displaying a tag
 * Uses the tag's color as a left border accent
 */
export function TagBadge({
  tag,
  removable = false,
  onRemove,
  size = 'md',
}: TagBadgeProps) {
  const sizeClasses = {
    sm: 'text-xs px-1.5 py-0.5 gap-1',
    md: 'text-xs px-2 py-1 gap-1.5',
  };

  return (
    <span
      className={`
        inline-flex items-center rounded-md
        bg-[rgba(240,228,208,0.06)] text-foreground-muted
        border-l-2
        ${sizeClasses[size]}
      `}
      style={{ borderLeftColor: tag.color }}
      role="status"
      aria-label={`Tag: ${tag.name}`}
    >
      <span className="truncate max-w-[120px]">{tag.name}</span>
      {removable && onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="
            p-0.5 rounded hover:bg-foreground/10
            text-foreground-muted hover:text-foreground
            transition-colors duration-150
          "
          aria-label={`Remove ${tag.name} tag`}
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </span>
  );
}
