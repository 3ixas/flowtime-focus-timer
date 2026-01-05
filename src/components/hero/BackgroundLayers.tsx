'use client';

/**
 * 4-layer background system per design system:
 * 1. Base radial gradient (top to bottom depth)
 * 2. Noise texture overlay
 * 3. Animated gradient blobs (ambient lighting)
 * 4. Grid overlay (technical precision)
 */
export function BackgroundLayers() {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {/* Layer 1: Base radial gradient */}
      <div
        className="absolute inset-0"
        style={{
          background: 'radial-gradient(ellipse at top, #0a0a0f 0%, #050506 50%, #020203 100%)',
        }}
      />

      {/* Layer 2: Noise texture */}
      <div
        className="absolute inset-0 opacity-[0.015]"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`,
        }}
      />

      {/* Layer 3: Animated gradient blobs */}
      <div className="absolute inset-0">
        {/* Primary blob - top center */}
        <div
          className="absolute -top-[200px] left-1/2 -translate-x-1/2 w-[900px] h-[1400px] rounded-full blur-[150px] animate-float-slow motion-reduce:animate-none"
          style={{
            background: 'radial-gradient(circle, rgba(94, 106, 210, 0.25) 0%, transparent 70%)',
          }}
        />

        {/* Secondary blob - left side */}
        <div
          className="absolute top-[20%] -left-[100px] w-[600px] h-[800px] rounded-full blur-[120px] animate-float-medium motion-reduce:animate-none"
          style={{
            background: 'radial-gradient(circle, rgba(139, 92, 246, 0.15) 0%, transparent 70%)',
            animationDelay: '-3s',
          }}
        />

        {/* Tertiary blob - right side */}
        <div
          className="absolute top-[40%] -right-[100px] w-[500px] h-[700px] rounded-full blur-[100px] animate-float-slow motion-reduce:animate-none"
          style={{
            background: 'radial-gradient(circle, rgba(99, 102, 241, 0.12) 0%, transparent 70%)',
            animationDelay: '-5s',
          }}
        />

        {/* Bottom accent - pulsing */}
        <div
          className="absolute bottom-[10%] left-1/2 -translate-x-1/2 w-[800px] h-[400px] rounded-full blur-[120px] animate-pulse-glow motion-reduce:animate-none"
          style={{
            background: 'radial-gradient(circle, rgba(94, 106, 210, 0.1) 0%, transparent 70%)',
          }}
        />
      </div>

      {/* Layer 4: Grid overlay */}
      <div
        className="absolute inset-0 opacity-[0.02]"
        style={{
          backgroundImage: `
            linear-gradient(rgba(255, 255, 255, 0.1) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255, 255, 255, 0.1) 1px, transparent 1px)
          `,
          backgroundSize: '64px 64px',
        }}
      />
    </div>
  );
}
