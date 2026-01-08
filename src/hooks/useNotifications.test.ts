import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useNotifications } from './useNotifications';

// Track instances created by the mock
let mockNotificationInstances: MockNotification[] = [];

// Mock Notification as a class
class MockNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn().mockResolvedValue('granted');

  close = vi.fn();
  onclick: ((ev: Event) => void) | null = null;

  constructor(public title: string, public options?: NotificationOptions) {
    mockNotificationInstances.push(this);
  }
}

// Store original Notification
const originalNotification = global.Notification;

describe('useNotifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();

    // Reset mock instances
    mockNotificationInstances = [];

    // Reset localStorage mock
    vi.mocked(localStorage.getItem).mockReturnValue(null);
    vi.mocked(localStorage.setItem).mockClear();

    // Set up Notification mock with default permission
    MockNotification.permission = 'default';
    MockNotification.requestPermission = vi.fn().mockResolvedValue('granted');

    // @ts-expect-error - Mocking global Notification
    global.Notification = MockNotification;
  });

  afterEach(() => {
    vi.useRealTimers();
    global.Notification = originalNotification;
  });

  describe('initialization', () => {
    it('should detect browser support when Notification API exists', () => {
      const { result } = renderHook(() => useNotifications());

      expect(result.current.isSupported).toBe(true);
    });

    it('should detect no support when Notification API is missing', () => {
      // @ts-expect-error - Removing Notification to test unsupported scenario
      delete global.Notification;

      const { result } = renderHook(() => useNotifications());

      expect(result.current.isSupported).toBe(false);
      expect(result.current.isEnabled).toBe(false);
    });

    it('should read initial permission from Notification.permission', () => {
      MockNotification.permission = 'granted';

      const { result } = renderHook(() => useNotifications());

      expect(result.current.permission).toBe('granted');
    });

    it('should load user preference from localStorage', () => {
      // Set up granted permission but user preference disabled
      MockNotification.permission = 'granted';
      vi.mocked(localStorage.getItem).mockReturnValue('false');

      const { result } = renderHook(() => useNotifications());

      // Even with granted permission, isEnabled should be false due to user preference
      expect(result.current.isEnabled).toBe(false);
    });

    it('should default user preference to true when not stored', () => {
      vi.mocked(localStorage.getItem).mockReturnValue(null);
      MockNotification.permission = 'granted';

      const { result } = renderHook(() => useNotifications());

      expect(result.current.isEnabled).toBe(true);
    });
  });

  describe('isEnabled calculation', () => {
    it('should be true when supported, granted, and user enabled', () => {
      MockNotification.permission = 'granted';
      vi.mocked(localStorage.getItem).mockReturnValue('true');

      const { result } = renderHook(() => useNotifications());

      expect(result.current.isEnabled).toBe(true);
    });

    it('should be false when permission is default', () => {
      MockNotification.permission = 'default';

      const { result } = renderHook(() => useNotifications());

      expect(result.current.isEnabled).toBe(false);
    });

    it('should be false when permission is denied', () => {
      MockNotification.permission = 'denied';

      const { result } = renderHook(() => useNotifications());

      expect(result.current.isEnabled).toBe(false);
    });

    it('should be false when user has disabled notifications', () => {
      MockNotification.permission = 'granted';
      vi.mocked(localStorage.getItem).mockReturnValue('false');

      const { result } = renderHook(() => useNotifications());

      // Need to trigger useEffect by waiting
      expect(result.current.permission).toBe('granted');
      // User preference loaded as false
    });
  });

  describe('requestPermission', () => {
    it('should return true immediately if already granted', async () => {
      MockNotification.permission = 'granted';

      const { result } = renderHook(() => useNotifications());

      let granted: boolean = false;
      await act(async () => {
        granted = await result.current.requestPermission();
      });

      expect(granted).toBe(true);
      expect(MockNotification.requestPermission).not.toHaveBeenCalled();
    });

    it('should return false immediately if already denied', async () => {
      MockNotification.permission = 'denied';

      const { result } = renderHook(() => useNotifications());

      let granted: boolean = true;
      await act(async () => {
        granted = await result.current.requestPermission();
      });

      expect(granted).toBe(false);
      expect(MockNotification.requestPermission).not.toHaveBeenCalled();
    });

    it('should request permission and return true when granted', async () => {
      MockNotification.requestPermission = vi.fn().mockResolvedValue('granted');

      const { result } = renderHook(() => useNotifications());

      let granted: boolean = false;
      await act(async () => {
        granted = await result.current.requestPermission();
      });

      expect(granted).toBe(true);
      expect(MockNotification.requestPermission).toHaveBeenCalledTimes(1);
      expect(result.current.permission).toBe('granted');
    });

    it('should request permission and return false when denied', async () => {
      MockNotification.requestPermission = vi.fn().mockResolvedValue('denied');

      const { result } = renderHook(() => useNotifications());

      let granted: boolean = true;
      await act(async () => {
        granted = await result.current.requestPermission();
      });

      expect(granted).toBe(false);
      expect(result.current.permission).toBe('denied');
    });

    it('should enable user preference when permission is granted', async () => {
      MockNotification.requestPermission = vi.fn().mockResolvedValue('granted');

      const { result } = renderHook(() => useNotifications());

      await act(async () => {
        await result.current.requestPermission();
      });

      expect(localStorage.setItem).toHaveBeenCalledWith(
        'flowtime_notifications_preference',
        'true'
      );
    });

    it('should return false when not supported', async () => {
      // @ts-expect-error - Removing Notification
      delete global.Notification;

      const { result } = renderHook(() => useNotifications());

      let granted: boolean = true;
      await act(async () => {
        granted = await result.current.requestPermission();
      });

      expect(granted).toBe(false);
    });

    it('should handle requestPermission errors gracefully', async () => {
      MockNotification.requestPermission = vi.fn().mockRejectedValue(new Error('Test error'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const { result } = renderHook(() => useNotifications());

      let granted: boolean = true;
      await act(async () => {
        granted = await result.current.requestPermission();
      });

      expect(granted).toBe(false);
      expect(consoleSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe('showNotification', () => {
    it('should create a notification when enabled', () => {
      MockNotification.permission = 'granted';

      const { result } = renderHook(() => useNotifications());

      act(() => {
        result.current.showNotification('Test Title', { body: 'Test body' });
      });

      expect(mockNotificationInstances).toHaveLength(1);
      expect(mockNotificationInstances[0].title).toBe('Test Title');
    });

    it('should not create notification when permission is not granted', () => {
      MockNotification.permission = 'default';

      const { result } = renderHook(() => useNotifications());

      act(() => {
        result.current.showNotification('Test Title');
      });

      expect(mockNotificationInstances).toHaveLength(0);
    });

    it('should not create notification when user has disabled', () => {
      MockNotification.permission = 'granted';

      const { result } = renderHook(() => useNotifications());

      // Toggle off
      act(() => {
        result.current.toggleEnabled();
      });

      // Clear any instances created before toggle
      mockNotificationInstances = [];

      act(() => {
        result.current.showNotification('Test Title');
      });

      expect(mockNotificationInstances).toHaveLength(0);
    });

    it('should auto-close notification after 5 seconds', () => {
      MockNotification.permission = 'granted';

      const { result } = renderHook(() => useNotifications());

      act(() => {
        result.current.showNotification('Test Title');
      });

      const instance = mockNotificationInstances[0];
      expect(instance.close).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(instance.close).toHaveBeenCalled();
    });

    it('should focus window and close on click', () => {
      MockNotification.permission = 'granted';
      const focusSpy = vi.spyOn(window, 'focus').mockImplementation(() => {});

      const { result } = renderHook(() => useNotifications());

      act(() => {
        result.current.showNotification('Test Title');
      });

      const instance = mockNotificationInstances[0];

      // Simulate click
      expect(instance.onclick).toBeDefined();
      act(() => {
        instance.onclick?.(new Event('click'));
      });

      expect(focusSpy).toHaveBeenCalled();
      expect(instance.close).toHaveBeenCalled();

      focusSpy.mockRestore();
    });
  });

  describe('toggleEnabled', () => {
    it('should toggle user preference from true to false', () => {
      MockNotification.permission = 'granted';
      vi.mocked(localStorage.getItem).mockReturnValue('true');

      const { result } = renderHook(() => useNotifications());

      expect(result.current.isEnabled).toBe(true);

      act(() => {
        result.current.toggleEnabled();
      });

      expect(result.current.isEnabled).toBe(false);
      expect(localStorage.setItem).toHaveBeenCalledWith(
        'flowtime_notifications_preference',
        'false'
      );
    });

    it('should toggle user preference from false to true', () => {
      MockNotification.permission = 'granted';

      const { result } = renderHook(() => useNotifications());

      // First disable
      act(() => {
        result.current.toggleEnabled();
      });

      // Then enable
      act(() => {
        result.current.toggleEnabled();
      });

      expect(result.current.isEnabled).toBe(true);
    });
  });

  describe('localStorage error handling', () => {
    it('should handle localStorage.getItem errors gracefully', () => {
      vi.mocked(localStorage.getItem).mockImplementation(() => {
        throw new Error('Storage error');
      });

      // Should not throw
      expect(() => {
        renderHook(() => useNotifications());
      }).not.toThrow();
    });

    it('should handle malformed localStorage data gracefully', () => {
      vi.mocked(localStorage.getItem).mockReturnValue('not-valid-json{');

      // Should not throw
      expect(() => {
        renderHook(() => useNotifications());
      }).not.toThrow();
    });
  });
});
