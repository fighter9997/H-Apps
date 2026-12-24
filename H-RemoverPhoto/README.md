# H! RemoverPhoto

**يشيل خلفية أي صورة بثواني، والذكاء الاصطناعي يشتغل داخل جهازك. مجاني، بدون حساب، بدون علامة مائية، وصورتك ما تنرفع لأي مكان.**

Removes the background of any photo in seconds, with AI that runs on your own device. Free, no account, no watermark, and your photo is never uploaded.

<p>
  <img src="screenshots/1-ar-phone.png" width="250" alt="H! RemoverPhoto in Arabic on a phone">
  <img src="screenshots/2-ar-cut.png" width="250" alt="A dog cut out of its background">
  <img src="screenshots/3-hi-size.png" width="250" alt="Choosing a size, in Hindi">
</p>
<p>
  <img src="screenshots/4-en-desktop.png" width="770" alt="H! RemoverPhoto in English on a computer">
</p>

> بعده ما منشور كموقع. تگدر تشغله من الكود مثل ما مكتوب جوه.
>
> Not online yet. You can run it from the code, see below.

## شنو يسوي

- **يشيل الخلفية:** ناس، حيوانات، منتجات، سيارات. يضبط الشعر الكيرلي، الغترة، والطرحة.
- **خلفية جديدة:** شفافة، لون، تدرج، ضبابية، أو صورة منك، ويه ظل خفيف إذا تريد.
- **فرشة للحواف:** تمسح أو ترجع أي جزء بإيدك، ويه تراجع وإعادة.
- **يمسح أي شي من الصورة:** تأشر عليه ويختفي.
- **يوضح الصور القديمة والضبابية:** يكبرها مرتين أو 4 مرات.
- **قياسات جاهزة:** مربع، ستوري، صورة جواز، وغيرها.
- **صور هواي سوه:** ينزلهن كلهن بملف ZIP واحد.
- **الدقة كاملة:** صورة 12 ميغابكسل تنزل 12 ميغابكسل، PNG أو JPG أو WebP.
- **خمس لغات:** عربي، إنگليزي، هندي، إندونيسي، وبرتغالي.

أول مرة ينزل الذكاء الاصطناعي (حوالي 50 ميغابايت)، وبعدها يشتغل حتى بدون إنترنت. إذا انقطع النت بنص التنزيل، يكمل وحده من مكانه.

## الخصوصية

صورتك ما تطلع من جهازك. الصفحة نفسها ممنوعة من الاتصال بأي موقع غير موقعها (Content Security Policy)، وما بيها أي تتبع أو إحصائيات أو كوكيز.

## Privacy (English)

Photos never leave the device. The page is technically barred from connecting to any other site (Content Security Policy), and has no tracking, analytics or cookies. The only downloads are the app's own files and AI models, from the same address as the page.

## Where the limits are

- Very thin things (a fishing line, single stray hairs) and see-through glass may need the brush.
- Weak phones (under 4 GB of memory) use a lighter setting: a little less precise, and it needs less memory.
- Old browsers are not supported: Chrome, Edge or Firefox from 2023, or Safari 16.4 and newer.

## For developers

Plain HTML, CSS and JavaScript modules, no framework. The models run in a Web Worker with [ONNX Runtime Web](https://onnxruntime.ai/) on the processor, so no graphics card is needed.

| Job | Model | Licence |
| --- | --- | --- |
| Background | [BiRefNet lite](https://github.com/ZhengPeng7/BiRefNet) | MIT |
| Eraser | [MI-GAN 512](https://github.com/Picsart-AI-Research/MI-GAN) | MIT |
| Sharpen | [Real-ESRGAN general x4 v3](https://github.com/xinntao/Real-ESRGAN) | BSD-3-Clause |

The weights are stored in 8 bits and unpacked on the device (`tools/models/` has the export and packing scripts, `web/js/weights.js` the unpacker). Full licence texts are in `licences/`, sample photo credits on the page itself.

```
cd H-RemoverPhoto
npm ci
npm start                 # http://localhost:8080
npm test                  # pixel code, size presets, zip, texts
CHROME=/path/to/chrome npm run e2e   # the whole app in a real browser
BROWSER=webkit npm run e2e            # the same in Safari's engine, or BROWSER=firefox
node test/safari.mjs                   # on a Mac, in its real Safari
npm run build             # after changing src/ or the texts
```

`web/` is the finished site: any static host can serve it. `web/_headers` sets the headers that let the app use all processor cores (Cloudflare Pages and Netlify read it); on other hosts the service worker adds them.

License: GPL-3.0-only.
