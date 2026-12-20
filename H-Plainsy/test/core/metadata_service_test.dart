import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:plainsy/core/metadata/c2pa.dart';
import 'package:plainsy/core/metadata/exif_reader.dart' show makerNoteKey;
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/metadata_service.dart';
import 'package:plainsy/photos/view/meta_labels.dart' show tidyNumbers;

Uint8List _fixture(String name) =>
    File('test/fixtures/$name').readAsBytesSync();

void _saveOutput(String name, Uint8List bytes) {
  final dir = Directory('build/test_out')..createSync(recursive: true);
  File('${dir.path}/$name').writeAsBytesSync(bytes);
}

bool _has(MetaReport r, String key) => r.entries.any((e) => e.key == key);

void main() {
  const service = MetadataService();

  group('analyze', () {
    test('JPEG: finds EXIF, GPS, XMP, IPTC, comment and trailer', () async {
      final r = await service.analyze(_fixture('photo.jpg'));
      expect(r.format, ImageFormat.jpeg);
      expect(r.location, isNotNull);
      expect(r.location!.latitude, closeTo(33.3152, 0.001));
      expect(r.location!.longitude, closeTo(44.3661, 0.001));
      expect(r.orientation, 6);
      expect(_has(r, 'Model'), isTrue);
      expect(_has(r, 'SerialNumber') || _has(r, 'BodySerialNumber'), isTrue);
      expect(_has(r, 'Comment'), isTrue);
      expect(_has(r, 'Trailer'), isTrue);
      expect(r.entries.any((e) => e.source == MetaSource.xmp), isTrue);
      expect(r.entries.any((e) => e.source == MetaSource.iptc), isTrue);
      expect(r.entriesIn(MetaGroup.location).every((e) => e.personal), isTrue);
      expect(r.personalCount, greaterThan(5));
      // Colour profile is listed but kept.
      final icc = r.entries.firstWhere((e) => e.source == MetaSource.icc);
      expect(icc.removable, isFalse);
    });

    test('JPEG: reads a C2PA manifest and its generator', () async {
      final r = await service.analyze(_fixture('c2pa.jpg'));
      final c2pa = r.entriesIn(MetaGroup.contentOrigin);
      expect(c2pa.every((e) => e.source == MetaSource.c2pa), isTrue);
      expect(
        c2pa.firstWhere((e) => e.key == C2paKeys.software).value,
        startsWith('TestGen/1.0'),
      );
      expect(c2pa.any((e) => e.key == C2paKeys.manifest), isTrue);
      // Content origin is not personal data, but it is still removable.
      expect(c2pa.every((e) => !e.personal && e.removable), isTrue);
    });

    test('C2PA: signer, software, source type and actions', () {
      final entries = c2paEntries(_fixture('c2pa_manifest.bin'));
      String value(String key) => entries.firstWhere((e) => e.key == key).value;
      expect(value(C2paKeys.signer), 'Example Media Service');
      expect(value(C2paKeys.software), 'TestAgent');
      expect(value(C2paKeys.sourceType), 'trainedAlgorithmicMedia');
      expect(value(C2paKeys.actions), 'c2pa.created, c2pa.converted');
      expect(value(C2paKeys.manifest), isNotEmpty);
      expect(entries.every((e) => e.group == MetaGroup.contentOrigin), isTrue);
    });

    test(
      'JPEG: document IDs and embedded thumbnail have their own groups',
      () async {
        final r = await service.analyze(_fixture('ids.jpg'));
        final ids = r.entriesIn(MetaGroup.documentIds);
        expect(ids.map((e) => e.key), containsAll(['ImageUniqueID']));
        expect(ids.length, greaterThanOrEqualTo(2));
        expect(ids.every((e) => e.personal), isTrue);
        final thumb = r.entriesIn(MetaGroup.thumbnail);
        expect(thumb.first.key, 'Thumbnail image');
        expect(thumb.first.value, contains('B'));
        expect(thumb.any((e) => e.key == 'Thumbnail Compression'), isTrue);

        final out = await service.clean(_fixture('ids.jpg'));
        expect(out.after.entriesIn(MetaGroup.documentIds), isEmpty);
        expect(out.after.entriesIn(MetaGroup.thumbnail), isEmpty);
      },
    );

    test('PNG: text chunks, XMP, eXIf GPS and tIME', () async {
      final r = await service.analyze(_fixture('photo.png'));
      expect(r.format, ImageFormat.png);
      expect(r.location, isNotNull);
      expect(_has(r, 'Software'), isTrue);
      expect(_has(r, 'Comment'), isTrue);
      expect(_has(r, 'parameters'), isTrue);
      expect(_has(r, 'Last Modified'), isTrue);
      expect(r.entries.any((e) => e.source == MetaSource.xmp), isTrue);
    });

    test('WebP: EXIF and XMP', () async {
      final r = await service.analyze(_fixture('photo.webp'));
      expect(r.format, ImageFormat.webp);
      expect(r.location, isNotNull);
      expect(r.entries.any((e) => e.source == MetaSource.xmp), isTrue);
    });

    test('HEIC: EXIF items with GPS and XMP', () async {
      final r = await service.analyze(_fixture('photo.heic'));
      expect(r.format, ImageFormat.heic);
      expect(r.location, isNotNull);
      expect(r.location!.latitude, closeTo(33.3152, 0.001));
      expect(_has(r, 'Artist'), isTrue);
      expect(r.entries.any((e) => e.source == MetaSource.xmp), isTrue);
    });

    test('a photo with no metadata has nothing to remove', () async {
      final r = await service.analyze(_fixture('plain.jpg'));
      expect(r.removableCount, 0);
    });

    test('unsupported data is rejected', () async {
      expect(
        () => service.analyze(Uint8List.fromList(List.filled(64, 7))),
        throwsA(isA<UnsupportedImageException>()),
      );
    });

    test('a truncated JPEG does not crash the reader', () async {
      final full = _fixture('photo.jpg');
      final cut = Uint8List.sublistView(full, 0, full.length ~/ 2);
      try {
        await service.analyze(cut);
      } on UnsupportedImageException {
        // Acceptable: reported as damaged.
      }
    });
  });

  group('clean', () {
    for (final name in [
      'photo.jpg',
      'progressive.jpg',
      'c2pa.jpg',
      'photo.png',
      'photo.webp',
      'photo.heic',
      'plain.jpg',
    ]) {
      test('$name: nothing removable is left', () async {
        final out = await service.clean(_fixture(name));
        _saveOutput('clean_$name', out.bytes);
        expect(out.after.removableCount, 0, reason: '${out.after.entries}');
        expect(out.after.location, isNull);
        expect(out.after.format, out.before.format);
        // Colour profile survives.
        final hadIcc = out.before.entries.any(
          (e) => e.source == MetaSource.icc,
        );
        expect(
          out.after.entries.any((e) => e.source == MetaSource.icc),
          hadIcc,
        );
      });
    }

    test('JPEG keeps its rotation after cleaning', () async {
      final out = await service.clean(_fixture('photo.jpg'));
      expect(out.after.orientation, 6);
    });

    test('cleaning twice gives the same file', () async {
      final once = await service.clean(_fixture('photo.jpg'));
      final twice = await service.clean(once.bytes);
      expect(twice.bytes, once.bytes);
    });

    test('maker notes become one row and are removed', () async {
      final report = await service.analyze(_fixture('makernote.jpg'));
      final maker = report.entries.where(
        (e) => e.source == MetaSource.makerNote,
      );
      expect(maker, hasLength(1));
      expect(maker.single.key, makerNoteKey);
      expect(maker.single.value, '3 fields');
      expect(maker.single.personal, isTrue);
      expect(
        report.entries.any((e) => e.key.startsWith('MakerNote ')),
        isFalse,
      );
      final out = await service.clean(_fixture('makernote.jpg'));
      expect(
        out.after.entries.any((e) => e.source == MetaSource.makerNote),
        isFalse,
      );
    });

    test('long decimals are rounded for reading', () {
      expect(tidyNumbers('0.53349999999999997'), '0.5335');
      expect(tidyNumbers('x 0.10000000001, y 2.5'), 'x 0.1, y 2.5');
      expect(tidyNumbers('1.2345'), '1.2345');
    });

    test('HEIC keeps its exact size and layout', () async {
      final src = _fixture('photo.heic');
      final out = await service.clean(src);
      expect(out.bytes.length, src.length);
    });
  });
}
