import 'dart:convert';
import 'dart:typed_data';

import 'package:plainsy/core/metadata/bytes.dart';

/// HDR photos saved as JPEG (Android "Ultra HDR", the ISO 21496-1 gain map
/// format, and Apple's HDR JPEGs) carry a second, small JPEG after the photo:
/// the gain map, which tells HDR screens how bright each area can go. A
/// multi-picture index (MPF) in the photo says where it is.
///
/// Cleaning keeps the gain map so the photo stays HDR, strips everything
/// else from it, and writes a fresh index pointing at it.

const isoGainMapId = 'urn:iso:std:iso:ts:21496:-1\x00';
const _hdrgmNs = 'http://ns.adobe.com/hdr-gain-map/1.0/';
const _appleGainMap = 'urn:com:apple:photo:2020:aux:hdrgainmap';
const _xmpHeader = 'http://ns.adobe.com/xap/1.0/\x00';
const _mpfHeader = 'MPF\x00';

/// XML namespaces a gain map's own XMP may use. A gain map XMP that uses
/// any other is dropped rather than copied, so nothing else rides along.
const _gainMapXmpNamespaces = {
  'adobe:ns:meta/',
  'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  _hdrgmNs,
  'http://ns.apple.com/pixeldatainfo/1.0/',
  'http://ns.apple.com/HDRGainMap/1.0/',
};

/// A gain map found after a JPEG photo.
class JpegGainMap {
  const JpegGainMap({
    required this.start,
    required this.end,
    required this.kind,
    this.primaryIso,
  });

  /// Byte range of the gain map JPEG in the original file.
  final int start;
  final int end;

  final GainMapKind kind;

  /// The photo's own ISO 21496-1 marker segment payload, kept as is: it only
  /// holds the format version.
  final Uint8List? primaryIso;
}

enum GainMapKind { ultraHdr, iso, apple }

/// One segment of a JPEG header, enough to walk to the first scan.
class _Seg {
  const _Seg(this.marker, this.start, this.dataStart, this.end);

  final int marker;
  final int start;
  final int dataStart;
  final int end;
}

/// Header segments up to (not including) the first SOS.
List<_Seg> _headerSegments(Uint8List b, int from, int limit) {
  final out = <_Seg>[];
  var o = from + 2;
  while (o + 4 <= limit) {
    if (b[o] != 0xFF) break;
    final m = b[o + 1];
    if (m == 0xDA || m == 0xD9) break;
    final len = readU16BE(b, o + 2);
    if (len < 2 || o + 2 + len > limit) break;
    out.add(_Seg(m, o, o + 4, o + 2 + len));
    o += 2 + len;
  }
  return out;
}

bool _isXmp(Uint8List b, _Seg s) =>
    s.marker == 0xE1 && startsWithAscii(b, s.dataStart, _xmpHeader);

String _xmpText(Uint8List b, _Seg s) =>
    latin1.decode(b.sublist(s.dataStart + _xmpHeader.length, s.end));

/// The image's end: the EOI right after its last scan, found by walking
/// markers. Falls back to [limit].
int _jpegEnd(Uint8List b, int start, int limit) {
  var o = start + 2;
  while (o + 1 < limit) {
    if (b[o] != 0xFF) return limit;
    var m = o + 1;
    while (m < limit && b[m] == 0xFF) {
      m++;
    }
    if (m >= limit) return limit;
    final marker = b[m];
    if (marker == 0xD9) return m + 1;
    if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      o = m + 1;
      continue;
    }
    if (m + 2 >= limit) return limit;
    final len = readU16BE(b, m + 1);
    var end = m + 1 + len;
    if (len < 2 || end > limit) return limit;
    if (marker == 0xDA) {
      var p = end;
      while (p + 1 < limit) {
        if (b[p] == 0xFF) {
          final n = b[p + 1];
          if (n != 0x00 && !(n >= 0xD0 && n <= 0xD7) && n != 0xFF) break;
        }
        p++;
      }
      end = p;
    }
    o = end;
  }
  return limit;
}

/// Reads the MP entries of an MPF segment: (offset, size) of each image
/// after the first, offsets counted from the index's TIFF header.
List<(int, int)> _mpfSecondaries(Uint8List b, int tiff, int segEnd) {
  if (tiff + 8 > segEnd) return const [];
  final little = b[tiff] == 0x49 && b[tiff + 1] == 0x49;
  final big = b[tiff] == 0x4D && b[tiff + 1] == 0x4D;
  if (!little && !big) return const [];
  int u16(int o) => little ? b[o] | (b[o + 1] << 8) : readU16BE(b, o);
  int u32(int o) => little ? readU32LE(b, o) : readU32BE(b, o);
  final ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > segEnd) return const [];
  final count = u16(ifd);
  for (var i = 0; i < count; i++) {
    final e = ifd + 2 + i * 12;
    if (e + 12 > segEnd) break;
    if (u16(e) != 0xB002) continue;
    final size = u32(e + 4);
    final at = size <= 4 ? e + 8 : tiff + u32(e + 8);
    final n = size ~/ 16;
    final out = <(int, int)>[];
    for (var k = 0; k < n; k++) {
      final p = at + k * 16;
      if (p + 16 > segEnd) break;
      final len = u32(p + 4);
      final off = u32(p + 8);
      // The first entry is the photo itself (offset 0).
      if (k == 0 || off == 0 || len == 0) continue;
      out.add((off, len));
    }
    return out;
  }
  return const [];
}

/// Finds the gain map behind a JPEG photo whose own image ends at [eoiEnd].
/// Returns null for an ordinary photo, or when the index does not point to
/// a real gain map.
JpegGainMap? findGainMap(Uint8List b, int eoiEnd) {
  final header = _headerSegments(b, 0, eoiEnd);
  _Seg? mpf;
  Uint8List? iso;
  var hdrgm = false;
  for (final s in header) {
    if (s.marker == 0xE2 && startsWithAscii(b, s.dataStart, _mpfHeader)) {
      mpf ??= s;
    } else if (s.marker == 0xE2 &&
        startsWithAscii(b, s.dataStart, isoGainMapId)) {
      iso = Uint8List.fromList(b.sublist(s.dataStart, s.end));
    } else if (_isXmp(b, s) && _xmpText(b, s).contains(_hdrgmNs)) {
      hdrgm = true;
    }
  }
  if (mpf == null) return null;
  final tiff = mpf.dataStart + _mpfHeader.length;
  for (final (off, len) in _mpfSecondaries(b, tiff, mpf.end)) {
    final start = tiff + off;
    if (start < eoiEnd || start + 4 > b.length) continue;
    if (b[start] != 0xFF || b[start + 1] != 0xD8 || b[start + 2] != 0xFF) {
      continue;
    }
    final limit = start + len <= b.length ? start + len : b.length;
    final end = _jpegEnd(b, start, limit);
    final kind = _gainMapKind(b, start, end, primaryHdrgm: hdrgm);
    if (kind == null) continue;
    return JpegGainMap(start: start, end: end, kind: kind, primaryIso: iso);
  }
  return null;
}

GainMapKind? _gainMapKind(
  Uint8List b,
  int start,
  int end, {
  required bool primaryHdrgm,
}) {
  var iso = false;
  var hdrgm = false;
  var apple = false;
  for (final s in _headerSegments(b, start, end)) {
    if (s.marker == 0xE2 && startsWithAscii(b, s.dataStart, isoGainMapId)) {
      iso = true;
    } else if (_isXmp(b, s)) {
      final text = _xmpText(b, s);
      if (text.contains(_hdrgmNs)) hdrgm = true;
      if (text.contains(_appleGainMap)) apple = true;
    }
  }
  if (hdrgm && primaryHdrgm) return GainMapKind.ultraHdr;
  if (iso) return GainMapKind.iso;
  if (apple) return GainMapKind.apple;
  return null;
}

/// True when a gain map XMP packet only uses gain map namespaces.
bool _plainGainMapXmp(String text) {
  final uris = RegExp(r'''xmlns:[\w-]+\s*=\s*["']([^"']*)["']''')
      .allMatches(text)
      .map((m) => m.group(1)!)
      .toSet();
  return uris.isNotEmpty && uris.every(_gainMapXmpNamespaces.contains);
}

/// The gain map JPEG with everything but what decoders need removed: its
/// gain map description (XMP or ISO segment), colour data and the image.
Uint8List cleanGainMapImage(Uint8List b, JpegGainMap g) {
  final out = BytesBuilder(copy: false)..add([0xFF, 0xD8]);
  final header = _headerSegments(b, g.start, g.end);
  var scanStart = g.start + 2;
  for (final s in header) {
    final m = s.marker;
    final keep = switch (m) {
      0xE0 => startsWithAscii(b, s.dataStart, 'JFIF\x00'),
      0xE1 => _isXmp(b, s) && _plainGainMapXmp(_xmpText(b, s)),
      0xE2 =>
        startsWithAscii(b, s.dataStart, isoGainMapId) ||
            startsWithAscii(b, s.dataStart, 'ICC_PROFILE\x00'),
      0xEE => startsWithAscii(b, s.dataStart, 'Adobe'),
      0xFE => false,
      _ => m < 0xE0 || m > 0xEF,
    };
    if (keep) out.add(Uint8List.sublistView(b, s.start, s.end));
    scanStart = s.end;
  }
  // Everything from the first scan to the end of the image, untouched.
  out.add(Uint8List.sublistView(b, scanStart, g.end));
  return out.takeBytes();
}

/// What metadata a gain map holds beyond what cleaning keeps, in bytes.
int gainMapExtraBytes(Uint8List b, JpegGainMap g) =>
    (g.end - g.start) - cleanGainMapImage(b, g).length;

/// A minimal Ultra HDR XMP block for the photo: the gain map version and
/// the container directory that says where the gain map is.
Uint8List ultraHdrPrimaryXmp(int gainMapLength) {
  final xml =
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">'
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
      '<rdf:Description rdf:about="" '
      'xmlns:hdrgm="$_hdrgmNs" '
      'xmlns:Container="http://ns.google.com/photos/1.0/container/" '
      'xmlns:Item="http://ns.google.com/photos/1.0/container/item/" '
      'hdrgm:Version="1.0">'
      '<Container:Directory><rdf:Seq>'
      '<rdf:li rdf:parseType="Resource">'
      '<Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg"/>'
      '</rdf:li>'
      '<rdf:li rdf:parseType="Resource">'
      '<Container:Item Item:Semantic="GainMap" Item:Mime="image/jpeg" '
      'Item:Length="$gainMapLength"/>'
      '</rdf:li>'
      '</rdf:Seq></Container:Directory>'
      '</rdf:Description></rdf:RDF></x:xmpmeta>';
  return _segment(0xE1, [...ascii.encode(_xmpHeader), ...utf8.encode(xml)]);
}

Uint8List isoPrimarySegment(Uint8List payload) => _segment(0xE2, payload);

/// Size of the MPF segment [mpfSegment] writes, so the photo's size is
/// known before the index is filled in.
const mpfSegmentLength = 2 + 2 + 4 + 8 + 2 + 3 * 12 + 4 + 32;

/// A big-endian MPF segment for two images: the photo ([primarySize] bytes,
/// the whole photo JPEG) and the gain map right after it.
/// [mpfOffsetInPrimary] is where this segment starts in the photo.
Uint8List mpfSegment({
  required int primarySize,
  required int mpfOffsetInPrimary,
  required int gainMapSize,
}) {
  final body = Uint8List(mpfSegmentLength - 4);
  var o = 0;
  void put(List<int> bytes) {
    body.setRange(o, o + bytes.length, bytes);
    o += bytes.length;
  }

  void u16(int v) => put([(v >> 8) & 0xFF, v & 0xFF]);
  void u32(int v) => put(u32BE(v));

  put(ascii.encode(_mpfHeader));
  // TIFF header, big-endian, first IFD right after it.
  put([0x4D, 0x4D, 0x00, 0x2A]);
  u32(8);
  u16(3);
  // MPFVersion "0100".
  u16(0xB000);
  u16(7);
  u32(4);
  put(ascii.encode('0100'));
  // NumberOfImages: 2.
  u16(0xB001);
  u16(4);
  u32(1);
  u32(2);
  // MPEntry: two 16-byte entries after the IFD.
  const entriesAt = 8 + 2 + 3 * 12 + 4;
  u16(0xB002);
  u16(7);
  u32(32);
  u32(entriesAt);
  // No next IFD.
  u32(0);
  // The TIFF header starts 4 + 4 bytes into the segment (marker, length,
  // "MPF\0"), so offsets are counted from there.
  final tiffInPrimary = mpfOffsetInPrimary + 4 + _mpfHeader.length;
  // Entry 1: the photo, a baseline primary JPEG.
  u32(0x00030000);
  u32(primarySize);
  u32(0);
  u32(0);
  // Entry 2: the gain map.
  u32(0);
  u32(gainMapSize);
  u32(primarySize - tiffInPrimary);
  u32(0);
  return _segment(0xE2, body);
}

Uint8List _segment(int marker, List<int> payload) {
  final len = payload.length + 2;
  return Uint8List.fromList([
    0xFF,
    marker,
    (len >> 8) & 0xFF,
    len & 0xFF,
    ...payload,
  ]);
}
