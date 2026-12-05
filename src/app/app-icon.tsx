import { ImageResponse } from "next/og";

// The DESIGN.md `bg` and `focus` tokens (light): a warm sun on the day-light
// ground. The disc sits well inside the maskable safe zone (the central 80%).
const BG = "#ece9e4";
const FOCUS = "#d98a55";

export function appIcon(size: number) {
  const disc = Math.round(size * 0.46);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: BG,
        }}
      >
        <div style={{ width: disc, height: disc, borderRadius: "50%", background: FOCUS }} />
      </div>
    ),
    { width: size, height: size },
  );
}
