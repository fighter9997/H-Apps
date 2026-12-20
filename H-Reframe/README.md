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
- **3 طرق للتأطير:** خلفية مضببة من نفس الفيديو، أو تكبير وقص وانت تحدد شنو يبقى، أو أشرطة بلون تختاره.
- **القص:** تحدد من وين يبدي ووين يخلص.
- **الستوري:** إذا الفيديو أطول من 60 ثانية، يقسمه لأجزاء كل جزء 60 ثانية.
- **الترجمة على الفيديو:** من ملف SRT أو VTT، بالعربي والإنكليزي، وتختار حجم الخط. ويگدر يحفظلك ملف SRT ويه كل فيديو.
- **صورة الغلاف:** صورة لكل شكل، ويه عنوان تكتبه إذا تريد.
- **معاينة مباشرة** لأي منصة وأي لحظة قبل ما تطلّع.
- **عربي وإنكليزي،** فاتح وداكن.

## التنزيل

نزّل الملف المناسب لجهازك من [صفحة الإصدارات](https://github.com/fighter9997/H-Apps/releases) (ابحث عن H! Reframe).

**ويندوز:** نزّل `H-Reframe-1.0.0-win-x64.exe` وشغله. ويندوز ممكن يطلعلك تحذير SmartScreen لأن التطبيق جديد وما موقّع بشهادة مدفوعة: اضغط "More info" بعدين "Run anyway".

**ماك:** نزّل الـ `.dmg` المناسب لجهازك (`arm64` لأجهزة M1 وما بعدها، `x64` للأجهزة القديمة)، واسحب التطبيق لمجلد Applications. أول مرة تفتحه، ماك يگول ما يگدر يتأكد من المطوّر: روح System Settings ثم Privacy & Security، واضغط "Open Anyway".

**لينكس:** نزّل الـ `.AppImage`، خليه قابل للتشغيل (`chmod +x`) وشغله.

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
