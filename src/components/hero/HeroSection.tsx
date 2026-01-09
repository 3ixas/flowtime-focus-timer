'use client';

import { useCallback, useState, useRef } from 'react';
import { useTimer } from '@/hooks/useTimer';
import { useAudioChime } from '@/hooks/useAudioChime';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useNotifications } from '@/hooks/useNotifications';
import { TimerDisplay } from '@/components/timer/TimerDisplay';
import { TimerControls } from '@/components/timer/TimerControls';
import { TaskNameInput } from '@/components/timer/TaskNameInput';
import { BreakResultsScreen } from '@/components/results/BreakResultsScreen';
import { BreakTimerScreen } from '@/components/break/BreakTimerScreen';
import { BreakCompleteScreen } from '@/components/break/BreakCompleteScreen';
import { AudioToggle } from '@/components/break/AudioToggle';
import { SessionRecoveryModal } from '@/components/recovery/SessionRecoveryModal';
import { ShortcutsModal } from '@/components/shortcuts/ShortcutsModal';
import { TagPicker } from '@/components/tags';

export function HeroSection() {
  const [showShortcuts, setShowShortcuts] = useState(false);
  const { playChime, isMuted, toggleMute, unlockAudio } = useAudioChime();
  const { requestPermission, showNotification, permission } = useNotifications();

  // Track if we've already requested notification permission
  const hasRequestedPermission = useRef(false);

  // Callback for when break timer completes
  const handleBreakComplete = useCallback(() => {
    playChime();
    showNotification('Break Complete!', {
      body: 'Time to focus again. You\'ve got this! 💪',
      tag: 'break-complete', // Prevents duplicate notifications
    });
  }, [playChime, showNotification]);

  const {
    elapsedSeconds,
    timerState,
    taskName,
    tags,
    notes,
    breakCalculation,
    breakRemainingSeconds,
    needsRecovery,
    recoveryInfo,
    start,
    endSession,
    setTaskName,
    setTags,
    setNotes,
    updateFocusDuration,
    startBreak,
    skipBreak,
    startNewSession,
    reset,
    resumeSession,
    endRecoveredSession,
    discardSession,
  } = useTimer({ onBreakComplete: handleBreakComplete });

  // Unlock audio on first user interaction (for Safari)
  // Also request notification permission on first break (non-intrusive timing)
  // NOTE: All hooks must be called before any conditional returns (Rules of Hooks)
  const handleStartBreak = useCallback(() => {
    unlockAudio();

    // Request notification permission on first break start (if not already asked)
    if (!hasRequestedPermission.current && permission === 'default') {
      hasRequestedPermission.current = true;
      requestPermission(); // Fire and forget - don't block the break
    }

    startBreak();
  }, [unlockAudio, startBreak, permission, requestPermission]);

  const isRunning = timerState === 'running';
  const showResults = timerState === 'results';
  const showBreak = timerState === 'break';
  const showBreakComplete = timerState === 'break-complete';

  // Keyboard shortcuts - disabled during recovery modal
  // Space progresses through: stopped → running → results → break → break-complete → stopped
  useKeyboardShortcuts({
    onStart: start,
    onEndSession: endSession,
    onStartNewSession: startNewSession,
    onStartBreak: handleStartBreak,
    onSkipBreak: skipBreak,
    onShowHelp: () => setShowShortcuts(true),
    timerState,
    disabled: needsRecovery,
  });

  // Show recovery modal if there's a session to recover
  if (needsRecovery && recoveryInfo) {
    return (
      <SessionRecoveryModal
        recoveryInfo={recoveryInfo}
        onResume={resumeSession}
        onEnd={endRecoveredSession}
        onDiscard={discardSession}
      />
    );
  }

  // Show results screen after ending a focus session
  if (showResults && breakCalculation) {
    return (
      <section className="min-h-screen flex flex-col items-center justify-center px-4 py-20 relative">
        <div className="w-full max-w-4xl mx-auto">
          <BreakResultsScreen
            taskName={taskName}
            breakCalculation={breakCalculation}
            notes={notes}
            onNotesChange={setNotes}
            onStartBreak={handleStartBreak}
            onUpdateDuration={updateFocusDuration}
          />
        </div>
      </section>
    );
  }

  // Show break countdown timer
  if (showBreak) {
    return (
      <section className="min-h-screen flex flex-col items-center justify-center px-4 py-20 relative">
        {/* Audio toggle in top right */}
        <div className="absolute top-4 right-4">
          <AudioToggle isMuted={isMuted} onToggle={toggleMute} />
        </div>
        <div className="w-full max-w-4xl mx-auto">
          <BreakTimerScreen
            remainingSeconds={breakRemainingSeconds}
            onSkipBreak={skipBreak}
          />
        </div>
      </section>
    );
  }

  // Show break complete screen
  if (showBreakComplete) {
    return (
      <section className="min-h-screen flex flex-col items-center justify-center px-4 py-20 relative">
        <div className="w-full max-w-4xl mx-auto">
          <BreakCompleteScreen
            onStartNewSession={startNewSession}
            onReset={reset}
          />
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="min-h-screen flex flex-col items-center justify-center px-4 py-20">
        <div className="w-full max-w-4xl mx-auto flex flex-col items-center gap-8">
          {/* Tagline - hidden when running for minimal distraction */}
          {!isRunning && (
            <p className="text-lg sm:text-xl text-foreground-muted text-center max-w-md animate-in fade-in duration-500">
              Work until you lose focus. Break in proportion. Stay in flow.
            </p>
          )}

          {/* Timer Display */}
          <div className="my-4 sm:my-8">
            <TimerDisplay seconds={elapsedSeconds} isRunning={isRunning} />
          </div>

          {/* Task Name Input & Tag Picker - shown when running */}
          {isRunning && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300 flex flex-col gap-3">
              <TaskNameInput
                value={taskName}
                onChange={setTaskName}
              />
              <TagPicker
                selectedTagIds={tags}
                onChange={setTags}
              />
            </div>
          )}

          {/* Timer Controls */}
          <div className="mt-4">
            <TimerControls
              timerState={timerState}
              onStart={start}
              onStop={endSession}
            />
          </div>

          {/* Screen reader announcement for timer state */}
          <div
            role="status"
            aria-live="polite"
            className="sr-only"
          >
            {isRunning
              ? `Focus session in progress. ${Math.floor(elapsedSeconds / 60)} minutes elapsed.`
              : 'Timer stopped. Ready to start a focus session.'
            }
          </div>
        </div>
      </section>

      {/* Keyboard shortcuts modal */}
      <ShortcutsModal
        open={showShortcuts}
        onOpenChange={setShowShortcuts}
      />
    </>
  );
}
