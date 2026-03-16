'use client';

import { Input } from '@/components/ui/input';
import { useCallback, type ChangeEvent } from 'react';

interface TaskNameInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function TaskNameInput({ value, onChange, disabled }: TaskNameInputProps) {
  const handleChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      onChange(e.target.value);
    },
    [onChange]
  );

  return (
    <div className="w-full max-w-md">
      <Input
        type="text"
        value={value}
        onChange={handleChange}
        disabled={disabled}
        placeholder="What are you working on?"
        className="bg-surface border-foreground/10 text-foreground placeholder:text-foreground-muted text-center h-12 rounded-xl focus:border-accent focus:ring-accent/20"
        aria-label="Task name"
        maxLength={100}
      />
    </div>
  );
}
