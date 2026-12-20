import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:gal/gal.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:plainsy/app/incoming_share.dart';
import 'package:share_plus/share_plus.dart';

/// Everything the photo screen needs from the phone: picking, saving and
/// sharing. Kept behind an interface so tests can use a fake.
abstract interface class PhotoGateway {
  Future<List<XFile>> pickFromGallery();
  Future<List<XFile>> pickFromFiles();
  Future<XFile> writeOutput(Uint8List bytes, String fileName, String mime);

  /// Returns false when the user did not allow access.
  Future<bool> saveToGallery(List<XFile> files);
  Future<void> share(List<XFile> files);

  /// Opens a place in the phone's maps app. Returns false when that is not
  /// possible here.
  Future<bool> openMap(double latitude, double longitude);
}

class DevicePhotoGateway implements PhotoGateway {
  DevicePhotoGateway({ImagePicker? picker}) : _picker = picker ?? ImagePicker();

  final ImagePicker _picker;

  static const extensions = [
    'jpg',
    'jpeg',
    'png',
    'webp',
    'heic',
    'heif',
    'avif',
  ];

  @override
  Future<List<XFile>> pickFromGallery() => _picker.pickMultiImage();

  @override
  Future<List<XFile>> pickFromFiles() async {
    final files = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: extensions,
    );
    return [for (final f in files) f.xFile];
  }

  @override
  Future<XFile> writeOutput(
    Uint8List bytes,
    String fileName,
    String mime,
  ) async {
    if (kIsWeb) return XFile.fromData(bytes, name: fileName, mimeType: mime);
    final base = await getTemporaryDirectory();
    final dir = Directory(p.join(base.path, 'plainsy_clean'));
    await dir.create(recursive: true);
    final file = File(p.join(dir.path, fileName));
    await file.writeAsBytes(bytes, flush: true);
    return XFile(file.path, name: fileName, mimeType: mime);
  }

  @override
  Future<bool> saveToGallery(List<XFile> files) async {
    if (kIsWeb) {
      await share(files);
      return true;
    }
    if (!await Gal.hasPermission()) {
      final granted = await Gal.requestPermission();
      if (!granted) return false;
    }
    for (final f in files) {
      await Gal.putImage(f.path);
    }
    return true;
  }

  @override
  Future<void> share(List<XFile> files) async {
    await SharePlus.instance.share(
      ShareParams(files: files, downloadFallbackEnabled: true),
    );
  }

  @override
  Future<bool> openMap(double latitude, double longitude) =>
      openInMaps(latitude, longitude);
}
