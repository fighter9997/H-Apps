import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/classifier.dart';
import 'package:plainsy/core/metadata/meta_models.dart';

const _names = <int, String>{
  5: 'Object Name',
  7: 'Edit Status',
  10: 'Urgency',
  15: 'Category',
  20: 'Supplemental Category',
  25: 'Keywords',
  26: 'Content Location Code',
  27: 'Content Location Name',
  40: 'Special Instructions',
  55: 'Date Created',
  60: 'Time Created',
  62: 'Digital Creation Date',
  63: 'Digital Creation Time',
  65: 'Originating Program',
  70: 'Program Version',
  80: 'By-line',
  85: 'By-line Title',
  90: 'City',
  92: 'Sub-location',
  95: 'Province-State',
  100: 'Country Code',
  101: 'Country Name',
  103: 'Original Transmission Reference',
  105: 'Headline',
  110: 'Credit',
  115: 'Source',
  116: 'Copyright Notice',
  118: 'Contact',
  120: 'Caption-Abstract',
  122: 'Writer-Editor',
};

/// Reads the IPTC-IIM records inside a Photoshop APP13 payload
/// (after the "Photoshop 3.0\0" header) and counts other resources.
List<MetaEntry> readPhotoshopResources(List<int> b) {
  final entries = <MetaEntry>[];
  var otherResources = 0;
  var o = 0;
  while (o + 12 <= b.length && startsWithAscii(b, o, '8BIM')) {
    final id = readU16BE(b, o + 4);
    var p = o + 6;
    final nameLen = b[p];
    p += 1 + nameLen;
    if (p.isOdd) p++;
    if (p + 4 > b.length) break;
    final size = readU32BE(b, p);
    p += 4;
    final end = p + size;
    if (end > b.length) break;
    if (id == 0x0404) {
      entries.addAll(readIptc(b.sublist(p, end)));
    } else {
      otherResources++;
    }
    o = end.isOdd ? end + 1 : end;
  }
  if (otherResources > 0) {
    entries.add(
      MetaEntry(
        key: 'Photoshop data',
        value: '$otherResources',
        group: MetaGroup.editHistory,
        source: MetaSource.iptc,
      ),
    );
  }
  return entries;
}

/// Reads IPTC-IIM datasets.
List<MetaEntry> readIptc(List<int> b) {
  final values = <String, List<String>>{};
  var o = 0;
  while (o + 5 <= b.length) {
    if (b[o] != 0x1C) {
      o++;
      continue;
    }
    final record = b[o + 1];
    final dataset = b[o + 2];
    var size = readU16BE(b, o + 3);
    var p = o + 5;
    if (size & 0x8000 != 0) {
      final lenBytes = size & 0x7FFF;
      if (lenBytes > 4 || p + lenBytes > b.length) break;
      size = readUBE(b, p, lenBytes);
      p += lenBytes;
    }
    if (p + size > b.length) break;
    if (record == 2 && dataset != 0) {
      final name = _names[dataset] ?? 'IPTC 2:$dataset';
      final text = decodeText(b.sublist(p, p + size));
      (values[name] ??= []).add(text);
    }
    o = p + size;
  }
  return [
    for (final MapEntry(:key, :value) in values.entries)
      _entry(key, value.join(', ')),
  ];
}

MetaEntry _entry(String name, String value) {
  final c = classify(name, source: MetaSource.iptc, value: value);
  return MetaEntry(
    key: name,
    value: shorten(value),
    group: c.group,
    source: MetaSource.iptc,
    personal: c.personal,
  );
}
