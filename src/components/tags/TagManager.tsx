'use client';

import { useState, useEffect, useRef } from 'react';
import { X, Plus, Pencil, Trash2, Check } from 'lucide-react';
import type { Tag } from '@/types';
import { getTags, addTag, updateTag, deleteTag, generateSessionId } from '@/lib/storage';
import { TAG_COLORS } from '@/lib/constants';

interface TagManagerProps {
  /** Whether the modal is open */
  open: boolean;
  /** Called when open state changes */
  onOpenChange: (open: boolean) => void;
}

/**
 * Modal for managing tags (create, edit, delete)
 * Uses a custom modal implementation without shadcn/ui Dialog
 */
export function TagManager({ open, onOpenChange }: TagManagerProps) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<string>(TAG_COLORS[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);
  const newTagInputRef = useRef<HTMLInputElement>(null);

  // Load tags when modal opens
  useEffect(() => {
    if (open) {
      setTags(getTags());
      // Focus the new tag input when modal opens
      setTimeout(() => newTagInputRef.current?.focus(), 100);
    }
  }, [open]);

  // Handle escape key to close modal
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) {
        onOpenChange(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  const handleCreateTag = () => {
    const trimmedName = newTagName.trim();
    if (!trimmedName) return;

    const newTag: Tag = {
      id: generateSessionId(), // Use fallback-safe ID generator
      name: trimmedName,
      color: newTagColor,
    };

    addTag(newTag);
    setTags(getTags());
    setNewTagName('');
    setNewTagColor(TAG_COLORS[0]);
    newTagInputRef.current?.focus();
  };

  const startEditing = (tag: Tag) => {
    setEditingId(tag.id);
    setEditName(tag.name);
    setEditColor(tag.color);
    setDeleteConfirmId(null);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditName('');
    setEditColor('');
  };

  const saveEdit = () => {
    if (!editingId || !editName.trim()) return;

    const updatedTag: Tag = {
      id: editingId,
      name: editName.trim(),
      color: editColor,
    };

    updateTag(updatedTag);
    setTags(getTags());
    cancelEditing();
  };

  const handleDelete = (id: string) => {
    deleteTag(id);
    setTags(getTags());
    setDeleteConfirmId(null);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-manager-title"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={() => onOpenChange(false)}
      />

      {/* Modal */}
      <div
        ref={modalRef}
        className="
          relative z-10 w-full max-w-md mx-4
          bg-[#1E160F] border border-foreground/10 rounded-xl
          shadow-2xl overflow-hidden
        "
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-foreground/10">
          <h2 id="tag-manager-title" className="text-lg font-semibold text-foreground">
            Manage Tags
          </h2>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="
              p-1.5 rounded-lg
              text-foreground-muted hover:text-foreground
              hover:bg-foreground/[0.06]
              transition-colors duration-150
            "
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 max-h-[60vh] overflow-y-auto">
          {/* Create new tag section */}
          <div className="mb-6">
            <label className="block text-sm font-medium text-foreground-muted mb-2">
              Create New Tag
            </label>
            <div className="flex gap-2">
              <input
                ref={newTagInputRef}
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateTag();
                }}
                placeholder="Tag name..."
                className="
                  flex-1 px-3 py-2 rounded-lg
                  bg-[rgba(240,228,208,0.04)] border border-foreground/10
                  text-sm text-foreground placeholder:text-foreground-muted/50
                  focus:outline-none focus:ring-2 focus:ring-accent/50
                  transition-colors duration-200
                "
              />
              <button
                type="button"
                onClick={handleCreateTag}
                disabled={!newTagName.trim()}
                className="
                  px-3 py-2 rounded-lg
                  bg-accent text-white text-sm font-medium
                  hover:bg-accent/90
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50
                  disabled:opacity-50 disabled:cursor-not-allowed
                  transition-colors duration-200
                "
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Color picker */}
            <div className="flex gap-2 mt-3">
              {TAG_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewTagColor(color)}
                  className={`
                    w-6 h-6 rounded-full
                    transition-all duration-150
                    ${newTagColor === color
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-surface scale-110'
                      : 'hover:scale-110'
                    }
                  `}
                  style={{ backgroundColor: color }}
                  aria-label={`Select ${color} color`}
                  aria-pressed={newTagColor === color}
                />
              ))}
            </div>
          </div>

          {/* Existing tags list */}
          <div>
            <label className="block text-sm font-medium text-foreground-muted mb-2">
              Your Tags ({tags.length})
            </label>

            {tags.length === 0 ? (
              <p className="text-sm text-foreground-muted/60 py-4 text-center">
                No tags yet. Create your first tag above!
              </p>
            ) : (
              <ul className="space-y-2">
                {tags.map((tag) => (
                  <li
                    key={tag.id}
                    className="
                      flex items-center gap-3 p-2 rounded-lg
                      bg-[rgba(240,228,208,0.02)] border border-foreground/5
                    "
                  >
                    {editingId === tag.id ? (
                      // Edit mode
                      <>
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveEdit();
                            if (e.key === 'Escape') cancelEditing();
                          }}
                          className="
                            flex-1 px-2 py-1 rounded
                            bg-[rgba(240,228,208,0.06)] border border-foreground/10
                            text-sm text-foreground
                            focus:outline-none focus:ring-1 focus:ring-accent/50
                          "
                          autoFocus
                        />
                        {/* Edit color picker */}
                        <div className="flex gap-1">
                          {TAG_COLORS.map((color) => (
                            <button
                              key={color}
                              type="button"
                              onClick={() => setEditColor(color)}
                              className={`
                                w-4 h-4 rounded-full
                                transition-all duration-150
                                ${editColor === color
                                  ? 'ring-1 ring-white scale-110'
                                  : ''
                                }
                              `}
                              style={{ backgroundColor: color }}
                              aria-label={`Select ${color} color`}
                            />
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={saveEdit}
                          className="p-1 text-green-400 hover:text-green-300"
                          aria-label="Save changes"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="p-1 text-foreground-muted hover:text-foreground"
                          aria-label="Cancel editing"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </>
                    ) : deleteConfirmId === tag.id ? (
                      // Delete confirmation mode
                      <>
                        <span className="flex-1 text-sm text-foreground">
                          Delete &ldquo;{tag.name}&rdquo;?
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDelete(tag.id)}
                          className="
                            px-2 py-1 rounded text-xs font-medium
                            bg-red-500/20 text-red-400
                            hover:bg-red-500/30
                            transition-colors duration-150
                          "
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(null)}
                          className="
                            px-2 py-1 rounded text-xs font-medium
                            bg-[rgba(240,228,208,0.06)] text-foreground-muted
                            hover:bg-foreground/10
                            transition-colors duration-150
                          "
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      // Display mode
                      <>
                        <span
                          className="w-4 h-4 rounded-full flex-shrink-0"
                          style={{ backgroundColor: tag.color }}
                        />
                        <span className="flex-1 text-sm text-foreground truncate">
                          {tag.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => startEditing(tag)}
                          className="
                            p-1.5 rounded
                            text-foreground-muted hover:text-foreground
                            hover:bg-foreground/[0.06]
                            transition-colors duration-150
                          "
                          aria-label={`Edit ${tag.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(tag.id)}
                          className="
                            p-1.5 rounded
                            text-foreground-muted hover:text-red-400
                            hover:bg-foreground/[0.06]
                            transition-colors duration-150
                          "
                          aria-label={`Delete ${tag.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-foreground/10 bg-[rgba(240,228,208,0.02)]">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="
              w-full px-4 py-2 rounded-lg
              bg-[rgba(240,228,208,0.06)] text-foreground text-sm font-medium
              hover:bg-foreground/10
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50
              transition-colors duration-200
            "
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
