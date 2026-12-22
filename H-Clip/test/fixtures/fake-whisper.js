'use strict';
// Stand-in for whisper-cli in app tests: reads the WAV length and writes a
// word-per-segment JSON like `whisper-cli -ml 1 -sow -oj`, with a script in
// Arabic, Iraqi and English spread over the audio. Prints progress lines.
const fs = require('node:fs');

const args = process.argv.slice(2);
const val = (k) => args[args.indexOf(k) + 1];
// Every -f file has its -of right after it, as the app passes them.
const pairs = [];
args.forEach((a, k) => {
  if (a === '-f') pairs.push({ wav: args[k + 1], out: args[k + 3] });
});

const lang = args.includes('-l') ? val('-l') : 'auto';
// A short podcast in the language asked for, so the clips look like real ones.
const SCRIPTS = {
  ar: [
    'هلو شلونكم، اليوم راح نحچي عن الفلوس.',
    'ليش أغلب الناس ما يحوشون فلوس؟',
    'الحقيقة بسيطة، يصرفون أول شي وبعدين يحوشون الباقي.',
    'والله هاي أكبر غلطة سويتها بحياتي!',
    'خليني اكلك السر: ادفع لنفسك أول شي كل شهر.',
    'حتى لو عشرة بالمية بس، المهم تبدي.',
    'أول سنة چنت أحوش خمسين ألف، هسه صارت عادة.',
    'شنو أصعب شي؟ إنك تگول لا للأشياء الصغيرة.',
    'گهوة كل يوم، طلبات أكل، اشتراكات ما تستخدمها.',
    'جمعهن على شهر وراح تنصدم بالرقم.',
    'سؤال ثاني وصلنا: شلون أبدي إذا راتبي صغير؟',
    'جوابي: ابدي بألف دينار، بس لا توگف.',
    'الفلوس مو بس أرقام، هي راحة بال.',
    'تعرف شنو الشي اللي غير تفكيري بالكامل؟',
    'جدي چان يگول: اللي ما يحسب، ينحسب عليه.',
    'من سمعتها، صرت أكتب كل مصروف بدفتر صغير.',
    'بعد ثلاث شهور، لگيت إني أصرف نص راتبي على أشياء ما أتذكرها.',
    'هذا الرقم صدمني، بس هو اللي خلاني أتغير.',
    'وبعدين رحنا للسوك، چان يوم عادي.',
    'ما صار شي مهم بعدها.',
  ],
  en: [
    'Welcome back everyone to the show.',
    'Why do most people never save any money?',
    'The truth is simple, they spend first and save what is left!',
    'Here is the fix: pay yourself first, every single month.',
    'Even ten percent is enough, the point is to start.',
    'In my first year I saved two thousand dollars, now it is a habit.',
    'What is the hardest part? Saying no to the small things.',
    'Coffee every day, food delivery, subscriptions you never use.',
    'Add them up for a month and the number will shock you.',
    'It changed my life completely in one year.',
    'Here is a question we got: how do I start on a small salary?',
    'My answer: start with one dollar a day, just do not stop.',
    'Money is not only numbers, it is peace of mind.',
    'Do you know what changed the way I think completely?',
    'My grandfather used to say: if you do not count it, it counts you.',
    'After that I wrote every purchase in a little notebook.',
    'Three months later I found half my salary went on things I could not remember.',
    'That number shocked me, and it is why I changed.',
    'And then we went to the store, it was a normal day.',
    'Nothing really happened after that.',
  ],
};
const lines = SCRIPTS[lang] || [...SCRIPTS.en.slice(0, 5), ...SCRIPTS.ar.slice(1, 5), ...SCRIPTS.en.slice(10)];
let said = 0;
for (const { wav, out } of pairs) {
  const bytes = fs.readFileSync(wav).length - 44;
  const seconds = Math.max(1, bytes / (16000 * 2));
  const words = [];
  let i = said;
  while (words.length < Math.floor(seconds / 0.45)) {
    for (const w of lines[i % lines.length].split(' ')) words.push(w);
    i++;
  }
  said = i;
  const step = seconds / Math.max(1, words.length);
  // Like -ojf: each word's tokens with how sure the model was; every 9th word is a doubtful one.
  const transcription = words.map((w, k) => ({
    offsets: { from: Math.round(k * step * 1000), to: Math.round((k * step + step * 0.85) * 1000) },
    text: ` ${w}`,
    tokens: [
      { text: '[_BEG_]', p: 0.99 },
      { text: ` ${w}`, p: (said * 31 + k) % 9 === 4 ? 0.31 : 0.93 },
    ],
  }));
  // Like the real engine on a piece under 30 s: no progress line, just time.
  if (process.env.H_FAKE_WHISPER_SILENT) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.H_FAKE_WHISPER_SILENT));
  else for (const p of [10, 35, 60, 85, 100]) process.stderr.write(`whisper_print_progress_callback: progress = ${p}%\n`);
  fs.writeFileSync(`${out}.json`, JSON.stringify({ result: { language: lang === 'auto' ? 'ar' : lang }, transcription }));
}
