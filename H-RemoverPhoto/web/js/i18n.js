// Every word the app shows, in its five languages.
export const LANGS = { ar: 'العربية', en: 'English', hi: 'हिन्दी', id: 'Indonesia', pt: 'Português' };
export const RTL = new Set(['ar']);

const T = {
  metaTitle: {
    ar: 'H! RemoverPhoto: إزالة خلفية الصور مجاناً وبدون رفع',
    en: 'H! RemoverPhoto: remove image backgrounds free, with no upload',
    hi: 'H! RemoverPhoto: फ़ोटो का बैकग्राउंड मुफ़्त हटाएँ, बिना अपलोड',
    id: 'H! RemoverPhoto: hapus latar foto gratis, tanpa unggah',
    pt: 'H! RemoverPhoto: remova o fundo de fotos grátis, sem envio',
  },
  metaText: {
    ar: 'أزل خلفية أي صورة وامسح منها ما لا تريد ووضّحها. الذكاء الاصطناعي يعمل على جهازك: مجاني، بدون حساب، وبدقة كاملة.',
    en: 'Remove the background, erase unwanted objects and sharpen photos. The AI runs on your own device: free, no account, full resolution.',
    hi: 'बैकग्राउंड हटाएँ, अनचाही चीज़ें मिटाएँ और फ़ोटो साफ़ करें। AI आपके अपने डिवाइस पर चलता है: मुफ़्त, बिना अकाउंट, पूरे रेज़ोल्यूशन में।',
    id: 'Hapus latar, hilangkan objek, dan pertajam foto. AI berjalan di perangkatmu sendiri: gratis, tanpa akun, resolusi penuh.',
    pt: 'Remova o fundo, apague objetos e deixe fotos mais nítidas. A IA roda no seu próprio aparelho: grátis, sem conta, em resolução total.',
  },
  headline: {
    ar: 'أزل خلفية أي صورة',
    en: 'Remove any photo’s background',
    hi: 'किसी भी फ़ोटो का बैकग्राउंड हटाएँ',
    id: 'Hapus latar foto apa pun',
    pt: 'Remova o fundo de qualquer foto',
  },
  sub: {
    ar: 'الذكاء الاصطناعي يعمل على جهازك، فصورتك لا تُرفع إلى أي مكان. مجاني، بدون حساب، وبدقة الصورة الكاملة.',
    en: 'The AI runs on your device, so your photo is never uploaded. Free, no account, full resolution.',
    hi: 'AI आपके डिवाइस पर चलता है, इसलिए आपकी फ़ोटो कहीं अपलोड नहीं होती। मुफ़्त, बिना अकाउंट, पूरा रेज़ोल्यूशन।',
    id: 'AI berjalan di perangkatmu, jadi fotomu tidak pernah diunggah. Gratis, tanpa akun, resolusi penuh.',
    pt: 'A IA roda no seu aparelho, então sua foto nunca é enviada. Grátis, sem conta, resolução total.',
  },
  pick: { ar: 'اختر صورة', en: 'Choose a photo', hi: 'फ़ोटो चुनें', id: 'Pilih foto', pt: 'Escolher foto' },
  pickHint: {
    ar: 'أو اسحب صورة إلى هنا، أو الصقها. يمكنك اختيار عدة صور معاً.',
    en: 'Or drop one here, or paste it. You can pick several at once.',
    hi: 'या यहाँ खींचकर छोड़ें, या पेस्ट करें। एक साथ कई फ़ोटो चुन सकते हैं।',
    id: 'Atau seret ke sini, atau tempel. Bisa pilih beberapa sekaligus.',
    pt: 'Ou solte aqui, ou cole. Dá para escolher várias de uma vez.',
  },
  alsoErase: { ar: 'امسح شيئاً من صورة', en: 'Erase something from a photo', hi: 'फ़ोटो से कुछ मिटाएँ', id: 'Hapus sesuatu dari foto', pt: 'Apagar algo de uma foto' },
  alsoEnhance: { ar: 'وضّح صورة قديمة أو ضبابية', en: 'Sharpen an old or blurry photo', hi: 'पुरानी या धुंधली फ़ोटो साफ़ करें', id: 'Pertajam foto lama atau buram', pt: 'Deixar nítida uma foto antiga ou borrada' },
  trySample: { ar: 'جرّب بواحدة من هذه', en: 'Try one of these', hi: 'इनमें से एक आज़माएँ', id: 'Coba salah satu ini', pt: 'Teste com uma destas' },
  sampleDog: { ar: 'كلب', en: 'Dog', hi: 'कुत्ता', id: 'Anjing', pt: 'Cachorro' },
  sampleHorse: { ar: 'حصان', en: 'Horse', hi: 'घोड़ा', id: 'Kuda', pt: 'Cavalo' },
  sampleVase: { ar: 'مزهرية', en: 'Vase', hi: 'फूलदान', id: 'Vas', pt: 'Vaso' },
  sampleBird: { ar: 'طائر', en: 'Bird', hi: 'पक्षी', id: 'Burung', pt: 'Ave' },
  dragMe: { ar: 'اسحب للمقارنة', en: 'Drag to compare', hi: 'तुलना के लिए खींचें', id: 'Geser untuk membandingkan', pt: 'Arraste para comparar' },
  dropNow: { ar: 'اترك الصورة هنا', en: 'Drop it here', hi: 'यहाँ छोड़ें', id: 'Lepaskan di sini', pt: 'Solte aqui' },

  q1: { ar: 'هل تُرفع صوري إلى الإنترنت؟', en: 'Do my photos go online?', hi: 'क्या मेरी फ़ोटो इंटरनेट पर जाती हैं?', id: 'Apakah fotoku dikirim ke internet?', pt: 'Minhas fotos vão para a internet?' },
  a1: {
    ar: 'لا. الصفحة تنزّل الذكاء الاصطناعي إلى جهازك وتعمل عليه، وهي ممنوعة تقنياً من الإرسال إلى أي موقع آخر. بعد أول استخدام تعمل حتى بدون إنترنت.',
    en: 'No. The page downloads the AI to your device and works there, and it is technically blocked from sending anything to any other site. After the first use it even works offline.',
    hi: 'नहीं। यह पेज AI को आपके डिवाइस पर डाउनलोड करता है और वहीं काम करता है। किसी दूसरी साइट पर कुछ भी भेजना तकनीकी रूप से बंद है। पहली बार के बाद यह बिना इंटरनेट भी चलता है।',
    id: 'Tidak. Halaman ini mengunduh AI ke perangkatmu dan bekerja di sana, dan secara teknis diblokir agar tidak mengirim apa pun ke situs lain. Setelah pemakaian pertama, bisa dipakai tanpa internet.',
    pt: 'Não. A página baixa a IA para o seu aparelho e trabalha nele, e é tecnicamente impedida de enviar qualquer coisa a outro site. Depois do primeiro uso, funciona até sem internet.',
  },
  q2: { ar: 'لماذا يستغرق أول استخدام وقتاً أطول؟', en: 'Why is the first time slower?', hi: 'पहली बार ज़्यादा समय क्यों लगता है?', id: 'Mengapa pemakaian pertama lebih lama?', pt: 'Por que a primeira vez demora mais?' },
  a2: {
    ar: 'لأنه ينزّل الذكاء الاصطناعي مرة واحدة، حوالي 50 ميغابايت. إذا انقطع الإنترنت يكمل من حيث توقف. بعدها تأخذ الصورة عدة ثوانٍ، حسب سرعة جهازك.',
    en: 'It downloads the AI once, about 50 MB. If the connection drops, it picks up where it stopped. After that a photo takes a few seconds, depending on your device.',
    hi: 'यह AI को एक बार डाउनलोड करता है, लगभग 50 MB। कनेक्शन कटे तो वहीं से आगे बढ़ता है। उसके बाद हर फ़ोटो में कुछ सेकंड लगते हैं, आपके डिवाइस के हिसाब से।',
    id: 'AI diunduh sekali saja, sekitar 50 MB. Jika koneksi putus, unduhan lanjut dari titik terakhir. Setelah itu satu foto butuh beberapa detik, tergantung perangkatmu.',
    pt: 'Ela baixa a IA uma única vez, cerca de 50 MB. Se a conexão cair, continua de onde parou. Depois disso, cada foto leva alguns segundos, conforme o aparelho.',
  },
  q3: { ar: 'هل هو مجاني فعلاً؟', en: 'Is it really free?', hi: 'क्या यह सच में मुफ़्त है?', id: 'Benar-benar gratis?', pt: 'É grátis mesmo?' },
  a3: {
    ar: 'نعم. بدون إعلانات، بدون علامة مائية، بدون حساب، وبدون حد لعدد الصور. الكود مفتوح للجميع.',
    en: 'Yes. No ads, no watermark, no account and no limit on the number of photos. The code is open to everyone.',
    hi: 'हाँ। न विज्ञापन, न वॉटरमार्क, न अकाउंट, न फ़ोटो की संख्या की कोई सीमा। कोड सबके लिए खुला है।',
    id: 'Ya. Tanpa iklan, tanpa watermark, tanpa akun, dan tanpa batas jumlah foto. Kodenya terbuka untuk semua.',
    pt: 'Sim. Sem anúncios, sem marca d’água, sem conta e sem limite de fotos. O código é aberto a todos.',
  },
  credits: { ar: 'المصادر والتراخيص', en: 'Credits and licences', hi: 'श्रेय और लाइसेंस', id: 'Kredit dan lisensi', pt: 'Créditos e licenças' },
  code: { ar: 'الكود المفتوح', en: 'Source code', hi: 'सोर्स कोड', id: 'Kode sumber', pt: 'Código-fonte' },
  language: { ar: 'اللغة', en: 'Language', hi: 'भाषा', id: 'Bahasa', pt: 'Idioma' },
  close: { ar: 'إغلاق', en: 'Close', hi: 'बंद करें', id: 'Tutup', pt: 'Fechar' },
  creditsText: {
    ar: 'إزالة الخلفية: BiRefNet (رخصة MIT). مسح العناصر: MI-GAN (رخصة MIT). التوضيح: Real-ESRGAN (رخصة BSD). المحرك: ONNX Runtime Web (رخصة MIT). الخطوط: IBM Plex وCairo (رخصة OFL). صور التجربة من Open Images برخصة CC BY 2.0:',
    en: 'Background removal: BiRefNet (MIT). Object eraser: MI-GAN (MIT). Sharpening: Real-ESRGAN (BSD). Engine: ONNX Runtime Web (MIT). Fonts: IBM Plex and Cairo (OFL). Sample photos are from Open Images under CC BY 2.0:',
    hi: 'बैकग्राउंड हटाना: BiRefNet (MIT)। चीज़ें मिटाना: MI-GAN (MIT)। साफ़ करना: Real-ESRGAN (BSD)। इंजन: ONNX Runtime Web (MIT)। फ़ॉन्ट: IBM Plex और Cairo (OFL)। नमूना फ़ोटो Open Images से, CC BY 2.0 के तहत:',
    id: 'Penghapus latar: BiRefNet (MIT). Penghapus objek: MI-GAN (MIT). Penajam: Real-ESRGAN (BSD). Mesin: ONNX Runtime Web (MIT). Huruf: IBM Plex dan Cairo (OFL). Foto contoh dari Open Images dengan lisensi CC BY 2.0:',
    pt: 'Remoção de fundo: BiRefNet (MIT). Apagador: MI-GAN (MIT). Nitidez: Real-ESRGAN (BSD). Motor: ONNX Runtime Web (MIT). Fontes: IBM Plex e Cairo (OFL). As fotos de exemplo são do Open Images, sob CC BY 2.0:',
  },

  tabBg: { ar: 'الخلفية', en: 'Background', hi: 'बैकग्राउंड', id: 'Latar', pt: 'Fundo' },
  tabEdges: { ar: 'الحواف', en: 'Touch up', hi: 'किनारे', id: 'Tepi', pt: 'Retoque' },
  tabErase: { ar: 'المسح', en: 'Erase', hi: 'मिटाएँ', id: 'Hapus', pt: 'Apagar' },
  tabEnhance: { ar: 'التوضيح', en: 'Sharpen', hi: 'साफ़ करें', id: 'Pertajam', pt: 'Nitidez' },
  tabSize: { ar: 'القياس', en: 'Size', hi: 'साइज़', id: 'Ukuran', pt: 'Tamanho' },
  home: { ar: 'صورة جديدة', en: 'New photo', hi: 'नई फ़ोटो', id: 'Foto baru', pt: 'Nova foto' },
  allPhotos: { ar: 'كل الصور', en: 'All photos', hi: 'सभी फ़ोटो', id: 'Semua foto', pt: 'Todas as fotos' },
  undo: { ar: 'تراجع', en: 'Undo', hi: 'वापस लें', id: 'Urungkan', pt: 'Desfazer' },
  redo: { ar: 'إعادة', en: 'Redo', hi: 'फिर करें', id: 'Ulangi', pt: 'Refazer' },
  compare: { ar: 'اضغط مطولاً لرؤية الأصل', en: 'Hold to see the original', hi: 'मूल फ़ोटो देखने के लिए दबाए रखें', id: 'Tahan untuk melihat aslinya', pt: 'Segure para ver a original' },
  fit: { ar: 'عرض الصورة كاملة', en: 'Fit to screen', hi: 'स्क्रीन पर फ़िट करें', id: 'Paskan ke layar', pt: 'Ajustar à tela' },
  download: { ar: 'تنزيل', en: 'Download', hi: 'डाउनलोड', id: 'Unduh', pt: 'Baixar' },

  bgNone: { ar: 'شفافة', en: 'None', hi: 'पारदर्शी', id: 'Transparan', pt: 'Sem fundo' },
  bgBlur: { ar: 'ضبابية', en: 'Blur', hi: 'धुंधला', id: 'Buram', pt: 'Desfoque' },
  bgPhoto: { ar: 'صورة', en: 'Photo', hi: 'फ़ोटो', id: 'Foto', pt: 'Foto' },
  bgCustom: { ar: 'لون آخر', en: 'Any colour', hi: 'कोई भी रंग', id: 'Warna lain', pt: 'Outra cor' },
  colours: { ar: 'لون', en: 'Colour', hi: 'रंग', id: 'Warna', pt: 'Cor' },
  gradients: { ar: 'تدرّج', en: 'Gradient', hi: 'ग्रेडिएंट', id: 'Gradasi', pt: 'Degradê' },
  shadow: { ar: 'الظل', en: 'Shadow', hi: 'छाया', id: 'Bayangan', pt: 'Sombra' },
  shNone: { ar: 'بدون', en: 'None', hi: 'नहीं', id: 'Tanpa', pt: 'Sem' },
  shSoft: { ar: 'ناعم', en: 'Soft', hi: 'हल्की', id: 'Lembut', pt: 'Suave' },
  shFloor: { ar: 'على الأرض', en: 'On the floor', hi: 'ज़मीन पर', id: 'Di lantai', pt: 'No chão' },
  blurAmount: { ar: 'قوة الضباب', en: 'Blur strength', hi: 'धुंधलापन', id: 'Kekuatan buram', pt: 'Intensidade' },

  brushErase: { ar: 'امسح', en: 'Remove', hi: 'हटाएँ', id: 'Buang', pt: 'Remover' },
  brushKeep: { ar: 'أرجِع', en: 'Bring back', hi: 'वापस लाएँ', id: 'Kembalikan', pt: 'Trazer de volta' },
  brushSize: { ar: 'حجم الفرشاة', en: 'Brush size', hi: 'ब्रश का साइज़', id: 'Ukuran kuas', pt: 'Tamanho do pincel' },
  brushHint: { ar: 'ارسم على الصورة. كبّر بإصبعين للتفاصيل الصغيرة.', en: 'Paint on the photo. Pinch or scroll to zoom in on small details.', hi: 'फ़ोटो पर रंगें। बारीकियों के लिए दो उँगलियों या स्क्रॉल से ज़ूम करें।', id: 'Sapukan di foto. Cubit atau gulir untuk memperbesar detail kecil.', pt: 'Pinte sobre a foto. Use dois dedos ou a rolagem para ampliar detalhes.' },

  eraseHint: { ar: 'لوّن الشيء الذي تريد مسحه، ثم اضغط الزر.', en: 'Paint over what you want gone, then press the button.', hi: 'जो हटाना है उस पर रंगें, फिर बटन दबाएँ।', id: 'Warnai yang ingin dihilangkan, lalu tekan tombol.', pt: 'Pinte o que quer tirar e toque no botão.' },
  eraseGo: { ar: 'امسحه من الصورة', en: 'Erase it', hi: 'इसे मिटाएँ', id: 'Hapus ini', pt: 'Apagar' },
  eraseClear: { ar: 'ألغِ التلوين', en: 'Clear paint', hi: 'रंग हटाएँ', id: 'Bersihkan', pt: 'Limpar pintura' },

  enhanceHint: { ar: 'يزيل التشويش ويكبّر الصورة. لا يخترع ملامح وجه غير موجودة.', en: 'Cleans up noise and enlarges the photo. It doesn’t invent faces that aren’t there.', hi: 'शोर हटाता है और फ़ोटो बड़ी करता है। जो चेहरा नहीं दिखता, उसे गढ़ता नहीं।', id: 'Membersihkan bintik dan memperbesar foto. Tidak mengarang wajah yang tidak ada.', pt: 'Limpa o ruído e amplia a foto. Não inventa rostos que não estão nela.' },
  same: { ar: 'نفس الحجم', en: 'Same size', hi: 'वही साइज़', id: 'Ukuran sama', pt: 'Mesmo tamanho' },
  enhanceGo: { ar: 'وضّح الصورة', en: 'Sharpen photo', hi: 'फ़ोटो साफ़ करें', id: 'Pertajam foto', pt: 'Deixar nítida' },
  stop: { ar: 'إيقاف', en: 'Stop', hi: 'रोकें', id: 'Berhenti', pt: 'Parar' },

  szOriginal: { ar: 'الأصل', en: 'Original', hi: 'मूल', id: 'Asli', pt: 'Original' },
  szTrim: { ar: 'قص الفراغ', en: 'Trim', hi: 'खाली हटाएँ', id: 'Pangkas', pt: 'Aparar' },
  szSquare: { ar: 'مربع', en: 'Square', hi: 'चौकोर', id: 'Persegi', pt: 'Quadrado' },
  szPortrait: { ar: 'منشور', en: 'Post', hi: 'पोस्ट', id: 'Postingan', pt: 'Post' },
  szStory: { ar: 'ستوري', en: 'Story', hi: 'स्टोरी', id: 'Story', pt: 'Story' },
  szWide: { ar: 'عريض', en: 'Wide', hi: 'चौड़ा', id: 'Lebar', pt: 'Largo' },
  szPassport: { ar: 'جواز', en: 'Passport', hi: 'पासपोर्ट', id: 'Paspor', pt: 'Passaporte' },
  szVisa: { ar: 'فيزا', en: 'Visa', hi: 'वीज़ा', id: 'Visa', pt: 'Visto' },
  margin: { ar: 'الفراغ حوله', en: 'Space around', hi: 'आसपास की जगह', id: 'Ruang di sekitar', pt: 'Espaço ao redor' },
  moveHint: { ar: 'اسحب الشكل لتحريكه.', en: 'Drag the subject to move it.', hi: 'जगह बदलने के लिए खींचें।', id: 'Seret objek untuk memindahkannya.', pt: 'Arraste o objeto para mover.' },
  recentre: { ar: 'أعده إلى الوسط', en: 'Centre it', hi: 'बीच में लाएँ', id: 'Ke tengah', pt: 'Centralizar' },

  dlTitle: { ar: 'تنزيل الصورة', en: 'Download photo', hi: 'फ़ोटो डाउनलोड करें', id: 'Unduh foto', pt: 'Baixar foto' },
  dlAllTitle: { ar: 'تنزيل كل الصور', en: 'Download all photos', hi: 'सभी फ़ोटो डाउनलोड करें', id: 'Unduh semua foto', pt: 'Baixar todas as fotos' },
  format: { ar: 'الصيغة', en: 'Format', hi: 'फ़ॉर्मेट', id: 'Format', pt: 'Formato' },
  resolution: { ar: 'الدقة', en: 'Resolution', hi: 'रेज़ोल्यूशन', id: 'Resolusi', pt: 'Resolução' },
  full: { ar: 'كاملة', en: 'Full', hi: 'पूरा', id: 'Penuh', pt: 'Total' },
  small: { ar: 'خفيفة', en: 'Light', hi: 'हल्का', id: 'Ringan', pt: 'Leve' },
  jpgNote: { ar: 'صيغة JPG لا تدعم الشفافية، فتصبح الخلفية بيضاء.', en: 'JPG can’t be transparent, so the background will be white.', hi: 'JPG पारदर्शी नहीं हो सकता, इसलिए बैकग्राउंड सफ़ेद होगा।', id: 'JPG tidak bisa transparan, jadi latarnya menjadi putih.', pt: 'JPG não aceita transparência, então o fundo fica branco.' },
  save: { ar: 'احفظ الصورة', en: 'Save photo', hi: 'फ़ोटो सेव करें', id: 'Simpan foto', pt: 'Salvar foto' },
  saveZip: { ar: 'احفظ الكل في ملف ZIP', en: 'Save all as a ZIP', hi: 'सभी ZIP में सेव करें', id: 'Simpan semua sebagai ZIP', pt: 'Salvar tudo em um ZIP' },
  share: { ar: 'مشاركة', en: 'Share', hi: 'शेयर करें', id: 'Bagikan', pt: 'Compartilhar' },
  copy: { ar: 'نسخ', en: 'Copy', hi: 'कॉपी करें', id: 'Salin', pt: 'Copiar' },
  saved: { ar: 'تم الحفظ', en: 'Saved', hi: 'सेव हो गया', id: 'Tersimpan', pt: 'Salva' },
  copied: { ar: 'تم النسخ', en: 'Copied', hi: 'कॉपी हो गया', id: 'Tersalin', pt: 'Copiada' },

  stDownload: { ar: 'ينزّل الذكاء الاصطناعي لأول مرة: {done} من {total} ميغابايت', en: 'Downloading the AI for the first time: {done} of {total} MB', hi: 'पहली बार AI डाउनलोड हो रहा है: {total} में से {done} MB', id: 'Mengunduh AI untuk pertama kali: {done} dari {total} MB', pt: 'Baixando a IA pela primeira vez: {done} de {total} MB' },
  stWaiting: { ar: 'انقطع الاتصال. سيكمل وحده من {done} ميغابايت عندما يعود.', en: 'Connection lost. It will go on by itself from {done} MB when it’s back.', hi: 'कनेक्शन कट गया। लौटते ही {done} MB से अपने आप आगे बढ़ेगा।', id: 'Koneksi terputus. Akan lanjut sendiri dari {done} MB saat tersambung.', pt: 'Sem conexão. Vai continuar sozinho de {done} MB quando voltar.' },
  stOpen: { ar: 'يجهّز الذكاء الاصطناعي', en: 'Getting the AI ready', hi: 'AI तैयार हो रहा है', id: 'Menyiapkan AI', pt: 'Preparando a IA' },
  stCut: { ar: 'يزيل الخلفية', en: 'Removing the background', hi: 'बैकग्राउंड हट रहा है', id: 'Menghapus latar', pt: 'Removendo o fundo' },
  stErase: { ar: 'يمسح ويكمل ما خلفه', en: 'Erasing and filling in what’s behind', hi: 'मिटाकर पीछे का हिस्सा भर रहा है', id: 'Menghapus dan mengisi bagian belakangnya', pt: 'Apagando e completando o que está atrás' },
  stEnhance: { ar: 'يوضّح الصورة: {pct}%', en: 'Sharpening: {pct}%', hi: 'साफ़ हो रही है: {pct}%', id: 'Mempertajam: {pct}%', pt: 'Deixando nítida: {pct}%' },
  stLeft: { ar: 'بقي حوالي {time}', en: 'about {time} left', hi: 'लगभग {time} बाकी', id: 'sisa sekitar {time}', pt: 'faltam cerca de {time}' },
  batchCount: { ar: 'جاهزة: {done} من {total}', en: '{done} of {total} ready', hi: '{total} में से {done} तैयार', id: '{done} dari {total} siap', pt: '{done} de {total} prontas' },
  waitingTurn: { ar: 'في الانتظار', en: 'Waiting', hi: 'इंतज़ार में', id: 'Menunggu', pt: 'Na fila' },
  addMore: { ar: 'أضف صوراً', en: 'Add photos', hi: 'और फ़ोटो जोड़ें', id: 'Tambah foto', pt: 'Adicionar fotos' },
  batchHint: { ar: 'اضغط على أي صورة لتعديلها. الخلفية والقياس الذي تختاره يطبق على الكل.', en: 'Tap a photo to edit it. The background and size you pick apply to all of them.', hi: 'बदलने के लिए फ़ोटो पर टैप करें। चुना हुआ बैकग्राउंड और साइज़ सब पर लगता है।', id: 'Ketuk foto untuk mengedit. Latar dan ukuran yang kamu pilih berlaku untuk semuanya.', pt: 'Toque em uma foto para editar. O fundo e o tamanho escolhidos valem para todas.' },
  remove: { ar: 'أزل من القائمة', en: 'Remove from list', hi: 'सूची से हटाएँ', id: 'Hapus dari daftar', pt: 'Tirar da lista' },

  errFile: { ar: 'هذا المتصفح لا يستطيع فتح «{name}». جرّب صورة JPG أو PNG أو WebP.', en: 'This browser can’t open “{name}”. Try a JPG, PNG or WebP photo.', hi: 'यह ब्राउज़र “{name}” नहीं खोल सकता। JPG, PNG या WebP फ़ोटो आज़माएँ।', id: 'Peramban ini tidak bisa membuka “{name}”. Coba foto JPG, PNG, atau WebP.', pt: 'Este navegador não consegue abrir “{name}”. Tente uma foto JPG, PNG ou WebP.' },
  errDownload: { ar: 'لم يكتمل تنزيل الذكاء الاصطناعي. ما نزل منه محفوظ.', en: 'The AI didn’t finish downloading. The part you have is kept.', hi: 'AI का डाउनलोड पूरा नहीं हुआ। जो आ चुका है वह सेव है।', id: 'Unduhan AI belum selesai. Bagian yang sudah ada tetap tersimpan.', pt: 'O download da IA não terminou. A parte já baixada está guardada.' },
  errMemory: { ar: 'ذاكرة الجهاز لا تكفي الآن. أغلق التبويبات والتطبيقات الأخرى ثم أعد المحاولة.', en: 'This device is out of memory right now. Close other tabs and apps, then try again.', hi: 'डिवाइस की मेमोरी अभी कम है। दूसरे टैब और ऐप बंद करके फिर कोशिश करें।', id: 'Memori perangkat sedang penuh. Tutup tab dan aplikasi lain, lalu coba lagi.', pt: 'O aparelho está sem memória agora. Feche outras abas e apps e tente de novo.' },
  errOther: { ar: 'توقف العمل على هذه الصورة. أعد المحاولة.', en: 'Work on this photo stopped. Try again.', hi: 'इस फ़ोटो पर काम रुक गया। फिर कोशिश करें।', id: 'Proses foto ini terhenti. Coba lagi.', pt: 'O trabalho nesta foto parou. Tente de novo.' },
  lighter: { ar: 'نفدت ذاكرة الجهاز في المرة السابقة، لذلك يستخدم التطبيق الآن نسخة أخف من الذكاء الاصطناعي.', en: 'This device ran out of memory last time, so the app now uses a lighter AI.', hi: 'पिछली बार डिवाइस की मेमोरी कम पड़ गई थी, इसलिए अब ऐप हल्का AI इस्तेमाल करेगा।', id: 'Memori perangkat habis terakhir kali, jadi sekarang aplikasi memakai AI yang lebih ringan.', pt: 'O aparelho ficou sem memória da última vez, então o app agora usa uma IA mais leve.' },
  retry: { ar: 'أعد المحاولة', en: 'Try again', hi: 'फिर कोशिश करें', id: 'Coba lagi', pt: 'Tentar de novo' },
  notFound: { ar: 'لم يظهر شيء واضح في هذه الصورة. استخدم «أرجِع» لتلوين ما تريد إبقاءه.', en: 'Nothing stood out in this photo. Use “Bring back” to paint what you want to keep.', hi: 'इस फ़ोटो में कुछ साफ़ नहीं दिखा। जो रखना है उसे “वापस लाएँ” से रंगें।', id: 'Tidak ada objek yang menonjol di foto ini. Pakai “Kembalikan” untuk mewarnai yang ingin disimpan.', pt: 'Nada se destacou nesta foto. Use “Trazer de volta” para pintar o que quer manter.' },
  shrunk: { ar: 'الصورة كبيرة جداً لهذا الجهاز، فصُغّرت إلى {w}×{h}.', en: 'This photo is very large for this device, so it was reduced to {w}×{h}.', hi: 'यह फ़ोटो इस डिवाइस के लिए बहुत बड़ी है, इसलिए {w}×{h} कर दी गई।', id: 'Foto ini terlalu besar untuk perangkat ini, jadi diperkecil menjadi {w}×{h}.', pt: 'Esta foto é grande demais para este aparelho e foi reduzida para {w}×{h}.' },
  sec: { ar: '{n} ثانية', en: '{n} s', hi: '{n} सेकंड', id: '{n} detik', pt: '{n} s' },
  min: { ar: '{n} دقيقة', en: '{n} min', hi: '{n} मिनट', id: '{n} menit', pt: '{n} min' },
};

let lang = 'en';
export const getLang = () => lang;
export const setLang = (l) => { lang = LANGS[l] ? l : 'en'; };
export const has = (k) => k in T;
export function t(key, vars) {
  const s = T[key]?.[lang] ?? T[key]?.en ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : s;
}
export function detect(list = navigator.languages || [navigator.language]) {
  for (const l of list) {
    const c = String(l).toLowerCase().split('-')[0];
    if (LANGS[c]) return c;
  }
  return 'en';
}
export const all = T;
