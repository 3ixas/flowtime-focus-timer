/// <reference types="vitest/globals" />
import '@testing-library/jest-dom';
import { cleanup } from '@testing-library/react';
import { vi, beforeEach, afterEach } from 'vitest';

// Mock localStorage
const localStorageMock = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
  length: 0,
  key: vi.fn(),
};

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
});

// Reset mocks before each test
beforeEach(() => {
  vi.clearAllMocks();
  localStorageMock.getItem.mockReturnValue(null);
});

// Vitest runs this suite in a shared DOM process. Explicit cleanup ensures
// hooks remove global listeners before the next test begins.
afterEach(() => {
  cleanup();
});

// Mock crypto.randomUUID for session ID generation
Object.defineProperty(window, 'crypto', {
  value: {
    randomUUID: () => 'test-uuid-' + Math.random().toString(36).substr(2, 9),
  },
});
