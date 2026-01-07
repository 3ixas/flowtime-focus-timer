import type { CompletedSession } from '@/types';

/**
 * Format duration in seconds to human-readable string
 * e.g., 3661 -> "1h 1m", 300 -> "5m", 45 -> "0m"
 */
function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

/**
 * Format ISO timestamp to readable date string
 * e.g., "2024-01-15T14:30:00.000Z" -> "Jan 15, 2024 2:30 PM"
 */
function formatDate(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Escape a CSV field value
 * - Wrap in quotes if contains comma, quote, or newline
 * - Double any quotes inside the value
 */
function escapeCSVField(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Convert sessions array to CSV string
 */
export function sessionsToCSV(sessions: CompletedSession[]): string {
  // CSV header
  const headers = ['Date', 'Task', 'Focus Duration', 'Break Duration', 'Focus (seconds)', 'Break (seconds)'];

  // CSV rows
  const rows = sessions.map((session) => [
    escapeCSVField(formatDate(session.timestamp)),
    escapeCSVField(session.taskName || 'Untitled session'),
    escapeCSVField(formatDuration(session.duration)),
    escapeCSVField(formatDuration(session.breakDuration)),
    session.duration.toString(),
    session.breakDuration.toString(),
  ]);

  // Combine header and rows
  const csvContent = [
    headers.join(','),
    ...rows.map((row) => row.join(',')),
  ].join('\n');

  return csvContent;
}

/**
 * Trigger a file download in the browser
 */
export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;

  // Append to body, click, and remove
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Clean up the URL object
  URL.revokeObjectURL(url);
}

/**
 * Export sessions to CSV and trigger download
 */
export function exportSessionsToCSV(sessions: CompletedSession[]): void {
  if (sessions.length === 0) {
    console.warn('No sessions to export');
    return;
  }

  const csvContent = sessionsToCSV(sessions);
  const date = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  const filename = `flowtime-sessions-${date}.csv`;

  downloadFile(csvContent, filename, 'text/csv;charset=utf-8;');
}
