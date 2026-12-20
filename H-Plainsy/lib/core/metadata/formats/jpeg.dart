import 'dart:convert';
import 'dart:typed_data';

import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/c2pa.dart';
import 'package:plainsy/core/metadata/exif_reader.dart';
import 'package:plainsy/core/metadata/formats/gain_map.dart';
import 'package:plainsy/core/metadata/iptc_reader.dart';
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/xmp_reader.dart';

/// One JPEG marker segment, with its byte range in the file.
class JpegSegment {
  const JpegSegment(this.marker, this.start, this.end, this.dataStart);

  /// The marker byte (the xx in FF xx).
  final int marker;

  /// Start of the marker (FF), inclusive.
  final int start;

  /// End of the segment, exclusive. For SOS it includes the scan data.
  final int end;

  /// Start of the payload (after the length bytes).
  final int dataStart;
}

class ParsedJpeg {
  const ParsedJpeg(this.segments, this.eoiEnd);

  final List<JpegSegment> segments;

  /// End of the EOI marker; bytes after it are trailing data.
  final int eoiEnd;
}

bool isJpeg(List<int> b) =>
    b.length > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF;

/// Splits a JPEG into its segments, following every scan (also progressive).
ParsedJpeg parseJpeg(Uint8List b) {
  if (!isJpeg(b)) throw const UnsupportedImageException('Not a JPEG file');
  final segments = <JpegSegment>[];
  var o = 2;
  while (o < b.length) {
    if (b[o] != 0xFF) {
      throw const UnsupportedImageException('Damaged JPEG structure');
    }
    // Skip fill bytes.
    var m = o + 1;
    while (m < b.length && b[m] == 0xFF) {
      m++;
    }
    if (m >= b.length) break;
    final marker = b[m];
    final start = m - 1;
    if (marker == 0xD9) {
      return ParsedJpeg(segments, m + 1);
    }
    if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      segments.add(JpegSegment(marker, start, m + 1, m + 1));
      o = m + 1;
      continue;
    }
    if (m + 2 >= b.length) break;
    final len = readU16BE(b, m + 1);
    if (len < 2) throw const UnsupportedImageException('Damaged JPEG segment');
    final dataStart = m + 3;
    var end = m + 1 + len;
    if (end > b.length) {
      throw const UnsupportedImageException('Truncated JPEG file');
    }
    if (marker == 0xDA) {
      // Entropy-coded data follows until a real marker.
      var p = end;
      while (p + 1 < b.length) {
        if (b[p] == 0xFF) {
          final n = b[p + 1];
          if (n != 0x00 && !(n >= 0xD0 && n <= 0xD7) && n != 0xFF) break;
        }
        p++;
      }
      end = p + 1 >= b.length ? b.length : p;
    }
    segments.add(JpegSegment(marker, start, end, dataStart));
    o = end;
  }
  // No EOI found: treat the end of the file as the end of the image.
  return ParsedJpeg(segments, b.length);
}

const _exifHeader = 'Exif\x00\x00';
const _xmpHeader = 'http://ns.adobe.com/xap/1.0/\x00';
const _xmpExtHeader = 'http://ns.adobe.com/xmp/extension/\x00';
const _psHeader = 'Photoshop 3.0\x00';

Future<MetaReport> analyzeJpeg(Uint8List b) async {
  final parsed = parseJpeg(b);
  final gain = findGainMap(b, parsed.eoiEnd);
  final entries = <MetaEntry>[];
  GeoPoint? location;
  var orientation = 1;
  var extendedXmp = 0;
  final c2paBytes = <int>[];
  var mpf = false;
  var icc = false;
  final otherApps = <String>{};

  for (final s in parsed.segments) {
    final m = s.marker;
    final data = Uint8List.sublistView(b, s.dataStart, s.end);
    if (m == 0xE1 && startsWithAscii(data, 0, _exifHeader)) {
      final r = await readExifTiff(data.sublist(_exifHeader.length));
      entries.addAll(r.entries);
      location ??= r.location;
      if (r.orientation != 1) orientation = r.orientation;
    } else if (m == 0xE1 && startsWithAscii(data, 0, _xmpHeader)) {
      final xmp = readXmp(decodeText(data.sublist(_xmpHeader.length)));
      entries.addAll(
        gain?.kind == GainMapKind.ultraHdr ? xmp.map(_keepHdrXmp) : xmp,
      );
    } else if (m == 0xE1 && startsWithAscii(data, 0, _xmpExtHeader)) {
      extendedXmp += data.length;
    } else if (m == 0xED && startsWithAscii(data, 0, _psHeader)) {
      entries.addAll(readPhotoshopResources(data.sublist(_psHeader.length)));
    } else if (m == 0xE2 && startsWithAscii(data, 0, 'ICC_PROFILE\x00')) {
      icc = true;
    } else if (m == 0xE2 && startsWithAscii(data, 0, 'MPF\x00')) {
      mpf = true;
    } else if (m == 0xE2 && startsWithAscii(data, 0, isoGainMapId)) {
      // Gain map format version, kept with the gain map.
      if (gain == null) otherApps.add('APP2 (ISO 21496-1)');
    } else if (m == 0xEB) {
      c2paBytes.addAll(data);
    } else if (m == 0xFE) {
      entries.add(
        MetaEntry(
          key: 'Comment',
          value: shorten(decodeText(data)),
          group: MetaGroup.other,
          source: MetaSource.comment,
          personal: true,
        ),
      );
    } else if (m == 0xE0 && startsWithAscii(data, 0, 'JFIF\x00')) {
      // Basic JFIF header, needed by some viewers. Kept.
    } else if (m == 0xEE && startsWithAscii(data, 0, 'Adobe')) {
      // Colour transform flag, needed to decode. Kept.
    } else if (m >= 0xE0 && m <= 0xEF) {
      otherApps.add(_appName(m, data));
    }
  }

  if (extendedXmp > 0) {
    entries.add(
      MetaEntry(
        key: 'XMP extension',
        value: formatBytes(extendedXmp),
        group: MetaGroup.editHistory,
        source: MetaSource.xmp,
      ),
    );
  }
  if (c2paBytes.isNotEmpty && looksLikeC2pa(c2paBytes)) {
    entries.addAll(c2paEntries(c2paBytes));
  } else if (c2paBytes.isNotEmpty) {
    otherApps.add('APP11');
  }
  if (gain != null) {
    entries.add(
      const MetaEntry(
        key: 'HDR gain map',
        value: 'Brightness data for HDR screens',
        group: MetaGroup.other,
        source: MetaSource.other,
        removable: false,
      ),
    );
    final extra = gainMapExtraBytes(b, gain);
    if (extra > 0) {
      entries.add(
        MetaEntry(
          key: 'Gain map metadata',
          value: formatBytes(extra),
          group: MetaGroup.other,
          source: MetaSource.other,
        ),
      );
    }
  } else if (mpf) {
    entries.add(
      const MetaEntry(
        key: 'MPF',
        value: 'Multi-picture index',
        group: MetaGroup.other,
        source: MetaSource.other,
      ),
    );
  }
  for (final name in otherApps) {
    entries.add(
      MetaEntry(
        key: name,
        value: 'Application data',
        group: MetaGroup.other,
        source: MetaSource.other,
      ),
    );
  }
  // Data after the photo, not counting a gain map that is kept.
  final trailer = gain == null
      ? b.length - parsed.eoiEnd
      : (gain.start - parsed.eoiEnd) + (b.length - gain.end);
  if (trailer > 32) {
    entries.add(
      MetaEntry(
        key: 'Trailer',
        value: formatBytes(trailer),
        group: MetaGroup.other,
        source: MetaSource.other,
      ),
    );
  }
  if (icc) {
    entries.add(
      const MetaEntry(
        key: 'ICC Profile',
        value: 'Colour profile',
        group: MetaGroup.other,
        source: MetaSource.icc,
        removable: false,
      ),
    );
  }

  return MetaReport(
    format: ImageFormat.jpeg,
    entries: entries,
    location: location,
    orientation: orientation,
  );
}

/// In an Ultra HDR photo, the XMP that points to the gain map is kept.
MetaEntry _keepHdrXmp(MetaEntry e) {
  final key = e.key;
  if (!key.startsWith('hdrgm:') && !key.startsWith('Container:')) return e;
  return MetaEntry(
    key: key,
    value: e.value,
    group: MetaGroup.other,
    source: e.source,
    removable: false,
  );
}

String _appName(int marker, List<int> data) {
  final n = indexOfZero(data, 0, data.length < 32 ? data.length : 32);
  final id = ascii
      .decode(data.sublist(0, n), allowInvalid: true)
      .replaceAll(RegExp(r'[^\x20-\x7E]'), '')
      .trim();
  final app = 'APP${marker - 0xE0}';
  return id.isEmpty ? app : '$app ($id)';
}

/// Removes every metadata segment and anything after the image, without
/// touching the compressed image data. An HDR gain map is kept, cleaned,
/// with a new index pointing at it, so the photo stays HDR.
Uint8List cleanJpeg(Uint8List b, {int orientation = 1}) {
  final parsed = parseJpeg(b);
  final gain = findGainMap(b, parsed.eoiEnd);
  final gainBytes = gain == null ? null : cleanGainMapImage(b, gain);
  final out = BytesBuilder(copy: false)..add([0xFF, 0xD8]);
  var headerWritten = false;
  var mpfAt = -1;

  void writeHeader() {
    if (orientation >= 2 && orientation <= 8) {
      final payload = [
        ...ascii.encode(_exifHeader),
        ...orientationTiff(orientation),
      ];
      final len = payload.length + 2;
      out
        ..add([0xFF, 0xE1, (len >> 8) & 0xFF, len & 0xFF])
        ..add(payload);
    }
    if (gain != null && gainBytes != null) {
      if (gain.kind == GainMapKind.ultraHdr) {
        out.add(ultraHdrPrimaryXmp(gainBytes.length));
      }
      final iso = gain.primaryIso;
      if (iso != null) out.add(isoPrimarySegment(iso));
      // Filled in once the photo's size is known.
      mpfAt = out.length;
      out.add(Uint8List(mpfSegmentLength));
    }
    headerWritten = true;
  }

  for (final s in parsed.segments) {
    final m = s.marker;
    final keep = _keepSegment(m, b, s.dataStart);
    // Put the orientation block right after the JFIF header (or first).
    if (!headerWritten && !(m == 0xE0 && keep)) writeHeader();
    if (keep) out.add(Uint8List.sublistView(b, s.start, s.end));
  }
  if (!headerWritten) writeHeader();
  out.add([0xFF, 0xD9]);
  final primary = out.takeBytes();
  if (gainBytes == null || mpfAt < 0) return primary;
  primary.setRange(
    mpfAt,
    mpfAt + mpfSegmentLength,
    mpfSegment(
      primarySize: primary.length,
      mpfOffsetInPrimary: mpfAt,
      gainMapSize: gainBytes.length,
    ),
  );
  return Uint8List.fromList([...primary, ...gainBytes]);
}

bool _keepSegment(int m, Uint8List b, int dataStart) {
  if (m == 0xE0) return startsWithAscii(b, dataStart, 'JFIF\x00');
  if (m == 0xE2) return startsWithAscii(b, dataStart, 'ICC_PROFILE\x00');
  if (m == 0xEE) return startsWithAscii(b, dataStart, 'Adobe');
  if (m >= 0xE1 && m <= 0xEF) return false;
  if (m == 0xFE) return false;
  return true;
}
