import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path/path.dart' as p;
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/core/metadata/metadata_service.dart';
import 'package:plainsy/photos/data/photo_gateway.dart';

enum PhotoStatus { analyzing, ready, unsupported, damaged, cleaning, cleaned }

class PhotoItem extends Equatable {
  const PhotoItem({
    required this.id,
    required this.name,
    required this.source,
    this.size = 0,
    this.status = PhotoStatus.analyzing,
    this.report,
    this.output,
    this.after,
    this.removed = 0,
  });

  final int id;
  final String name;
  final XFile source;
  final int size;
  final PhotoStatus status;
  final MetaReport? report;
  final XFile? output;
  final MetaReport? after;
  final int removed;

  bool get canClean => status == PhotoStatus.ready;
  bool get hasData => (report?.removableCount ?? 0) > 0;

  PhotoItem copyWith({
    int? size,
    PhotoStatus? status,
    MetaReport? report,
    XFile? output,
    MetaReport? after,
    int? removed,
  }) => PhotoItem(
    id: id,
    name: name,
    source: source,
    size: size ?? this.size,
    status: status ?? this.status,
    report: report ?? this.report,
    output: output ?? this.output,
    after: after ?? this.after,
    removed: removed ?? this.removed,
  );

  @override
  List<Object?> get props => [
    id,
    name,
    size,
    status,
    report,
    output?.path,
    after,
    removed,
  ];
}

class PhotosState extends Equatable {
  const PhotosState({
    this.items = const [],
    this.cleaning = false,
    this.done = 0,
    this.total = 0,
    this.picking = false,
    this.autoSave = const AutoSaveResult.none(),
  });

  final List<PhotoItem> items;
  final bool cleaning;
  final int done;
  final int total;
  final bool picking;

  /// What the last automatic save did, for a message on screen.
  final AutoSaveResult autoSave;

  bool get isEmpty => items.isEmpty;
  bool get analyzing => items.any((i) => i.status == PhotoStatus.analyzing);

  /// Photos that are read and still hold something to remove.
  List<PhotoItem> get cleanable =>
      items.where((i) => i.canClean && i.hasData).toList();
  List<PhotoItem> get cleaned =>
      items.where((i) => i.status == PhotoStatus.cleaned).toList();

  int get tagCount => items.fold(
    0,
    (s, i) =>
        s +
        (i.status == PhotoStatus.cleaned ? 0 : i.report?.removableCount ?? 0),
  );

  int get personalCount => items.fold(
    0,
    (s, i) =>
        s +
        (i.status == PhotoStatus.cleaned ? 0 : i.report?.personalCount ?? 0),
  );

  int get removedCount => cleaned.fold(0, (s, i) => s + i.removed);

  bool get allCleaned => cleaned.isNotEmpty && cleanable.isEmpty && !analyzing;

  PhotosState copyWith({
    List<PhotoItem>? items,
    bool? cleaning,
    int? done,
    int? total,
    bool? picking,
    AutoSaveResult? autoSave,
  }) => PhotosState(
    items: items ?? this.items,
    cleaning: cleaning ?? this.cleaning,
    done: done ?? this.done,
    total: total ?? this.total,
    picking: picking ?? this.picking,
    autoSave: autoSave ?? this.autoSave,
  );

  @override
  List<Object?> get props => [items, cleaning, done, total, picking, autoSave];
}

/// The outcome of saving cleaned photos automatically. [seq] grows with each
/// save, so the screen shows one message per save.
class AutoSaveResult extends Equatable {
  const AutoSaveResult({
    required this.seq,
    required this.count,
    required this.ok,
  });

  const AutoSaveResult.none() : seq = 0, count = 0, ok = true;

  final int seq;
  final int count;
  final bool ok;

  @override
  List<Object?> get props => [seq, count, ok];
}

Future<MetaReport> _analyzeInBackground(Uint8List bytes) =>
    const MetadataService().analyze(bytes);

Future<CleanOutput> _cleanInBackground(Uint8List bytes) =>
    const MetadataService().clean(bytes);

class PhotosCubit extends Cubit<PhotosState> {
  PhotosCubit(this._gateway, {bool Function()? autoSave})
    : _autoSave = autoSave ?? _never,
      super(const PhotosState());

  final PhotoGateway _gateway;

  /// Read at the end of each clean, so a change in settings applies at once.
  final bool Function() _autoSave;

  static bool _never() => false;
  var _nextId = 0;
  Future<void> _queue = Future.value();

  Future<void> pickFromGallery() => _pick(_gateway.pickFromGallery);

  Future<void> pickFromFiles() => _pick(_gateway.pickFromFiles);

  /// Opens a picker. The buttons stay usable while it is open: on some
  /// phones a cancelled picker never reports back, and the buttons must not
  /// stay locked after that.
  Future<void> _pick(Future<List<XFile>> Function() picker) async {
    emit(state.copyWith(picking: true));
    List<XFile> files;
    try {
      files = await picker();
    } on Object {
      files = const [];
    }
    if (isClosed) return;
    emit(state.copyWith(picking: false));
    await addFiles(files);
  }

  /// Adds files and reads their metadata one at a time, so even a large
  /// batch never holds many photos in memory at once.
  Future<void> addFiles(List<XFile> files) async {
    final known = {for (final i in state.items) '${i.name}|${i.source.path}'};
    final added = <PhotoItem>[];
    for (final f in files) {
      final name = f.name.isNotEmpty ? f.name : p.basename(f.path);
      if (!known.add('$name|${f.path}')) continue;
      added.add(PhotoItem(id: _nextId++, name: name, source: f));
    }
    if (added.isEmpty) return;
    emit(state.copyWith(items: [...state.items, ...added]));
    for (final item in added) {
      _queue = _queue.then((_) => _analyze(item.id));
    }
    await _queue;
  }

  Future<void> _analyze(int id) async {
    final item = _find(id);
    if (item == null) return;
    try {
      final bytes = await item.source.readAsBytes();
      final report = await compute(_analyzeInBackground, bytes);
      _update(
        id,
        (i) => i.copyWith(
          size: bytes.length,
          report: report,
          status: PhotoStatus.ready,
        ),
      );
    } on UnsupportedImageException catch (e) {
      final damaged = !e.message.startsWith('Unsupported');
      _update(
        id,
        (i) => i.copyWith(
          status: damaged ? PhotoStatus.damaged : PhotoStatus.unsupported,
        ),
      );
    } on Object {
      _update(id, (i) => i.copyWith(status: PhotoStatus.damaged));
    }
  }

  void remove(int id) {
    if (state.cleaning) return;
    emit(state.copyWith(items: state.items.where((i) => i.id != id).toList()));
  }

  void clear() {
    if (state.cleaning) return;
    emit(const PhotosState());
  }

  /// Cleans every photo that is ready, or only [onlyId] when given.
  Future<void> clean({int? onlyId}) async {
    if (state.cleaning) return;
    final targets = state.cleanable
        .where((i) => onlyId == null || i.id == onlyId)
        .toList();
    if (targets.isEmpty) return;
    emit(state.copyWith(cleaning: true, done: 0, total: targets.length));
    final usedNames = <String>{
      for (final i in state.cleaned) i.output?.name ?? '',
    };
    var done = 0;
    final fresh = <XFile>[];
    for (final target in targets) {
      if (isClosed) return;
      _update(target.id, (i) => i.copyWith(status: PhotoStatus.cleaning));
      try {
        final bytes = await target.source.readAsBytes();
        final out = await compute(_cleanInBackground, bytes);
        final name = _outputName(target.name, out.before.format, usedNames);
        final file = await _gateway.writeOutput(
          out.bytes,
          name,
          mimeFor(out.before.format),
        );
        fresh.add(file);
        _update(
          target.id,
          (i) => i.copyWith(
            status: PhotoStatus.cleaned,
            output: file,
            after: out.after,
            removed: out.removedCount,
          ),
        );
      } on Object {
        _update(target.id, (i) => i.copyWith(status: PhotoStatus.damaged));
      }
      done++;
      if (!isClosed) emit(state.copyWith(done: done));
    }
    if (isClosed) return;
    emit(state.copyWith(cleaning: false));
    if (fresh.isNotEmpty && _autoSave()) await _saveAutomatically(fresh);
  }

  Future<void> _saveAutomatically(List<XFile> files) async {
    var ok = false;
    try {
      ok = await _gateway.saveToGallery(files);
    } on Object {
      ok = false;
    }
    if (isClosed) return;
    emit(
      state.copyWith(
        autoSave: AutoSaveResult(
          seq: state.autoSave.seq + 1,
          count: files.length,
          ok: ok,
        ),
      ),
    );
  }

  List<XFile> get _outputs => [
    for (final i in state.cleaned)
      if (i.output != null) i.output!,
  ];

  Future<bool> saveAll() => _gateway.saveToGallery(_outputs);

  Future<void> shareAll() => _gateway.share(_outputs);

  Future<bool> openMap(GeoPoint point) async {
    try {
      return await _gateway.openMap(point.latitude, point.longitude);
    } on Object {
      return false;
    }
  }

  Future<bool> saveOne(int id) async {
    final out = _find(id)?.output;
    if (out == null) return false;
    return _gateway.saveToGallery([out]);
  }

  Future<void> shareOne(int id) async {
    final out = _find(id)?.output;
    if (out != null) await _gateway.share([out]);
  }

  PhotoItem? _find(int id) {
    for (final i in state.items) {
      if (i.id == id) return i;
    }
    return null;
  }

  void _update(int id, PhotoItem Function(PhotoItem) change) {
    if (isClosed) return;
    emit(
      state.copyWith(
        items: [for (final i in state.items) i.id == id ? change(i) : i],
      ),
    );
  }

  static String _outputName(
    String original,
    ImageFormat format,
    Set<String> used,
  ) {
    var stem = p.basenameWithoutExtension(original).trim();
    if (stem.isEmpty) stem = 'photo';
    final ext = extensionFor(format);
    var name = '${stem}_clean.$ext';
    var n = 2;
    while (!used.add(name)) {
      name = '${stem}_clean_$n.$ext';
      n++;
    }
    return name;
  }
}
