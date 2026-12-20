'use strict';

// Output targets. Sizes are the common upload sizes for each platform.
// maxSeconds is set only where the platform cuts the video (Stories), so the
// app splits the video into parts there instead of guessing other limits.
const PLATFORMS = [
  { id: 'youtube', file: 'YouTube', label: { en: 'YouTube', ar: 'يوتيوب' }, width: 1920, height: 1080, ratio: '16:9' },
  { id: 'shorts', file: 'YouTube Shorts', label: { en: 'YouTube Shorts', ar: 'شورتس يوتيوب' }, width: 1080, height: 1920, ratio: '9:16' },
  { id: 'tiktok', file: 'TikTok', label: { en: 'TikTok', ar: 'تيك توك' }, width: 1080, height: 1920, ratio: '9:16' },
  { id: 'reels', file: 'Instagram Reels', label: { en: 'Instagram Reels', ar: 'ريلز إنستغرام' }, width: 1080, height: 1920, ratio: '9:16' },
  { id: 'stories', file: 'Stories', label: { en: 'Instagram / Facebook Stories', ar: 'ستوري إنستغرام وفيسبوك' }, width: 1080, height: 1920, ratio: '9:16', maxSeconds: 60 },
  { id: 'feed', file: 'Feed 4x5', label: { en: 'Instagram / Facebook Feed', ar: 'منشور إنستغرام وفيسبوك' }, width: 1080, height: 1350, ratio: '4:5' },
  { id: 'square', file: 'Square', label: { en: 'Square (X, WhatsApp)', ar: 'مربع (إكس، واتساب)' }, width: 1080, height: 1080, ratio: '1:1' },
];

const FRAMING = ['blur', 'crop', 'fit'];

function getPlatform(id) {
  const p = PLATFORMS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown platform: ${id}`);
  return p;
}

// Caption box layout per shape. Vertical videos keep captions higher so the
// app buttons on TikTok, Reels and Shorts do not cover them.
function captionLayout(platform) {
  const { width, height } = platform;
  const vertical = height > width;
  const fontSize = Math.round(Math.min(width, height) * (vertical ? 0.095 : 0.075));
  const marginV = Math.round(height * (vertical ? 0.2 : 0.07));
  const marginH = Math.round(width * 0.08);
  return { fontSize, marginV, marginH, outline: Math.max(2, Math.round(fontSize / 16)) };
}

module.exports = { PLATFORMS, FRAMING, getPlatform, captionLayout };
