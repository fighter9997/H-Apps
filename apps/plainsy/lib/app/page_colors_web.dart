import 'dart:js_interop';

@JS('document')
external _Document get _document;

extension type _Document(JSObject _) implements JSObject {
  external _Element? get body;
  external _Element? querySelector(String selector);
}

extension type _Element(JSObject _) implements JSObject {
  external _Style get style;
  external void setAttribute(String name, String value);
}

extension type _Style(JSObject _) implements JSObject {
  external set backgroundColor(String value);
}

String _hex(int argb) =>
    '#${(argb & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';

void syncPageColors(int argb) {
  final color = _hex(argb);
  _document.body?.style.backgroundColor = color;
  // index.html has one theme colour per system appearance; the app's own
  // choice wins, so both get the same colour.
  for (final media in const ['light', 'dark']) {
    _document
        .querySelector('meta[name="theme-color"][media*="$media"]')
        ?.setAttribute('content', color);
  }
}
