'use client';

import { useState } from 'react';
import type { WeeklyDataPoint } from '@/types';
import { formatDurationShort } from '@/lib/stats';

interface WeeklyChartProps {
  /** Array of 7 data points (Mon-Sun) */
  data: WeeklyDataPoint[];
}

/**
 * Weekly focus time bar chart
 * Displays Mon-Sun with proportional bar heights and hover tooltips
 */
export function WeeklyChart({ data }: WeeklyChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  // Find max for scaling (minimum 1 to avoid division by zero)
  const maxDuration = Math.max(...data.map((d) => d.duration), 1);

  // Check if today is in this week's data
  const todayStr = new Date().toDateString();

  return (
    <div
      className="bg-gradient-to-b from-[rgba(240,228,208,0.08)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-2xl p-6 shadow-card"
      role="img"
      aria-label="Weekly focus time chart showing Monday through Sunday"
    >
      <p className="text-sm text-foreground-muted mb-4">This Week</p>

      {/* Chart container */}
      <div className="flex items-end justify-between gap-2 h-32">
        {data.map((point, index) => {
          const heightPercent = (point.duration / maxDuration) * 100;
          const isToday = point.date.toDateString() === todayStr;
          const isHovered = hoveredIndex === index;
          const hasData = point.duration > 0;

          return (
            <div
              key={point.day}
              className="flex-1 flex flex-col items-center gap-2"
              onMouseEnter={() => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {/* Tooltip */}
              <div
                className={`text-xs tabular-nums transition-opacity duration-200 ${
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
                  className={`w-full max-w-[28px] rounded-t-md transition-all duration-300 ease-expo-out motion-reduce:transition-none ${
                    hasData
                      ? 'bg-gradient-to-t from-accent/60 to-accent'
                      : 'bg-[rgba(240,228,208,0.06)]'
                  } ${isToday ? 'ring-2 ring-accent/30 ring-offset-1 ring-offset-transparent' : ''}`}
                  style={{
                    height: hasData ? `${Math.max(heightPercent, 8)}%` : '4px',
                  }}
                  role="presentation"
                  aria-label={`${point.day}: ${formatDurationShort(point.duration) || '0 minutes'}`}
                />
              </div>

              {/* Day label */}
              <span
                className={`text-xs ${
                  isToday ? 'text-accent font-medium' : 'text-foreground-muted'
                }`}
              >
                {point.day}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
