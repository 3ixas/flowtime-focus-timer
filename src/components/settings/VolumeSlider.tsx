'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Volume2, VolumeX, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getAudioVolume, setAudioVolume } from '@/lib/storage';

const AUDIO_FILE_PATH = '/audio/break-complete.mp3';

/**
 * Volume slider component for adjusting break chime volume
 * Includes preview button to test current volume setting
 */
export function VolumeSlider() {
  const [volume, setVolume] = useState(70);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);

  // Load saved volume on mount
  useEffect(() => {
    setVolume(getAudioVolume());
  }, []);

  // Get or create audio context
  const getAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;

    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      audioContextRef.current = new (window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      audioBufferRef.current = null;
    }

    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }

    return audioContextRef.current;
  }, []);

  // Load audio file
  const loadAudioFile = useCallback(async (ctx: AudioContext): Promise<AudioBuffer | null> => {
    if (audioBufferRef.current) {
      return audioBufferRef.current;
    }

    try {
      const response = await fetch(AUDIO_FILE_PATH);
      if (!response.ok) return null;
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      audioBufferRef.current = audioBuffer;
      return audioBuffer;
    } catch {
      return null;
    }
  }, []);

  // Play preview at current volume
  const playPreview = useCallback(async () => {
    if (isPlaying) return;

    const ctx = getAudioContext();
    if (!ctx) return;

    setIsPlaying(true);

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const buffer = await loadAudioFile(ctx);
    if (buffer) {
      const source = ctx.createBufferSource();
      const gainNode = ctx.createGain();

      source.buffer = buffer;
      // Convert 0-100 to 0-1 range
      gainNode.gain.setValueAtTime(volume / 100, ctx.currentTime);

      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.start(0);

      // Reset playing state when audio finishes
      source.onended = () => setIsPlaying(false);
    } else {
      // Fallback: synthesized chime
      playSynthesizedPreview(ctx, volume / 100);
      setTimeout(() => setIsPlaying(false), 1500);
    }
  }, [volume, isPlaying, getAudioContext, loadAudioFile]);

  // Handle volume change
  const handleVolumeChange = (newVolume: number) => {
    setVolume(newVolume);
    setAudioVolume(newVolume);
  };

  // Cleanup
  useEffect(() => {
    return () => {
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  const isMuted = volume === 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <label
          htmlFor="volume-slider"
          className="text-sm font-medium text-foreground"
        >
          Break Chime Volume
        </label>
        <span className="text-sm text-foreground-muted tabular-nums">
          {volume}%
        </span>
      </div>

      <div className="flex items-center gap-3">
        {/* Mute/Volume icon */}
        <div className="w-5 flex justify-center">
          {isMuted ? (
            <VolumeX className="w-5 h-5 text-foreground-muted" aria-hidden="true" />
          ) : (
            <Volume2 className="w-5 h-5 text-foreground-muted" aria-hidden="true" />
          )}
        </div>

        {/* Slider */}
        <input
          id="volume-slider"
          type="range"
          min="0"
          max="100"
          step="5"
          value={volume}
          onChange={(e) => handleVolumeChange(Number(e.target.value))}
          className="flex-1 h-2 rounded-full appearance-none cursor-pointer
            bg-surface
            [&::-webkit-slider-thumb]:appearance-none
            [&::-webkit-slider-thumb]:w-4
            [&::-webkit-slider-thumb]:h-4
            [&::-webkit-slider-thumb]:rounded-full
            [&::-webkit-slider-thumb]:bg-accent
            [&::-webkit-slider-thumb]:cursor-pointer
            [&::-webkit-slider-thumb]:transition-transform
            [&::-webkit-slider-thumb]:duration-200
            [&::-webkit-slider-thumb]:hover:scale-110
            [&::-moz-range-thumb]:w-4
            [&::-moz-range-thumb]:h-4
            [&::-moz-range-thumb]:rounded-full
            [&::-moz-range-thumb]:bg-accent
            [&::-moz-range-thumb]:border-0
            [&::-moz-range-thumb]:cursor-pointer"
          aria-label="Break chime volume"
        />

        {/* Preview button */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={playPreview}
          disabled={isPlaying || isMuted}
          className="text-foreground-muted hover:text-foreground"
          aria-label="Preview break chime sound"
        >
          <Play className="w-4 h-4" aria-hidden="true" />
        </Button>
      </div>

      <p className="text-xs text-foreground-muted">
        {isMuted
          ? 'Sound is muted. Increase volume to hear the break chime.'
          : 'Click play to preview the break chime at this volume.'}
      </p>
    </div>
  );
}

/**
 * Synthesized fallback chime for when MP3 is unavailable
 */
function playSynthesizedPreview(ctx: AudioContext, volume: number): void {
  const now = ctx.currentTime;

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc1.frequency.setValueAtTime(659.25, now); // E5
  osc2.frequency.setValueAtTime(1318.51, now); // E6

  osc1.type = 'sine';
  osc2.type = 'sine';

  // Scale envelope by volume
  gainNode.gain.setValueAtTime(0, now);
  gainNode.gain.linearRampToValueAtTime(0.3 * volume, now + 0.01);
  gainNode.gain.exponentialRampToValueAtTime(0.01, now + 1.5);

  osc1.connect(gainNode);
  osc2.connect(gainNode);
  gainNode.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + 1.5);
  osc2.stop(now + 1.5);
}
