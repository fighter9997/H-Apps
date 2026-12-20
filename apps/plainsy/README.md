# H! Plainsy

H! Plainsy تطبيق مجاني يعمل بالكامل على الجهاز، بدون إنترنت وبدون اشتراك:

- **تنظيف الصور**: يعرض البيانات المخفية في الصور (EXIF وXMP وIPTC وC2PA وغيرها) مقسمة إلى: الموقع، الكاميرا والعدسة، التاريخ والوقت، سجل التعديل، وأخرى. يحذفها كلها بضغطة ويحفظ نسخة نظيفة. الصيغ: JPEG وPNG وWebP وHEIC وAVIF. البكسلات لا تتغير (بدون إعادة ضغط)، ويبقى فقط اتجاه الصورة وملف الألوان.
- **تنظيف النصوص**: يزيل الأحرف المخفية، ويوحد الشرطات وعلامات الاقتباس والمسافات، ويزيل علامات Markdown والنجوم، مع دعم كامل للعربية.

## Download

Android: the [latest release](https://github.com/fighter9997/H-Apps/releases/latest) of H! Apps.

## Build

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
