'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { getAudioVolume } from '@/lib/storage';

const MUTE_STORAGE_KEY = 'flowtime_audio_muted';
const AUDIO_FILE_PATH = '/audio/break-complete.mp3';

interface UseAudioChimeReturn {
  playChime: () => void;
  isMuted: boolean;
  toggleMute: () => void;
  isAudioUnlocked: boolean;
  unlockAudio: () => void;
}

/**
 * Creates a pleasant bell-like chime using Web Audio API synthesis
 * This provides a fallback when no audio file is available
 * @param audioContext - The Web Audio API context
 * @param volume - Volume level from 0 to 1 (defaults to 0.7)
 */
function createSynthesizedChime(audioContext: AudioContext, volume: number = 0.7): void {
  const now = audioContext.currentTime;

  // Create two oscillators for a richer sound (fundamental + harmonic)
  const osc1 = audioContext.createOscillator();
  const osc2 = audioContext.createOscillator();
  const gainNode = audioContext.createGain();

  // Bell-like frequencies (E5 and E6)
  osc1.frequency.setValueAtTime(659.25, now); // E5
  osc2.frequency.setValueAtTime(1318.51, now); // E6 (octave higher)

  osc1.type = 'sine';
  osc2.type = 'sine';

  // Volume envelope - quick attack, gradual decay (bell-like)
  // Scale by user's volume setting
  gainNode.gain.setValueAtTime(0, now);
  gainNode.gain.linearRampToValueAtTime(0.3 * volume, now + 0.01); // Quick attack
  gainNode.gain.exponentialRampToValueAtTime(0.01, now + 1.5); // Gradual decay

  // Connect the audio graph
  osc1.connect(gainNode);
  osc2.connect(gainNode);
  gainNode.connect(audioContext.destination);

  // Play for 1.5 seconds
  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + 1.5);
  osc2.stop(now + 1.5);
}

/**
 * Hook for managing break completion audio chime
 *
 * Handles:
 * - MP3 audio file playback (primary)
 * - Web Audio API synthesis (fallback)
 * - Safari autoplay restrictions (requires user interaction)
 * - Mute preference (persisted to localStorage)
 */
export function useAudioChime(): UseAudioChimeReturn {
  const [isMuted, setIsMuted] = useState(false);
  const [isAudioUnlocked, setIsAudioUnlocked] = useState(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const isLoadingRef = useRef(false);

  // Load mute preference from localStorage on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(MUTE_STORAGE_KEY);
      setIsMuted(stored === 'true');
    }
  }, []);

  // Create or resume audio context (handles Safari restrictions)
  const getAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;

    // Create new context if none exists or if the existing one is closed
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      audioContextRef.current = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      // Clear the cached audio buffer since it was decoded with the old context
      audioBufferRef.current = null;
    }

    // Resume if suspended (Safari suspends by default)
    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }

    return audioContextRef.current;
  }, []);

  // Load the MP3 file into an AudioBuffer
  const loadAudioFile = useCallback(async (ctx: AudioContext): Promise<AudioBuffer | null> => {
    // Return cached buffer if available
    if (audioBufferRef.current) {
      return audioBufferRef.current;
    }

    // Prevent multiple simultaneous loads
    if (isLoadingRef.current) {
      return null;
    }

    isLoadingRef.current = true;

    try {
      const response = await fetch(AUDIO_FILE_PATH);
      if (!response.ok) {
        throw new Error(`Failed to fetch audio: ${response.status}`);
      }
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      audioBufferRef.current = audioBuffer;
      return audioBuffer;
    } catch (error) {
      console.warn('Failed to load audio file, will use synthesized fallback:', error);
      return null;
    } finally {
      isLoadingRef.current = false;
    }
  }, []);

  // Preload the audio file on mount
  useEffect(() => {
    const ctx = getAudioContext();
    if (ctx) {
      loadAudioFile(ctx);
    }
  }, [getAudioContext, loadAudioFile]);

  // Unlock audio - call this on user interaction to enable audio on Safari
  const unlockAudio = useCallback(() => {
    const ctx = getAudioContext();
    if (ctx) {
      // Create a silent buffer and play it to unlock audio
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      setIsAudioUnlocked(true);
    }
  }, [getAudioContext]);

  // Play the MP3 buffer through Web Audio API
  const playAudioBuffer = useCallback((ctx: AudioContext, buffer: AudioBuffer, volume: number) => {
    const source = ctx.createBufferSource();
    const gainNode = ctx.createGain();

    source.buffer = buffer;
    gainNode.gain.setValueAtTime(volume, ctx.currentTime);

    source.connect(gainNode);
    gainNode.connect(ctx.destination);
    source.start(0);
  }, []);

  // Play the chime sound (MP3 with synthesized fallback)
  const playChime = useCallback(async () => {
    if (isMuted) return;

    const ctx = getAudioContext();
    if (!ctx) return;

    // Resume context if suspended
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Get user's volume setting (0-100) and convert to 0-1 range
    const volume = getAudioVolume() / 100;

    // Try to play the MP3 file first
    const buffer = await loadAudioFile(ctx);
    if (buffer) {
      playAudioBuffer(ctx, buffer, volume);
    } else {
      // Fall back to synthesized chime
      createSynthesizedChime(ctx, volume);
    }
  }, [isMuted, getAudioContext, loadAudioFile, playAudioBuffer]);

  // Toggle mute and persist to localStorage
  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const newValue = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem(MUTE_STORAGE_KEY, String(newValue));
      }
      return newValue;
    });
  }, []);

  // Cleanup audio context on unmount
  useEffect(() => {
    return () => {
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  return {
    playChime,
    isMuted,
    toggleMute,
    isAudioUnlocked,
    unlockAudio,
  };
}
