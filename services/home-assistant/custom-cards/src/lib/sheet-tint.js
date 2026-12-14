// Colours for the pop-up sheets, so they sit in the screen behind them instead
// of a fixed blue-grey. Returns a map of CSS values for the stage, or null to
// keep the defaults:
//   bg     opaque-ish small-sheet background (browsers without backdrop blur)
//   glass  translucent small-sheet background, used with a blur of what is behind
//   full   full-screen sheet background
//   dim    the dimming layer behind a small sheet
//   shadow the small sheet's shadow and edge highlight
const mix = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
const rgb = (c) => `rgb(${c.join(",")})`;
const rgba = (c, a) => `rgba(${c.join(",")},${a})`;
const SHADOW = "0 30px 80px rgba(0,0,0,0.45), inset 0 0 0 1px rgba(255,255,255,0.14), inset 0 1px 0 rgba(255,255,255,0.22)";

// Static scene backgrounds: [top, middle, bottom] of their gradients.
const SCENES = {
  day: [[11, 31, 58], [18, 58, 94], [27, 90, 115]],
  morning: [[58, 29, 63], [138, 62, 85], [224, 149, 90]],
  outage: [[26, 18, 8], [43, 29, 12], [58, 38, 16]],
};

// `stops` (optional, day and morning only) are the live sky's three [r,g,b]
// colours, top to bottom, so a sheet matches the sky as it is now rather than
// the fixed gradient.
export function sheetTint(scene, palette, stops) {
  if (scene === "music" || scene === "browsing") {
    if (!palette || !palette.length) return null;
    const p = (i) => palette[i % palette.length];
    const stops = [mix(p(0), 0.34), mix(p(1), 0.46), mix(p(2), 0.58)];
    return {
      bg: rgba(mix(p(0), 0.42), 0.95),
      glass: rgba(mix(p(0), 0.5), 0.6),
      // The same soft colour glows as the artwork's fluid background.
      full: `radial-gradient(circle at 88% 6%, ${rgba(mix(p(1), 0.9), 0.5)} 0%, transparent 55%), `
        + `radial-gradient(circle at 6% 96%, ${rgba(mix(p(2), 0.9), 0.4)} 0%, transparent 55%), `
        + `linear-gradient(160deg, ${rgb(stops[0])} 0%, ${rgb(stops[1])} 100%)`,
      dim: "rgba(0,0,0,0.28)",
      shadow: SHADOW,
    };
  }
  const s = (scene === "day" || scene === "morning") && stops && stops.length === 3 ? stops.map((c) => c.map(Math.round)) : SCENES[scene];
  if (!s) return null;
  // The bright end of the morning gradient is dimmed so text stays readable.
  const g = scene === "morning" && !stops ? [s[0], mix(s[1], 0.75), mix(s[2], 0.5)] : s;
  return {
    bg: rgba(mix(g[1], 0.55), 0.95),
    glass: rgba(mix(g[1], 0.7), 0.62),
    full: `linear-gradient(160deg, ${rgb(g[0])} 0%, ${rgb(g[1])} 55%, ${rgb(g[2])} 100%)`,
    dim: "rgba(0,0,0,0.3)",
    shadow: SHADOW,
  };
}
