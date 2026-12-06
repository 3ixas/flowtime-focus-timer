// WCAG 2.2 AA contrast for the DESIGN.md tokens, using the colours the app
// ships in src/app/globals.css: text 4.5:1 (1.4.3) and control outlines 3:1
// (1.4.11), on every ground including the day-light gradients at and between
// their stops.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Scheme = "light" | "dark";
type Tokens = Record<string, string>;

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

function block(source: string, opener: RegExp): string {
  const start = source.search(opener);
  if (start < 0) throw new Error(`No block matching ${opener}`);
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Unclosed block ${opener}`);
}

function readTokens(scope: string): Tokens {
  const tokens: Tokens = {};
  for (const [, name, value] of scope.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    tokens[name] = value.trim();
  }
  return tokens;
}

const darkBlock = block(css, /@media \(prefers-color-scheme: dark\)/);
const schemes: Record<Scheme, Tokens> = {
  light: readTokens(block(css, /:root\s*\{/)),
  dark: readTokens(darkBlock),
};

type RGB = [number, number, number];

function rgb(hex: string): RGB {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`Not a 6-digit hex colour: ${hex}`);
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: RGB): number {
  const [R, G, B] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: RGB, b: RGB, t: number): RGB =>
  [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;

/** Colours along a path of stops, sampled every tenth of the way. */
function along(stops: RGB[]): RGB[] {
  const out: RGB[] = [stops[0]];
  for (let i = 1; i < stops.length; i++) {
    for (let step = 1; step <= 10; step++) out.push(mix(stops[i - 1], stops[i], step / 10));
  }
  return out;
}

const TIMES = ["morning", "afternoon", "evening", "night"] as const;
const POSITIONS = ["top", "middle", "bottom"] as const;
// The order local time moves through the stops, round to the next morning.
const CYCLE = [...TIMES, TIMES[0]];

/** Every colour a timer screen's ground can take in one scheme. */
function dayLight(tokens: Tokens): { label: string; colour: RGB }[] {
  const at = (name: string) => rgb(tokens[name]);
  const grounds: { label: string; colour: RGB }[] = [];
  // Within each stop's gradient, top to middle to bottom.
  for (const time of TIMES) {
    along(POSITIONS.map((p) => at(`daylight-${time}-${p}`))).forEach((colour, j) =>
      grounds.push({ label: `${time} gradient #${j}`, colour }),
    );
  }
  // Between stops as local time moves, at each of the three positions.
  for (const p of POSITIONS) {
    along(CYCLE.map((time) => at(`daylight-${time}-${p}`))).forEach((colour, j) =>
      grounds.push({ label: `${p}, through the day #${j}`, colour }),
    );
  }
  // Mac: from bg at the top edge to the tint, at every tint the day passes through.
  along(CYCLE.map((time) => at(`daylight-mac-${time}`))).forEach((tint, i) =>
    along([at("bg"), tint]).forEach((colour, j) =>
      grounds.push({ label: `Mac tint #${i}, #${j}`, colour }),
    ),
  );
  return grounds;
}

const TEXT = 4.5;
const CONTROL = 3;

describe.each(["light", "dark"] as const)("%s scheme", (scheme) => {
  const tokens = schemes[scheme];
  const c = (name: string) => rgb(tokens[name]);

  it("defines every DESIGN.md token as a hex colour", () => {
    const names = [
      "bg", "surface", "ink", "on-ink", "muted", "line", "control", "focus",
      "focus-ink", "focus-tint", "break", "break-tint", "h0", "h1", "h2", "h3", "h4",
      ...TIMES.flatMap((time) => [
        ...POSITIONS.map((p) => `daylight-${time}-${p}`),
        `daylight-mac-${time}`,
      ]),
    ];
    for (const name of names) expect(() => c(name), name).not.toThrow();
  });

  it.each([
    ["ink", "bg"],
    ["ink", "surface"],
    ["ink", "focus-tint"],
    ["ink", "break-tint"],
    ["muted", "bg"],
    ["muted", "surface"],
    ["muted", "focus-tint"],
    ["muted", "break-tint"],
    ["focus-ink", "bg"],
    ["focus-ink", "surface"],
    ["on-ink", "ink"],
  ])("%s text on %s reaches 4.5:1", (text, ground) => {
    expect(contrast(c(text), c(ground))).toBeGreaterThanOrEqual(TEXT);
  });

  it.each([["bg"], ["surface"]])("control outlines on %s reach 3:1", (ground) => {
    expect(contrast(c("control"), c(ground))).toBeGreaterThanOrEqual(CONTROL);
  });

  it("ink and muted text reach 4.5:1 everywhere on the day light", () => {
    const failures = dayLight(tokens).flatMap(({ label, colour }) =>
      ["ink", "muted"]
        .map((text) => ({ text, ratio: contrast(c(text), colour) }))
        .filter(({ ratio }) => ratio < TEXT)
        .map(({ text, ratio }) => `${text} on ${label}: ${ratio.toFixed(2)}`),
    );
    expect(failures).toEqual([]);
  });

  it("control outlines reach 3:1 everywhere on the day light", () => {
    const failures = dayLight(tokens)
      .map(({ label, colour }) => ({ label, ratio: contrast(c("control"), colour) }))
      .filter(({ ratio }) => ratio < CONTROL)
      .map(({ label, ratio }) => `${label}: ${ratio.toFixed(2)}`);
    expect(failures).toEqual([]);
  });
});

describe("contrast maths", () => {
  it("matches the WCAG reference values", () => {
    expect(contrast(rgb("#000000"), rgb("#ffffff"))).toBeCloseTo(21, 5);
    expect(contrast(rgb("#767676"), rgb("#ffffff"))).toBeCloseTo(4.54, 2);
  });
});
