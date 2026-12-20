'use strict';

// Builds the ffmpeg video filter that turns any source into one output shape.
//   blur: whole picture in the middle, a blurred copy fills the empty space.
//   crop: fills the frame and cuts the sides (or top and bottom). focusX and
//         focusY (0 to 1) pick which part stays: 0.5 is the middle.
//   fit:  whole picture in the middle with plain bars.

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(1, Math.max(0, n));
}

function videoFilter({ width, height, framing = 'blur', focusX = 0.5, focusY = 0.5, barColor = 'black', fps }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width % 2 || height % 2) {
    throw new Error('width and height must be even integers');
  }
  const W = width;
  const H = height;
  const fx = clamp01(focusX).toFixed(4);
  const fy = clamp01(focusY).toFixed(4);
  const cover = `scale=${W}:${H}:force_original_aspect_ratio=increase:force_divisible_by=2`;
  const contain = `scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
  const tail = `setsar=1${fps ? `,fps=${fps}` : ''},format=yuv420p`;
  let chain;
  if (framing === 'crop') {
    chain = `[0:v]${cover},crop=${W}:${H}:x='(iw-${W})*${fx}':y='(ih-${H})*${fy}',${tail}[v]`;
  } else if (framing === 'fit') {
    if (!/^[a-zA-Z]+$|^0x[0-9a-fA-F]{6}$/.test(barColor)) throw new Error('bad bar color');
    chain = `[0:v]${contain},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${barColor},${tail}[v]`;
  } else if (framing === 'blur') {
    // Blur a quarter-size copy: same look, much faster.
    const bw = 2 * Math.round(W / 8);
    const bh = 2 * Math.round(H / 8);
    chain =
      `[0:v]split=2[bgsrc][fgsrc];` +
      `[bgsrc]scale=${bw}:${bh}:force_original_aspect_ratio=increase:force_divisible_by=2,` +
      `crop=${bw}:${bh},boxblur=12:3,scale=${W}:${H},setsar=1[bg];` +
      `[fgsrc]${contain},setsar=1[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,${tail}[v]`;
  } else {
    throw new Error(`Unknown framing: ${framing}`);
  }
  return chain;
}

module.exports = { videoFilter, clamp01 };
