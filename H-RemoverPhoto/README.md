# H! RemoverPhoto

**يشيل خلفية أي صورة بثواني، والذكاء الاصطناعي يشتغل داخل حاسبتك. مجاني، بدون حساب، بدون علامة مائية، ويشتغل بدون إنترنت، وصورتك ما تنرفع لأي مكان.**

Removes the background of any photo in seconds, with AI that runs inside your own computer. Free, no account, no watermark, works offline, and your photos are never uploaded.

<p>
  <img src="screenshots/1-ar-home.png" width="420" alt="The first screen of H! RemoverPhoto in Arabic">
  <img src="screenshots/2-en-cut.png" width="420" alt="A horse cut out of its background, with a new colour">
</p>
<p>
  <img src="screenshots/3-ar-size.png" width="420" alt="Ready sizes, in Arabic">
  <img src="screenshots/4-en-erase.png" width="420" alt="Erasing something from a photo">
</p>

## شنو يسوي

- **يشيل الخلفية:** ناس، حيوانات، منتجات، سيارات، ويضبط حواف الشعر.
- **خلفية جديدة:** شفافة، لون، تدرج، ضبابية، أو صورة منك، ويه ظل إذا تريد.
- **فرشة للحواف:** تمسح أو ترجع أي جزء بإيدك، ويه تراجع وإعادة.
- **يمسح أي شي من الصورة:** تلوّن عليه ويختفي.
- **يوضح الصور القديمة والضبابية:** بنفس الحجم، أو يكبرها مرتين أو 4 مرات.
- **قياسات جاهزة:** مربع، منشور، ستوري، عريض، صورة جواز، وفيزا.
- **صور هواي سوه:** اسحبهن أو اسحب فولدر كامل، ونفس الشكل يتطبق عليهن، وتحفظهن كلهن بفولدر واحد.
- **الدقة كاملة:** صورة 12 ميغابكسل تنحفظ 12 ميغابكسل، PNG أو JPG أو WebP.
- **خمس لغات:** عربي، إنگليزي، هندي، إندونيسي، وبرتغالي.

ما يحتاج كارت شاشة، ولا ينزّل شي بعد التنصيب: الذكاء الاصطناعي كله داخل التطبيق.

### الأمان

- **صورتك الأصلية ما تتغير.** التطبيق يحفظ صورة جديدة بالمكان اللي تختاره.
- **ما يكتب فوگ صورة موجودة** من تحفظ صور هواي سوه: يضيف رقم للاسم.
- **يسألك قبل ما يسد** إذا بيه تعديل ما محفوظ.

## التنزيل

نزّل الملف المناسب لجهازك من [صفحة الإصدار](https://github.com/fighter9997/H-Apps/releases/tag/removerphoto-v1.0.0):

| الجهاز | الملف |
| --- | --- |
| ويندوز 10 و11 | `H-RemoverPhoto-1.0.0-win-x64.exe` |
| ماك M1 وما بعده (Apple silicon) | `H-RemoverPhoto-1.0.0-mac-arm64.dmg` |
| ماك Intel | `H-RemoverPhoto-1.0.0-mac-x64.dmg` |
| لينكس | `H-RemoverPhoto-1.0.0-linux-x86_64.AppImage` |

إذا ما تعرف نوع ماكك: افتح قائمة Apple ثم About This Mac. إذا مكتوب Chip وبعده Apple M، ناخذ `arm64`. إذا مكتوب Processor وبعده Intel، ناخذ `x64`.

### أول مرة تفتحه

التطبيق مجاني ومو موقّع بشهادة مدفوعة، فويندوز وماك يسألونك أول مرة. هذا طبيعي.

**ويندوز:** إذا طلعت شاشة زرگة مكتوب بيها "Windows protected your PC"، اضغط **More info** وبعدين **Run anyway**، وكمّل التثبيت.

**ماك:**
1. افتح ملف الـ `.dmg` واسحب H! RemoverPhoto لمجلد **Applications**.
2. افتح التطبيق. ماك راح يگول ما يگدر يتأكد منه، اضغط **Done** أو **OK**.
3. روح **System Settings** ثم **Privacy & Security**، انزل لتحت، واضغط **Open Anyway** جنب H! RemoverPhoto، وأكّد.

إذا گال إن التطبيق "damaged" (تالف)، افتح Terminal واكتب هذا السطر واضغط Enter، وبعدين افتحه مرة ثانية:

```
xattr -cr "/Applications/H! RemoverPhoto.app"
```

**لينكس:** اضغط كلك يمين على الملف ثم Properties وفعّل Executable as Program، أو `chmod +x`، وبعدين افتحه بدبل كلك.

## الخصوصية

كلشي يصير على حاسبتك. التطبيق ممنوع من الاتصال بالإنترنت من داخله، وما بيه حساب ولا تتبع ولا إحصائيات. الشي الوحيد اللي يحفظه هو اللغة اللي اخترتها، وإذا حاسبتك تحتاج الوضع الخفيف.

## Privacy (English)

Everything runs on your computer. The app blocks every internet connection from inside itself, and has no account, tracking or analytics. The only notes it keeps are the language you chose and whether your computer needs the lighter mode. Your original photos are never changed.

## Where the limits are

- Very thin things (a fishing line, single stray hairs) and see-through glass may need the brush.
- Computers with less than 4 GB of memory use a lighter mode: a little less precise, and it needs less memory.
- Very big photos are worked on at up to 50 megapixels (30 with 4 GB of memory, 16 with less); the app says so when it makes one smaller.
- HEIC photos (iPhone) open on a Mac. On Windows and Linux, save them as JPG first.
- Sharpening cleans noise and enlarges. It does not invent faces that are not in the photo.

## For developers

Electron app, plain HTML, CSS and JavaScript modules, no framework and no other packages inside. The models run in a Web Worker with [ONNX Runtime Web](https://onnxruntime.ai/) on the processor, so no graphics card is needed.

| Job | Model | Licence |
| --- | --- | --- |
| Background | [BiRefNet lite](https://github.com/ZhengPeng7/BiRefNet) | MIT |
| Eraser | [MI-GAN 512](https://github.com/Picsart-AI-Research/MI-GAN) | MIT |
| Sharpen | [Real-ESRGAN general x4 v3](https://github.com/xinntao/Real-ESRGAN) | BSD-3-Clause |

The weights are stored in 8 bits and unpacked on the computer (`tools/models/` has the export and packing scripts, `src/renderer/js/weights.js` the unpacker). Full licence texts are in `licences/`; the credits of the test photos are in `test/photos/credits.json`.

```
cd H-RemoverPhoto
npm ci
npm start
npm test             # pixel code, sizes, saving, texts
npm run test:e2e     # the whole app, like a person uses it
npm run dist:win     # or dist:mac, dist:linux
```

The [workflow](../.github/workflows/removerphoto.yaml) runs all of it on Windows, macOS (Apple silicon and Intel) and Linux, builds the installers, and runs the app tests again on the built app.

License: GPL-3.0-only.
