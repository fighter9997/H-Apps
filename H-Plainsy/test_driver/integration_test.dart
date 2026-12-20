import 'dart:io';

import 'package:integration_test/integration_test_driver_extended.dart';

/// Runs the device test and saves its screenshots in build/device/.
Future<void> main() => integrationDriver(
  onScreenshot: (name, bytes, [args]) async {
    final file = File('build/device/$name.png');
    await file.parent.create(recursive: true);
    await file.writeAsBytes(bytes);
    return true;
  },
);
