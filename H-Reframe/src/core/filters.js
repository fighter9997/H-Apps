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

// Phone HDR video (HLG on iPhone, PQ on many Android phones) shown as normal
// video looks grey and washed out. Turn it into normal (SDR, BT.709) colours.
// This is done in 32-bit float, the slowest step by far, so it runs on the
// picture once it is framed (never bigger than the output), not on the
// full-size 4K phone frame. A file may say it is HDR without saying which
// colours or matrix it uses; zscale cannot work then ("no path between
// colorspaces"), so assume BT.2020, which every HDR phone uses.
function toSdr(colors) {
  const c = colors || {};
  const pin = colors && !c.primaries ? ':pin=bt2020:p=bt2020' : '';
  const min = colors && !c.matrix ? ':min=bt2020nc:m=bt2020nc' : '';
  return `zscale=t=linear:npl=100${pin}${min},format=gbrpf32le,zscale=p=bt709,` +
    'tonemap=tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,';
}

function videoFilter({ width, height, framing = 'blur', focusX = 0.5, focusY = 0.5, barColor = 'black', fps, hdr = false, colors }) {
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
  const sdr = hdr ? toSdr(colors) : '';
  let chain;
  if (framing === 'crop') {
    chain = `[0:v]${cover},crop=${W}:${H}:x='(iw-${W})*${fx}':y='(ih-${H})*${fy}',${sdr}${tail}[v]`;
  } else if (framing === 'fit') {
    if (!/^[a-zA-Z]+$|^0x[0-9a-fA-F]{6}$/.test(barColor)) throw new Error('bad bar color');
    chain = `[0:v]${contain},${sdr}pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${barColor},${tail}[v]`;
  } else if (framing === 'blur') {
    // Blur a quarter-size copy: same look, much faster.
    const bw = 2 * Math.round(W / 8);
    const bh = 2 * Math.round(H / 8);
    // HDR: frame and convert once, then take the blurred copy from that.
    chain =
      (sdr ? `[0:v]${contain},${sdr}split=2[bgsrc][fgsrc];` : '[0:v]split=2[bgsrc][fgsrc];') +
      `[bgsrc]scale=${bw}:${bh}:force_original_aspect_ratio=increase:force_divisible_by=2,` +
      `crop=${bw}:${bh},boxblur=12:3,scale=${W}:${H},setsar=1[bg];` +
      `[fgsrc]${sdr ? '' : `${contain},`}setsar=1[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,${tail}[v]`;
  } else {
    throw new Error(`Unknown framing: ${framing}`);
  }
  return chain;
}

module.exports = { videoFilter, clamp01, toSdr };
