import 'dart:typed_data';

import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/c2pa.dart';
import 'package:plainsy/core/metadata/exif_reader.dart';
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/xmp_reader.dart';

/// HEIC, HEIF and AVIF files are ISO base media files: a tree of boxes.
/// Metadata lives in "items" whose bytes sit elsewhere in the file, so the
/// cleaner blanks those bytes in place. The file keeps its exact layout and
/// the picture data is never touched.

class Box {
  const Box(this.type, this.start, this.dataStart, this.end, [this.userType]);

  final String type;
  final int start;
  final int dataStart;
  final int end;
  final List<int>? userType;
}

class Extent {
  const Extent(this.offset, this.length);

  final int offset;
  final int length;
}

class _Item {
  _Item(this.id, this.type, this.contentType);

  final int id;
  final String type;
  final String contentType;
  List<Extent> extents = const [];

  bool get isExif => type == 'Exif';

  bool get isXmp =>
      (type == 'mime' && contentType.contains('rdf+xml')) ||
      contentType.contains('xmp');
}

const _heifBrands = {
  'heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', //
  'msf1', 'mif2', 'avif', 'avis', 'avio',
};

bool isHeif(List<int> b) {
  if (b.length < 16 || !startsWithAscii(b, 4, 'ftyp')) return false;
  final size = readU32BE(b, 0).clamp(8, b.length);
  for (var o = 8; o + 4 <= size; o += 4) {
    if (o == 12) continue; // minor version
    if (_heifBrands.contains(ascii4(b, o))) return true;
  }
  return false;
}

bool _isAvif(List<int> b) {
  final major = ascii4(b, 8);
  return major == 'avif' || major == 'avis';
}

List<Box> parseBoxes(Uint8List b, int start, int end) {
  final boxes = <Box>[];
  var o = start;
  while (o + 8 <= end) {
    var size = readU32BE(b, o);
    final type = ascii4(b, o + 4);
    var header = 8;
    if (size == 1) {
      if (o + 16 > end) break;
      size = readUBE(b, o + 8, 8);
      header = 16;
    } else if (size == 0) {
      size = end - o;
    }
    if (size < header || o + size > end) {
      throw const UnsupportedImageException('Damaged HEIF box');
    }
    List<int>? userType;
    if (type == 'uuid' && header + 16 <= size) {
      userType = b.sublist(o + header, o + header + 16);
      header += 16;
    }
    boxes.add(Box(type, o, o + header, o + size, userType));
    o += size;
  }
  return boxes;
}

Box? _child(List<Box> boxes, String type) {
  for (final x in boxes) {
    if (x.type == type) return x;
  }
  return null;
}

class _Heif {
  _Heif(this.top, this.items, this.colourProfile);

  final List<Box> top;
  final List<_Item> items;
  final bool colourProfile;
}

_Heif _parseHeif(Uint8List b) {
  if (!isHeif(b)) throw const UnsupportedImageException('Not a HEIF file');
  final top = parseBoxes(b, 0, b.length);
  final meta = _child(top, 'meta');
  if (meta == null) return _Heif(top, const [], false);
  // meta is a full box: 4 bytes of version and flags first.
  final children = parseBoxes(b, meta.dataStart + 4, meta.end);

  final items = <int, _Item>{};
  final iinf = _child(children, 'iinf');
  if (iinf != null) {
    final version = b[iinf.dataStart];
    final first = iinf.dataStart + 4 + (version == 0 ? 2 : 4);
    for (final infe in parseBoxes(b, first, iinf.end)) {
      if (infe.type != 'infe') continue;
      final item = _readInfe(b, infe);
      if (item != null) items[item.id] = item;
    }
  }

  final idat = _child(children, 'idat');
  final iloc = _child(children, 'iloc');
  if (iloc != null) _readIloc(b, iloc, idat, items);

  var colour = false;
  final iprp = _child(children, 'iprp');
  if (iprp != null) {
    final ipco = _child(parseBoxes(b, iprp.dataStart, iprp.end), 'ipco');
    if (ipco != null) {
      for (final p in parseBoxes(b, ipco.dataStart, ipco.end)) {
        if (p.type == 'colr' && p.dataStart + 4 <= p.end) {
          final kind = ascii4(b, p.dataStart);
          if (kind == 'prof' || kind == 'rICC') colour = true;
        }
      }
    }
  }
  return _Heif(top, items.values.toList(), colour);
}

_Item? _readInfe(Uint8List b, Box infe) {
  final version = b[infe.dataStart];
  var p = infe.dataStart + 4;
  if (version >= 2) {
    final id = version == 2 ? readU16BE(b, p) : readU32BE(b, p);
    p += version == 2 ? 2 : 4;
    p += 2; // protection index
    if (p + 4 > infe.end) return null;
    final type = ascii4(b, p);
    p += 4;
    final nameEnd = indexOfZero(b, p, infe.end);
    p = nameEnd + 1;
    var content = '';
    if (type == 'mime' && p < infe.end) {
      final cEnd = indexOfZero(b, p, infe.end);
      content = decodeText(b.sublist(p, cEnd)).toLowerCase();
    }
    return _Item(id, type, content);
  }
  // Old versions: id, protection, name, content type.
  final id = readU16BE(b, p);
  p += 4;
  final nameEnd = indexOfZero(b, p, infe.end);
  p = nameEnd + 1;
  final cEnd = indexOfZero(b, p, infe.end);
  final content = p < infe.end
      ? decodeText(b.sublist(p, cEnd)).toLowerCase()
      : '';
  return _Item(id, 'mime', content);
}

void _readIloc(Uint8List b, Box iloc, Box? idat, Map<int, _Item> items) {
  final version = b[iloc.dataStart];
  var p = iloc.dataStart + 4;
  final offsetSize = b[p] >> 4;
  final lengthSize = b[p] & 0x0F;
  final baseOffsetSize = b[p + 1] >> 4;
  final indexSize = (version == 1 || version == 2) ? b[p + 1] & 0x0F : 0;
  p += 2;
  final count = version < 2 ? readU16BE(b, p) : readU32BE(b, p);
  p += version < 2 ? 2 : 4;
  for (var i = 0; i < count; i++) {
    if (p > iloc.end) break;
    final id = version < 2 ? readU16BE(b, p) : readU32BE(b, p);
    p += version < 2 ? 2 : 4;
    var method = 0;
    if (version == 1 || version == 2) {
      method = readU16BE(b, p) & 0x0F;
      p += 2;
    }
    p += 2; // data reference index
    final base = readUBE(b, p, baseOffsetSize);
    p += baseOffsetSize;
    final extentCount = readU16BE(b, p);
    p += 2;
    final extents = <Extent>[];
    for (var e = 0; e < extentCount; e++) {
      p += indexSize;
      final off = readUBE(b, p, offsetSize);
      p += offsetSize;
      var len = readUBE(b, p, lengthSize);
      p += lengthSize;
      int absolute;
      if (method == 0) {
        absolute = base + off;
      } else if (method == 1 && idat != null) {
        absolute = idat.dataStart + base + off;
      } else {
        continue;
      }
      if (len == 0) len = b.length - absolute;
      if (absolute < 0 || absolute + len > b.length) continue;
      extents.add(Extent(absolute, len));
    }
    items[id]?.extents = extents;
  }
}

Uint8List _itemBytes(Uint8List b, _Item item) {
  final out = BytesBuilder(copy: false);
  for (final e in item.extents) {
    out.add(Uint8List.sublistView(b, e.offset, e.offset + e.length));
  }
  return out.takeBytes();
}

/// Start of the TIFF header inside an Exif item.
int _tiffStart(List<int> data) {
  if (data.length < 4) return -1;
  final declared = 4 + readU32BE(data, 0);
  bool tiffAt(int i) =>
      i >= 0 &&
      i + 4 <= data.length &&
      (startsWithAscii(data, i, 'MM\x00*') ||
          startsWithAscii(data, i, 'II*\x00'));
  if (tiffAt(declared)) return declared;
  for (var i = 0; i < data.length - 4 && i < 64; i++) {
    if (tiffAt(i)) return i;
  }
  return -1;
}

Future<MetaReport> analyzeHeif(Uint8List b) async {
  final heif = _parseHeif(b);
  final entries = <MetaEntry>[];
  GeoPoint? location;
  for (final item in heif.items) {
    if (item.extents.isEmpty) continue;
    if (item.isExif) {
      final data = _itemBytes(b, item);
      final start = _tiffStart(data);
      if (start < 0) continue;
      final r = await readExifTiff(data.sublist(start));
      location ??= r.location;
      // HEIF rotates with its own box, so EXIF orientation is just data.
      entries.addAll(
        r.entries.map(
          (e) => e.removable
              ? e
              : MetaEntry(
                  key: e.key,
                  value: e.value,
                  group: e.group,
                  source: e.source,
                  personal: e.personal,
                ),
        ),
      );
    } else if (item.isXmp) {
      entries.addAll(readXmp(decodeText(_itemBytes(b, item))));
    }
  }
  for (final box in heif.top) {
    if (box.type == 'uuid' && _isC2pa(box.userType)) {
      entries.addAll(c2paEntries(b.sublist(box.dataStart, box.end)));
    }
  }
  if (heif.colourProfile) {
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
    format: _isAvif(b) ? ImageFormat.avif : ImageFormat.heic,
    entries: entries,
    location: location,
  );
}

bool _isC2pa(List<int>? userType) {
  if (userType == null || userType.length != 16) return false;
  for (var i = 0; i < 16; i++) {
    if (userType[i] != c2paUuid[i]) return false;
  }
  return true;
}

/// Writes [data] across the item's extents (same total length).
void _writeItem(Uint8List out, _Item item, List<int> data) {
  var i = 0;
  for (final e in item.extents) {
    for (var k = 0; k < e.length; k++) {
      out[e.offset + k] = i < data.length ? data[i] : 0;
      i++;
    }
  }
}

const _emptyXmpHead =
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>'
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>';
const _emptyXmpTail = '<?xpacket end="w"?>';

/// Blanks EXIF, XMP and C2PA data in place. The result has the same size and
/// layout as the original, and the picture bytes are unchanged.
Uint8List cleanHeif(Uint8List b) {
  final heif = _parseHeif(b);
  final out = Uint8List.fromList(b);
  for (final item in heif.items) {
    if (item.extents.isEmpty) continue;
    final total = item.extents.fold<int>(0, (s, e) => s + e.length);
    if (item.isExif) {
      final data = _itemBytes(b, item);
      final start = _tiffStart(data);
      final replacement = Uint8List(total);
      if (start >= 0 && start + 14 <= total) {
        replacement.setRange(0, start, data);
        replacement.setRange(start, start + 14, emptyTiff());
      } else if (total >= 4) {
        // Keep the header offset so readers still see a valid item.
        replacement.setRange(0, 4, data);
      }
      _writeItem(out, item, replacement);
    } else if (item.isXmp) {
      final replacement = Uint8List(total)..fillRange(0, total, 0x20);
      final fits = _emptyXmpHead.length + _emptyXmpTail.length <= total;
      if (fits) {
        replacement
          ..setRange(0, _emptyXmpHead.length, _emptyXmpHead.codeUnits)
          ..setRange(
            total - _emptyXmpTail.length,
            total,
            _emptyXmpTail.codeUnits,
          );
      }
      _writeItem(out, item, replacement);
    }
  }
  for (final box in heif.top) {
    if (box.type == 'uuid' && _isC2pa(box.userType)) {
      // Turn the box into a "free" box of the same size and wipe it.
      final large = readU32BE(b, box.start) == 1;
      out
        ..setRange(box.start + 4, box.start + 8, 'free'.codeUnits)
        ..fillRange(box.start + (large ? 16 : 8), box.end, 0);
    }
  }
  return out;
}
