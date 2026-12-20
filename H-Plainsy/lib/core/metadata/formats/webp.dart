import 'dart:convert';
import 'dart:typed_data';

import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/exif_reader.dart';
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/xmp_reader.dart';

const _keep = {'VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP'};

class _Chunk {
  const _Chunk(this.type, this.start, this.dataStart, this.size);

  final String type;
  final int start;
  final int dataStart;
  final int size;

  int get end => dataStart + size + (size.isOdd ? 1 : 0);
}

bool isWebp(List<int> b) =>
    b.length >= 12 &&
    startsWithAscii(b, 0, 'RIFF') &&
    startsWithAscii(b, 8, 'WEBP');

List<_Chunk> _parse(Uint8List b) {
  if (!isWebp(b)) throw const UnsupportedImageException('Not a WebP file');
  final riffEnd = (readU32LE(b, 4) + 8).clamp(0, b.length);
  final chunks = <_Chunk>[];
  var o = 12;
  while (o + 8 <= riffEnd) {
    final c = _Chunk(ascii4(b, o), o, o + 8, readU32LE(b, o + 4));
    if (c.dataStart + c.size > b.length) {
      throw const UnsupportedImageException('Truncated WebP file');
    }
    chunks.add(c);
    o = c.end;
  }
  return chunks;
}

Future<MetaReport> analyzeWebp(Uint8List b) async {
  final entries = <MetaEntry>[];
  GeoPoint? location;
  var orientation = 1;
  var icc = false;
  for (final c in _parse(b)) {
    final data = Uint8List.sublistView(b, c.dataStart, c.dataStart + c.size);
    switch (c.type) {
      case 'EXIF':
        final tiff = startsWithAscii(data, 0, 'Exif\x00\x00')
            ? data.sublist(6)
            : data;
        final r = await readExifTiff(tiff);
        entries.addAll(r.entries);
        location ??= r.location;
        orientation = r.orientation;
      case 'XMP ':
        entries.addAll(readXmp(decodeText(data)));
      case 'ICCP':
        icc = true;
      default:
        if (!_keep.contains(c.type)) {
          entries.add(
            MetaEntry(
              key: c.type.trim(),
              value: formatBytes(c.size),
              group: MetaGroup.other,
              source: MetaSource.other,
            ),
          );
        }
    }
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
    format: ImageFormat.webp,
    entries: entries,
    location: location,
    orientation: orientation,
  );
}

Uint8List cleanWebp(Uint8List b, {int orientation = 1}) {
  final chunks = _parse(b);
  final body = BytesBuilder(copy: false);
  final keepOrientation = orientation >= 2 && orientation <= 8;
  final hasVp8x = chunks.any((c) => c.type == 'VP8X');
  for (final c in chunks) {
    if (!_keep.contains(c.type)) continue;
    if (c.type == 'VP8X') {
      final copy = Uint8List.fromList(b.sublist(c.start, c.end));
      // Flags live in the first payload byte: EXIF 0x08, XMP 0x04.
      var flags = copy[8] & ~0x0C;
      if (keepOrientation) flags |= 0x08;
      copy[8] = flags;
      body.add(copy);
    } else {
      body.add(Uint8List.sublistView(b, c.start, c.end));
    }
  }
  if (keepOrientation && hasVp8x) {
    final tiff = orientationTiff(orientation);
    body
      ..add(ascii.encode('EXIF'))
      ..add(u32LE(tiff.length))
      ..add(tiff);
    if (tiff.length.isOdd) body.addByte(0);
  }
  final payload = body.takeBytes();
  return Uint8List.fromList([
    ...ascii.encode('RIFF'),
    ...u32LE(payload.length + 4),
    ...ascii.encode('WEBP'),
    ...payload,
  ]);
}
