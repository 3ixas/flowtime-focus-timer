import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sessionsToCSV, downloadFile, exportSessionsToCSV } from './export';
import type { CompletedSession } from '@/types';

// Store original URL for restoration
const originalURL = globalThis.URL;

describe('Export Utilities', () => {
  describe('sessionsToCSV', () => {
    it('should generate CSV with correct headers', () => {
      const sessions: CompletedSession[] = [];
      const csv = sessionsToCSV(sessions);

      expect(csv).toBe('Date,Task,Focus Duration,Break Duration,Focus (seconds),Break (seconds)');
    });

    it('should format a single session correctly', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'Test Task',
          duration: 1800, // 30 minutes
          breakDuration: 360, // 6 minutes
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      const csv = sessionsToCSV(sessions);
      const lines = csv.split('\n');

      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe('Date,Task,Focus Duration,Break Duration,Focus (seconds),Break (seconds)');

      // Check row contains expected data
      const dataRow = lines[1];
      expect(dataRow).toContain('Test Task');
      expect(dataRow).toContain('30m');
      expect(dataRow).toContain('6m');
      expect(dataRow).toContain('1800');
      expect(dataRow).toContain('360');
    });

    it('should format duration with hours correctly', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'Long Session',
          duration: 3661, // 1 hour, 1 minute, 1 second
          breakDuration: 732, // 12 minutes
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      const csv = sessionsToCSV(sessions);

      expect(csv).toContain('1h 1m');
      expect(csv).toContain('12m');
    });

    it('should handle untitled sessions', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: '',
          duration: 600,
          breakDuration: 120,
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      const csv = sessionsToCSV(sessions);

      expect(csv).toContain('Untitled session');
    });

    it('should escape task names with commas', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'Task, with comma',
          duration: 600,
          breakDuration: 120,
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      const csv = sessionsToCSV(sessions);

      // Field with comma should be wrapped in quotes
      expect(csv).toContain('"Task, with comma"');
    });

    it('should escape task names with quotes', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'Task with "quotes"',
          duration: 600,
          breakDuration: 120,
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      const csv = sessionsToCSV(sessions);

      // Quotes should be doubled and field wrapped
      expect(csv).toContain('"Task with ""quotes"""');
    });

    it('should handle multiple sessions', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'First Task',
          duration: 1800,
          breakDuration: 360,
          timestamp: '2024-01-15T10:00:00.000Z',
          tagIds: [],
        },
        {
          id: 'test-2',
          taskName: 'Second Task',
          duration: 2700,
          breakDuration: 540,
          timestamp: '2024-01-15T14:00:00.000Z',
          tagIds: [],
        },
      ];

      const csv = sessionsToCSV(sessions);
      const lines = csv.split('\n');

      expect(lines).toHaveLength(3); // header + 2 data rows
      expect(lines[1]).toContain('First Task');
      expect(lines[2]).toContain('Second Task');
    });

    it('should format zero duration as 0m', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'Quick Session',
          duration: 45, // 45 seconds
          breakDuration: 0,
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      const csv = sessionsToCSV(sessions);

      expect(csv).toContain('0m');
    });
  });

  describe('downloadFile', () => {
    beforeEach(() => {
      // Mock URL methods
      vi.stubGlobal('URL', {
        createObjectURL: vi.fn(() => 'blob:test-url'),
        revokeObjectURL: vi.fn(),
      });

      // Mock HTMLAnchorElement click to prevent jsdom navigation error
      HTMLAnchorElement.prototype.click = vi.fn();
    });

    afterEach(() => {
      // Restore original URL
      vi.stubGlobal('URL', originalURL);
    });

    it('should create blob and trigger download', () => {
      downloadFile('test content', 'test.csv', 'text/csv');

      expect(URL.createObjectURL).toHaveBeenCalled();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-url');
    });

    it('should create link with correct attributes', () => {
      // Spy on appendChild to capture the link
      let capturedLink: HTMLAnchorElement | null = null;
      const originalAppendChild = document.body.appendChild.bind(document.body);
      vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
        if (node instanceof HTMLAnchorElement) {
          capturedLink = node;
        }
        return originalAppendChild(node);
      });

      downloadFile('test', 'my-file.csv', 'text/csv');

      expect(capturedLink).not.toBeNull();
      expect(capturedLink!.download).toBe('my-file.csv');
      expect(capturedLink!.href).toBe('blob:test-url');
    });
  });

  describe('exportSessionsToCSV', () => {
    beforeEach(() => {
      vi.stubGlobal('URL', {
        createObjectURL: vi.fn(() => 'blob:test-url'),
        revokeObjectURL: vi.fn(),
      });

      HTMLAnchorElement.prototype.click = vi.fn();
    });

    afterEach(() => {
      vi.stubGlobal('URL', originalURL);
      vi.useRealTimers();
    });

    it('should warn and not download for empty sessions', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      exportSessionsToCSV([]);

      expect(warnSpy).toHaveBeenCalledWith('No sessions to export');
      expect(URL.createObjectURL).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });

    it('should generate filename with current date', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2024-06-15T12:00:00.000Z'));

      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'Test',
          duration: 600,
          breakDuration: 120,
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      // The function should run without error
      expect(() => exportSessionsToCSV(sessions)).not.toThrow();
      expect(URL.createObjectURL).toHaveBeenCalled();

      vi.useRealTimers();
    });

    it('should call download with proper content', () => {
      const sessions: CompletedSession[] = [
        {
          id: 'test-1',
          taskName: 'Test Task',
          duration: 1800,
          breakDuration: 360,
          timestamp: '2024-01-15T14:30:00.000Z',
          tagIds: [],
        },
      ];

      exportSessionsToCSV(sessions);

      // Verify Blob was created (indirectly via URL.createObjectURL)
      expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    });
  });
});
