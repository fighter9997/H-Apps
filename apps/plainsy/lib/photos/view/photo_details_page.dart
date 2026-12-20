import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/app/widgets/glass.dart';
import 'package:plainsy/app/widgets/ui.dart';
import 'package:plainsy/core/metadata/exif_reader.dart' show makerNoteKey;
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:plainsy/l10n/l10n.dart';
import 'package:plainsy/photos/cubit/photos_cubit.dart';
import 'package:plainsy/photos/view/meta_labels.dart';
import 'package:plainsy/photos/view/photos_page.dart';
import 'package:plainsy/photos/widgets/photo_thumb.dart';
import 'package:plainsy/theme/app_theme.dart';

/// Shows every piece of hidden data found in one photo, grouped.
class PhotoDetailsPage extends StatelessWidget {
  const PhotoDetailsPage({required this.id, super.key});

  final int id;

  static Route<void> route(PhotosCubit cubit, int id) => MaterialPageRoute(
    builder: (_) => BlocProvider.value(
      value: cubit,
      child: PhotoDetailsPage(id: id),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return BlocBuilder<PhotosCubit, PhotosState>(
      builder: (context, state) {
        final item = state.items.where((i) => i.id == id).firstOrNull;
        if (item == null || item.report == null) {
          return Scaffold(
            appBar: glassAppBar(
              context,
              leadingWidth: 112,
              leading: BackPill(label: l10n.back),
            ),
          );
        }
        final cleaned = item.status == PhotoStatus.cleaned;
        final report = cleaned ? item.after! : item.report!;
        final groups = [
          for (final g in MetaGroup.values)
            if (report.entriesIn(g).isNotEmpty) g,
        ];
        final opened = _initiallyOpen(report, groups);
        return Scaffold(
          extendBody: true,
          extendBodyBehindAppBar: true,
          appBar: glassAppBar(
            context,
            leadingWidth: 112,
            leading: BackPill(label: l10n.back),
            title: Text(l10n.detailsTitle),
          ),
          body: Builder(
            builder: (context) => ListView(
              padding: screenPadding(context, bottom: Space.xxl),
              children:
                  [
                        _Header(item: item),
                        if (cleaned) ...[
                          const SizedBox(height: Space.md),
                          _CheckedCard(text: l10n.afterCleanCheck),
                        ] else if (report.removableCount == 0) ...[
                          const SizedBox(height: Space.md),
                          _CheckedCard(
                            title: l10n.noHiddenTitle,
                            text: l10n.noHiddenBody,
                          ),
                        ],
                        if (!cleaned && report.location != null) ...[
                          const SizedBox(height: Space.md),
                          _LocationCard(point: report.location!),
                        ],
                        if (groups.isNotEmpty) ...[
                          const SizedBox(height: Space.md),
                          AppCard(
                            padding: EdgeInsets.zero,
                            child: Column(
                              children: [
                                for (final (i, group) in groups.indexed) ...[
                                  if (i > 0)
                                    const Divider(
                                      indent: Space.lg,
                                      endIndent: Space.lg,
                                    ),
                                  _GroupSection(
                                    key: ValueKey(
                                      '${item.id}-${group.name}-$cleaned',
                                    ),
                                    group: group,
                                    report: report,
                                    initiallyOpen: opened.contains(group),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],
                        if (report.entries.any((e) => !e.removable)) ...[
                          const SizedBox(height: Space.lg),
                          _Note(text: l10n.keptExplain),
                        ],
                      ].indexed
                      .map(
                        (e) => e.$2 is SizedBox
                            ? e.$2
                            : Reveal(
                                delay: Reveal.stagger(e.$1 ~/ 2, step: 60),
                                child: e.$2,
                              ),
                      )
                      .toList(),
            ),
          ),
          bottomNavigationBar: _DetailsActions(item: item, state: state),
        );
      },
    );
  }

  /// Groups shown open at first: where something personal or the content
  /// origin was found, or the first group when nothing stands out.
  static Set<MetaGroup> _initiallyOpen(
    MetaReport report,
    List<MetaGroup> groups,
  ) {
    final open = {
      for (final g in groups)
        if (g == MetaGroup.contentOrigin ||
            report.entriesIn(g).any((e) => e.personal && e.removable))
          g,
    };
    if (open.isEmpty && groups.isNotEmpty) open.add(groups.first);
    return open;
  }
}

class _Note extends StatelessWidget {
  const _Note({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final color = context.scheme.onSurfaceVariant;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Icon(Icons.info_outline_rounded, size: 18, color: color),
        ),
        const SizedBox(width: Space.sm),
        Expanded(
          child: Text(
            text,
            style: context.text.bodySmall?.copyWith(color: color),
          ),
        ),
      ],
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.item});

  final PhotoItem item;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final report = item.report!;
    final cleaned = item.status == PhotoStatus.cleaned;
    return AppCard(
      child: Row(
        children: [
          PhotoThumb(item.source, size: 72),
          const SizedBox(width: Space.lg),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textDirection: TextDirection.ltr,
                  style: context.text.bodySmall?.copyWith(
                    color: context.scheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: Space.xs),
                Text(
                  cleaned
                      ? l10n.cleanedBody(item.removed)
                      : l10n.foundTags(report.removableCount),
                  style: context.text.titleMedium,
                ),
                const SizedBox(height: Space.sm),
                Wrap(
                  spacing: Space.xs,
                  runSpacing: Space.xs,
                  children: statusPills(context, item, showCount: false),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CheckedCard extends StatelessWidget {
  const _CheckedCard({required this.text, this.title});

  final String? title;
  final String text;

  @override
  Widget build(BuildContext context) {
    final fg = context.colors.onSuccessContainer;
    return AppCard(
      color: context.colors.successContainer,
      child: Row(
        children: [
          Icon(Icons.verified_outlined, color: context.colors.success),
          const SizedBox(width: Space.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (title != null) ...[
                  Text(
                    title!,
                    style: context.text.titleSmall?.copyWith(color: fg),
                  ),
                  const SizedBox(height: 2),
                ],
                Text(text, style: context.text.bodyMedium?.copyWith(color: fg)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _LocationCard extends StatelessWidget {
  const _LocationCard({required this.point});

  final GeoPoint point;

  /// Opens the place in a maps app only when asked: Plainsy itself never
  /// sends the location anywhere.
  Future<void> _openMap(BuildContext context) async {
    final ok = await context.read<PhotosCubit>().openMap(point);
    if (!ok && context.mounted) {
      await _copy(context);
    }
  }

  Future<void> _copy(BuildContext context) async {
    await Clipboard.setData(ClipboardData(text: point.format()));
    if (context.mounted) showMessage(context, context.l10n.coordinatesCopied);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fg = context.colors.onPersonalContainer;
    return AppCard(
      color: context.colors.personalContainer,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const IconBadge(Icons.location_on_outlined, tone: Tone.personal),
          const SizedBox(width: Space.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.locationCardTitle,
                  style: context.text.titleSmall?.copyWith(color: fg),
                ),
                const SizedBox(height: 2),
                SelectableText(
                  point.format(),
                  textDirection: TextDirection.ltr,
                  style: context.text.titleMedium?.copyWith(color: fg),
                ),
                const SizedBox(height: Space.xs),
                Text(
                  l10n.locationCardBody,
                  style: context.text.bodySmall?.copyWith(color: fg),
                ),
                const SizedBox(height: Space.sm),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _openMap(context),
                        icon: const Icon(Icons.map_outlined, size: 18),
                        label: Text(
                          l10n.openInMaps,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                    const SizedBox(width: Space.xs),
                    TextButton.icon(
                      onPressed: () => _copy(context),
                      icon: const Icon(Icons.copy_rounded, size: 18),
                      label: Text(l10n.copyCoordinates),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _GroupSection extends StatefulWidget {
  const _GroupSection({
    required this.group,
    required this.report,
    this.initiallyOpen = false,
    super.key,
  });

  final MetaGroup group;
  final MetaReport report;
  final bool initiallyOpen;

  @override
  State<_GroupSection> createState() => _GroupSectionState();
}

class _GroupSectionState extends State<_GroupSection> {
  static const _preview = 6;
  late bool _open = widget.initiallyOpen;
  bool _all = false;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final group = widget.group;
    final all = widget.report.entriesIn(group);
    // Personal entries first, otherwise in file order.
    final entries = [
      ...all.where((e) => e.personal),
      ...all.where((e) => !e.personal),
    ];
    final personal = entries.where((e) => e.personal && e.removable).length;
    final sources = widget.report
        .sourcesIn(group)
        .map(_sourceLabel)
        .toSet()
        .join(' · ');
    final shown = _all ? entries : entries.take(_preview).toList();
    final explain = switch (group) {
      MetaGroup.contentOrigin => l10n.originExplain,
      MetaGroup.documentIds => l10n.idsExplain,
      MetaGroup.thumbnail => l10n.thumbExplain,
      _ => null,
    };

    return Column(
      children: [
        Semantics(
          button: true,
          expanded: _open,
          child: InkWell(
            onTap: () => setState(() => _open = !_open),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: Space.lg,
                vertical: Space.md,
              ),
              child: Row(
                children: [
                  IconBadge(
                    _groupIcon(group),
                    size: 40,
                    tone: personal > 0 ? Tone.personal : Tone.primary,
                  ),
                  const SizedBox(width: Space.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          groupLabel(l10n, group),
                          style: context.text.titleSmall,
                        ),
                        Text(
                          sources,
                          textDirection: TextDirection.ltr,
                          style: context.text.bodySmall?.copyWith(
                            color: context.scheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (personal > 0) ...[
                    Pill(
                      label: '$personal',
                      icon: Icons.visibility_outlined,
                      tone: Tone.personal,
                    ),
                    const SizedBox(width: Space.xs),
                  ],
                  Pill(label: '${entries.length}'),
                  const SizedBox(width: Space.xs),
                  AnimatedRotation(
                    turns: _open ? 0.5 : 0,
                    duration: const Duration(milliseconds: 200),
                    child: Icon(
                      Icons.expand_more_rounded,
                      color: context.scheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        ClipRect(
          child: AnimatedSize(
            duration: const Duration(milliseconds: 200),
            curve: Curves.easeOutCubic,
            alignment: Alignment.topCenter,
            child: !_open
                ? const SizedBox(width: double.infinity)
                : Container(
                    width: double.infinity,
                    margin: const EdgeInsets.fromLTRB(
                      Space.md,
                      0,
                      Space.md,
                      Space.md,
                    ),
                    decoration: BoxDecoration(
                      color: context.colors.subtle,
                      borderRadius: BorderRadius.circular(Radii.md),
                    ),
                    child: Column(
                      children: [
                        if (explain != null)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(
                              Space.md,
                              Space.md,
                              Space.md,
                              0,
                            ),
                            child: Text(
                              explain,
                              style: context.text.bodySmall?.copyWith(
                                color: context.scheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                        for (final (i, e) in shown.indexed)
                          _EntryRow(entry: e, first: i == 0 && explain == null),
                        if (entries.length > _preview)
                          TextButton.icon(
                            onPressed: () => setState(() => _all = !_all),
                            icon: Icon(
                              _all
                                  ? Icons.expand_less_rounded
                                  : Icons.expand_more_rounded,
                            ),
                            label: Text(
                              _all
                                  ? l10n.showLess
                                  : l10n.showAll(entries.length),
                            ),
                          ),
                      ],
                    ),
                  ),
          ),
        ),
      ],
    );
  }
}

class _EntryRow extends StatelessWidget {
  const _EntryRow({required this.entry, required this.first});

  final MetaEntry entry;
  final bool first;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final name = friendlyName(l10n, entry);
    final value = friendlyValue(l10n, entry);
    final technical = technicalValue(l10n, entry);
    final muted = context.scheme.onSurfaceVariant;
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: Space.md,
        vertical: Space.md,
      ),
      decoration: BoxDecoration(
        border: first
            ? null
            : Border(top: BorderSide(color: context.colors.hairline)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (name != null) ...[
                  Text(
                    name,
                    style: context.text.labelMedium?.copyWith(color: muted),
                  ),
                ] else
                  Text(
                    entry.key,
                    textDirection: TextDirection.ltr,
                    style: context.text.labelMedium?.copyWith(color: muted),
                  ),
                const SizedBox(height: 2),
                Text(
                  value.isEmpty ? '—' : value,
                  maxLines: 6,
                  overflow: TextOverflow.ellipsis,
                  textDirection: contentDirection(value) ?? TextDirection.ltr,
                  style: context.text.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w500,
                  ),
                ),
                if (entry.key == makerNoteKey) ...[
                  const SizedBox(height: Space.xs),
                  Text(
                    l10n.makerNoteExplain,
                    style: context.text.bodySmall?.copyWith(color: muted),
                  ),
                ],
                if (technical != null || name != null) ...[
                  const SizedBox(height: 2),
                  Text(
                    technical ?? entry.key,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    textDirection: TextDirection.ltr,
                    style: context.text.labelSmall?.copyWith(
                      color: muted.withValues(alpha: 0.75),
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (!entry.removable || entry.personal) ...[
            const SizedBox(width: Space.sm),
            if (entry.removable)
              Semantics(
                label: l10n.personalLabel,
                child: Tooltip(
                  message: l10n.personalLabel,
                  child: Container(
                    width: 28,
                    height: 28,
                    decoration: BoxDecoration(
                      color: context.colors.personalContainer,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.visibility_outlined,
                      size: 16,
                      color: context.colors.onPersonalContainer,
                    ),
                  ),
                ),
              )
            else
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 128),
                child: Pill(
                  label: l10n.keptLabel,
                  icon: Icons.lock_outline_rounded,
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _DetailsActions extends StatelessWidget {
  const _DetailsActions({required this.item, required this.state});

  final PhotoItem item;
  final PhotosState state;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final cubit = context.read<PhotosCubit>();
    if (item.status == PhotoStatus.cleaning ||
        (state.cleaning && item.canClean)) {
      return BottomActionBar(
        caption: l10n.statusCleaning,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(Radii.pill),
            child: const LinearProgressIndicator(minHeight: 6),
          ),
        ],
      );
    }
    if (item.canClean && item.hasData) {
      return BottomActionBar(
        caption: l10n.removesAll(item.report!.removableCount),
        children: [
          PressScale(
            child: FilledButton.icon(
              onPressed: state.cleaning
                  ? null
                  : () => cubit.clean(onlyId: item.id),
              icon: const Icon(Icons.auto_fix_high_rounded),
              label: Text(l10n.cleanThisPhoto),
            ),
          ),
        ],
      );
    }
    if (item.status == PhotoStatus.cleaned) {
      return BottomActionBar(
        children: [
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: () => _save(context),
                  icon: const Icon(Icons.download_rounded),
                  label: Text(l10n.saveToPhotos),
                ),
              ),
              const SizedBox(width: Space.md),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => cubit.shareOne(item.id),
                  icon: const Icon(Icons.ios_share_rounded),
                  label: Text(l10n.share),
                ),
              ),
            ],
          ),
        ],
      );
    }
    return const SizedBox.shrink();
  }

  Future<void> _save(BuildContext context) async {
    final l10n = context.l10n;
    try {
      final ok = await context.read<PhotosCubit>().saveOne(item.id);
      if (!context.mounted) return;
      showMessage(
        context,
        ok ? l10n.savedToPhotos(1) : l10n.saveFailed,
        error: !ok,
      );
    } on Object {
      if (context.mounted) showMessage(context, l10n.saveFailed, error: true);
    }
  }
}

String groupLabel(AppLocalizations l10n, MetaGroup g) => switch (g) {
  MetaGroup.location => l10n.groupLocation,
  MetaGroup.camera => l10n.groupCamera,
  MetaGroup.dateTime => l10n.groupDateTime,
  MetaGroup.editHistory => l10n.groupEdit,
  MetaGroup.contentOrigin => l10n.groupOrigin,
  MetaGroup.documentIds => l10n.groupDocumentIds,
  MetaGroup.thumbnail => l10n.groupThumbnail,
  MetaGroup.other => l10n.groupOther,
};

IconData _groupIcon(MetaGroup g) => switch (g) {
  MetaGroup.location => Icons.near_me_outlined,
  MetaGroup.camera => Icons.photo_camera_outlined,
  MetaGroup.dateTime => Icons.calendar_month_outlined,
  MetaGroup.editHistory => Icons.history_rounded,
  MetaGroup.contentOrigin => Icons.verified_outlined,
  MetaGroup.documentIds => Icons.qr_code_2_rounded,
  MetaGroup.thumbnail => Icons.photo_size_select_large_rounded,
  MetaGroup.other => Icons.more_horiz_rounded,
};

String _sourceLabel(MetaSource s) => switch (s) {
  MetaSource.exif => 'EXIF',
  MetaSource.makerNote => 'EXIF',
  MetaSource.xmp => 'XMP',
  MetaSource.iptc => 'IPTC',
  MetaSource.png => 'PNG',
  MetaSource.c2pa => 'C2PA',
  MetaSource.icc => 'ICC',
  MetaSource.comment => 'Comment',
  MetaSource.other => 'Other',
};
