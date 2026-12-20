import 'dart:typed_data';

import 'package:plainsy/core/metadata/formats/isobmff.dart';
import 'package:plainsy/core/metadata/formats/jpeg.dart';
import 'package:plainsy/core/metadata/formats/png.dart';
import 'package:plainsy/core/metadata/formats/webp.dart';
import 'package:plainsy/core/metadata/meta_models.dart';

/// The result of cleaning one image.
class CleanOutput {
  const CleanOutput({
    required this.bytes,
    required this.before,
    required this.after,
  });

  final Uint8List bytes;
  final MetaReport before;

  /// The cleaned file read again, to prove nothing removable is left.
  final MetaReport after;

  int get removedCount => before.removableCount - after.removableCount;
}

/// Reads and removes image metadata. Works fully offline and never
/// re-encodes the picture.
class MetadataService {
  const MetadataService();

  ImageFormat detect(Uint8List bytes) {
    if (isJpeg(bytes)) return ImageFormat.jpeg;
    if (isPng(bytes)) return ImageFormat.png;
    if (isWebp(bytes)) return ImageFormat.webp;
    if (isHeif(bytes)) return ImageFormat.heic;
    return ImageFormat.unknown;
  }

  Future<MetaReport> analyze(Uint8List bytes) async {
    switch (detect(bytes)) {
      case ImageFormat.jpeg:
        return analyzeJpeg(bytes);
      case ImageFormat.png:
        return analyzePng(bytes);
      case ImageFormat.webp:
        return analyzeWebp(bytes);
      case ImageFormat.heic:
      case ImageFormat.avif:
        return analyzeHeif(bytes);
      case ImageFormat.unknown:
        throw const UnsupportedImageException('Unsupported image format');
    }
  }

  Future<CleanOutput> clean(Uint8List bytes) async {
    final before = await analyze(bytes);
    final cleaned = switch (before.format) {
      ImageFormat.jpeg => cleanJpeg(bytes, orientation: before.orientation),
      ImageFormat.png => cleanPng(bytes, orientation: before.orientation),
      ImageFormat.webp => cleanWebp(bytes, orientation: before.orientation),
      ImageFormat.heic || ImageFormat.avif => cleanHeif(bytes),
      ImageFormat.unknown => throw const UnsupportedImageException(
        'Unsupported image format',
      ),
    };
    final after = await analyze(cleaned);
    return CleanOutput(bytes: cleaned, before: before, after: after);
  }
}

/// File extension for a format, used when naming cleaned copies.
String extensionFor(ImageFormat format) => switch (format) {
  ImageFormat.jpeg => 'jpg',
  ImageFormat.png => 'png',
  ImageFormat.webp => 'webp',
  ImageFormat.heic => 'heic',
  ImageFormat.avif => 'avif',
  ImageFormat.unknown => 'bin',
};

String mimeFor(ImageFormat format) => switch (format) {
  ImageFormat.jpeg => 'image/jpeg',
  ImageFormat.png => 'image/png',
  ImageFormat.webp => 'image/webp',
  ImageFormat.heic => 'image/heic',
  ImageFormat.avif => 'image/avif',
  ImageFormat.unknown => 'application/octet-stream',
};
