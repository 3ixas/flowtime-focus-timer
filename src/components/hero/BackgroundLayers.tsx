'use client';

/**
 * 2-layer background system — Warm Depth:
 * 1. Warm radial gradient (subtle terracotta light source at top)
 * 2. Noise texture overlay (tactile grain adds warmth)
 */
export function BackgroundLayers() {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {/* Layer 1: Warm radial gradient */}
      <div
        className="absolute inset-0"
        style={{
          background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(196,131,90,0.12) 0%, transparent 70%), hsl(25 20% 8%)',
        }}
      />

      {/* Layer 2: Noise texture */}
      <div
        className="absolute inset-0 opacity-[0.020]"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`,
        }}
      />
    </div>
  );
}
