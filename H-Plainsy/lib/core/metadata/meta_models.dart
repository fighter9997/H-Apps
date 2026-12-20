import 'package:equatable/equatable.dart';

/// The image container formats the cleaner understands.
enum ImageFormat { jpeg, png, webp, heic, avif, unknown }

/// The groups shown on the details screen, in the order they are shown.
enum MetaGroup {
  location,
  contentOrigin,
  camera,
  dateTime,
  editHistory,
  documentIds,
  thumbnail,
  other,
}

/// Where a metadata entry was found inside the file.
enum MetaSource { exif, xmp, iptc, png, c2pa, icc, comment, makerNote, other }

/// One piece of metadata found in an image.
class MetaEntry extends Equatable {
  const MetaEntry({
    required this.key,
    required this.value,
    required this.group,
    required this.source,
    this.personal = false,
    this.removable = true,
  });

  final String key;
  final String value;
  final MetaGroup group;
  final MetaSource source;

  /// True when the entry can identify a person, a place or a device.
  final bool personal;

  /// False for data kept on purpose (colour profile, orientation).
  final bool removable;

  @override
  List<Object?> get props => [key, value, group, source, personal, removable];
}

/// A latitude and longitude read from GPS tags.
class GeoPoint extends Equatable {
  const GeoPoint(this.latitude, this.longitude);

  final double latitude;
  final double longitude;

  String format() =>
      '${latitude.toStringAsFixed(5)}, ${longitude.toStringAsFixed(5)}';

  @override
  List<Object?> get props => [latitude, longitude];
}

/// Everything found in one image.
class MetaReport extends Equatable {
  const MetaReport({
    required this.format,
    required this.entries,
    this.location,
    this.orientation = 1,
  });

  const MetaReport.unsupported()
    : format = ImageFormat.unknown,
      entries = const [],
      location = null,
      orientation = 1;

  final ImageFormat format;
  final List<MetaEntry> entries;
  final GeoPoint? location;

  /// EXIF orientation (1 = normal). It is kept when cleaning.
  final int orientation;

  bool get isSupported => format != ImageFormat.unknown;

  int get totalCount => entries.length;

  int get removableCount => entries.where((e) => e.removable).length;

  int get personalCount =>
      entries.where((e) => e.personal && e.removable).length;

  List<MetaEntry> entriesIn(MetaGroup group) =>
      entries.where((e) => e.group == group).toList();

  Set<MetaSource> sourcesIn(MetaGroup group) =>
      entriesIn(group).map((e) => e.source).toSet();

  @override
  List<Object?> get props => [format, entries, location, orientation];
}

/// Thrown when a file cannot be read as an image the cleaner supports.
class UnsupportedImageException implements Exception {
  const UnsupportedImageException(this.message);

  final String message;

  @override
  String toString() => 'UnsupportedImageException: $message';
}
