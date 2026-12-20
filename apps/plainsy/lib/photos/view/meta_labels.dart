import 'package:plainsy/core/metadata/c2pa.dart';
import 'package:plainsy/core/metadata/exif_reader.dart' show makerNoteKey;
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/l10n/l10n.dart';

/// Readable names for the tags people meet most often, in Arabic and
/// English. Other tags keep their technical name.
const _tagNames = <String, (String, String)>{
  'make': ('الشركة المصنّعة', 'Maker'),
  'model': ('طراز الجهاز', 'Device model'),
  'lensmodel': ('العدسة', 'Lens'),
  'lensmake': ('صانع العدسة', 'Lens maker'),
  'serialnumber': ('الرقم التسلسلي', 'Serial number'),
  'bodyserialnumber': ('الرقم التسلسلي للكاميرا', 'Camera serial number'),
  'lensserialnumber': ('الرقم التسلسلي للعدسة', 'Lens serial number'),
  'fnumber': ('فتحة العدسة', 'Aperture'),
  'exposuretime': ('سرعة الغالق', 'Shutter speed'),
  'isospeedratings': ('حساسية ISO', 'ISO'),
  'iso': ('حساسية ISO', 'ISO'),
  'focallength': ('البعد البؤري', 'Focal length'),
  'flash': ('الفلاش', 'Flash'),
  'whitebalance': ('توازن الأبيض', 'White balance'),
  'scenecapturetype': ('نوع المشهد', 'Scene type'),
  'exposuremode': ('وضع التعريض', 'Exposure mode'),
  'meteringmode': ('وضع القياس', 'Metering mode'),
  'software': ('البرنامج', 'Software'),
  'creatortool': ('أداة الإنشاء', 'Creator tool'),
  'hostcomputer': ('الجهاز المضيف', 'Host computer'),
  'datetime': ('تاريخ التعديل', 'Date modified'),
  'datetimeoriginal': ('تاريخ الالتقاط', 'Date taken'),
  'datetimedigitized': ('تاريخ الحفظ', 'Date digitised'),
  'createdate': ('تاريخ الإنشاء', 'Date created'),
  'modifydate': ('تاريخ التعديل', 'Date modified'),
  'offsettime': ('المنطقة الزمنية', 'Time zone'),
  'offsettimeoriginal': ('المنطقة الزمنية للالتقاط', 'Time zone taken'),
  'gpslatitude': ('خط العرض', 'Latitude'),
  'gpslongitude': ('خط الطول', 'Longitude'),
  'gpsaltitude': ('الارتفاع', 'Altitude'),
  'gpstimestamp': ('وقت GPS', 'GPS time'),
  'gpsdatestamp': ('تاريخ GPS', 'GPS date'),
  'gpsimgdirection': ('اتجاه التصوير', 'Direction'),
  'gpsspeed': ('السرعة', 'Speed'),
  'city': ('المدينة', 'City'),
  'country': ('البلد', 'Country'),
  'artist': ('اسم المصوّر', 'Artist'),
  'creator': ('صاحب الصورة', 'Creator'),
  'by-line': ('اسم المصوّر', 'By-line'),
  'copyright': ('حقوق النشر', 'Copyright'),
  'usercomment': ('ملاحظة', 'User comment'),
  'comment': ('تعليق', 'Comment'),
  'imagedescription': ('الوصف', 'Description'),
  'description': ('الوصف', 'Description'),
  'title': ('العنوان', 'Title'),
  'keywords': ('الكلمات المفتاحية', 'Keywords'),
  'orientation': ('اتجاه الصورة', 'Orientation'),
  'imageuniqueid': ('معرّف الصورة', 'Image ID'),
  'documentid': ('معرّف المستند', 'Document ID'),
  'instanceid': ('معرّف النسخة', 'Instance ID'),
  'originaldocumentid': ('معرّف المستند الأصلي', 'Original document ID'),
  'thumbnail image': ('الصورة المصغّرة', 'Thumbnail image'),
  'thumbnail compression': ('ضغط الصورة المصغّرة', 'Thumbnail compression'),
  'thumbnail xresolution': ('دقة المصغّرة الأفقية', 'Thumbnail X resolution'),
  'thumbnail yresolution': ('دقة المصغّرة العمودية', 'Thumbnail Y resolution'),
  'thumbnail resolutionunit': (
    'وحدة دقة المصغّرة',
    'Thumbnail resolution unit',
  ),
  'icc profile': ('ملف الألوان', 'Colour profile'),
  'makernote': ('بيانات الشركة المصنّعة', 'Maker note'),
  'trailer': ('بيانات بعد نهاية الصورة', 'Data after the image'),
  'mpf': ('فهرس الصور المتعددة', 'Multi-picture index'),
  'hdr gain map': ('بيانات سطوع HDR', 'HDR brightness data'),
  'gain map metadata': ('بيانات داخل صورة HDR', 'Data inside the HDR map'),
  'version': ('الإصدار', 'Version'),
  'directory': ('دليل الصور داخل الملف', 'Images in the file'),
};

bool _isArabic(AppLocalizations l10n) => l10n.localeName.startsWith('ar');

/// The bare tag name, without an XMP namespace prefix such as `xmp:`.
String _bare(String key) {
  final colon = key.lastIndexOf(':');
  return (colon >= 0 ? key.substring(colon + 1) : key).toLowerCase();
}

/// A readable name for [entry], or null when only the technical name exists.
String? friendlyName(AppLocalizations l10n, MetaEntry entry) {
  switch (entry.key) {
    case C2paKeys.signer:
      return l10n.c2paSigner;
    case C2paKeys.software:
      return l10n.c2paSoftware;
    case C2paKeys.sourceType:
      return l10n.c2paSourceType;
    case C2paKeys.actions:
      return l10n.c2paActions;
    case C2paKeys.manifest:
      return l10n.c2paManifest;
  }
  final names = _tagNames[_bare(entry.key)];
  if (names == null) return null;
  return _isArabic(l10n) ? names.$1 : names.$2;
}

/// The value as people should read it. C2PA codes become plain words; the
/// original code stays available through [technicalValue].
String friendlyValue(AppLocalizations l10n, MetaEntry entry) {
  if (entry.key == C2paKeys.sourceType) {
    return _sourceType(l10n, entry.value) ?? entry.value;
  }
  if (entry.key == C2paKeys.actions) {
    return entry.value
        .split(', ')
        .map((a) => _action(l10n, a) ?? a)
        .join(_isArabic(l10n) ? '، ' : ', ');
  }
  if (entry.key == makerNoteKey) {
    final m = RegExp(r'^(\d+) fields$').firstMatch(entry.value);
    if (m != null) return l10n.makerNoteFields(int.parse(m.group(1)!));
  }
  return tidyNumbers(entry.value);
}

/// Rounds long decimals such as 0.53349999999999997 to 0.5335, so values
/// read like numbers a person would write. Short numbers stay as they are.
String tidyNumbers(String value) =>
    value.replaceAllMapped(RegExp(r'-?\d+\.\d{5,}'), (m) {
      final n = double.tryParse(m.group(0)!);
      if (n == null) return m.group(0)!;
      var s = n.toStringAsFixed(4);
      if (s.contains('.')) {
        s = s.replaceFirst(RegExp(r'0+$'), '').replaceFirst(RegExp(r'\.$'), '');
      }
      return s;
    });

/// The raw value when [friendlyValue] replaced it with words, else null.
String? technicalValue(AppLocalizations l10n, MetaEntry entry) {
  // Only the C2PA codes are worth showing next to their plain words.
  if (entry.key != C2paKeys.sourceType && entry.key != C2paKeys.actions) {
    return null;
  }
  final shown = friendlyValue(l10n, entry);
  return shown == entry.value ? null : entry.value;
}

String? _sourceType(AppLocalizations l10n, String code) => switch (code) {
  'trainedAlgorithmicMedia' => l10n.srcTrainedAi,
  'compositeWithTrainedAlgorithmicMedia' => l10n.srcCompositeAi,
  'compositeSynthetic' => l10n.srcCompositeAi,
  'algorithmicMedia' => l10n.srcAlgorithmic,
  'digitalCapture' || 'computationalCapture' => l10n.srcCapture,
  'digitalArt' => l10n.srcDigitalArt,
  'composite' || 'compositeCapture' => l10n.srcComposite,
  'screenCapture' => l10n.srcScreen,
  'minorHumanEdits' || 'humanEdits' => l10n.srcHumanEdits,
  _ => null,
};

String? _action(AppLocalizations l10n, String action) => switch (action) {
  'c2pa.created' => l10n.actCreated,
  'c2pa.opened' => l10n.actOpened,
  'c2pa.edited' || 'c2pa.edited.metadata' => l10n.actEdited,
  'c2pa.converted' || 'c2pa.transcoded' => l10n.actConverted,
  'c2pa.resized' => l10n.actResized,
  'c2pa.cropped' => l10n.actCropped,
  'c2pa.filtered' => l10n.actFiltered,
  'c2pa.color_adjustments' => l10n.actColor,
  'c2pa.placed' => l10n.actPlaced,
  'c2pa.published' => l10n.actPublished,
  _ => null,
};
