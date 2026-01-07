import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useKeyboardShortcuts, SHORTCUTS } from './useKeyboardShortcuts';

// Mock next/navigation
const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

describe('useKeyboardShortcuts', () => {
  const defaultConfig = {
    onStart: vi.fn(),
    onEndSession: vi.fn(),
    onToggleTimer: vi.fn(),
    onShowHelp: vi.fn(),
    onStartNewSession: vi.fn(),
    onStartBreak: vi.fn(),
    onSkipBreak: vi.fn(),
    timerState: 'stopped' as const,
    disabled: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // Helper to dispatch a keyboard event
  function pressKey(key: string, options: Partial<KeyboardEventInit> = {}) {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      ...options,
    });
    window.dispatchEvent(event);
  }

  describe('SHORTCUTS constant', () => {
    it('should export shortcut definitions for help modal', () => {
      expect(SHORTCUTS).toHaveLength(5);
      expect(SHORTCUTS.map(s => s.key)).toContain('Space');
      expect(SHORTCUTS.map(s => s.key)).toContain('Escape');
      expect(SHORTCUTS.map(s => s.key)).toContain('N');
      expect(SHORTCUTS.map(s => s.key)).toContain('H');
      expect(SHORTCUTS.map(s => s.key)).toContain('?');
    });
  });

  describe('Space key - progress through flow', () => {
    it('should call onStart when timer is stopped', () => {
      const config = { ...defaultConfig, timerState: 'stopped' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey(' ');

      expect(config.onStart).toHaveBeenCalledTimes(1);
    });

    it('should call onEndSession when timer is running', () => {
      const config = { ...defaultConfig, timerState: 'running' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey(' ');

      expect(config.onEndSession).toHaveBeenCalledTimes(1);
    });

    it('should call onStartBreak when in results state', () => {
      const config = { ...defaultConfig, timerState: 'results' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey(' ');

      expect(config.onStartBreak).toHaveBeenCalledTimes(1);
    });

    it('should call onSkipBreak when in break state', () => {
      const config = { ...defaultConfig, timerState: 'break' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey(' ');

      expect(config.onSkipBreak).toHaveBeenCalledTimes(1);
    });

    it('should call onStartNewSession when break is complete', () => {
      const config = { ...defaultConfig, timerState: 'break-complete' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey(' ');

      expect(config.onStartNewSession).toHaveBeenCalledTimes(1);
    });
  });

  describe('Escape key', () => {
    it('should call onEndSession when timer is running', () => {
      const config = { ...defaultConfig, timerState: 'running' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey('Escape');

      expect(config.onEndSession).toHaveBeenCalledTimes(1);
    });

    it('should not call onEndSession when timer is stopped', () => {
      const config = { ...defaultConfig, timerState: 'stopped' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey('Escape');

      expect(config.onEndSession).not.toHaveBeenCalled();
    });
  });

  describe('N key - new session', () => {
    it('should call onStart when timer is stopped', () => {
      const config = { ...defaultConfig, timerState: 'stopped' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey('n');

      expect(config.onStart).toHaveBeenCalledTimes(1);
    });

    it('should call onStartNewSession when break is complete', () => {
      const config = { ...defaultConfig, timerState: 'break-complete' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey('n');

      expect(config.onStartNewSession).toHaveBeenCalledTimes(1);
    });

    it('should not trigger when timer is running', () => {
      const config = { ...defaultConfig, timerState: 'running' as const };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey('n');

      expect(config.onStart).not.toHaveBeenCalled();
      expect(config.onStartNewSession).not.toHaveBeenCalled();
    });
  });

  describe('H key - navigate to history', () => {
    it('should navigate to /history', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      pressKey('h');

      expect(mockPush).toHaveBeenCalledWith('/history');
    });
  });

  describe('? key - show help', () => {
    it('should call onShowHelp with ? key', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      pressKey('?');

      expect(defaultConfig.onShowHelp).toHaveBeenCalledTimes(1);
    });

    it('should call onShowHelp with / key (alternative)', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      pressKey('/');

      expect(defaultConfig.onShowHelp).toHaveBeenCalledTimes(1);
    });
  });

  describe('disabled state', () => {
    it('should not trigger any shortcuts when disabled', () => {
      const config = { ...defaultConfig, disabled: true };
      renderHook(() => useKeyboardShortcuts(config));

      pressKey(' ');
      pressKey('n');
      pressKey('Escape');
      pressKey('h');
      pressKey('?');

      expect(config.onStart).not.toHaveBeenCalled();
      expect(config.onEndSession).not.toHaveBeenCalled();
      expect(config.onShowHelp).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    });
  });

  describe('modifier keys', () => {
    it('should not trigger shortcuts with Cmd/Meta key', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      pressKey(' ', { metaKey: true });

      expect(defaultConfig.onStart).not.toHaveBeenCalled();
    });

    it('should not trigger shortcuts with Ctrl key', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      pressKey(' ', { ctrlKey: true });

      expect(defaultConfig.onStart).not.toHaveBeenCalled();
    });

    it('should not trigger shortcuts with Alt key', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      pressKey(' ', { altKey: true });

      expect(defaultConfig.onStart).not.toHaveBeenCalled();
    });
  });

  describe('input element handling', () => {
    it('should not trigger shortcuts when target is an input', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      // Create an input element and set it as the event target
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();

      const event = new KeyboardEvent('keydown', {
        key: ' ',
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: input });
      window.dispatchEvent(event);

      expect(defaultConfig.onStart).not.toHaveBeenCalled();

      document.body.removeChild(input);
    });

    it('should not trigger shortcuts when target is a textarea', () => {
      renderHook(() => useKeyboardShortcuts(defaultConfig));

      const textarea = document.createElement('textarea');
      document.body.appendChild(textarea);
      textarea.focus();

      const event = new KeyboardEvent('keydown', {
        key: ' ',
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: textarea });
      window.dispatchEvent(event);

      expect(defaultConfig.onStart).not.toHaveBeenCalled();

      document.body.removeChild(textarea);
    });
  });

  describe('cleanup', () => {
    it('should remove event listener on unmount', () => {
      const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

      const { unmount } = renderHook(() => useKeyboardShortcuts(defaultConfig));
      unmount();

      expect(removeEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

      removeEventListenerSpy.mockRestore();
    });
  });
});
