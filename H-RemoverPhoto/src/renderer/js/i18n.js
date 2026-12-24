// Every word the app shows, in its five languages.
export const LANGS = { ar: 'العربية', en: 'English', hi: 'हिन्दी', id: 'Indonesia', pt: 'Português' };
export const RTL = new Set(['ar']);

const T = {
  headline: { ar: 'أزل خلفية أي صورة', en: 'Remove any photo’s background', hi: 'किसी भी फ़ोटो का बैकग्राउंड हटाएँ', id: 'Hapus latar foto apa pun', pt: 'Remova o fundo de qualquer foto' },
  sub: { ar: 'الذكاء الاصطناعي يعمل داخل حاسوبك، فلا تُرفع صورك إلى أي مكان. مجاني، بلا حساب، وبالدقة الكاملة.', en: 'The AI runs on your own computer, so your photos are never uploaded. Free, no account, full resolution.', hi: 'AI आपके अपने कंप्यूटर पर चलता है, इसलिए फ़ोटो कहीं अपलोड नहीं होतीं। मुफ़्त, बिना अकाउंट, पूरे रेज़ोल्यूशन में।', id: 'AI berjalan di komputermu sendiri, jadi foto tidak pernah diunggah. Gratis, tanpa akun, resolusi penuh.', pt: 'A IA roda no seu próprio computador, e suas fotos nunca são enviadas. Grátis, sem conta, em resolução total.' },
  pick: { ar: 'اختر صورة', en: 'Choose a photo', hi: 'फ़ोटो चुनें', id: 'Pilih foto', pt: 'Escolher foto' },
  pickHint: { ar: 'أو اسحب صورك إلى أي مكان في النافذة', en: 'or drop your photos anywhere in the window', hi: 'या फ़ोटो को विंडो में कहीं भी छोड़ें', id: 'atau letakkan foto di mana saja di jendela ini', pt: 'ou solte suas fotos em qualquer lugar da janela' },
  alsoErase: { ar: 'امسح شيئاً من صورة', en: 'Erase something from a photo', hi: 'फ़ोटो से कुछ मिटाएँ', id: 'Hapus sesuatu dari foto', pt: 'Apagar algo de uma foto' },
  alsoEnhance: { ar: 'وضّح صورة قديمة أو ضبابية', en: 'Sharpen an old or blurry photo', hi: 'पुरानी या धुंधली फ़ोटो साफ़ करें', id: 'Pertajam foto lama atau buram', pt: 'Deixar nítida uma foto antiga ou borrada' },
  original: { ar: 'الصورة الأصلية', en: 'Original photo', hi: 'मूल फ़ोटो', id: 'Foto asli', pt: 'Foto original' },
  dragMe: { ar: 'اسحب للمقارنة', en: 'Drag to compare', hi: 'तुलना के लिए खींचें', id: 'Geser untuk membandingkan', pt: 'Arraste para comparar' },
  dropNow: { ar: 'اترك الصورة هنا', en: 'Drop it here', hi: 'यहाँ छोड़ें', id: 'Lepaskan di sini', pt: 'Solte aqui' },

  language: { ar: 'اللغة', en: 'Language', hi: 'भाषा', id: 'Bahasa', pt: 'Idioma' },
  about: { ar: 'عن التطبيق', en: 'About', hi: 'ऐप के बारे में', id: 'Tentang', pt: 'Sobre' },
  version: { ar: 'الإصدار {v}', en: 'Version {v}', hi: 'संस्करण {v}', id: 'Versi {v}', pt: 'Versão {v}' },
  aboutText: { ar: 'تطبيق مجاني مفتوح المصدر: بلا إعلانات ولا علامة مائية ولا حد لعدد الصور. يعمل دون إنترنت ولا يرسل أي شيء.', en: 'A free, open-source app: no ads, no watermark, no limit on the number of photos. It works without internet and sends nothing anywhere.', hi: 'मुफ़्त, ओपन-सोर्स ऐप: न विज्ञापन, न वॉटरमार्क, न फ़ोटो की कोई सीमा। यह बिना इंटरनेट चलता है और कहीं कुछ नहीं भेजता।', id: 'Aplikasi gratis dan sumber terbuka: tanpa iklan, tanpa watermark, tanpa batas jumlah foto. Berjalan tanpa internet dan tidak mengirim apa pun.', pt: 'App grátis e de código aberto: sem anúncios, sem marca d’água, sem limite de fotos. Funciona sem internet e não envia nada.' },
  credits: { ar: 'المصادر والتراخيص', en: 'Credits and licences', hi: 'श्रेय और लाइसेंस', id: 'Kredit dan lisensi', pt: 'Créditos e licenças' },
  creditsText: { ar: 'إزالة الخلفية: BiRefNet (رخصة MIT). مسح العناصر: MI-GAN (رخصة MIT). التوضيح: Real-ESRGAN (رخصة BSD). المحرك: ONNX Runtime Web (رخصة MIT). النافذة: Electron (رخصة MIT). الخطوط: Alexandria وIBM Plex (رخصة OFL). صورة البداية من Open Images برخصة CC BY 2.0:', en: 'Background removal: BiRefNet (MIT). Object eraser: MI-GAN (MIT). Sharpening: Real-ESRGAN (BSD). Engine: ONNX Runtime Web (MIT). Window: Electron (MIT). Fonts: Alexandria and IBM Plex (OFL). The photo on the first screen is from Open Images under CC BY 2.0:', hi: 'बैकग्राउंड हटाना: BiRefNet (MIT)। चीज़ें मिटाना: MI-GAN (MIT)। साफ़ करना: Real-ESRGAN (BSD)। इंजन: ONNX Runtime Web (MIT)। विंडो: Electron (MIT)। फ़ॉन्ट: Alexandria और IBM Plex (OFL)। पहली स्क्रीन की फ़ोटो Open Images से, CC BY 2.0 के तहत:', id: 'Penghapus latar: BiRefNet (MIT). Penghapus objek: MI-GAN (MIT). Penajam: Real-ESRGAN (BSD). Mesin: ONNX Runtime Web (MIT). Jendela: Electron (MIT). Huruf: Alexandria dan IBM Plex (OFL). Foto di layar pertama dari Open Images dengan lisensi CC BY 2.0:', pt: 'Remoção de fundo: BiRefNet (MIT). Apagador: MI-GAN (MIT). Nitidez: Real-ESRGAN (BSD). Motor: ONNX Runtime Web (MIT). Janela: Electron (MIT). Fontes: Alexandria e IBM Plex (OFL). A foto da primeira tela é do Open Images, sob CC BY 2.0:' },
  code: { ar: 'الكود المفتوح', en: 'Source code', hi: 'सोर्स कोड', id: 'Kode sumber', pt: 'Código-fonte' },
  close: { ar: 'إغلاق', en: 'Close', hi: 'बंद करें', id: 'Tutup', pt: 'Fechar' },

  tools: { ar: 'الأدوات', en: 'Tools', hi: 'टूल', id: 'Alat', pt: 'Ferramentas' },
  tabBg: { ar: 'الخلفية', en: 'Background', hi: 'बैकग्राउंड', id: 'Latar', pt: 'Fundo' },
  tabEdges: { ar: 'الحواف', en: 'Touch up', hi: 'किनारे', id: 'Tepi', pt: 'Retoque' },
  tabErase: { ar: 'المسح', en: 'Erase', hi: 'मिटाएँ', id: 'Hapus', pt: 'Apagar' },
  tabEnhance: { ar: 'التوضيح', en: 'Sharpen', hi: 'साफ़ करें', id: 'Pertajam', pt: 'Nitidez' },
  tabSize: { ar: 'القياس', en: 'Size', hi: 'साइज़', id: 'Ukuran', pt: 'Tamanho' },
  photos: { ar: 'الصور', en: 'Photos', hi: 'फ़ोटो', id: 'Foto', pt: 'Fotos' },
  undo: { ar: 'تراجع', en: 'Undo', hi: 'वापस लें', id: 'Urungkan', pt: 'Desfazer' },
  redo: { ar: 'إعادة', en: 'Redo', hi: 'फिर करें', id: 'Ulangi', pt: 'Refazer' },
  compare: { ar: 'قارن', en: 'Compare', hi: 'तुलना', id: 'Bandingkan', pt: 'Comparar' },
  compareHint: { ar: 'اضغط مطولاً لرؤية الأصل', en: 'Hold to see the original', hi: 'मूल फ़ोटो देखने के लिए दबाए रखें', id: 'Tahan untuk melihat aslinya', pt: 'Segure para ver a original' },
  fit: { ar: 'عرض الصورة كاملة', en: 'Fit to screen', hi: 'स्क्रीन पर फ़िट करें', id: 'Paskan ke layar', pt: 'Ajustar à tela' },

  bgNone: { ar: 'شفافة', en: 'None', hi: 'पारदर्शी', id: 'Transparan', pt: 'Nenhum' },
  bgBlur: { ar: 'ضبابية', en: 'Blur', hi: 'धुंधला', id: 'Buram', pt: 'Desfoque' },
  bgColour: { ar: 'لون', en: 'Colour', hi: 'रंग', id: 'Warna', pt: 'Cor' },
  bgPhoto: { ar: 'صورة', en: 'Photo', hi: 'फ़ोटो', id: 'Foto', pt: 'Foto' },
  bgCustom: { ar: 'لون آخر', en: 'Any colour', hi: 'कोई भी रंग', id: 'Warna lain', pt: 'Outra cor' },
  colours: { ar: 'الألوان', en: 'Colours', hi: 'रंग', id: 'Warna', pt: 'Cores' },
  shadow: { ar: 'الظل', en: 'Shadow', hi: 'छाया', id: 'Bayangan', pt: 'Sombra' },
  shNone: { ar: 'بدون', en: 'None', hi: 'नहीं', id: 'Tanpa', pt: 'Sem' },
  shSoft: { ar: 'ناعم', en: 'Soft', hi: 'हल्की', id: 'Lembut', pt: 'Suave' },
  shFloor: { ar: 'على الأرض', en: 'On the floor', hi: 'ज़मीन पर', id: 'Di lantai', pt: 'No chão' },
  blurAmount: { ar: 'قوة الضباب', en: 'Blur strength', hi: 'धुंधलापन', id: 'Kekuatan buram', pt: 'Intensidade' },

  brushErase: { ar: 'امسح', en: 'Remove', hi: 'हटाएँ', id: 'Buang', pt: 'Remover' },
  brushKeep: { ar: 'أرجِع', en: 'Bring back', hi: 'वापस लाएँ', id: 'Kembalikan', pt: 'Trazer de volta' },
  brushSize: { ar: 'حجم الفرشاة', en: 'Brush size', hi: 'ब्रश का साइज़', id: 'Ukuran kuas', pt: 'Tamanho do pincel' },
  brushHint: { ar: 'ارسم على الصورة. كبّر بعجلة الفأرة للتفاصيل الصغيرة، واسحب مع مفتاح المسافة للتنقل.', en: 'Paint on the photo. Scroll to zoom in on small details, and drag with the space bar held to move around.', hi: 'फ़ोटो पर रंगें। बारीकियों के लिए स्क्रॉल से ज़ूम करें, और स्पेस दबाकर खींचने से फ़ोटो खिसकाएँ।', id: 'Sapukan di foto. Gulir untuk memperbesar detail kecil, dan seret sambil menahan spasi untuk bergeser.', pt: 'Pinte sobre a foto. Role para ampliar detalhes e arraste com a barra de espaço para se mover.' },

  eraseHint: { ar: 'لوّن الشيء الذي تريد مسحه، ثم اضغط الزر.', en: 'Paint over what you want gone, then press the button.', hi: 'जो हटाना है उस पर रंगें, फिर बटन दबाएँ।', id: 'Warnai yang ingin dihilangkan, lalu tekan tombol.', pt: 'Pinte o que quer tirar e toque no botão.' },
  eraseGo: { ar: 'امسحه من الصورة', en: 'Erase it', hi: 'इसे मिटाएँ', id: 'Hapus ini', pt: 'Apagar' },
  eraseClear: { ar: 'ألغِ التلوين', en: 'Clear paint', hi: 'रंग हटाएँ', id: 'Bersihkan', pt: 'Limpar pintura' },

  enhanceHint: { ar: 'يزيل التشويش ويكبّر الصورة. لا يخترع ملامح وجه غير موجودة.', en: 'Cleans up noise and enlarges the photo. It doesn’t invent faces that aren’t there.', hi: 'शोर हटाता है और फ़ोटो बड़ी करता है। जो चेहरा नहीं दिखता, उसे गढ़ता नहीं।', id: 'Membersihkan bintik dan memperbesar foto. Tidak mengarang wajah yang tidak ada.', pt: 'Limpa o ruído e amplia a foto. Não inventa rostos que não estão nela.' },
  same: { ar: 'نفس الحجم', en: 'Same size', hi: 'वही साइज़', id: 'Ukuran sama', pt: 'Original' },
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


  together: { ar: 'طبّق هذا الشكل على كل الصور', en: 'Use this look on every photo', hi: 'यही रूप सभी फ़ोटो पर लगाएँ', id: 'Pakai tampilan ini untuk semua foto', pt: 'Usar este visual em todas as fotos' },
  savePhoto: { ar: 'حفظ الصورة', en: 'Save photo', hi: 'फ़ोटो सेव करें', id: 'Simpan foto', pt: 'Salvar foto' },
  saveAll: { ar: 'حفظ كل الصور', en: 'Save all photos', hi: 'सभी फ़ोटो सेव करें', id: 'Simpan semua foto', pt: 'Salvar todas as fotos' },
  format: { ar: 'الصيغة', en: 'Format', hi: 'फ़ॉर्मेट', id: 'Format', pt: 'Formato' },
  resolution: { ar: 'الدقة', en: 'Resolution', hi: 'रेज़ोल्यूशन', id: 'Resolusi', pt: 'Resolução' },
  full: { ar: 'كاملة', en: 'Full', hi: 'पूरा', id: 'Penuh', pt: 'Total' },
  small: { ar: 'خفيفة', en: 'Light', hi: 'हल्का', id: 'Ringan', pt: 'Leve' },
  jpgNote: { ar: 'صيغة JPG لا تدعم الشفافية، فتصبح الخلفية بيضاء.', en: 'JPG can’t be transparent, so the background will be white.', hi: 'JPG पारदर्शी नहीं हो सकता, इसलिए बैकग्राउंड सफ़ेद होगा।', id: 'JPG tidak bisa transparan, jadi latarnya menjadi putih.', pt: 'JPG não aceita transparência, então o fundo fica branco.' },
  where: { ar: 'اختر مكان الحفظ', en: 'Choose where to save', hi: 'सेव करने की जगह चुनें', id: 'Pilih tempat menyimpan', pt: 'Escolher onde salvar' },
  copy: { ar: 'نسخ', en: 'Copy', hi: 'कॉपी करें', id: 'Salin', pt: 'Copiar' },
  saved: { ar: 'حُفظت الصورة', en: 'Photo saved', hi: 'फ़ोटो सेव हो गई', id: 'Foto tersimpan', pt: 'Foto salva' },
  savedAll: { ar: 'عدد الصور المحفوظة: {n}', en: 'Photos saved: {n}', hi: 'सेव हुई फ़ोटो: {n}', id: 'Foto tersimpan: {n}', pt: 'Fotos salvas: {n}' },
  reveal: { ar: 'اعرض مكانها', en: 'Show in folder', hi: 'फ़ोल्डर में दिखाएँ', id: 'Tampilkan di folder', pt: 'Mostrar na pasta' },
  copied: { ar: 'نُسخت الصورة', en: 'Photo copied', hi: 'फ़ोटो कॉपी हो गई', id: 'Foto disalin', pt: 'Foto copiada' },

  stOpen: { ar: 'يجهّز الذكاء الاصطناعي', en: 'Getting the AI ready', hi: 'AI तैयार हो रहा है', id: 'Menyiapkan AI', pt: 'Preparando a IA' },
  stCut: { ar: 'يزيل الخلفية', en: 'Removing the background', hi: 'बैकग्राउंड हट रहा है', id: 'Menghapus latar', pt: 'Removendo o fundo' },
  stErase: { ar: 'يمسح ويكمل ما خلفه', en: 'Erasing and filling in what’s behind', hi: 'मिटाकर पीछे का हिस्सा भर रहा है', id: 'Menghapus dan mengisi bagian belakangnya', pt: 'Apagando e completando o que está atrás' },
  stEnhance: { ar: 'يوضّح الصورة: {pct}%', en: 'Sharpening: {pct}%', hi: 'साफ़ हो रही है: {pct}%', id: 'Mempertajam: {pct}%', pt: 'Deixando nítida: {pct}%' },
  stLeft: { ar: 'بقي حوالي {time}', en: 'about {time} left', hi: 'लगभग {time} बाकी', id: 'sisa sekitar {time}', pt: 'faltam cerca de {time}' },
  stQueue: { ar: 'ينتظر انتهاء الصورة الأخرى', en: 'Waiting for the other photo to finish', hi: 'दूसरी फ़ोटो पूरी होने का इंतज़ार', id: 'Menunggu foto lain selesai', pt: 'Esperando a outra foto terminar' },
  batchCount: { ar: 'جاهزة: {done} من {total}', en: '{done} of {total} ready', hi: '{total} में से {done} तैयार', id: '{done} dari {total} siap', pt: '{done} de {total} prontas' },
  addMore: { ar: 'أضف صوراً', en: 'Add photos', hi: 'और फ़ोटो जोड़ें', id: 'Tambah foto', pt: 'Adicionar fotos' },
  remove: { ar: 'أزل من القائمة', en: 'Remove from list', hi: 'सूची से हटाएँ', id: 'Hapus dari daftar', pt: 'Tirar da lista' },
  removed: { ar: 'أُزيلت «{name}» من القائمة', en: '“{name}” was taken off the list', hi: '“{name}” सूची से हटाई गई', id: '“{name}” dihapus dari daftar', pt: '“{name}” saiu da lista' },

  errFile: { ar: 'تعذّر فتح «{name}». جرّب صورة JPG أو PNG أو WebP.', en: '“{name}” couldn’t be opened. Try a JPG, PNG or WebP photo.', hi: '“{name}” नहीं खुल सकी। JPG, PNG या WebP फ़ोटो आज़माएँ।', id: '“{name}” tidak bisa dibuka. Coba foto JPG, PNG, atau WebP.', pt: 'Não foi possível abrir “{name}”. Tente uma foto JPG, PNG ou WebP.' },
  errFiles: { ar: 'بعض ملفات التطبيق ناقصة أو تالفة. أعد تثبيته لإصلاحه.', en: 'Some of the app’s files are missing or damaged. Install it again to fix this.', hi: 'ऐप की कुछ फ़ाइलें गायब या ख़राब हैं। ठीक करने के लिए इसे फिर से इंस्टॉल करें।', id: 'Beberapa file aplikasi hilang atau rusak. Pasang ulang untuk memperbaikinya.', pt: 'Alguns arquivos do app estão faltando ou danificados. Instale de novo para corrigir.' },
  errMemory: { ar: 'ذاكرة الحاسوب لا تكفي الآن. أغلق التطبيقات الأخرى ثم أعد المحاولة.', en: 'Your computer is out of memory right now. Close other apps, then try again.', hi: 'कंप्यूटर की मेमोरी अभी कम है। दूसरे ऐप बंद करके फिर कोशिश करें।', id: 'Memori komputer sedang penuh. Tutup aplikasi lain, lalu coba lagi.', pt: 'O computador está sem memória agora. Feche outros apps e tente de novo.' },
  errSave: { ar: 'تعذّر الحفظ في هذا المكان. تأكد من وجود مساحة كافية أو اختر مجلداً آخر.', en: 'It couldn’t be saved there. Check that there is enough space, or choose another folder.', hi: 'यहाँ सेव नहीं हो सका। जगह बची है या नहीं देखें, या दूसरा फ़ोल्डर चुनें।', id: 'Tidak bisa disimpan di sana. Periksa sisa ruang, atau pilih folder lain.', pt: 'Não foi possível salvar ali. Veja se há espaço ou escolha outra pasta.' },
  errOther: { ar: 'توقف العمل على هذه الصورة. أعد المحاولة.', en: 'Work on this photo stopped. Try again.', hi: 'इस फ़ोटो पर काम रुक गया। फिर कोशिश करें।', id: 'Proses foto ini terhenti. Coba lagi.', pt: 'O trabalho nesta foto parou. Tente de novo.' },
  lighter: { ar: 'نفدت ذاكرة الحاسوب في المرة السابقة، لذلك يستخدم التطبيق الآن نسخة أخف من الذكاء الاصطناعي.', en: 'Your computer ran out of memory last time, so the app now uses a lighter AI.', hi: 'पिछली बार कंप्यूटर की मेमोरी कम पड़ गई थी, इसलिए अब ऐप हल्का AI इस्तेमाल करेगा।', id: 'Memori komputer habis terakhir kali, jadi sekarang aplikasi memakai AI yang lebih ringan.', pt: 'O computador ficou sem memória da última vez, então o app agora usa uma IA mais leve.' },
  retry: { ar: 'أعد المحاولة', en: 'Try again', hi: 'फिर कोशिश करें', id: 'Coba lagi', pt: 'Tentar de novo' },
  notFound: { ar: 'لم يظهر شيء واضح في هذه الصورة. استخدم «أرجِع» لتلوين ما تريد إبقاءه.', en: 'Nothing stood out in this photo. Use “Bring back” to paint what you want to keep.', hi: 'इस फ़ोटो में कुछ साफ़ नहीं दिखा। जो रखना है उसे “वापस लाएँ” से रंगें।', id: 'Tidak ada objek yang menonjol di foto ini. Pakai “Kembalikan” untuk mewarnai yang ingin disimpan.', pt: 'Nada se destacou nesta foto. Use “Trazer de volta” para pintar o que quer manter.' },
  shrunk: { ar: 'الصورة كبيرة جداً لذاكرة هذا الحاسوب، فصُغّرت إلى {w}×{h}.', en: 'This photo is very large for this computer’s memory, so it was reduced to {w}×{h}.', hi: 'यह फ़ोटो इस कंप्यूटर की मेमोरी के लिए बहुत बड़ी है, इसलिए {w}×{h} कर दी गई।', id: 'Foto ini terlalu besar untuk memori komputer ini, jadi diperkecil menjadi {w}×{h}.', pt: 'Esta foto é grande demais para a memória deste computador e foi reduzida para {w}×{h}.' },
  sec: { ar: '{n} ثانية', en: '{n} s', hi: '{n} सेकंड', id: '{n} detik', pt: '{n} s' },
  min: { ar: '{n} دقيقة', en: '{n} min', hi: '{n} मिनट', id: '{n} menit', pt: '{n} min' },

  closeAsk: { ar: 'لديك تعديلات لم تُحفظ بعد', en: 'You have unsaved edits', hi: 'आपके बदलाव अभी सेव नहीं हुए', id: 'Ada perubahan yang belum disimpan', pt: 'Há edições não salvas' },
  closeText: { ar: 'إذا أغلقت التطبيق الآن فستفقدها. الصور الأصلية تبقى كما هي.', en: 'If you close the app now they will be lost. Your original photos stay as they are.', hi: 'अभी ऐप बंद करने पर वे खो जाएँगे। आपकी मूल फ़ोटो वैसी ही रहेंगी।', id: 'Jika aplikasi ditutup sekarang, perubahan akan hilang. Foto asli tetap seperti semula.', pt: 'Se você fechar o app agora, elas serão perdidas. As fotos originais continuam como estão.' },
  closeStay: { ar: 'ابقَ', en: 'Stay', hi: 'रुकें', id: 'Tetap di sini', pt: 'Ficar' },
  closeGo: { ar: 'أغلق دون حفظ', en: 'Close without saving', hi: 'बिना सेव किए बंद करें', id: 'Tutup tanpa menyimpan', pt: 'Fechar sem salvar' },
};

let lang = 'en';
export const getLang = () => lang;
export const setLang = (l) => { lang = LANGS[l] ? l : 'en'; };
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
