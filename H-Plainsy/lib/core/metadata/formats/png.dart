import 'dart:convert';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/c2pa.dart';
import 'package:plainsy/core/metadata/classifier.dart';
import 'package:plainsy/core/metadata/exif_reader.dart';
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/xmp_reader.dart';

const _signature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

/// Chunks needed to show the picture correctly. Everything else is dropped.
const _keep = {
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', //
  'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT', 'cICP', 'mDCV', 'cLLI',
  'hIST', 'sPLT',
};

class PngChunk {
  const PngChunk(this.type, this.start, this.dataStart, this.length);

  final String type;
  final int start;
  final int dataStart;
  final int length;

  int get end => dataStart + length + 4;
}

bool isPng(List<int> b) {
  if (b.length < 8) return false;
  for (var i = 0; i < 8; i++) {
    if (b[i] != _signature[i]) return false;
  }
  return true;
}

List<PngChunk> parsePng(Uint8List b) {
  if (!isPng(b)) throw const UnsupportedImageException('Not a PNG file');
  final chunks = <PngChunk>[];
  var o = 8;
  while (o + 8 <= b.length) {
    final len = readU32BE(b, o);
    final type = ascii4(b, o + 4);
    final c = PngChunk(type, o, o + 8, len);
    if (c.end > b.length) {
      throw const UnsupportedImageException('Truncated PNG file');
    }
    chunks.add(c);
    o = c.end;
    if (type == 'IEND') break;
  }
  if (chunks.isEmpty || chunks.first.type != 'IHDR') {
    throw const UnsupportedImageException('Damaged PNG file');
  }
  return chunks;
}

Future<MetaReport> analyzePng(Uint8List b) async {
  final chunks = parsePng(b);
  final entries = <MetaEntry>[];
  GeoPoint? location;
  var orientation = 1;
  var hasIcc = false;

  for (final c in chunks) {
    final data = Uint8List.sublistView(b, c.dataStart, c.dataStart + c.length);
    switch (c.type) {
      case 'tEXt':
        final z = indexOfZero(data, 0);
        final key = latin1.decode(data.sublist(0, z));
        final text = z < data.length
            ? latin1.decode(data.sublist(z + 1), allowInvalid: true)
            : '';
        entries.addAll(_textEntry(key, text));
      case 'zTXt':
        final z = indexOfZero(data, 0);
        final key = latin1.decode(data.sublist(0, z));
        final text = z + 2 <= data.length
            ? _inflateText(data.sublist(z + 2), latin: true)
            : '';
        entries.addAll(_textEntry(key, text));
      case 'iTXt':
        entries.addAll(_readItxt(data));
      case 'eXIf':
        final r = await readExifTiff(_stripExifPrefix(data));
        entries.addAll(r.entries);
        location ??= r.location;
        orientation = r.orientation;
      case 'tIME':
        if (data.length >= 7) {
          final y = readU16BE(data, 0);
          String two(int v) => v.toString().padLeft(2, '0');
          entries.add(
            MetaEntry(
              key: 'Last Modified',
              value:
                  '$y-${two(data[2])}-${two(data[3])} '
                  '${two(data[4])}:${two(data[5])}:${two(data[6])}',
              group: MetaGroup.dateTime,
              source: MetaSource.png,
            ),
          );
        }
      case 'caBX':
        entries.addAll(c2paEntries(data));
      case 'iCCP':
        hasIcc = true;
      default:
        if (!_keep.contains(c.type)) {
          entries.add(
            MetaEntry(
              key: c.type,
              value: formatBytes(c.length),
              group: MetaGroup.other,
              source: MetaSource.png,
            ),
          );
        }
    }
  }
  if (hasIcc) {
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
    format: ImageFormat.png,
    entries: entries,
    location: location,
    orientation: orientation,
  );
}

List<int> _stripExifPrefix(List<int> data) =>
    startsWithAscii(data, 0, 'Exif\x00\x00') ? data.sublist(6) : data;

String _inflateText(List<int> compressed, {bool latin = false}) {
  try {
    final raw = const ZLibDecoder().decodeBytes(compressed);
    return latin ? latin1.decode(raw, allowInvalid: true) : decodeText(raw);
  } on Object {
    return formatBytes(compressed.length);
  }
}

List<MetaEntry> _readItxt(Uint8List data) {
  final z = indexOfZero(data, 0);
  if (z + 3 > data.length) return const [];
  final key = latin1.decode(data.sublist(0, z));
  final compressed = data[z + 1] == 1;
  final langEnd = indexOfZero(data, z + 3);
  final transEnd = indexOfZero(data, langEnd + 1);
  if (transEnd >= data.length) return _textEntry(key, '');
  final body = data.sublist(transEnd + 1);
  final text = compressed ? _inflateText(body) : decodeText(body);
  return _textEntry(key, text);
}

List<MetaEntry> _textEntry(String key, String text) {
  if (key == 'XML:com.adobe.xmp') return readXmp(text);
  if (key.startsWith('Raw profile type exif') ||
      key.startsWith('Raw profile type APP1')) {
    return [
      MetaEntry(
        key: key,
        value: formatBytes(text.length),
        group: MetaGroup.other,
        source: MetaSource.png,
        personal: true,
      ),
    ];
  }
  final c = classify(key, source: MetaSource.png, value: text);
  final lower = key.toLowerCase();
  final known =
      c.group != MetaGroup.other ||
      lower == 'software' ||
      lower == 'creation time';
  return [
    MetaEntry(
      key: key,
      value: shorten(text),
      group: c.group,
      source: MetaSource.png,
      // Free text can hold anything, so it counts as personal.
      personal: c.personal || !known,
    ),
  ];
}

/// Drops every chunk that is not needed to show the picture. Pixel data is
/// copied byte for byte.
Uint8List cleanPng(Uint8List b, {int orientation = 1}) {
  final chunks = parsePng(b);
  final out = BytesBuilder(copy: false)..add(_signature);
  var exifWritten = orientation < 2 || orientation > 8;
  for (final c in chunks) {
    if (!_keep.contains(c.type)) continue;
    if (!exifWritten && (c.type == 'IDAT' || c.type == 'IEND')) {
      out.add(_chunk('eXIf', orientationTiff(orientation)));
      exifWritten = true;
    }
    out.add(Uint8List.sublistView(b, c.start, c.end));
  }
  return out.takeBytes();
}

Uint8List _chunk(String type, List<int> data) {
  final typeBytes = ascii.encode(type);
  final crc = getCrc32([...typeBytes, ...data]);
  return Uint8List.fromList([
    ...u32BE(data.length),
    ...typeBytes,
    ...data,
    ...u32BE(crc),
  ]);
}
