// How the wall panel fits whatever screen it is on.
//
// The card is designed in fixed pixels for the 1280x800 kiosk. Everywhere
// else the whole stage is laid out in a "logical" box of a different size and
// scaled to fill the screen, so every scene keeps its proportions:
//
//   landscape  logical box is at least 1280 x 740
//   portrait   logical box is at least  720 x 1100 and gets the `narrow` layout
//
// The kiosk itself (1280 wide, 700 or more tall) gets scale exactly 1 and
// `identity: true`, so nothing at all is applied to it and it renders exactly
// as it did before this existed.

const LAND_W = 1280;
const LAND_H = 740;
const PORT_W = 720;
const PORT_H = 1100;
// Anything shaped like the kiosk (this wide, at least this tall) is left at
// scale 1: that is the kiosk itself, plus laptops where a small zoom is more
// bother than help.
const KIOSK_W_MIN = 1200;
const KIOSK_W_MAX = 1400;
const KIOSK_H_MIN = 700;
const PORTRAIT_BELOW = 0.8; // width / height

export function computeFit(vw, vh) {
  if (!(vw > 0) || !(vh > 0)) return { scale: 1, width: vw, height: vh, narrow: false, identity: true };
  const portrait = vw / vh < PORTRAIT_BELOW;
  let scale = portrait ? Math.min(vw / PORT_W, vh / PORT_H) : Math.min(vw / LAND_W, vh / LAND_H);
  if (!portrait && vw >= KIOSK_W_MIN && vw <= KIOSK_W_MAX && vh >= KIOSK_H_MIN) scale = 1;
  const identity = Math.abs(scale - 1) < 0.005;
  if (identity) scale = 1;
  return { scale, width: vw / scale, height: vh / scale, narrow: portrait, identity: identity && !portrait };
}
