// The Plainsy cleaning core, compiled to JavaScript for the Safari web
// version. It exposes the same tested Dart code the Android app uses, so the
// web app never needs its own copy of the metadata or text rules.
//
// Build: dart compile js -O2 -o site/core.js web_core/main.dart
import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'dart:typed_data';

import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/metadata_service.dart';
import 'package:plainsy/core/text/text_cleaner.dart';

const _service = MetadataService();
const _text = TextCleaner();

Map<String, Object?> _report(MetaReport r) => {
  'format': r.format.name,
  'orientation': r.orientation,
  'location': r.location == null
      ? null
      : [r.location!.latitude, r.location!.longitude],
  'entries': [
    for (final e in r.entries)
      {
        'key': e.key,
        'value': e.value,
        'group': e.group.name,
        'source': e.source.name,
        'personal': e.personal,
        'removable': e.removable,
      },
  ],
};

Future<JSString> _analyze(JSUint8Array input) async {
  final bytes = input.toDart;
  try {
    final report = _report(await _service.analyze(bytes));
    return jsonEncode({'ok': true, 'report': report}).toJS;
  } on UnsupportedImageException {
    return jsonEncode({'ok': false, 'error': 'unsupported'}).toJS;
  } on Object {
    return jsonEncode({'ok': false, 'error': 'damaged'}).toJS;
  }
}

Future<JSObject> _clean(JSUint8Array input) async {
  final out = JSObject();
  try {
    final result = await _service.clean(input.toDart);
    out
      ..setProperty('ok'.toJS, true.toJS)
      ..setProperty('bytes'.toJS, Uint8List.fromList(result.bytes).toJS)
      ..setProperty('ext'.toJS, extensionFor(result.before.format).toJS)
      ..setProperty('mime'.toJS, mimeFor(result.before.format).toJS)
      ..setProperty('removed'.toJS, result.removedCount.toJS)
      ..setProperty('after'.toJS, jsonEncode(_report(result.after)).toJS);
  } on Object {
    out.setProperty('ok'.toJS, false.toJS);
  }
  return out;
}

JSString _cleanText(JSString input, JSString optionNames) {
  final names = optionNames.toDart.split(',').toSet();
  final options = {
    for (final o in CleanOption.values)
      if (names.contains(o.name)) o,
  };
  final r = _text.clean(input.toDart, options);
  return jsonEncode({
    'text': r.text,
    'changes': {for (final e in r.changes.entries) e.key.name: e.value},
  }).toJS;
}

void main() {
  final core = JSObject()
    ..setProperty('analyze'.toJS, ((JSUint8Array b) => _analyze(b).toJS).toJS)
    ..setProperty('clean'.toJS, ((JSUint8Array b) => _clean(b).toJS).toJS)
    ..setProperty('cleanText'.toJS, _cleanText.toJS)
    ..setProperty(
      'textOptions'.toJS,
      [for (final o in CleanOption.values) o.name].join(',').toJS,
    )
    ..setProperty(
      'defaultTextOptions'.toJS,
      [for (final o in defaultOptions) o.name].join(',').toJS,
    );
  globalContext.setProperty('plainsyCore'.toJS, core);
}
