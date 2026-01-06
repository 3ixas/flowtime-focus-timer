'use client';

import { useTimer } from '@/hooks/useTimer';
import { TimerDisplay } from '@/components/timer/TimerDisplay';
import { TimerControls } from '@/components/timer/TimerControls';
import { TaskNameInput } from '@/components/timer/TaskNameInput';
import { BreakResultsScreen } from '@/components/results/BreakResultsScreen';

export function HeroSection() {
  const {
    elapsedSeconds,
    timerState,
    taskName,
    breakCalculation,
    start,
    endSession,
    setTaskName,
    updateFocusDuration,
    startBreak,
  } = useTimer();

  const isRunning = timerState === 'running';
  const showResults = timerState === 'results';

  // Show results screen after ending a focus session
  if (showResults && breakCalculation) {
    return (
      <section className="min-h-screen flex flex-col items-center justify-center px-4 py-20 relative">
        <div className="w-full max-w-4xl mx-auto">
          <BreakResultsScreen
            taskName={taskName}
            breakCalculation={breakCalculation}
            onStartBreak={startBreak}
            onUpdateDuration={updateFocusDuration}
          />
        </div>
      </section>
    );
  }

  return (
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

        {/* Task Name Input - shown when running */}
        {isRunning && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-300">
            <TaskNameInput
              value={taskName}
              onChange={setTaskName}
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
  );
}
