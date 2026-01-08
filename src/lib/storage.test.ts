import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getTags,
  addTag,
  updateTag,
  deleteTag,
  getTagById,
  updateActiveSessionTags,
  getActiveSession,
  setActiveSession,
  generateSessionId,
} from './storage';
import type { Tag, ActiveSession } from '@/types';
import { STORAGE_KEYS } from './constants';

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: () => {
      store = {};
    },
  };
})();

vi.stubGlobal('localStorage', localStorageMock);

describe('Tag Storage Functions', () => {
  beforeEach(() => {
    localStorageMock.clear();
    vi.clearAllMocks();
  });

  describe('getTags', () => {
    it('should return empty array when no tags exist', () => {
      const tags = getTags();
      expect(tags).toEqual([]);
    });

    it('should return stored tags', () => {
      const mockTags: Tag[] = [
        { id: '1', name: 'Work', color: '#EF4444' },
        { id: '2', name: 'Personal', color: '#3B82F6' },
      ];
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify(mockTags));

      const tags = getTags();
      expect(tags).toEqual(mockTags);
    });

    it('should handle invalid JSON gracefully', () => {
      localStorageMock.setItem(STORAGE_KEYS.TAGS, 'invalid json{');

      const tags = getTags();
      expect(tags).toEqual([]);
    });
  });

  describe('addTag', () => {
    it('should add a new tag to empty storage', () => {
      const newTag: Tag = { id: '1', name: 'Work', color: '#EF4444' };

      addTag(newTag);

      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        STORAGE_KEYS.TAGS,
        JSON.stringify([newTag])
      );
    });

    it('should append tag to existing tags', () => {
      const existingTag: Tag = { id: '1', name: 'Work', color: '#EF4444' };
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify([existingTag]));

      const newTag: Tag = { id: '2', name: 'Personal', color: '#3B82F6' };
      addTag(newTag);

      expect(localStorageMock.setItem).toHaveBeenLastCalledWith(
        STORAGE_KEYS.TAGS,
        JSON.stringify([existingTag, newTag])
      );
    });
  });

  describe('updateTag', () => {
    it('should update an existing tag', () => {
      const tags: Tag[] = [
        { id: '1', name: 'Work', color: '#EF4444' },
        { id: '2', name: 'Personal', color: '#3B82F6' },
      ];
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));

      const updatedTag: Tag = { id: '1', name: 'Office Work', color: '#22C55E' };
      updateTag(updatedTag);

      const expectedTags = [
        { id: '1', name: 'Office Work', color: '#22C55E' },
        { id: '2', name: 'Personal', color: '#3B82F6' },
      ];
      expect(localStorageMock.setItem).toHaveBeenLastCalledWith(
        STORAGE_KEYS.TAGS,
        JSON.stringify(expectedTags)
      );
    });

    it('should not modify storage if tag id not found', () => {
      const tags: Tag[] = [{ id: '1', name: 'Work', color: '#EF4444' }];
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));
      vi.clearAllMocks();

      const nonExistentTag: Tag = { id: 'not-found', name: 'New', color: '#000' };
      updateTag(nonExistentTag);

      // setItem should not have been called since the tag wasn't found
      expect(localStorageMock.setItem).not.toHaveBeenCalled();
    });
  });

  describe('deleteTag', () => {
    it('should delete a tag by id', () => {
      const tags: Tag[] = [
        { id: '1', name: 'Work', color: '#EF4444' },
        { id: '2', name: 'Personal', color: '#3B82F6' },
      ];
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));

      deleteTag('1');

      expect(localStorageMock.setItem).toHaveBeenLastCalledWith(
        STORAGE_KEYS.TAGS,
        JSON.stringify([{ id: '2', name: 'Personal', color: '#3B82F6' }])
      );
    });

    it('should handle deleting non-existent tag gracefully', () => {
      const tags: Tag[] = [{ id: '1', name: 'Work', color: '#EF4444' }];
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));

      deleteTag('non-existent');

      // Still saves (with same data), which is fine
      expect(localStorageMock.setItem).toHaveBeenCalled();
    });
  });

  describe('getTagById', () => {
    it('should return a tag by id', () => {
      const tags: Tag[] = [
        { id: '1', name: 'Work', color: '#EF4444' },
        { id: '2', name: 'Personal', color: '#3B82F6' },
      ];
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));

      const tag = getTagById('2');
      expect(tag).toEqual({ id: '2', name: 'Personal', color: '#3B82F6' });
    });

    it('should return undefined for non-existent id', () => {
      const tags: Tag[] = [{ id: '1', name: 'Work', color: '#EF4444' }];
      localStorageMock.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));

      const tag = getTagById('not-found');
      expect(tag).toBeUndefined();
    });
  });

  describe('updateActiveSessionTags', () => {
    it('should update tags on active session', () => {
      const session: ActiveSession = {
        id: generateSessionId(),
        startTime: new Date().toISOString(),
        taskName: 'Test',
        isBreak: false,
        tagIds: [],
      };
      setActiveSession(session);
      vi.clearAllMocks();

      updateActiveSessionTags(['tag-1', 'tag-2']);

      const updated = getActiveSession();
      expect(updated?.tagIds).toEqual(['tag-1', 'tag-2']);
    });

    it('should do nothing if no active session', () => {
      vi.clearAllMocks();

      updateActiveSessionTags(['tag-1']);

      // No setItem should be called
      expect(localStorageMock.setItem).not.toHaveBeenCalled();
    });
  });
});
