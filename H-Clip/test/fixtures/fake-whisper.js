'use strict';
// Stand-in for whisper-cli in app tests: reads the WAV length and writes a
// word-per-segment JSON like `whisper-cli -ml 1 -sow -oj`, with a script in
// Arabic, Iraqi and English spread over the audio. Prints progress lines.
const fs = require('node:fs');

const args = process.argv.slice(2);
const val = (k) => args[args.indexOf(k) + 1];
const wav = val('-f');
const outBase = val('-of');
const buf = fs.readFileSync(wav);
const bytes = buf.length - 44;
const seconds = Math.max(1, bytes / (16000 * 2));

const lines = [
  'Welcome back everyone to the show.',
  'Why do most people never save any money?',
  'The truth is simple, they spend first and save what is left!',
  'Here is the fix: pay yourself first, every single month.',
  'It changed my life completely in one year.',
  'ليش أغلب الناس ما يحوشون فلوس؟',
  'الحقيقة بسيطة، يصرفون أول شي وبعدين يحوشون الباقي.',
  'والله هاي أكبر غلطة سويتها بحياتي!',
  'شلونك گلبي، چا وين رايح هالصبح؟',
  'خليني اكلك السر، ادفع لنفسك أول شي كل شهر.',
  'And then we went to the store, it was a normal day.',
  'Nothing really happened after that.',
];
const words = [];
let i = 0;
while (words.length < Math.floor(seconds / 0.45)) {
  for (const w of lines[i % lines.length].split(' ')) words.push(w);
  i++;
}
const step = seconds / Math.max(1, words.length);
const transcription = words.map((w, k) => ({
  offsets: { from: Math.round(k * step * 1000), to: Math.round((k * step + step * 0.85) * 1000) },
  text: ` ${w}`,
}));
for (const p of [10, 35, 60, 85, 100]) process.stderr.write(`whisper_print_progress_callback: progress = ${p}%\n`);
fs.writeFileSync(`${outBase}.json`, JSON.stringify({ result: { language: 'ar' }, transcription }));
