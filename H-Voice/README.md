# H! Voice

**تحچي، والحاسبة تكتب. بأي برنامج، بالعربي والإنكليزي. مجاني، بدون إعلانات، وصوتك ما يطلع من حاسبتك.**

Hold a key, speak, and your words are typed into any app. Arabic and English. Free, no ads, and your voice never leaves your computer.

<p>
  <img src="screenshots/settings-ar.png" width="420" alt="H! Voice settings in Arabic, on Windows">
</p>

## شنو يسوي

بدل ما تطبع، دوس الاختصار وخليه مدعوس واحچي. من تشيل إيدك، الكلام ينكتب بالمكان اللي واقف بي المؤشر: واتساب ويب، الوورد، الإيميل، المتصفح، أي برنامج.

- **يشتغل بدون إنترنت:** التحويل من صوت لكتابة يصير داخل حاسبتك بـ [whisper.cpp](https://github.com/ggml-org/whisper.cpp). الإنترنت يحتاجه مرة وحدة بس، لتنزيل نموذج الكلام.
- **عربي وإنكليزي تلقائياً:** يعرف شنو اللغة اللي تحچيها، ويختار بس بين العربي والإنكليزي، حتى ما يغلط ويحسب اللهجة العراقية فارسي.
- **اللهجة العراقية:** خيار يخليه يكتب «شلونك، هسه، ماكو» مثل ما نكتبها.
- **كلماتك الخاصة:** تكتب أسماء أو كلمات تريدها تنكتب صح، مثل اسمك أو اسم شغلك.
- **طريقتين:** دوس وخليه مدعوس، أو دوسة تبدي ودوسة توقف. ودوسة وحدة سريعة تخليه يسمع لحد ما تدوس مرة ثانية، للكلام الطويل.
- **«سطر جديد» و«فقرة جديدة»:** تگولها وهو ينزل سطر.
- **ما يخترع كلام:** إذا ما حچيت شي، ما يكتب شي. ويحذف الجمل اللي Whisper معروف يخترعها مثل «ترجمة نانسي قنقر».
- **Esc** يلغي وأنت تحچي.
- **ثلاث نماذج:** سريع، متوازن، وأفضل دقة. تختار حسب حاسبتك.
- **عربي وإنكليزي** بالواجهة، فاتح وداكن.

## التنزيل

الإصدار الحالي: [H! Voice 0.1.1](https://github.com/fighter9997/H-Apps/releases/tag/voice-v0.1.1)

| النظام | الملف |
| --- | --- |
| Windows 10 و 11 | [H-Voice_0.1.1_x64-setup.exe](https://github.com/fighter9997/H-Apps/releases/download/voice-v0.1.1/H-Voice_0.1.1_x64-setup.exe) |
| Mac بمعالج Apple (M1 وما بعده) | [H-Voice_0.1.1_aarch64.dmg](https://github.com/fighter9997/H-Apps/releases/download/voice-v0.1.1/H-Voice_0.1.1_aarch64.dmg) |
| Mac Intel | [H-Voice_0.1.1_x64.dmg](https://github.com/fighter9997/H-Apps/releases/download/voice-v0.1.1/H-Voice_0.1.1_x64.dmg) |
| Linux | [AppImage](https://github.com/fighter9997/H-Apps/releases/download/voice-v0.1.1/H-Voice_0.1.1_amd64.AppImage) أو [deb](https://github.com/fighter9997/H-Apps/releases/download/voice-v0.1.1/H-Voice_0.1.1_amd64.deb) |

**أول مرة تفتحه:**

- **Windows:** إذا طلعت رسالة SmartScreen الزرگة، اضغط «مزيد من المعلومات» بعدين «تشغيل على أي حال». تطلع لأن التطبيق جديد وما موقّع بشهادة مدفوعة.
- **Mac:** التطبيق ما موقّع من Apple (التوقيع يحتاج اشتراك 99$ بالسنة). اسحبه لـ Applications، بعدين افتح Terminal واكتب: `xattr -cr "/Applications/H! Voice.app"`، وبعدها افتحه. راح يطلب إذن المايك، وإذن «تسهيلات الاستخدام» (Accessibility) حتى يگدر يلصق. وافق عليهن.
- **Mac، بعد ما تحدّث لنسخة جديدة:** إذا الكلام ما صار يوصل للمكان اللي تكتب بيه، روح لـ System Settings ← Privacy & Security ← Accessibility، شيل H! Voice بزر الناقص (−)، وبعدين ضيفه مرة ثانية. لأن التطبيق ما موقّع من Apple، الماك يعتبر كل نسخة جديدة تطبيق ثاني.
- **إذا الشريط گال «اسمح بالمايك من الإعدادات»:** الجهاز مانع المايك عن H! Voice. على Mac: System Settings ← Privacy & Security ← Microphone، وشغّل H! Voice. على Windows: Settings ← Privacy & security ← Microphone، وشغّل «Let desktop apps access your microphone». وتأكد المايك مو مسكّت بزر.
- **Linux:** الاختصار واللصق يشتغلن على X11. على Wayland، اربط اختصار من إعدادات النظام على الأمر `h-voice --toggle`.

بعدها: نزّل نموذج الكلام من داخل التطبيق (مرة وحدة)، وخلص.

**الحاسبة اللازمة:** معالج يدعم AVX2 (أغلب الحاسبات من 2015 وطالع)، أو أي Mac بمعالج Apple.

## الدقة

فحصناه على GitHub Actions، على حاسبة Linux بأربع أنوية بدون كارت شاشة. الرقم هو نسبة الكلمات الغلط (WER)، وكل ما يكون أقل أحسن.

| النموذج | عربي فصيح | إنگليزي | لهجة عراقية |
| --- | --- | --- | --- |
| أفضل دقة (large-v3-turbo) | 10.2% | 4.5% | 27.1% |
| متوازن (small) | 22.7% | 7.8% | 40.7% |
| خفيف (base) | 45.5% | 11.3% | 59.3% |

- العربي والإنگليزي من مجموعة FLEURS المفتوحة: 30 مقطع لكل لغة، و12 مقطع لنموذج أفضل دقة.
- اللهجة العراقية: 12 جملة عراقية بصوت مولّد (Piper)، مو بصوت إنسان، فالرقم تقريبي.
- التطبيق ميّز اللغة صح بكل المقاطع.
- السرعة على Windows بنموذج small: مقطع 10.6 ثانية انكتب بحوالي 7 ثواني.

## الخصوصية

H! Voice يحول صوتك لكتابة داخل حاسبتك بس. ما يرفع صوتك ولا كلامك لأي مكان، ما بي حساب، ما بي إعلانات، وما يجمع أي معلومات. المايك يشتغل بس وأنت داس الاختصار، والصوت ما ينحفظ. آخر 50 نص كتبتهن ينحفظن بحاسبتك حتى تگدر تنسخهن مرة ثانية، وتگدر تطفي هالشي أو تمسحهن من الإعدادات. الاتصال الوحيد بالإنترنت هو تنزيل النموذج من Hugging Face. الكود كله هنا، فأي واحد يگدر يتأكد بنفسه.

## For developers

A Rust workspace:

- `crates/core`: audio clean-up, whisper.cpp wrapper, Arabic/English language pick, text clean-up, settings, model list, and the shortcut state machine. No OS code, fully unit tested.
- `crates/cli`: `hvoice-cli` for transcribing files and scoring accuracy (`eval`).
- `app`: the Tauri 2 desktop app (`src-tauri` in Rust, `src` plain HTML/JS).
- `tools/ci`: test data download (FLEURS), end-to-end and smoke tests.

```bash
cargo test --workspace
cd app && npm install && npx tauri build
# Score a model on a folder of WAV files listed in a TSV (file<TAB>text):
cargo run --release -p hvoice-cli -- eval --model ggml-large-v3-turbo-q5_0.bin --lang auto --manifest data/ar/manifest.tsv --audio-dir data/ar
```

Linux build needs `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev libxdo-dev`.

Release builds set `GGML_NATIVE=OFF` so whisper.cpp runs on any CPU with AVX2, not only the build machine's.

On Windows, set these before building, or whisper.cpp is built without optimization and runs many times slower:

```
set CMAKE_C_FLAGS_RELEASE=-MD -O2 -Ob2 -DNDEBUG
set CMAKE_CXX_FLAGS_RELEASE=-MD -O2 -Ob2 -DNDEBUG -utf-8
```

`.github/workflows/voice.yaml` at the repo root runs the unit tests, the accuracy tests, builds the installers on real Windows, macOS and Linux machines, smoke-tests each one, and runs a full end-to-end test on Linux (real shortcut, virtual microphone, text arriving in another app). It publishes nothing.

Licence: MIT. Speech models: OpenAI Whisper (MIT), converted by whisper.cpp.
