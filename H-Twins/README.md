# H! Twins

**يلگى الصور المكررة والمتشابهة بحاسبتك، ويخليك تختار شنو يروح لسلة المحذوفات. مجاني، بدون إعلانات، ويشتغل على حاسبتك بدون إنترنت.**

Finds duplicate and look-alike photos on your computer and lets you choose what goes to the Trash. Free, no ads, works offline on your computer.

<p>
  <img src="screenshots/1-ar-light.png" width="420" alt="H! Twins in Arabic, light">
  <img src="screenshots/2-en-dark.png" width="420" alt="H! Twins in English, dark">
</p>
<p>
  <img src="screenshots/3-ar-compare.png" width="420" alt="Comparing two photos side by side">
  <img src="screenshots/4-ar-done.png" width="420" alt="Done: photos moved to the Trash">
</p>

## شنو يسوي

- **المكررة بالضبط:** نفس الملف حرف بحرف، حتى لو اسمه غير أو بفولدر ثاني.
- **المتشابهة:** نفس الصورة بعد تصغير، أو ضغط من واتساب، أو حفظ بصيغة ثانية (JPG، PNG، WebP...)، أو تعديل خفيف بالإضاءة، أو صورة مخزونة مگلوبة وعليها علامة التدوير.
- **3 درجات تشابه:** كلش، عادي، شوية.
- **يختار عنك أي وحدة تبقى:** الأحسن جودة، أو الأقدم، أو الأحدث. وانت تگدر تغير أي علامة.
- **مقارنة جنب بجنب** بحجم كبير قبل ما تقرر.
- **سريع بالمرة الثانية:** يتذكر بصمات الصور، فإذا رجعت دورت بنفس الفولدر يخلص أسرع.
- **عربي وإنكليزي،** فاتح وداكن.

### الأمان

- **ما يحذف شي نهائياً.** كل شي ينقل لسلة المحذوفات (Trash أو Recycle Bin)، وتگدر ترجعه منها.
- **ما ينقل شي بدون موافقتك.** قبل النقل يطلعلك سؤال من النظام بعدد الصور وحجمها، والجواب الافتراضي هو إلغاء.
- **تبقى صورة وحدة على الأقل بكل مجموعة.** ما يخليك تعلّم كل الصور، والبرنامج نفسه يرفض حتى لو انطلب منه.
- **ما يطلع برا الفولدرات اللي اخترتها.** ما يتبع الاختصارات (links)، ويتأكد مرة ثانية قبل النقل إن الملف بعده نفس الملف وبنفس مكانه. إذا تغير بعد البحث، يتركه.
- **ما يلمس مكتبات البرامج الثانية،** مثل مكتبة Photos بالماك ومكتبة Lightroom، لأن الحذف من داخلها يخربها.

### الصيغ

JPG وPNG وWebP وGIF وBMP وTIFF وAVIF: يلگى المكررة والمتشابهة.

HEIC (صور الآيفون): على الماك يلگى المكررة والمتشابهة. على ويندوز ولينكس يلگى المكررة بالضبط بس.

صور الكاميرا الخام (RAW مثل DNG وCR2 وNEF وARW): المكررة بالضبط بس.

## التنزيل

نزّل الملف المناسب لجهازك من [صفحة الإصدار](https://github.com/fighter9997/H-Apps/releases/tag/twins-v1.0.0):

| الجهاز | الملف |
| --- | --- |
| ويندوز 10 و11 | `H-Twins-1.0.0-win-x64.exe` |
| ماك M1 وما بعده (Apple silicon) | `H-Twins-1.0.0-mac-arm64.dmg` |
| ماك Intel | `H-Twins-1.0.0-mac-x64.dmg` |
| لينكس | `H-Twins-1.0.0-linux-x86_64.AppImage` |

إذا ما تعرف نوع ماكك: افتح قائمة Apple ثم About This Mac. إذا مكتوب Chip وبعده Apple M، ناخذ `arm64`. إذا مكتوب Processor وبعده Intel، ناخذ `x64`.

### أول مرة تفتحه

التطبيق مجاني ومو موقّع بشهادة مدفوعة، فويندوز وماك يسألونك أول مرة. هذا طبيعي.

**ويندوز:** إذا طلعت شاشة زرگة مكتوب بيها "Windows protected your PC"، اضغط **More info** وبعدين **Run anyway**، وكمّل التثبيت.

**ماك:**
1. افتح ملف الـ `.dmg` واسحب H! Twins لمجلد **Applications**.
2. افتح التطبيق. ماك راح يگول ما يگدر يتأكد منه، اضغط **Done** أو **OK**.
3. روح **System Settings** ثم **Privacy & Security**، انزل لتحت، واضغط **Open Anyway** جنب H! Twins، وأكّد.

إذا گال إن التطبيق "damaged" (تالف)، افتح Terminal واكتب هذا السطر واضغط Enter، وبعدين افتحه مرة ثانية:

```
xattr -cr "/Applications/H! Twins.app"
```

**لينكس:** خلّي الملف قابل للتشغيل (`chmod +x H-Twins-1.0.0-linux-x86_64.AppImage`) وشغله. بعض نسخ Ubuntu تحتاج `libfuse2`.

## الخصوصية

كلشي يصير على حاسبتك. التطبيق ما يتصل بالإنترنت، وما يرفع ولا يبعث أي صورة أو معلومة. الشي الوحيد اللي يحفظه هو ملف بصمات الصور (اسم الملف، حجمه، تاريخه، وبصمته) بمجلد بيانات التطبيق، حتى البحث الثاني يكون أسرع.

## Privacy and safety (English)

Everything runs on your computer; the app makes no network connections. It never deletes a photo for good: marked photos go to the system Trash or Recycle Bin, only after you confirm in a system dialog, and never every photo of a group. It never follows links out of the folders you pick, re-checks each file right before moving it, and skips libraries owned by other apps (Apple Photos, Lightroom). It keeps a small fingerprint cache (path, size, date, hash) in its own data folder to make the next scan faster.

## For developers

Electron app. Photos are read with [sharp](https://sharp.pixelplumbing.com/) (libvips). Exact copies: SHA-256 of files that share a size. Look-alikes: a 64-bit perceptual hash (DCT) plus a 64-bit difference hash, compared by Hamming distance, with each group built around one photo so groups never chain. HEIC on macOS is read through the system's `sips`.

```
cd H-Twins
npm ci
npm test                    # logic
npm run test:integration    # real photos: grouping, trash safety checks
npm run test:e2e            # the whole app, including a real move to the Trash
npm start
```

The [workflow](../.github/workflows/twins.yaml) runs all of it on Windows, macOS (Apple silicon and Intel) and Linux, builds the installers, and runs the app tests again on the built app.

License: GPL-3.0-or-later.
