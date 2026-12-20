import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:plainsy/core/metadata/formats/gain_map.dart';
import 'package:plainsy/core/metadata/formats/jpeg.dart';
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/metadata_service.dart';

const _xmpHeader = 'http://ns.adobe.com/xap/1.0/\x00';

Uint8List _seg(int marker, List<int> payload) {
  final len = payload.length + 2;
  return Uint8List.fromList([
    0xFF,
    marker,
    (len >> 8) & 0xFF,
    len & 0xFF,
    ...payload,
  ]);
}

Uint8List _xmp(String body) => _seg(0xE1, [
  ...ascii.encode(_xmpHeader),
  ...utf8.encode(
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF '
    'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    '$body</rdf:RDF></x:xmpmeta>',
  ),
]);

/// Inserts [segments] right after the SOI of [jpeg].
Uint8List _withSegments(Uint8List jpeg, List<Uint8List> segments) =>
    Uint8List.fromList([
      ...jpeg.sublist(0, 2),
      for (final s in segments) ...s,
      ...jpeg.sublist(2),
    ]);

/// A little-endian MPF segment (the cleaner writes big-endian, so both are
/// read) for the photo plus one more image. Offsets are counted from the
/// TIFF header, which starts 8 bytes into the segment.
Uint8List _mpfLE({
  required int primarySize,
  required int segmentOffset,
  required int secondSize,
  required int secondStart,
}) {
  final b = BytesBuilder();
  void u16(int v) => b.add([v & 0xFF, (v >> 8) & 0xFF]);
  void u32(int v) =>
      b.add([v & 0xFF, (v >> 8) & 0xFF, (v >> 16) & 0xFF, (v >> 24) & 0xFF]);
  b.add(ascii.encode('MPF\x00'));
  b.add([0x49, 0x49, 0x2A, 0x00]);
  u32(8);
  u16(3);
  u16(0xB000);
  u16(7);
  u32(4);
  b.add(ascii.encode('0100'));
  u16(0xB001);
  u16(4);
  u32(1);
  u32(2);
  u16(0xB002);
  u16(7);
  u32(32);
  u32(8 + 2 + 36 + 4);
  u32(0);
  final tiff = segmentOffset + 8;
  u32(0x00030000);
  u32(primarySize);
  u32(0);
  u32(0);
  u32(0);
  u32(secondSize);
  u32(secondStart - tiff);
  u32(0);
  return _seg(0xE2, b.takeBytes());
}

const _gainXmpBody =
    '<rdf:Description rdf:about="" '
    'xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" '
    'hdrgm:Version="1.0" hdrgm:GainMapMax="2.3" hdrgm:GainMapMin="0" '
    'hdrgm:Gamma="1" hdrgm:OffsetSDR="0.015625" hdrgm:OffsetHDR="0.015625" '
    'hdrgm:HDRCapacityMin="0" hdrgm:HDRCapacityMax="2.3" '
    'hdrgm:BaseRenditionIsHDR="False"/>';

/// The image data from the first scan to the end, which cleaning must keep
/// byte for byte.
List<int> _scan(Uint8List jpeg, int start, int end) {
  final p = parseJpeg(Uint8List.sublistView(jpeg, start, end));
  final sos = p.segments.firstWhere((s) => s.marker == 0xDA);
  return jpeg.sublist(start + sos.start, start + p.eoiEnd);
}

/// Builds an Android-style Ultra HDR photo with a motion photo video at the
/// end: photo (with GPS) + gain map (with its own EXIF) + video.
({Uint8List bytes, int gainStart, int gainEnd, int primaryEnd}) _ultraHdr({
  bool iso = false,
  bool hdrgm = true,
}) {
  final photo = File('test/fixtures/photo.jpg').readAsBytesSync();
  final plain = File('test/fixtures/plain.jpg').readAsBytesSync();

  // Gain map: plain.jpg with its description and some camera EXIF.
  final gainSegments = <Uint8List>[
    _seg(0xE1, [
      ...ascii.encode('Exif\x00\x00'),
      ...ascii.encode('MM\x00\x2A\x00\x00\x00\x08\x00\x00'),
    ]),
    if (hdrgm) _xmp(_gainXmpBody),
    if (iso)
      _seg(0xE2, [
        ...ascii.encode(isoGainMapId),
        ...List<int>.generate(40, (i) => i),
      ]),
    _seg(0xFE, ascii.encode('camera note')),
  ];
  final gain = _withSegments(plain, gainSegments);

  const video = 'ftypmp42-motion-photo-video-bytes';
  final videoBytes = ascii.encode(video * 20);

  // The photo's own XMP: gain map version, a container directory, and
  // personal data that must go.
  final primaryXmp = _xmp(
    '<rdf:Description rdf:about="" '
    'xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" '
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" '
    'xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" '
    'xmlns:Container="http://ns.google.com/photos/1.0/container/" '
    'xmlns:Item="http://ns.google.com/photos/1.0/container/item/" '
    '${hdrgm ? 'hdrgm:Version="1.0" ' : ''}'
    'xmp:CreateDate="2026-12-01T10:00:00" GCamera:MotionPhoto="1">'
    '<Container:Directory><rdf:Seq>'
    '<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="Primary" '
    'Item:Mime="image/jpeg"/></rdf:li>'
    '<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="GainMap" '
    'Item:Mime="image/jpeg" Item:Length="${gain.length}"/></rdf:li>'
    '<rdf:li rdf:parseType="Resource"><Container:Item '
    'Item:Semantic="MotionPhoto" Item:Mime="video/mp4" '
    'Item:Length="${videoBytes.length}"/></rdf:li>'
    '</rdf:Seq></Container:Directory></rdf:Description>',
  );
  final isoPrimary = _seg(0xE2, [...ascii.encode(isoGainMapId), 0, 0, 0, 0]);

  // MPF size is fixed, so place a dummy first, then the real one.
  final before = [primaryXmp, if (iso) isoPrimary];
  final mpfOffset = 2 + before.fold<int>(0, (s, x) => s + x.length);
  var mpf = _mpfLE(
    primarySize: 0,
    segmentOffset: mpfOffset,
    secondSize: 0,
    secondStart: mpfOffset + 8,
  );
  final primarySize =
      photo.length + before.fold<int>(0, (s, x) => s + x.length) + mpf.length;
  mpf = _mpfLE(
    primarySize: primarySize,
    segmentOffset: mpfOffset,
    secondSize: gain.length,
    secondStart: primarySize,
  );
  final primary = _withSegments(photo, [...before, mpf]);
  expect(primary.length, primarySize);
  final bytes = Uint8List.fromList([...primary, ...gain, ...videoBytes]);
  return (
    bytes: bytes,
    gainStart: primarySize,
    gainEnd: primarySize + gain.length,
    primaryEnd: primarySize,
  );
}

void main() {
  const service = MetadataService();

  group('HDR gain map (Ultra HDR)', () {
    test('is found, kept and shown as kept', () async {
      final f = _ultraHdr();
      final report = await service.analyze(f.bytes);
      final gain = report.entries.where((e) => e.key == 'HDR gain map');
      expect(gain, hasLength(1));
      expect(gain.single.removable, isFalse);
      expect(report.location, isNotNull);
      // The motion photo video counts as data to remove.
      expect(report.entries.any((e) => e.key == 'Trailer'), isTrue);
      expect(report.entries.any((e) => e.key == 'Gain map metadata'), isTrue);
      expect(
        report.entries
            .where((e) => e.key.startsWith('hdrgm:'))
            .every((e) => !e.removable),
        isTrue,
      );
      expect(
        report.entries.firstWhere((e) => e.key == 'xmp:CreateDate').removable,
        isTrue,
      );
    });

    test('cleaning keeps a valid HDR photo and removes the rest', () async {
      final f = _ultraHdr();
      final out = await service.clean(f.bytes);
      final b = out.bytes;

      // Nothing removable is left, the gain map is still there.
      expect(out.after.removableCount, 0);
      expect(out.after.location, isNull);
      expect(out.after.entries.any((e) => e.key == 'HDR gain map'), isTrue);

      final parsed = parseJpeg(b);
      final g = findGainMap(b, parsed.eoiEnd);
      expect(g, isNotNull);
      expect(g!.kind, GainMapKind.ultraHdr);
      expect(g.start, parsed.eoiEnd, reason: 'gain map right after photo');
      expect(g.end, b.length, reason: 'no video or other data after it');

      // Both images are untouched where it matters: the picture data.
      expect(_scan(b, 0, parsed.eoiEnd), _scan(f.bytes, 0, f.primaryEnd));
      expect(_scan(b, g.start, g.end), _scan(f.bytes, f.gainStart, f.gainEnd));

      final text = latin1.decode(b);
      expect(text, contains('hdrgm:Version="1.0"'));
      expect(text, contains('hdrgm:GainMapMax="2.3"'));
      expect(text, contains('Item:Length="${g.end - g.start}"'));
      expect(text, isNot(contains('MotionPhoto')));
      expect(text, isNot(contains('motion-photo-video')));
      expect(text, isNot(contains('CreateDate')));
      expect(text, isNot(contains('camera note')));

      // Cleaning again changes nothing.
      final again = await service.clean(b);
      expect(again.bytes, b);

      // For a check with an outside reader (tool/check_hdr.py).
      Directory('build/hdr').createSync(recursive: true);
      File('build/hdr/ultra_hdr_clean.jpg').writeAsBytesSync(b);
      File('build/hdr/ultra_hdr_source.jpg').writeAsBytesSync(f.bytes);
    });

    test('ISO 21496-1 gain map is kept with its metadata', () async {
      final f = _ultraHdr(iso: true, hdrgm: false);
      final out = await service.clean(f.bytes);
      final b = out.bytes;
      final parsed = parseJpeg(b);
      final g = findGainMap(b, parsed.eoiEnd);
      expect(g?.kind, GainMapKind.iso);
      expect(g!.primaryIso, isNotNull);
      final gainText = latin1.decode(b.sublist(g.start, g.end));
      expect(gainText, contains(isoGainMapId));
      expect(out.after.removableCount, 0);
      Directory('build/hdr').createSync(recursive: true);
      File('build/hdr/iso_clean.jpg').writeAsBytesSync(b);
    });

    test('an MPF image that is not a gain map is removed as before', () async {
      final f = _ultraHdr(hdrgm: false);
      final out = await service.clean(f.bytes);
      final parsed = parseJpeg(out.bytes);
      expect(parsed.eoiEnd, out.bytes.length);
      expect(findGainMap(out.bytes, parsed.eoiEnd), isNull);
      expect(out.after.removableCount, 0);
    });

    test('a broken index does not crash and keeps no extra data', () async {
      final f = _ultraHdr();
      final b = Uint8List.fromList(f.bytes);
      // Point the gain map entry past the end of the file.
      final mpfAt = latin1.decode(b).indexOf('MPF\x00');
      final entry2 = mpfAt + 4 + 8 + 2 + 36 + 4 + 16;
      b[entry2 + 8] = 0xFF;
      b[entry2 + 9] = 0xFF;
      b[entry2 + 10] = 0xFF;
      b[entry2 + 11] = 0x7F;
      final out = await service.clean(b);
      final parsed = parseJpeg(out.bytes);
      expect(parsed.eoiEnd, out.bytes.length);
      expect(out.after.removableCount, 0);
      expect(out.before.format, ImageFormat.jpeg);
    });
  });
}
