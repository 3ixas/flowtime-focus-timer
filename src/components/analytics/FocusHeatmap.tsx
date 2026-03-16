'use client';

import { useState, useMemo } from 'react';
import type { HeatmapDataPoint } from '@/lib/stats';
import { formatDurationShort } from '@/lib/stats';

interface FocusHeatmapProps {
  /** 2D array of weeks, each containing 7 days */
  weeks: HeatmapDataPoint[][];
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Get CSS class for intensity level
 */
function getIntensityClass(intensity: 0 | 1 | 2 | 3 | 4): string {
  switch (intensity) {
    case 0:
      return 'bg-[rgba(240,228,208,0.06)]';
    case 1:
      return 'bg-accent/25';
    case 2:
      return 'bg-accent/50';
    case 3:
      return 'bg-accent/75';
    case 4:
      return 'bg-accent';
    default:
      return 'bg-[rgba(240,228,208,0.06)]';
  }
}

/**
 * GitHub-style focus activity heatmap
 * Shows 52 weeks of data in a calendar grid with intensity colors
 */
export function FocusHeatmap({ weeks }: FocusHeatmapProps) {
  const [hoveredCell, setHoveredCell] = useState<{
    date: Date;
    duration: number;
    x: number;
    y: number;
  } | null>(null);

  // Calculate month labels for the top of the chart
  const monthLabels = useMemo(() => {
    const labels: { month: string; startWeek: number }[] = [];
    let currentMonth = -1;

    weeks.forEach((week, weekIndex) => {
      // Check the first day of each week for month changes
      const firstDay = week[0];
      if (firstDay) {
        const month = firstDay.date.getMonth();
        if (month !== currentMonth) {
          labels.push({
            month: MONTH_NAMES[month],
            startWeek: weekIndex,
          });
          currentMonth = month;
        }
      }
    });

    return labels;
  }, [weeks]);

  // Format tooltip date
  const formatDate = (date: Date): string => {
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <div className="bg-gradient-to-b from-[rgba(240,228,208,0.08)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-2xl p-6 shadow-card">
      <p className="text-sm text-foreground-muted mb-4">Focus Activity</p>

      {/* Scrollable container for the heatmap */}
      <div className="overflow-x-auto pb-2">
        <div className="inline-block min-w-full">
          {/* Month labels row */}
          <div className="flex mb-2" style={{ paddingLeft: '32px' }}>
            {monthLabels.map((label, index) => {
              // Calculate width based on weeks until next label
              const nextLabel = monthLabels[index + 1];
              const weeksSpan = nextLabel
                ? nextLabel.startWeek - label.startWeek
                : weeks.length - label.startWeek;

              return (
                <div
                  key={`${label.month}-${label.startWeek}`}
                  className="text-xs text-foreground-muted"
                  style={{
                    width: `${weeksSpan * 12}px`,
                    minWidth: `${weeksSpan * 12}px`,
                  }}
                >
                  {weeksSpan >= 3 ? label.month : ''}
                </div>
              );
            })}
          </div>

          {/* Grid container */}
          <div className="flex gap-0.5">
            {/* Day labels column */}
            <div
              className="flex flex-col justify-around pr-2"
              style={{ height: '84px' }}
            >
              {[1, 3, 5].map((dayIndex) => (
                <span
                  key={dayIndex}
                  className="text-xs text-foreground-muted leading-none"
                >
                  {DAY_LABELS[dayIndex]}
                </span>
              ))}
            </div>

            {/* Weeks grid */}
            <div className="flex gap-0.5">
              {weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="flex flex-col gap-0.5">
                  {week.map((day, dayIndex) => {
                    const isToday =
                      day.date.toDateString() === new Date().toDateString();

                    return (
                      <div
                        key={dayIndex}
                        className={`w-[10px] h-[10px] rounded-sm transition-all duration-150 ${getIntensityClass(day.intensity)} ${
                          isToday
                            ? 'ring-1 ring-accent ring-offset-1 ring-offset-[#16110D]'
                            : ''
                        } hover:ring-1 hover:ring-foreground/30`}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHoveredCell({
                            date: day.date,
                            duration: day.duration,
                            x: rect.left + rect.width / 2,
                            y: rect.top,
                          });
                        }}
                        onMouseLeave={() => setHoveredCell(null)}
                        role="gridcell"
                        aria-label={`${formatDate(day.date)}: ${formatDurationShort(day.duration) || 'No activity'}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Legend */}
          <div className="flex items-center justify-end gap-2 mt-4">
            <span className="text-xs text-foreground-muted">Less</span>
            {[0, 1, 2, 3, 4].map((intensity) => (
              <div
                key={intensity}
                className={`w-[10px] h-[10px] rounded-sm ${getIntensityClass(intensity as 0 | 1 | 2 | 3 | 4)}`}
              />
            ))}
            <span className="text-xs text-foreground-muted">More</span>
          </div>
        </div>
      </div>

      {/* Tooltip */}
      {hoveredCell && (
        <div
          className="fixed z-50 px-3 py-2 text-xs bg-[#1E160F] border border-foreground/10 rounded-lg shadow-lg pointer-events-none transform -translate-x-1/2 -translate-y-full"
          style={{
            left: hoveredCell.x,
            top: hoveredCell.y - 8,
          }}
        >
          <p className="font-medium text-foreground">
            {formatDurationShort(hoveredCell.duration) || 'No activity'}
          </p>
          <p className="text-foreground-muted">{formatDate(hoveredCell.date)}</p>
        </div>
      )}
    </div>
  );
}
