import 'dart:convert';

import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/meta_models.dart';

/// UUID used by C2PA for its box in ISO-BMFF files (HEIC, AVIF, MP4).
const c2paUuid = [
  0xD8, 0xFE, 0xC3, 0xD6, 0x1B, 0x0E, 0x48, 0x3C, //
  0x92, 0x97, 0x58, 0x28, 0x87, 0x7E, 0xC4, 0x81,
];

/// Keys of the entries made from a Content Credentials (C2PA) manifest.
abstract final class C2paKeys {
  static const signer = 'C2PA signer';
  static const software = 'C2PA software';
  static const sourceType = 'C2PA source type';
  static const actions = 'C2PA actions';
  static const manifest = 'C2PA manifest';
}

/// True when the JUMBF data looks like a C2PA manifest store.
bool looksLikeC2pa(List<int> data) =>
    indexOfBytes(data, ascii.encode('c2pa')) >= 0 ||
    indexOfBytes(data, ascii.encode('jumb')) >= 0;

/// The entries describing a Content Credentials (C2PA) manifest: who signed
/// it, which software made the file, what kind of source it records, the
/// recorded actions and the manifest size.
///
/// A manifest records where a file came from. It is not personal data, so the
/// entries are not marked personal; they are still removed when cleaning.
List<MetaEntry> c2paEntries(List<int> data) {
  MetaEntry entry(String key, String value) => MetaEntry(
    key: key,
    value: value,
    group: MetaGroup.contentOrigin,
    source: MetaSource.c2pa,
  );

  final signer = _signerName(data);
  final software =
      _softwareAgent(data) ??
      _nameIn(data, 'claim_generator_info') ??
      _cborTextAfter(data, 'claim_generator');
  final sourceType = _sourceType(data);
  final actions = _actions(data);

  return [
    if (signer != null) entry(C2paKeys.signer, signer),
    if (software != null) entry(C2paKeys.software, software),
    if (sourceType != null) entry(C2paKeys.sourceType, sourceType),
    if (actions.isNotEmpty) entry(C2paKeys.actions, actions.join(', ')),
    entry(C2paKeys.manifest, formatBytes(data.length)),
  ];
}

// ------------------------------------------------------------------ CBOR

/// Finds a CBOR text string right after the CBOR text key [key].
String? _cborTextAfter(List<int> data, String key, [int start = 0]) {
  final i = _keyEnd(data, key, start);
  if (i < 0) return null;
  return _textAt(data, i);
}

/// Index just after the CBOR text key [key], or -1.
int _keyEnd(List<int> data, String key, [int start = 0]) {
  final bytes = ascii.encode(key);
  final head = bytes.length < 24 ? [0x60 + bytes.length] : [0x78, bytes.length];
  final i = indexOfBytes(data, [...head, ...bytes], start);
  return i < 0 ? -1 : i + head.length + bytes.length;
}

/// Reads a CBOR text string starting at [p].
String? _textAt(List<int> data, int at) {
  var p = at;
  if (p >= data.length) return null;
  final head = data[p];
  int len;
  if (head >= 0x60 && head <= 0x77) {
    len = head - 0x60;
    p += 1;
  } else if (head == 0x78 && p + 1 < data.length) {
    len = data[p + 1];
    p += 2;
  } else if (head == 0x79 && p + 2 < data.length) {
    len = readU16BE(data, p + 1);
    p += 3;
  } else {
    return null;
  }
  if (len == 0 || p + len > data.length) return null;
  final text = decodeText(data.sublist(p, p + len)).trim();
  return text.isEmpty ? null : shorten(text, 80);
}

/// The `name` inside the map or array that follows [key], within a short
/// window, as in `claim_generator_info: [{name: …}]`.
String? _nameIn(List<int> data, String key) {
  final i = _keyEnd(data, key);
  if (i < 0) return null;
  final end = i + 160 < data.length ? i + 160 : data.length;
  final n = _keyEnd(data.sublist(0, end), 'name', i);
  return n < 0 ? null : _textAt(data, n);
}

/// `softwareAgent` is a text in C2PA 1.x and a map with `name` in 2.x.
String? _softwareAgent(List<int> data) {
  final i = _keyEnd(data, 'softwareAgent');
  if (i < 0 || i >= data.length) return null;
  final head = data[i];
  if (head >= 0x60 && head <= 0x79) return _textAt(data, i);
  if (head >= 0xA0 && head <= 0xB7) return _nameIn(data, 'softwareAgent');
  return null;
}

/// The last part of the IPTC digital source type, for example
/// `trainedAlgorithmicMedia`.
String? _sourceType(List<int> data) {
  final url = _cborTextAfter(data, 'digitalSourceType');
  if (url == null) return null;
  final parts = url.split('/').where((p) => p.isNotEmpty);
  return parts.isEmpty ? null : parts.last;
}

const _actionNames = {
  'c2pa.created',
  'c2pa.opened',
  'c2pa.placed',
  'c2pa.edited',
  'c2pa.edited.metadata',
  'c2pa.color_adjustments',
  'c2pa.cropped',
  'c2pa.drawing',
  'c2pa.filtered',
  'c2pa.orientation',
  'c2pa.resized',
  'c2pa.converted',
  'c2pa.transcoded',
  'c2pa.repackaged',
  'c2pa.removed',
  'c2pa.published',
  'c2pa.watermarked',
  'c2pa.redacted',
  'c2pa.unknown',
};

/// The C2PA actions recorded in the manifest, in order, without repeats.
List<String> _actions(List<int> data) {
  final found = <String>[];
  var p = 0;
  while (true) {
    final i = _keyEnd(data, 'action', p);
    if (i < 0) break;
    final name = _textAt(data, i);
    if (name != null && _actionNames.contains(name) && !found.contains(name)) {
      found.add(name);
    }
    p = i;
  }
  return found;
}

// ----------------------------------------------------------- certificate

/// The organisation (or common name) of the certificate that signed the
/// manifest. The signing certificate is the first one in the chain.
String? _signerName(List<int> data) {
  for (var i = 0; i + 4 < data.length; i++) {
    if (data[i] != 0x30 || data[i + 1] != 0x82) continue;
    final subject = _certSubject(data, i);
    if (subject != null) return subject;
  }
  return null;
}

class _Tlv {
  const _Tlv(this.tag, this.start, this.end);

  final int tag;

  /// Start of the value.
  final int start;

  /// End of the value, exclusive.
  final int end;
}

_Tlv? _tlv(List<int> b, int p, [int? limit]) {
  final max = limit ?? b.length;
  if (p + 2 > max) return null;
  final tag = b[p];
  var len = b[p + 1];
  var start = p + 2;
  if (len & 0x80 != 0) {
    final n = len & 0x7F;
    if (n == 0 || n > 3 || start + n > max) return null;
    len = 0;
    for (var k = 0; k < n; k++) {
      len = (len << 8) | b[start + k];
    }
    start += n;
  }
  final end = start + len;
  if (end > max) return null;
  return _Tlv(tag, start, end);
}

/// Reads the subject of an X.509 certificate starting at [p], or null when
/// the bytes there are not a certificate.
String? _certSubject(List<int> b, int p) {
  final cert = _tlv(b, p);
  if (cert == null || cert.tag != 0x30) return null;
  final tbs = _tlv(b, cert.start, cert.end);
  if (tbs == null || tbs.tag != 0x30) return null;
  var q = tbs.start;
  final fields = <_Tlv>[];
  while (q < tbs.end && fields.length < 7) {
    final f = _tlv(b, q, tbs.end);
    if (f == null) return null;
    fields.add(f);
    q = f.end;
  }
  // [0] version is optional; then serial, signature, issuer, validity, subject.
  final offset = fields.isNotEmpty && fields.first.tag == 0xA0 ? 1 : 0;
  if (fields.length < offset + 5) return null;
  if (fields[offset].tag != 0x02) return null;
  final subject = fields[offset + 4];
  if (subject.tag != 0x30) return null;
  final names = _names(b, subject);
  return names['O'] ?? names['CN'];
}

Map<String, String> _names(List<int> b, _Tlv name) {
  final out = <String, String>{};
  var p = name.start;
  while (p < name.end) {
    final set = _tlv(b, p, name.end);
    if (set == null) break;
    var q = set.start;
    while (q < set.end) {
      final atv = _tlv(b, q, set.end);
      if (atv == null) break;
      final oid = _tlv(b, atv.start, atv.end);
      if (oid != null && oid.tag == 0x06 && oid.end - oid.start == 3) {
        final value = _tlv(b, oid.end, atv.end);
        final o = b.sublist(oid.start, oid.end);
        if (value != null && o[0] == 0x55 && o[1] == 0x04) {
          final label = switch (o[2]) {
            0x03 => 'CN',
            0x0A => 'O',
            _ => null,
          };
          if (label != null) {
            final text = decodeText(b.sublist(value.start, value.end)).trim();
            if (text.isNotEmpty) out.putIfAbsent(label, () => text);
          }
        }
      }
      q = atv.end;
    }
    p = set.end;
  }
  return out;
}
