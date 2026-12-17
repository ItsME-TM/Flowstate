/**
 * iPhone launch images (public/splash), drawn by scripts/generate-splash-images.py.
 * iOS only shows one whose size matches the phone exactly, so every screen shape needs its own.
 * Keep this list in sync with SPLASH_DEVICES in that script.
 */
const SPLASH_DEVICES: ReadonlyArray<readonly [width: number, height: number, ratio: number]> = [
  [440, 956, 3],
  [420, 912, 3],
  [402, 874, 3],
  [430, 932, 3],
  [393, 852, 3],
  [428, 926, 3],
  [390, 844, 3],
  [375, 812, 3],
  [414, 896, 3],
  [414, 896, 2],
  [414, 736, 3],
  [375, 667, 2],
  [320, 568, 2],
];

export const appleStartupImages = SPLASH_DEVICES.map(([width, height, ratio]) => ({
  url: `/splash/launch-${width * ratio}x${height * ratio}.png`,
  media:
    `(device-width: ${width}px) and (device-height: ${height}px) and ` +
    `(-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
}));
