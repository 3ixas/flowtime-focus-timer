'use client';

export type TimeRange = 'week' | 'month' | 'year';

interface TimeRangeToggleProps {
  /** Currently selected time range */
  value: TimeRange;
  /** Callback when time range changes */
  onChange: (range: TimeRange) => void;
}

const options: { value: TimeRange; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];

/**
 * Pill button group for selecting time range filter
 * Used above charts to switch between weekly, monthly, and all-time views
 */
export function TimeRangeToggle({ value, onChange }: TimeRangeToggleProps) {
  return (
    <div
      className="inline-flex rounded-lg bg-[rgba(240,228,208,0.04)] p-1"
      role="radiogroup"
      aria-label="Select time range"
    >
      {options.map((option) => {
        const isSelected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChange(option.value)}
            className={`
              px-3 py-1.5 text-sm font-medium rounded-md transition-all duration-200
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent
              ${
                isSelected
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-foreground-muted hover:text-foreground hover:bg-[rgba(240,228,208,0.04)]'
              }
            `}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
