# H! Reframe

**تحط فيديو واحد، وتطلعلك نسخة جاهزة لكل منصة: يوتيوب، شورتس، تيك توك، ريلز، ستوري وأكثر. مجاني، بدون إعلانات، ويشتغل على حاسبتك بدون إنترنت.**

One video in, a ready version for every platform out: YouTube, Shorts, TikTok, Reels, Stories and more. Free, no ads, works offline on your computer.

<p>
  <img src="screenshots/1-ar-light.png" width="420" alt="H! Reframe in Arabic, light">
  <img src="screenshots/2-ar-dark.png" width="420" alt="H! Reframe in Arabic, dark">
</p>
<p>
  <img src="screenshots/3-ar-done.png" width="420" alt="Finished export">
  <img src="screenshots/4-en-light.png" width="420" alt="H! Reframe in English">
</p>

## شنو يسوي

كل منصة تريد الفيديو بشكل غير: يوتيوب عرضي، تيك توك وريلز طولي، المنشور 4:5. H! Reframe ياخذ فيديوك ويطلع كل النسخ مرة وحدة، بالقياس الصح لكل منصة.

- **7 منصات:** يوتيوب (1920×1080)، يوتيوب شورتس، تيك توك، ريلز إنستغرام، ستوري إنستغرام وفيسبوك (1080×1920)، منشور 4:5 (1080×1350)، ومربع (1080×1080).
- **3 طرق للتأطير:** خلفية مضببة من نفس الفيديو، أو تكبير وقص وانت تحدد شنو يبقى، أو الصورة كاملة بالنص ويه أشرطة سوده.
- **القص:** تحدد من وين يبدي ووين يخلص.
- **الستوري:** إذا الفيديو أطول من 60 ثانية، يقسمه لأجزاء كل جزء 60 ثانية.
- **الترجمة على الفيديو:** من ملف SRT أو VTT، بالعربي والإنكليزي، وتختار حجم الخط. ويگدر يحفظلك ملف SRT ويه كل فيديو.
- **صورة الغلاف:** صورة لكل شكل، ويه عنوان تكتبه إذا تريد.
- **معاينة مباشرة** لأي منصة وأي لحظة قبل ما تطلّع.
- **عربي وإنكليزي،** فاتح وداكن.

## التنزيل

نزّل الملف المناسب لجهازك من [صفحة الإصدار](https://github.com/fighter9997/H-Apps/releases/tag/reframe-v1.0.0):

| الجهاز | الملف |
| --- | --- |
| ويندوز 10 و11 | `H-Reframe-1.0.0-win-x64.exe` |
| ماك M1 وما بعده (Apple silicon) | `H-Reframe-1.0.0-mac-arm64.dmg` |
| ماك Intel | `H-Reframe-1.0.0-mac-x64.dmg` |
| لينكس | `H-Reframe-1.0.0-linux-x86_64.AppImage` |

إذا ما تعرف نوع ماكك: افتح قائمة Apple ثم About This Mac. إذا مكتوب Chip وبعده Apple M، ناخذ `arm64`. إذا مكتوب Processor وبعده Intel، ناخذ `x64`.

### أول مرة تفتحه

التطبيق مجاني ومو موقّع بشهادة مدفوعة، فويندوز وماك يسألونك أول مرة. هذا طبيعي.

**ويندوز:** إذا طلعت شاشة زرگة مكتوب بيها "Windows protected your PC"، اضغط **More info** وبعدين **Run anyway**، وكمّل التثبيت.

**ماك:**
1. افتح ملف الـ `.dmg` واسحب H! Reframe لمجلد **Applications**.
2. افتح التطبيق. ماك راح يگول ما يگدر يتأكد منه، اضغط **Done** أو **OK**.
3. روح **System Settings** ثم **Privacy & Security**، انزل لتحت، واضغط **Open Anyway** جنب H! Reframe، وأكّد.

إذا گال إن التطبيق "damaged" (تالف)، افتح Terminal واكتب هذا السطر واضغط Enter، وبعدين افتحه مرة ثانية:

```
xattr -cr "/Applications/H! Reframe.app"
```

**لينكس:** خلّي الملف قابل للتشغيل (`chmod +x H-Reframe-1.0.0-linux-x86_64.AppImage`) وشغله. بعض نسخ Ubuntu تحتاج `libfuse2`.

## الخصوصية

H! Reframe يشتغل كله على حاسبتك. ما يرفع فيديوهاتك لأي مكان، ما يجمع أي بيانات، ما بيه إعلانات ولا علامة مائية، وما يحتاج إنترنت. الكود كله هنا، فأي واحد يگدر يتأكد بنفسه.

## For developers

An Electron app with a plain HTML/JS interface. Video work is done by the bundled ffmpeg and ffprobe; Arabic captions are drawn by libass with the bundled Noto Sans Arabic font.

- `src/core/`: presets, filter graphs, subtitle parsing and ASS output, job planning and running.
- `src/main/`: the Electron main process and preload bridge.
- `src/renderer/`: the interface.
- `test/unit/`, `test/integration/` (real ffmpeg exports, checked with ffprobe and pixel tests) and `test/e2e/` (Playwright drives the app).

### Build and test

```bash
npm ci
npm test                    # unit tests
npm run test:integration    # real video exports
npm run test:e2e            # drives the app (Linux needs xvfb-run)
npm run dist:linux          # or dist:win / dist:mac
```

`.github/workflows/reframe.yaml` at the repo root runs every test and builds the installers on Linux, Windows, macOS Apple silicon and macOS Intel, then runs the app tests again on the built app.

### License

GPL-3.0-or-later, because the bundled ffmpeg is a GPL build. The Noto Sans Arabic font is under the SIL Open Font License (`assets/fonts/OFL.txt`).
