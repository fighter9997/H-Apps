'use strict';
// Makes test photos: colourful scenes, each one different.
const sharp = require('sharp');

function sceneSvg(seed, w = 1600, h = 1200) {
  let s = seed;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  let shapes = '';
  for (let i = 0; i < 14; i++) {
    const c = `rgb(${(r() * 255) | 0},${(r() * 255) | 0},${(r() * 255) | 0})`;
    shapes += r() < 0.5
      ? `<circle cx="${r() * w}" cy="${r() * h}" r="${50 + r() * 300}" fill="${c}"/>`
      : `<rect x="${r() * w}" y="${r() * h}" width="${100 + r() * 600}" height="${100 + r() * 500}" fill="${c}" transform="rotate(${r() * 90} ${w / 2} ${h / 2})"/>`;
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="rgb(${(r() * 255) | 0},90,140)"/><stop offset="1" stop-color="rgb(20,${(r() * 255) | 0},200)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${shapes}</svg>`);
}

async function scene(seed, w, h) {
  return sharp(sceneSvg(seed, w, h)).jpeg({ quality: 92 }).toBuffer();
}

module.exports = { scene, sceneSvg };
