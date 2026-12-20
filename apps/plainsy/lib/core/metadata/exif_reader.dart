import 'package:exif/exif.dart';
import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/classifier.dart';
import 'package:plainsy/core/metadata/meta_models.dart';

/// What the EXIF reader found in one TIFF block.
class ExifResult {
  const ExifResult(this.entries, this.location, this.orientation);

  const ExifResult.empty()
    : entries = const [],
      location = null,
      orientation = 1;

  final List<MetaEntry> entries;
  final GeoPoint? location;
  final int orientation;
}

/// Key of the single row that stands for the camera maker's private notes.
const makerNoteKey = 'MakerNote';

/// Pointer tags that describe the file layout rather than the photo.
const _structural = {
  'ExifOffset',
  'GPSInfo',
  'InteroperabilityOffset',
  'JPEGInterchangeFormat',
  'JPEGInterchangeFormatLength',
  'StripOffsets',
  'StripByteCounts',
  'TileOffsets',
  'TileByteCounts',
  'Padding',
  'OffsetSchema',
};

/// Reads the tags of a TIFF-structured EXIF block (starting with II or MM).
Future<ExifResult> readExifTiff(List<int> tiff) async {
  if (tiff.length < 8) return const ExifResult.empty();
  Map<String, IfdTag> tags;
  try {
    tags = await readExifFromBytes(tiff);
  } on Object {
    return const ExifResult.empty();
  }
  final entries = <MetaEntry>[];
  var orientation = 1;
  final thumbnail = <MetaEntry>[];
  var thumbnailSize = 0;
  var makerFields = 0;
  var makerBytes = 0;

  for (final MapEntry(key: fullKey, value: tag) in tags.entries) {
    final space = fullKey.indexOf(' ');
    final ifd = space > 0 ? fullKey.substring(0, space) : '';
    final name = space > 0 ? fullKey.substring(space + 1) : fullKey;
    if (ifd == 'Thumbnail') {
      if (name == 'JPEGInterchangeFormatLength') {
        thumbnailSize = _firstInt(tag) ?? 0;
      } else if (name != 'JPEGInterchangeFormat' &&
          !_structural.contains(name)) {
        thumbnail.add(
          MetaEntry(
            key: 'Thumbnail $name',
            value: shorten(tag.printable),
            group: MetaGroup.thumbnail,
            source: MetaSource.exif,
          ),
        );
      }
      continue;
    }
    if (_structural.contains(name)) continue;
    final degrees = name == 'GPSLatitude' || name == 'GPSLongitude'
        ? _degrees(tag)
        : null;
    final value = degrees != null
        ? '${degrees.toStringAsFixed(6)}°'
        : shorten(tag.printable);
    if (ifd == 'Image' && name == 'Orientation') {
      orientation = _firstInt(tag) ?? 1;
      entries.add(
        MetaEntry(
          key: name,
          value: value,
          group: MetaGroup.other,
          source: MetaSource.exif,
          removable: orientation < 2 || orientation > 8,
        ),
      );
      continue;
    }
    // The camera maker's private notes hold dozens of undocumented fields
    // (often raw byte lists). They are shown as one row that says how many
    // fields there are; cleaning removes them all.
    if (ifd == 'MakerNote') {
      makerFields++;
      continue;
    }
    if (name == 'MakerNote') {
      makerBytes = tag.values.length;
      continue;
    }
    final c = classify(name, source: MetaSource.exif, value: value);
    entries.add(
      MetaEntry(
        key: name,
        value: value,
        group: c.group,
        source: MetaSource.exif,
        personal: c.personal,
      ),
    );
  }

  if (makerFields > 0 || makerBytes > 0) {
    final c = classify('MakerNote', source: MetaSource.makerNote);
    entries.add(
      MetaEntry(
        key: makerNoteKey,
        value: makerFields > 0
            ? '$makerFields fields'
            : formatBytes(makerBytes),
        group: c.group,
        source: MetaSource.makerNote,
        personal: true,
      ),
    );
  }

  if (thumbnail.isNotEmpty || thumbnailSize > 0) {
    entries
      ..add(
        MetaEntry(
          key: 'Thumbnail image',
          value: thumbnailSize > 0
              ? formatBytes(thumbnailSize)
              : 'Embedded preview image',
          group: MetaGroup.thumbnail,
          source: MetaSource.exif,
        ),
      )
      ..addAll(thumbnail);
  }

  return ExifResult(entries, _location(tags), orientation);
}

int? _firstInt(IfdTag tag) {
  try {
    return tag.values.firstAsInt();
  } on Object {
    return null;
  }
}

GeoPoint? _location(Map<String, IfdTag> tags) {
  final lat = _degrees(tags['GPS GPSLatitude']);
  final lon = _degrees(tags['GPS GPSLongitude']);
  if (lat == null || lon == null) return null;
  final latRef = tags['GPS GPSLatitudeRef']?.printable.trim().toUpperCase();
  final lonRef = tags['GPS GPSLongitudeRef']?.printable.trim().toUpperCase();
  final la = latRef == 'S' ? -lat : lat;
  final lo = lonRef == 'W' ? -lon : lon;
  if (la.abs() > 90 || lo.abs() > 180 || (la == 0 && lo == 0)) return null;
  return GeoPoint(la, lo);
}

double? _degrees(IfdTag? tag) {
  if (tag == null) return null;
  final values = tag.values;
  if (values is! IfdRatios || values.ratios.isEmpty) return null;
  double part(int i) {
    if (i >= values.ratios.length) return 0;
    final r = values.ratios[i];
    if (r.denominator == 0) return 0;
    return r.numerator / r.denominator;
  }

  return part(0) + part(1) / 60 + part(2) / 3600;
}
