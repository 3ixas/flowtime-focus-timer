'use client';

import { useState } from 'react';
import type { ChartDataPoint } from '@/types';
import { formatDurationShort } from '@/lib/stats';
import type { TimeRange } from './TimeRangeToggle';

interface FocusChartProps {
  /** Array of data points to display */
  data: ChartDataPoint[];
  /** Current time range for display customization */
  timeRange: TimeRange;
}

/**
 * Focus time bar chart that adapts to different time ranges
 * Displays bars with proportional heights and hover tooltips
 */
export function FocusChart({ data, timeRange }: FocusChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  // Find max for scaling (minimum 1 to avoid division by zero)
  const maxDuration = Math.max(...data.map((d) => d.duration), 1);

  // Check if today is in the data (for highlighting)
  const todayStr = new Date().toDateString();

  // Get title based on time range
  const title =
    timeRange === 'week'
      ? 'This Week'
      : timeRange === 'month'
        ? 'Last 30 Days'
        : 'Last 12 Months';

  // Determine if we should show all labels or skip some (for dense data)
  const showAllLabels = data.length <= 12;
  const labelInterval = data.length > 20 ? 5 : data.length > 12 ? 2 : 1;

  return (
    <div
      className="bg-gradient-to-b from-white/[0.08] to-white/[0.02] border border-white/[0.06] rounded-2xl p-6 shadow-card"
      role="img"
      aria-label={`Focus time chart showing ${title.toLowerCase()}`}
    >
      <p className="text-sm text-foreground-muted mb-4">{title}</p>

      {/* Chart container */}
      <div
        className="flex items-end justify-between h-32"
        style={{ gap: data.length > 20 ? '1px' : '0.5rem' }}
      >
        {data.map((point, index) => {
          const heightPercent = (point.duration / maxDuration) * 100;
          const isToday = point.date.toDateString() === todayStr;
          const isCurrentMonth =
            timeRange === 'year' &&
            point.date.getMonth() === new Date().getMonth() &&
            point.date.getFullYear() === new Date().getFullYear();
          const isHovered = hoveredIndex === index;
          const hasData = point.duration > 0;
          const shouldHighlight = isToday || isCurrentMonth;
          const showLabel = showAllLabels || index % labelInterval === 0;

          return (
            <div
              key={index}
              className="flex-1 flex flex-col items-center gap-2"
              style={{ minWidth: data.length > 20 ? '4px' : undefined }}
              onMouseEnter={() => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {/* Tooltip */}
              <div
                className={`text-xs tabular-nums transition-opacity duration-200 whitespace-nowrap ${
                  isHovered ? 'opacity-100' : 'opacity-0'
                }`}
                aria-hidden={!isHovered}
              >
                <span className="text-foreground-muted">
                  {formatDurationShort(point.duration) || '0m'}
                </span>
              </div>

              {/* Bar container */}
              <div className="w-full h-20 flex items-end justify-center">
                <div
                  className={`w-full rounded-t-md transition-all duration-300 ease-expo-out motion-reduce:transition-none ${
                    hasData
                      ? 'bg-gradient-to-t from-accent/60 to-accent'
                      : 'bg-white/[0.06]'
                  } ${shouldHighlight ? 'ring-2 ring-accent/30 ring-offset-1 ring-offset-transparent' : ''}`}
                  style={{
                    height: hasData ? `${Math.max(heightPercent, 8)}%` : '4px',
                    maxWidth: data.length > 20 ? '12px' : '28px',
                  }}
                  role="presentation"
                  aria-label={`${point.label}: ${formatDurationShort(point.duration) || '0 minutes'}`}
                />
              </div>

              {/* Day label - hide some when dense */}
              {showLabel && (
                <span
                  className={`text-xs truncate ${
                    shouldHighlight
                      ? 'text-accent font-medium'
                      : 'text-foreground-muted'
                  }`}
                  style={{ maxWidth: data.length > 12 ? '24px' : undefined }}
                >
                  {point.label}
                </span>
              )}
              {!showLabel && <span className="text-xs">&nbsp;</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Get the start of the week (Monday at 00:00:00)
 */
function getStartOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}
