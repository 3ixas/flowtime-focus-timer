'use client';

import { Button } from '@/components/ui/button';
import { Play, Square } from 'lucide-react';
import type { TimerState } from '@/types';

interface TimerControlsProps {
  timerState: TimerState;
  onStart: () => void;
  onStop: () => void;
}

export function TimerControls({ timerState, onStart, onStop }: TimerControlsProps) {
  const isRunning = timerState === 'running';

  return (
    <div className="flex flex-col sm:flex-row items-center gap-3">
      {isRunning ? (
        <Button
          variant="secondary"
          size="lg"
          onClick={onStop}
          className="min-w-[180px]"
        >
          <Square className="w-4 h-4 mr-2" />
          End Session
        </Button>
      ) : (
        <Button
          size="lg"
          onClick={onStart}
          className="min-w-[200px]"
        >
          <Play className="w-4 h-4 mr-2" />
          Start Focus Session
        </Button>
      )}
    </div>
  );
}
