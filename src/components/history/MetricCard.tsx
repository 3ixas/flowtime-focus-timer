'use client';

import type { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  /** Icon to display */
  icon: LucideIcon;
  /** Main value to display (large, prominent) */
  value: string;
  /** Label describing the metric */
  label: string;
  /** Optional subtitle for additional context */
  subtitle?: string;
}

/**
 * Reusable card for displaying a single metric
 * Used in the metrics dashboard for today's focus time and streak
 */
export function MetricCard({ icon: Icon, value, label, subtitle }: MetricCardProps) {
  return (
    <div className="bg-gradient-to-b from-white/[0.08] to-white/[0.02] border border-white/[0.06] rounded-2xl p-6 shadow-card">
      <div className="flex items-start gap-4">
        <div className="p-3 rounded-xl bg-accent/10">
          <Icon className="w-5 h-5 text-accent" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-foreground-muted mb-1">{label}</p>
          <p className="text-3xl font-semibold text-gradient-accent tabular-nums">
            {value}
          </p>
          {subtitle && (
            <p className="text-xs text-foreground-muted mt-1">{subtitle}</p>
          )}
        </div>
      </div>
    </div>
  );
}
