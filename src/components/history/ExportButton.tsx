'use client';

import { useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Download } from 'lucide-react';
import { exportSessionsToCSV } from '@/lib/export';
import type { CompletedSession } from '@/types';

interface ExportButtonProps {
  sessions: CompletedSession[];
}

/**
 * Button to export session history to CSV
 * Disabled when no sessions exist
 */
export function ExportButton({ sessions }: ExportButtonProps) {
  const handleExport = useCallback(() => {
    exportSessionsToCSV(sessions);
  }, [sessions]);

  const hasData = sessions.length > 0;

  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={handleExport}
      disabled={!hasData}
      className="gap-2"
      title={hasData ? 'Export sessions to CSV' : 'No sessions to export'}
    >
      <Download className="w-4 h-4" />
      <span className="hidden sm:inline">Export CSV</span>
      <span className="sm:hidden">Export</span>
    </Button>
  );
}
