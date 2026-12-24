# H! Clip

**تحط فيديو طويل (بودكاست، بث، درس)، ويطلعلك منه مقاطع قصيرة عمودية جاهزة لتيك توك وريلز وشورتس، ويه ترجمة متحركة بالعربي والإنگليزي. مجاني، بدون علامة مائية، وكله على حاسبتك.**

A long video in (podcast, stream, lesson), short vertical clips out, ready for TikTok, Reels and Shorts, with animated captions in Arabic and English. Free, no watermark, all on your computer.

<p>
  <img src="screenshots/1-ar-studio.png" width="420" alt="H! Clip studio in Arabic, dark">
  <img src="screenshots/2-ar-edit.png" width="420" alt="Editing a clip's captions">
</p>
<p>
  <img src="screenshots/3-ar-home.png" width="420" alt="H! Clip home in Arabic">
  <img src="screenshots/4-en-studio.png" width="420" alt="H! Clip in English, light">
</p>
<sub>الصور من فيديو تجريبي تسويه الاختبارات. Screenshots from the test video the app's tests make.</sub>

## شنو يسوي

- **يسمع الفيديو كله** على حاسبتك ويكتب كل كلمة بوقتها.
- **يلگه أحلى اللحظات:** يدور على جمل كاملة تبدي بسؤال أو جملة تشد، ويطلع المقاطع مرتبة من الأحسن، وكل مقطع يبدي ببداية جملة ويخلص بنهايتها.
- **ترجمة متحركة:** 5 ستايلات (نبض، ضربة، كاريوكي، زجاج، ناعم)، الكلمة اللي تنحچى تتلون، وتختار اللون والمكان والحجم. العربي يمشي من اليمين لليسار صح، وحروف گ چ پ ڤ تطلع زينة.
- **تصلّح أي كلمة:** دوس على الكلمة دوستين وصلحها، والترجمة تتغير بالمقطع.
- **يعلّم الكلمات اللي مو متأكد منها:** يخط تحتها، وزر "الكلمة الجاية" يشغلك لحظتها ويفتحها للتصليح، Enter إذا هي صح. إذا صلحت كلمة مكررة بالفيديو، زر "صلّحها كلها" يصلح الباقي بدوسة، وقبل التصدير يگلك شكد باقي ما تأكدت منه. بهالشكل تگدر توصّل الترجمة النهائية لـ100% صح وبسرعة.
- **تقص بالجملة:** أزرار ابدي قبل/بعد وخلص قبل/بعد تتحرك جملة جملة، فما تنگص كلمة بالنص.
- **4 أشكال:** عمودي 9:16، مربع، 4:5، عرضي 16:9، مع خلفية مضببة أو تكبير وقص أو أشرطة.
- **معاينة حقيقية:** لقطة من الملف النهائي بالضبط قبل ما تصدّر.
- **التصدير:** لكل مقطع فيديو MP4، صورة غلاف ويه العنوان، وملف ترجمة SRT.
- **عناوين ذكية (اختياري):** نموذج لغة صغير على جهازك (Qwen3.5 4B) يكتب عنوان واضح لكل مقطع بلغة الفيديو. يحتاج تحميل حوالي 3 گيگا مرة وحدة.
- **عربي وإنگليزي،** فاتح وداكن، ويشتغل بالكيبورد.

## شكد دقيق

قسنا كل شي على كلام حقيقي ما شافه البرنامج قبل، والأرقام هنا مثل ما طلعت، حتى اللي مو حلوة. الرقم هو نسبة الكلمات الغلط (أقل = أحسن).

| الكلام | الكلمات الغلط |
| --- | --- |
| إنگليزي، محاضرتين كاملتين 46 دقيقة (TED) | 5% |
| إنگليزي مقروء (FLEURS) | 6% |
| عربي فصيح مقروء (FLEURS) | 10% |
| عراقي مقروء | 5% |
| عراقي حقيقي، ناس يحچون (Lahgtna) | 16% |
| تسجيل عربي متواصل 15 دقيقة، أخبار بلهجات | 29% |
| مقاطع أخبار وبرامج عربية قصيرة (MediaSpeech) | 34.5% |

للعربي يستخدم البرنامج نموذج متدرب على اللهجات، ومنها العراقية. قسناه ويه النموذج العام على نفس المقاطع بالضبط، ونزّل الغلط بالعراقي من 31% إلى 16%، وبالتسجيل الطويل من 39% إلى 29%، وبالعراقي المقروء من 9% إلى 5%. بالفصحى والأخبار القصيرة صار أسوأ شوية (من 8.5% إلى 10%، ومن 31% إلى 34.5%)، فإذا الفيديو فصحى بحتة اختار "تلقائي" حتى يستخدم النموذج العام. ملاحظة: هذا النموذج تدرّب على قسم ثاني من نفس مجموعة Lahgtna، فرقم الـ16% يمكن أحسن من الواقع؛ رقم العراقي المقروء (5%) من مجموعة ما شافها أبداً.

الإنگليزي والفصحى دقيقين جداً. بالأخبار واللهجات الثقيلة تبقى تقريباً كلمة من كل 3 أو 4 تحتاج تصليح، لهذا البرنامج يعلّم الكلمات اللي مو متأكد منها.

**الكلمات المعلّمة:** قسنا على نفس المقاطع شكد من الكلمات الغلط يعلّمها البرنامج، وشكد يبقى غلط إذا صلحت المعلّم بس:

| الكلام | الكلمات المعلّمة | من الغلط انمسك | الغلط بعد تصليح المعلّم |
| --- | --- | --- | --- |
| إنگليزي، محاضرات TED | 13% | 50% | من 5% إلى 3.6% |
| إنگليزي مقروء (FLEURS) | 17% | 73% | من 5.7% إلى 2.1% |
| عربي فصيح مقروء (FLEURS) | 18% | 59% | من 10% إلى 4.5% |
| عراقي مقروء | 11% | 29% | من 5.4% إلى 4.1% |
| عراقي حقيقي (Lahgtna) | 27% | 67% | من 16% إلى 7.5% |
| تسجيل عربي متواصل 15 دقيقة | 38% | 72% | من 29% إلى 12% |
| أخبار عربية قصيرة (MediaSpeech) | 36% | 66% | من 34.5% إلى 18% |

يعني العلامات تمسك تقريباً ثلثين الغلط، بس مو كله، وبعض الغلط كلمات ناقصة ما تنعلّم. حتى توصل 100% اقرا المقطع كله مرة وحدة، والكلمات المعلّمة أول شي. جربنا هم نموذج ثاني يسمع وياه ويعلّم الكلمات اللي يختلفون بيها، بس بالإنگليزي ما زاد شي يذكر، فما حطيناه. البرنامج يقسم الصوت الطويل لقطع قصيرة عند السكتات حتى ما تضيع كلمات.

**اختيار اللحظات:** علّمنا بإيدنا أحلى اللحظات بـ3 محاضرات TED (15 لحظة) قبل ما نشوف شنو يختار البرنامج. من أول 5 مقاطع لكل محاضرة:

| الطريقة | اللحظات اللي لگاها من الـ15 |
| --- | --- |
| اختيار عشوائي | حوالي 5 |
| H! Clip | 7 |

جربنا هم نموذج لغة صغير يعيد ترتيب اللحظات، بس ما حسّن الاختيار ويه كود البرنامج نفسه (لگه 6)، فخليناه يكتب العناوين بس.

يعني يساعدك تبدي، بس العين البشرية بعدها أحسن. لهذا تگدر تختار، تقص، وتطلب مقاطع زيادة.

**السرعة** (حاسبة بـ4 أنوية): الإنگليزي يسمعه بسرعة ويكتب الترجمة الدقيقة للمقاطع بس، فساعة فيديو تاخذ حوالي ربع ساعة. العربي يحتاج النموذج الدقيق للفيديو كله، فساعة فيديو تاخذ حوالي ساعتين. البرنامج يگلك الوقت المتوقع قبل ما تبدي. الحاسبات الأقوى، وماك M1 وما بعده، أسرع بهواية.

## التنزيل

نزّل النسخة المناسبة لجهازك من [صفحة الإصدار 1.1.0](https://github.com/fighter9997/H-Apps/releases/tag/clip-v1.1.0):

| الجهاز | الملف |
| --- | --- |
| ويندوز 10 و11 | [H-Clip-1.1.0-win-x64.exe](https://github.com/fighter9997/H-Apps/releases/download/clip-v1.1.0/H-Clip-1.1.0-win-x64.exe) |
| ماك M1 وما بعده (Apple silicon) | [H-Clip-1.1.0-mac-arm64.dmg](https://github.com/fighter9997/H-Apps/releases/download/clip-v1.1.0/H-Clip-1.1.0-mac-arm64.dmg) |
| ماك Intel | [H-Clip-1.1.0-mac-x64.dmg](https://github.com/fighter9997/H-Apps/releases/download/clip-v1.1.0/H-Clip-1.1.0-mac-x64.dmg) |
| لينكس | [H-Clip-1.1.0-linux-x86_64.AppImage](https://github.com/fighter9997/H-Apps/releases/download/clip-v1.1.0/H-Clip-1.1.0-linux-x86_64.AppImage) |

أول مرة تحلل فيديو، يحمّل نموذج الكلام (العربي من [إصدار نماذج H! Clip](https://github.com/fighter9997/H-Apps/releases/tag/clip-models-v1) حوالي 575 ميگا، والإنگليزي من Hugging Face حوالي 725 ميگا) ويبقى على جهازك. بعدها ما يحتاج نت أبداً. كل ملف يتأكد منه البرنامج ببصمة SHA-256 قبل ما يستخدمه.

### أول مرة تفتحه

التطبيق مجاني ومو موقّع بشهادة مدفوعة، فويندوز وماك يسألونك أول مرة. هذا طبيعي.

**ويندوز:** إذا طلعت شاشة زرگة مكتوب بيها "Windows protected your PC"، اضغط **More info** وبعدين **Run anyway**.

**ماك:**
1. افتح ملف الـ `.dmg` واسحب H! Clip لمجلد **Applications**.
2. افتح التطبيق. ماك راح يگول ما يگدر يتأكد منه، اضغط **Done** أو **OK**.
3. روح **System Settings** ثم **Privacy & Security**، انزل لتحت، واضغط **Open Anyway** جنب H! Clip، وأكّد.

إذا گال إن التطبيق "damaged" (تالف)، افتح Terminal واكتب هذا السطر واضغط Enter:

```
xattr -cr "/Applications/H! Clip.app"
```

**لينكس:** `chmod +x H-Clip-1.1.0-linux-x86_64.AppImage` وشغله. بعض نسخ Ubuntu تحتاج `libfuse2`.

**إذا شلت التطبيق:** على ويندوز، برنامج الحذف يسألك إذا تريد تمسح النماذج اللي نزّلها (لحد 4.3 گيگا تقريباً)، والجواب العادي يخليها حتى ما تنزلها مرة ثانية. على ماك ولينكس تبقى على جهازك، وإذا تريد تمسحها امسح مجلد `models` بإيدك: ويندوز `%APPDATA%\H! Clip\models`، ماك `~/Library/Application Support/H! Clip/models`، لينكس `~/.config/H! Clip/models`.

### First open (English)

The app is free and not signed with a paid certificate, so Windows and macOS ask the first time. This is normal.

**Windows:** if a blue screen says "Windows protected your PC", click **More info**, then **Run anyway**.

**macOS:**
1. Open the `.dmg` and drag H! Clip to **Applications**.
2. Open the app. macOS says it cannot check it: click **Done** or **OK**.
3. Go to **System Settings** > **Privacy & Security**, scroll down, click **Open Anyway** next to H! Clip, and confirm.

If macOS says the app is "damaged", open Terminal, type this line and press Enter:

```
xattr -cr "/Applications/H! Clip.app"
```

**Linux:** make the file runnable and start it:

```
chmod +x H-Clip-1.1.0-linux-x86_64.AppImage
./H-Clip-1.1.0-linux-x86_64.AppImage
```

If it does not start, install FUSE 2 first, then try again:

- Ubuntu 22.04: `sudo apt install libfuse2`
- Ubuntu 24.04: `sudo apt install libfuse2t64`

**If you uninstall:** on Windows the uninstaller asks whether to delete the models it downloaded (up to about 4.3 GB); the default keeps them, so a new install needs no download. On macOS and Linux they stay on your computer; to free the space, delete the `models` folder by hand: Windows `%APPDATA%\H! Clip\models`, macOS `~/Library/Application Support/H! Clip/models`, Linux `~/.config/H! Clip/models`.

## الخصوصية

كل الشغل يصير على حاسبتك: السماع، اختيار اللحظات، العناوين الذكية، والتصدير. ما يرفع فيديوهاتك لأي مكان، ما يجمع بيانات، ما بيه إعلانات ولا علامة مائية. النت يحتاجه بس أول مرة حتى يحمّل النماذج. الكود كله هنا.

## For developers

An Electron app with a plain HTML/JS interface (no framework).

- **Speech:** [whisper.cpp](https://github.com/ggml-org/whisper.cpp) v1.9.6, built per platform in CI (CPU variants picked at run time on x64, Metal on Apple silicon). English: `ggml-base` finds the moments, `ggml-large-v3-turbo-q5_0` (beam search) writes the clips' captions. Arabic: `ggml-ar-dialectal-v2-q5_0`, our whisper.cpp conversion of [oddadmix/whisper-large-v3-turbo-arabic-dialectal-v2](https://huggingface.co/oddadmix/whisper-large-v3-turbo-arabic-dialectal-v2) (Apache-2.0), rebuilt and checked against its pinned SHA-256 by `.github/workflows/clip_models.yaml` and downloaded from this repo's `clip-models-v1` release. Auto: turbo, which tells the languages apart. The small models get about half the words wrong on Arabic talk. Audio over 40 s is cut at its quietest moments into pieces of up to 28 s, heard one by one with the model loaded once per 60 pieces (`src/core/whisper.js`); on a 15-minute Arabic recording this cut turbo's word errors from 42% to 39%, and the Arabic model brings it to 29% (eval part `arabic`).
- **Moments:** sentence-aligned windows scored for a hook, a complete thought, pace, emotion and how specific the words are (`src/core/highlights.js`). Smart titles: [llama.cpp](https://github.com/ggml-org/llama.cpp) b13558 and Qwen3.5 4B (Q4_K_M), on this computer, write each chosen clip's title in the video's language. Re-ranking with the same model (`llm.rescore`) found 6 of 15 hand-marked moments in the app's own code against 7 without it, so the app does not use it.
- **Video and captions:** bundled ffmpeg and libass. libass in this ffmpeg has no HarfBuzz, so the Arabic caption fonts (Cairo, IBM Plex Sans Arabic) carry extra presentation-form entries made by `tools/add_presentation_forms.py`; they are renamed copies under the SIL Open Font License.
- **Tests:** `test/unit` (core logic), `test/integration` (the real speech engine on a known recording), `test/e2e` (Playwright drives the app from a long video to exported files, and checks every screen with axe-core against WCAG 2.2 AA in both languages and themes).
- **Measurements:** `eval/` and `.github/workflows/clip_eval.yaml` hold every accuracy, speed and moment-picking test above, with the hand-marked moments in `eval/truth/` committed before any picks were read.

### Build and test

```bash
npm ci
tools/build-engines.sh v1.9.6 b13558 engines/linux-x64   # or let CI build them
npm test                    # unit tests
npm run test:e2e            # drives the app (Linux needs xvfb-run)
npm run dist:linux          # or dist:mac, dist:win
```

Code: GPL-3.0. Speech models: MIT (OpenAI Whisper, converted by whisper.cpp); the Arabic model is Apache-2.0 (oddadmix). Qwen3.5: Apache-2.0. Fonts: SIL Open Font License 1.1.
