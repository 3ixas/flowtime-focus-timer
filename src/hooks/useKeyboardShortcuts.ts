'use client';

import { useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import type { TimerState } from '@/types';

/**
 * Keyboard shortcut configuration
 * Each shortcut maps a key to an action
 */
export interface KeyboardShortcutConfig {
  /** Start a new focus session */
  onStart?: () => void;
  /** End the current session */
  onEndSession?: () => void;
  /** Toggle timer (start if stopped, end if running) */
  onToggleTimer?: () => void;
  /** Show the keyboard shortcuts help modal */
  onShowHelp?: () => void;
  /** Start a new session (from break-complete state) */
  onStartNewSession?: () => void;
  /** Start the break timer (from results state) */
  onStartBreak?: () => void;
  /** Skip/end the break early (during break state) */
  onSkipBreak?: () => void;
  /** Current timer state to determine which shortcuts are active */
  timerState?: TimerState;
  /** Whether shortcuts should be disabled (e.g., during recovery modal) */
  disabled?: boolean;
}

/**
 * Shortcut definitions for display in help modal
 */
export const SHORTCUTS = [
  { key: 'Space', description: 'Progress through flow (start → end → break → done)', context: 'Timer' },
  { key: 'N', description: 'Start new session', context: 'Timer' },
  { key: 'Escape', description: 'End current session', context: 'Timer' },
  { key: 'H', description: 'Go to History page', context: 'Navigation' },
  { key: '?', description: 'Show keyboard shortcuts', context: 'Help' },
] as const;

/**
 * Check if the event target is an input element where we shouldn't capture shortcuts
 */
function isInputElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;

  const tagName = target.tagName.toLowerCase();
  const isInput = tagName === 'input' || tagName === 'textarea' || tagName === 'select';
  const isEditable = target.isContentEditable;

  return isInput || isEditable;
}

/**
 * Custom hook for handling global keyboard shortcuts
 *
 * Usage:
 * ```tsx
 * useKeyboardShortcuts({
 *   onStart: () => start(),
 *   onEndSession: () => endSession(),
 *   onShowHelp: () => setShowShortcuts(true),
 *   timerState,
 * });
 * ```
 */
export function useKeyboardShortcuts(config: KeyboardShortcutConfig) {
  const router = useRouter();

  const {
    onStart,
    onEndSession,
    onToggleTimer,
    onShowHelp,
    onStartNewSession,
    onStartBreak,
    onSkipBreak,
    timerState = 'stopped',
    disabled = false,
  } = config;

  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    // Don't handle shortcuts if disabled
    if (disabled) return;

    // Don't capture shortcuts when typing in input fields
    if (isInputElement(event.target)) return;

    // Don't capture if modifier keys are pressed (allow browser shortcuts)
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const key = event.key.toLowerCase();

    switch (key) {
      case ' ': // Space - Progress through the entire flow
        event.preventDefault(); // Prevent page scroll

        switch (timerState) {
          case 'stopped':
            onStart?.();
            break;
          case 'running':
            onEndSession?.();
            break;
          case 'results':
            onStartBreak?.();
            break;
          case 'break':
            onSkipBreak?.();
            break;
          case 'break-complete':
            onStartNewSession?.();
            break;
          default:
            onToggleTimer?.();
        }
        break;

      case 'escape': // Escape - End session (only when running)
        if (timerState === 'running') {
          event.preventDefault();
          onEndSession?.();
        }
        break;

      case 'n': // N - Start new session (from break-complete or stopped)
        if (timerState === 'break-complete' || timerState === 'stopped') {
          event.preventDefault();
          if (timerState === 'break-complete') {
            onStartNewSession?.();
          } else {
            onStart?.();
          }
        }
        break;

      case 'h': // H - Navigate to History
        event.preventDefault();
        router.push('/history');
        break;

      case '?': // ? - Show shortcuts help
      case '/': // / - Alternative for showing help
        event.preventDefault();
        onShowHelp?.();
        break;

      default:
        // No matching shortcut
        break;
    }
  }, [
    disabled,
    timerState,
    onStart,
    onEndSession,
    onToggleTimer,
    onShowHelp,
    onStartNewSession,
    onStartBreak,
    onSkipBreak,
    router,
  ]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);
}
