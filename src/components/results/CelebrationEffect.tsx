'use client';

import { ReactNode } from 'react';

interface CelebrationEffectProps {
  children: ReactNode;
}

/**
 * Wrapper component that adds a one-time celebration pulse/glow animation
 * Plays automatically on mount and respects prefers-reduced-motion
 */
export function CelebrationEffect({ children }: CelebrationEffectProps) {
  return (
    <div className="relative">
      {/* Animated glow ring - plays once on mount */}
      <div
        className="
          absolute inset-0 -z-10 rounded-3xl
          animate-celebrate-pulse
          motion-reduce:animate-none
        "
        aria-hidden="true"
      />

      {/* Content */}
      {children}
    </div>
  );
}
