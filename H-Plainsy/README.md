# H! Plainsy

**ينظف صورك ونصوصك من البيانات المخفية. مجاني، بدون إعلانات، ويشتغل على تلفونك بدون إنترنت.**

Removes hidden data from your photos and text. Free, no ads, works offline on your phone.

<p>
  <img src="screenshots/1-home.jpg" width="180" alt="Home">
  <img src="screenshots/2-hidden-data.jpg" width="180" alt="Hidden data in a photo">
  <img src="screenshots/3-cleaned.jpg" width="180" alt="Cleaned photos">
  <img src="screenshots/4-text.jpg" width="180" alt="Text cleaner">
</p>

## شنو يسوي

كل صورة تصورها بيها معلومات مخفية: وين صورتها بالضبط، نوع التلفون، والتاريخ والوقت. أي واحد توصله الصورة يگدر يقراها. H! Plainsy يبينلك هالمعلومات ويمسحها بضغطة.

- **تنظيف الصور:** يقرا EXIF وXMP وIPTC وC2PA ويقسمها: الموقع، الكاميرا والعدسة، التاريخ والوقت، سجل التعديل، وغيرها. يمسحها كلها ويحفظ نسخة نظيفة.
- **نفس الجودة:** ما يعيد ضغط الصورة، فالبكسلات ما تتغير. يبقى بس اتجاه الصورة وملف الألوان، وصور Ultra HDR تبقى بإضاءتها.
- **الصيغ:** JPEG وPNG وWebP وHEIC وAVIF.
- **مكان الصورة:** إذا بيها موقع، يبينه ويگدر يفتحه بالخرائط أو ينسخه.
- **المشاركة:** من الاستوديو أو أي تطبيق، شارك الصورة لـ H! Plainsy أو افتحها بيه (أندرويد).
- **الحفظ التلقائي:** اختياري، يحفظ الصور النظيفة بالاستوديو أول ما تخلص.
- **تنظيف النصوص:** يشيل الأحرف المخفية، ويوحد الشرطات وعلامات الاقتباس والمسافات، ويشيل علامات Markdown والنجوم. يدعم العربي كامل.
- **عربي وإنكليزي،** فاتح وداكن.

## التنزيل

**أندرويد:**

1. افتح [صفحة الإصدارات](https://github.com/fighter9997/H-Apps/releases) من تلفونك وادخل على إصدار H! Plainsy.
2. نزّل الملف اللي ينتهي بـ `arm64-v8a.apk` (أغلب التلفونات). التلفونات القديمة تاخذ `armeabi-v7a.apk`.
3. افتحه، وإذا سألك الأندرويد اسمح بالتثبيت من هذا المصدر.

**آيفون:** نسخة ويب تشتغل بسفاري، رابطها ينضاف هنا قريباً.

## الخصوصية

H! Plainsy يشتغل كله على جهازك. ما يجمع أي بيانات، ما يرفع صورك أو نصوصك لأي مكان، ما بيه إعلانات، وما يحتاج إنترنت. الكود كله هنا، فأي واحد يگدر يتأكد بنفسه.

## For developers

The Flutter app lives in this folder: `lib/` (app), `android/`, `ios/`, `web/` and `site/` (the iPhone web app), `test/` and `integration_test/`.

### Build

```bash
flutter pub get
very_good test -x screens
# Android APK (signed with the debug key unless a release keystore is set)
flutter build apk --release --flavor production -t lib/main_production.dart
# iPhone (needs a Mac with Xcode, and an Apple Developer account to install or publish)
flutter build ios --release --flavor production -t lib/main_production.dart
```

`.github/workflows/plainsy.yaml` at the repo root runs the tests and builds the APK on GitHub Actions.

Android release signing reads `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_ALIAS`,
`ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEYSTORE_PRIVATE_KEY_PASSWORD`, or `android/key.properties`.

Screen renders for review: `very_good test -t screens` writes PNGs to `build/screens`.
