/**
 * Generate PWA icons for Flowtime Focus Timer
 * Run with: node scripts/generate-icons.mjs
 */

import sharp from 'sharp';
import { mkdir } from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const publicDir = join(__dirname, '..', 'public', 'icons');

// Design system colors
const BACKGROUND = '#050506';
const ACCENT = '#5E6AD2';

// Generate SVG icon at a given size
function generateIconSVG(size) {
  const padding = Math.round(size * 0.15);
  const strokeWidth = Math.round(size * 0.06);
  const circleRadius = (size - padding * 2) / 2 - strokeWidth;
  const center = size / 2;

  // Clock hand positions
  const hourHandLength = circleRadius * 0.45;
  const minuteHandLength = circleRadius * 0.65;

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${size}" height="${size}" rx="${size * 0.2}" fill="${BACKGROUND}"/>

      <!-- Clock circle -->
      <circle
        cx="${center}"
        cy="${center}"
        r="${circleRadius}"
        fill="none"
        stroke="${ACCENT}"
        stroke-width="${strokeWidth}"
      />

      <!-- Hour hand (pointing to ~10 o'clock position) -->
      <line
        x1="${center}"
        y1="${center}"
        x2="${center - hourHandLength * 0.5}"
        y2="${center - hourHandLength * 0.866}"
        stroke="${ACCENT}"
        stroke-width="${strokeWidth}"
        stroke-linecap="round"
      />

      <!-- Minute hand (pointing to ~2 o'clock position) -->
      <line
        x1="${center}"
        y1="${center}"
        x2="${center + minuteHandLength * 0.5}"
        y2="${center - minuteHandLength * 0.866}"
        stroke="${ACCENT}"
        stroke-width="${strokeWidth}"
        stroke-linecap="round"
      />

      <!-- Center dot -->
      <circle
        cx="${center}"
        cy="${center}"
        r="${strokeWidth * 0.8}"
        fill="${ACCENT}"
      />
    </svg>
  `;
}

async function generateIcons() {
  // Ensure icons directory exists
  await mkdir(publicDir, { recursive: true });

  const sizes = [192, 512];

  for (const size of sizes) {
    const svg = generateIconSVG(size);
    const outputPath = join(publicDir, `icon-${size}x${size}.png`);

    await sharp(Buffer.from(svg))
      .png()
      .toFile(outputPath);

    console.log(`Generated: ${outputPath}`);
  }

  // Also generate Apple Touch Icon (180x180)
  const appleSvg = generateIconSVG(180);
  const appleOutputPath = join(publicDir, 'apple-touch-icon.png');
  await sharp(Buffer.from(appleSvg))
    .png()
    .toFile(appleOutputPath);
  console.log(`Generated: ${appleOutputPath}`);

  console.log('\nAll icons generated successfully!');
}

generateIcons().catch(console.error);
