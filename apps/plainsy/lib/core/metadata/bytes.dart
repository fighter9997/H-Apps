import 'dart:convert';
import 'dart:typed_data';

/// Small helpers for reading and writing binary data.
int readU16BE(List<int> b, int o) => (b[o] << 8) | b[o + 1];

int readU32BE(List<int> b, int o) =>
    ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) & 0xFFFFFFFF;

int readU32LE(List<int> b, int o) =>
    (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) & 0xFFFFFFFF;

/// Reads an unsigned big-endian integer of [size] bytes (0, 1, 2, 4 or 8).
int readUBE(List<int> b, int o, int size) {
  var v = 0;
  for (var i = 0; i < size; i++) {
    v = (v * 256) + b[o + i];
  }
  return v;
}

void writeU16BE(List<int> b, int o, int v) {
  b[o] = (v >> 8) & 0xFF;
  b[o + 1] = v & 0xFF;
}

void writeU32BE(List<int> b, int o, int v) {
  b[o] = (v >> 24) & 0xFF;
  b[o + 1] = (v >> 16) & 0xFF;
  b[o + 2] = (v >> 8) & 0xFF;
  b[o + 3] = v & 0xFF;
}

void writeU32LE(List<int> b, int o, int v) {
  b[o] = v & 0xFF;
  b[o + 1] = (v >> 8) & 0xFF;
  b[o + 2] = (v >> 16) & 0xFF;
  b[o + 3] = (v >> 24) & 0xFF;
}

Uint8List u32BE(int v) {
  final b = Uint8List(4);
  writeU32BE(b, 0, v);
  return b;
}

Uint8List u32LE(int v) {
  final b = Uint8List(4);
  writeU32LE(b, 0, v);
  return b;
}

/// True when [b] at [o] starts with the ASCII text [s].
bool startsWithAscii(List<int> b, int o, String s) {
  if (o < 0 || o + s.length > b.length) return false;
  for (var i = 0; i < s.length; i++) {
    if (b[o + i] != s.codeUnitAt(i)) return false;
  }
  return true;
}

String ascii4(List<int> b, int o) => String.fromCharCodes(b.sublist(o, o + 4));

/// Index of [pattern] in [b] at or after [start], or -1.
int indexOfBytes(List<int> b, List<int> pattern, [int start = 0]) {
  if (pattern.isEmpty) return start;
  final last = b.length - pattern.length;
  outer:
  for (var i = start; i <= last; i++) {
    for (var j = 0; j < pattern.length; j++) {
      if (b[i + j] != pattern[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/// Index of the first zero byte at or after [start], or the end.
int indexOfZero(List<int> b, int start, [int? end]) {
  final e = end ?? b.length;
  for (var i = start; i < e; i++) {
    if (b[i] == 0) return i;
  }
  return e;
}

String decodeText(List<int> bytes) {
  try {
    return utf8.decode(bytes);
  } on FormatException {
    return latin1.decode(bytes, allowInvalid: true);
  }
}

/// Human readable byte size such as "12.4 KB".
String formatBytes(int bytes) {
  if (bytes < 1024) return '$bytes B';
  final kb = bytes / 1024;
  if (kb < 1024) return '${kb.toStringAsFixed(kb < 10 ? 1 : 0)} KB';
  final mb = kb / 1024;
  return '${mb.toStringAsFixed(1)} MB';
}

/// Keeps a value short enough to show on one card.
String shorten(String value, [int max = 400]) {
  final clean = value.replaceAll(RegExp(r'[\x00-\x08\x0B\x0C\x0E-\x1F]'), '');
  if (clean.length <= max) return clean.trim();
  return '${clean.substring(0, max).trim()}…';
}

/// A minimal TIFF block with no tags, used to blank EXIF in place.
Uint8List emptyTiff() => Uint8List.fromList([
  0x4D, 0x4D, 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08, //
  0x00, 0x00, //
  0x00, 0x00, 0x00, 0x00,
]);

/// A TIFF block holding only the Orientation tag, so cleaned photos keep
/// their rotation.
Uint8List orientationTiff(int orientation) => Uint8List.fromList([
  0x4D, 0x4D, 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08, //
  0x00, 0x01, //
  0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, //
  (orientation >> 8) & 0xFF, orientation & 0xFF, 0x00, 0x00, //
  0x00, 0x00, 0x00, 0x00,
]);
