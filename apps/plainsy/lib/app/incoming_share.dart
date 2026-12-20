import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';

/// Photos or text that another app shared to Plainsy, or a photo opened
/// with it.
class SharedPayload {
  const SharedPayload({this.files = const [], this.text});

  final List<XFile> files;
  final String? text;

  bool get isEmpty => files.isEmpty && (text == null || text!.trim().isEmpty);

  /// Reads what the Android side sends: `{files: [{path, name}], text}`.
  static SharedPayload? fromMessage(Object? message) {
    if (message is! Map) return null;
    final files = <XFile>[];
    final raw = message['files'];
    if (raw is List) {
      for (final f in raw) {
        if (f is! Map) continue;
        final path = f['path'];
        final name = f['name'];
        if (path is String && path.isNotEmpty) {
          files.add(XFile(path, name: name is String ? name : null));
        }
      }
    }
    final text = message['text'];
    final payload = SharedPayload(
      files: files,
      text: text is String ? text : null,
    );
    return payload.isEmpty ? null : payload;
  }
}

/// Where shared photos and text come from. A fake replaces it in tests.
abstract interface class IncomingShare {
  /// What the app was opened with, if anything. Asked once at start.
  Future<SharedPayload?> initial();

  /// Shares that arrive while the app is open.
  Stream<SharedPayload> get updates;
}

/// One channel for everything the Android activity does for the app.
const incomingChannel = MethodChannel('plainsy/incoming');

/// True where the Android side answers [incomingChannel].
bool get incomingSupported =>
    !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

/// True where the native side can open a place in the maps app (the Android
/// activity and the iOS app delegate both answer `openMap`).
bool get mapsSupported =>
    !kIsWeb &&
    (defaultTargetPlatform == TargetPlatform.android ||
        defaultTargetPlatform == TargetPlatform.iOS);

/// The phone's Share and Open with, through the Android activity.
class ChannelIncomingShare implements IncomingShare {
  ChannelIncomingShare({MethodChannel channel = incomingChannel})
    : _channel = channel {
    if (!incomingSupported) return;
    _channel.setMethodCallHandler((call) async {
      if (call.method != 'shared') return;
      final payload = SharedPayload.fromMessage(call.arguments);
      if (payload != null) _updates.add(payload);
    });
  }

  final MethodChannel _channel;
  final _updates = StreamController<SharedPayload>.broadcast();

  @override
  Future<SharedPayload?> initial() async {
    if (!incomingSupported) return null;
    try {
      final message = await _channel.invokeMethod<Object?>('initial');
      return SharedPayload.fromMessage(message);
    } on Object {
      return null;
    }
  }

  @override
  Stream<SharedPayload> get updates => _updates.stream;
}

/// The one channel listener for the whole app (made on first use).
final IncomingShare deviceIncomingShare = ChannelIncomingShare();

/// No share support (tests, web, desktop).
class NoIncomingShare implements IncomingShare {
  const NoIncomingShare();

  @override
  Future<SharedPayload?> initial() async => null;

  @override
  Stream<SharedPayload> get updates => const Stream.empty();
}

/// Opens [latitude], [longitude] in the phone's maps app. Returns false
/// where there is no maps app or no support (web, tests).
Future<bool> openInMaps(double latitude, double longitude) async {
  if (!mapsSupported) return false;
  try {
    final ok = await incomingChannel.invokeMethod<bool>('openMap', {
      'lat': latitude,
      'lon': longitude,
    });
    return ok ?? false;
  } on Object {
    return false;
  }
}
