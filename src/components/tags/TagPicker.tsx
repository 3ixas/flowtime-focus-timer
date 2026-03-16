'use client';

import { useState, useRef, useEffect } from 'react';
import { ChevronDown, Settings } from 'lucide-react';
import { TagBadge } from './TagBadge';
import { TagManager } from './TagManager';
import type { Tag } from '@/types';
import { getTags } from '@/lib/storage';

interface TagPickerProps {
  /** Currently selected tag IDs */
  selectedTagIds: string[];
  /** Called when selection changes */
  onChange: (tagIds: string[]) => void;
  /** Disable the picker */
  disabled?: boolean;
}

/**
 * Multi-select dropdown for choosing tags
 * Includes access to TagManager modal for CRUD operations
 */
export function TagPicker({
  selectedTagIds,
  onChange,
  disabled = false,
}: TagPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [tags, setTags] = useState<Tag[]>([]);
  const [showManager, setShowManager] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Load tags on mount and when manager closes
  useEffect(() => {
    setTags(getTags());
  }, [showManager]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  // Get selected tags for display
  const selectedTags = tags.filter((t) => selectedTagIds.includes(t.id));

  const toggleTag = (tagId: string) => {
    if (selectedTagIds.includes(tagId)) {
      onChange(selectedTagIds.filter((id) => id !== tagId));
    } else {
      onChange([...selectedTagIds, tagId]);
    }
  };

  const removeTag = (tagId: string) => {
    onChange(selectedTagIds.filter((id) => id !== tagId));
  };

  return (
    <>
      <div ref={dropdownRef} className="relative w-full max-w-md mx-auto">
        {/* Trigger button */}
        <button
          type="button"
          onClick={() => !disabled && setIsOpen(!isOpen)}
          disabled={disabled}
          className={`
            w-full flex items-center justify-between gap-2
            px-3 py-2 rounded-lg
            bg-[rgba(240,228,208,0.04)] border border-foreground/10
            text-sm text-foreground-muted
            hover:bg-foreground/[0.06] hover:border-foreground/20
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50
            transition-colors duration-200
            ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
          `}
          aria-label="Select tags"
          aria-expanded={isOpen}
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            {selectedTags.length === 0 ? (
              <span className="text-foreground-muted/60">Add tags...</span>
            ) : (
              <div className="flex flex-wrap gap-1">
                {selectedTags.map((tag) => (
                  <TagBadge
                    key={tag.id}
                    tag={tag}
                    size="sm"
                    removable
                    onRemove={() => removeTag(tag.id)}
                  />
                ))}
              </div>
            )}
          </div>
          <ChevronDown
            className={`w-4 h-4 text-foreground-muted transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Dropdown menu */}
        {isOpen && (
          <div
            className="
              absolute z-50 top-full left-0 right-0 mt-1
              bg-[#1E160F] border border-foreground/10 rounded-lg
              shadow-lg overflow-hidden
            "
          >
            {tags.length === 0 ? (
              <div className="px-3 py-4 text-center text-sm text-foreground-muted">
                No tags yet. Create your first tag!
              </div>
            ) : (
              <ul className="max-h-48 overflow-y-auto py-1">
                {tags.map((tag) => {
                  const isSelected = selectedTagIds.includes(tag.id);
                  return (
                    <li key={tag.id}>
                      <button
                        type="button"
                        onClick={() => toggleTag(tag.id)}
                        className={`
                          w-full flex items-center gap-3 px-3 py-2
                          text-sm text-left
                          hover:bg-foreground/[0.06]
                          transition-colors duration-150
                          ${isSelected ? 'bg-[rgba(240,228,208,0.04)]' : ''}
                        `}
                      >
                        {/* Checkbox indicator */}
                        <span
                          className={`
                            w-4 h-4 rounded border flex items-center justify-center
                            ${isSelected
                              ? 'bg-accent border-accent'
                              : 'border-foreground/20'
                            }
                          `}
                        >
                          {isSelected && (
                            <svg
                              className="w-3 h-3 text-white"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={3}
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M5 13l4 4L19 7"
                              />
                            </svg>
                          )}
                        </span>
                        {/* Color indicator - decorative, tag name provides accessible info */}
                        <span
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: tag.color }}
                          aria-hidden="true"
                        />
                        {/* Tag name */}
                        <span className="text-foreground">{tag.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Manage tags button */}
            <div className="border-t border-foreground/10 p-1">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setShowManager(true);
                }}
                className="
                  w-full flex items-center gap-2 px-3 py-2 rounded
                  text-sm text-foreground-muted
                  hover:bg-foreground/[0.06] hover:text-foreground
                  transition-colors duration-150
                "
              >
                <Settings className="w-4 h-4" />
                Manage Tags
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tag Manager Modal */}
      <TagManager open={showManager} onOpenChange={setShowManager} />
    </>
  );
}
