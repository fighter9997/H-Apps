import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/app/widgets/glass.dart';
import 'package:plainsy/app/widgets/ui.dart';
import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/l10n/l10n.dart';
import 'package:plainsy/photos/cubit/photos_cubit.dart';
import 'package:plainsy/photos/view/photo_details_page.dart';
import 'package:plainsy/photos/widgets/photo_thumb.dart';
import 'package:plainsy/theme/app_theme.dart';

class PhotosPage extends StatelessWidget {
  const PhotosPage({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<PhotosCubit, PhotosState>(
      listenWhen: (a, b) => a.autoSave.seq != b.autoSave.seq,
      listener: (context, state) {
        final r = state.autoSave;
        final l10n = context.l10n;
        showMessage(
          context,
          r.ok ? l10n.savedToPhotos(r.count) : l10n.autoSaveFailed,
          error: !r.ok,
        );
      },
      builder: (context, state) {
        return AnimatedSwitcher(
          duration: const Duration(milliseconds: 320),
          switchInCurve: Curves.easeOutCubic,
          switchOutCurve: Curves.easeInCubic,
          child: state.isEmpty
              ? const _EmptyView()
              : Stack(
                  key: const ValueKey('list'),
                  children: [
                    _PhotoList(state: state),
                    Align(
                      alignment: Alignment.bottomCenter,
                      child: _PhotosActionBar(state: state),
                    ),
                  ],
                ),
        );
      },
    );
  }
}

// ------------------------------------------------------------- empty state

class _EmptyView extends StatelessWidget {
  const _EmptyView();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final cubit = context.read<PhotosCubit>();
    final items = <Widget>[
      AppCard(
        padding: const EdgeInsets.fromLTRB(
          Space.xl,
          Space.xxl,
          Space.xl,
          Space.xl,
        ),
        child: Column(
          children: [
            const _HeroMark(),
            const SizedBox(height: Space.xl),
            Text(
              l10n.photosHeroTitle,
              textAlign: TextAlign.center,
              style: context.text.headlineSmall,
            ),
            const SizedBox(height: Space.sm),
            Text(
              l10n.photosHeroBody,
              textAlign: TextAlign.center,
              style: context.text.bodyMedium?.copyWith(
                color: context.scheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: Space.xl),
            PressScale(
              child: FilledButton.icon(
                onPressed: cubit.pickFromGallery,
                icon: const Icon(Icons.photo_library_rounded),
                label: Text(l10n.pickFromGallery),
              ),
            ),
            const SizedBox(height: Space.md),
            PressScale(
              child: OutlinedButton.icon(
                onPressed: cubit.pickFromFiles,
                icon: const Icon(Icons.folder_open_rounded),
                label: Text(l10n.pickFromFiles),
              ),
            ),
          ],
        ),
      ),
      Row(
        children: [
          _Feature(Icons.all_inclusive_rounded, l10n.featureNoLimits),
          const SizedBox(width: Space.sm),
          _Feature(Icons.high_quality_rounded, l10n.featureQuality),
          const SizedBox(width: Space.sm),
          _Feature(Icons.wifi_off_rounded, l10n.featureOffline),
        ],
      ),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: Space.xs),
        child: Column(
          children: [
            _Note(icon: Icons.info_outline_rounded, text: l10n.galleryNote),
            const SizedBox(height: Space.sm),
            _Note(icon: Icons.image_outlined, text: l10n.supportedFormats),
          ],
        ),
      ),
    ];
    return ListView.separated(
      key: const ValueKey('empty'),
      padding: screenPadding(context),
      itemCount: items.length,
      separatorBuilder: (_, i) =>
          SizedBox(height: i == 1 ? Space.xl : Space.lg),
      itemBuilder: (_, i) =>
          Reveal(delay: Reveal.stagger(i, step: 70), child: items[i]),
    );
  }
}

/// The large mark at the top of the empty screen: a glowing gradient tile
/// with a shield.
class _HeroMark extends StatelessWidget {
  const _HeroMark();

  @override
  Widget build(BuildContext context) {
    final p = context.scheme.primary;
    return Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(28),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color.lerp(p, const Color(0xFF5AC8FA), 0.4)!,
            p,
            Color.lerp(p, const Color(0xFFBF5AF2), 0.5)!,
          ],
        ),
        boxShadow: [
          BoxShadow(
            color: p.withValues(alpha: 0.40),
            blurRadius: 30,
            offset: const Offset(0, 12),
            spreadRadius: -4,
          ),
        ],
      ),
      foregroundDecoration: BoxDecoration(
        borderRadius: BorderRadius.circular(28),
        border: Border.all(color: Colors.white.withValues(alpha: 0.35)),
      ),
      child: const Icon(Icons.shield_rounded, color: Colors.white, size: 40),
    );
  }
}

class _Feature extends StatelessWidget {
  const _Feature(this.icon, this.label);

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: AppCard(
        padding: const EdgeInsets.symmetric(
          vertical: Space.lg,
          horizontal: Space.sm,
        ),
        child: Column(
          children: [
            IconBadge(icon, size: 38),
            const SizedBox(height: Space.sm),
            Text(
              label,
              textAlign: TextAlign.center,
              style: context.text.labelMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Note extends StatelessWidget {
  const _Note({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final color = context.scheme.onSurfaceVariant;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Icon(icon, size: 18, color: color),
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

// ------------------------------------------------------------------- list

class _PhotoList extends StatelessWidget {
  const _PhotoList({required this.state});

  final PhotosState state;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final cubit = context.read<PhotosCubit>();
    final insets = MediaQuery.paddingOf(context);
    return CustomScrollView(
      slivers: [
        SliverPadding(
          padding: EdgeInsets.fromLTRB(
            Space.lg,
            insets.top + Space.sm,
            Space.lg,
            0,
          ),
          sliver: SliverToBoxAdapter(
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 380),
              switchInCurve: Curves.easeOutBack,
              transitionBuilder: (child, a) => FadeTransition(
                opacity: a,
                child: ScaleTransition(
                  scale: Tween(begin: 0.94, end: 1.0).animate(a),
                  child: child,
                ),
              ),
              child: state.allCleaned
                  ? _DoneBanner(removed: state.removedCount)
                  : _Summary(state: state),
            ),
          ),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(
            Space.lg,
            Space.xl,
            Space.sm,
            Space.sm,
          ),
          sliver: SliverToBoxAdapter(
            child: Row(
              children: [
                Expanded(
                  child: Text(l10n.statPhotos, style: context.text.titleMedium),
                ),
                TextButton.icon(
                  onPressed: state.cleaning
                      ? null
                      : () => showPickSheet(context),
                  icon: const Icon(Icons.add_rounded, size: 20),
                  label: Text(l10n.addPhotos),
                ),
                IconButton(
                  tooltip: l10n.clearList,
                  onPressed: state.cleaning ? null : cubit.clear,
                  icon: const Icon(Icons.delete_sweep_outlined),
                ),
              ],
            ),
          ),
        ),
        SliverPadding(
          // Room for the floating action bar under the last photo.
          padding: EdgeInsets.fromLTRB(
            Space.lg,
            0,
            Space.lg,
            insets.bottom + 170,
          ),
          sliver: SliverList.separated(
            itemCount: state.items.length,
            separatorBuilder: (_, _) => const SizedBox(height: Space.sm),
            itemBuilder: (context, i) => Reveal(
              key: ValueKey(state.items[i].id),
              delay: Reveal.stagger(i),
              child: _PhotoTile(item: state.items[i]),
            ),
          ),
        ),
      ],
    );
  }
}

class _Summary extends StatelessWidget {
  const _Summary({required this.state});

  final PhotosState state;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    Widget divider() =>
        Container(width: 1, height: 36, color: context.colors.hairline);
    return AppCard(
      padding: const EdgeInsets.symmetric(vertical: Space.lg),
      child: Row(
        children: [
          Expanded(
            child: StatTile(
              value: '${state.items.length}',
              label: l10n.statPhotos,
            ),
          ),
          divider(),
          Expanded(
            child: StatTile(
              value: state.analyzing && state.tagCount == 0
                  ? '…'
                  : '${state.tagCount}',
              label: l10n.statTags,
              tone: Tone.primary,
            ),
          ),
          divider(),
          Expanded(
            child: StatTile(
              value: '${state.personalCount}',
              label: l10n.statPersonal,
              tone: state.personalCount > 0 ? Tone.personal : Tone.neutral,
            ),
          ),
        ],
      ),
    );
  }
}

class _DoneBanner extends StatelessWidget {
  const _DoneBanner({required this.removed});

  final int removed;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fg = context.colors.onSuccessContainer;
    return AppCard(
      color: context.colors.successContainer,
      child: Row(
        children: [
          TweenAnimationBuilder<double>(
            tween: Tween(begin: 0.4, end: 1),
            duration: const Duration(milliseconds: 620),
            curve: Curves.elasticOut,
            builder: (_, v, child) => Transform.scale(scale: v, child: child),
            child: const IconBadge(
              Icons.verified_user_rounded,
              tone: Tone.success,
            ),
          ),
          const SizedBox(width: Space.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.cleanedTitle,
                  style: context.text.titleMedium?.copyWith(color: fg),
                ),
                const SizedBox(height: 2),
                Text(
                  l10n.cleanedBody(removed),
                  style: context.text.bodySmall?.copyWith(color: fg),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _PhotoTile extends StatelessWidget {
  const _PhotoTile({required this.item});

  final PhotoItem item;

  @override
  Widget build(BuildContext context) {
    final report = item.report;
    final format = report?.format.name.toUpperCase();
    final details = [
      ?format,
      if (item.size > 0) formatBytes(item.size),
    ].join(' · ');
    final openable =
        report != null &&
        (item.status == PhotoStatus.ready ||
            item.status == PhotoStatus.cleaned);

    return AppCard(
      padding: const EdgeInsets.all(Space.md),
      onTap: openable
          ? () => Navigator.of(
              context,
            ).push(PhotoDetailsPage.route(context.read<PhotosCubit>(), item.id))
          : null,
      child: Row(
        children: [
          PhotoThumb(item.source),
          const SizedBox(width: Space.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textDirection: TextDirection.ltr,
                  style: context.text.titleSmall,
                ),
                if (details.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    details,
                    textDirection: TextDirection.ltr,
                    style: context.text.bodySmall?.copyWith(
                      color: context.scheme.onSurfaceVariant,
                    ),
                  ),
                ],
                const SizedBox(height: Space.sm),
                Wrap(
                  spacing: Space.xs,
                  runSpacing: Space.xs,
                  children: statusPills(context, item),
                ),
              ],
            ),
          ),
          if (openable)
            // Mirrors itself in right-to-left layouts.
            Icon(
              Icons.chevron_right_rounded,
              color: context.scheme.onSurfaceVariant,
            ),
        ],
      ),
    );
  }
}

/// Status labels for one photo, shared by the list and the details screen.
List<Widget> statusPills(
  BuildContext context,
  PhotoItem item, {
  bool showCount = true,
}) {
  final l10n = context.l10n;
  final r = item.report;
  switch (item.status) {
    case PhotoStatus.analyzing:
      return [
        Pill(label: l10n.statusAnalyzing, icon: Icons.hourglass_top_rounded),
      ];
    case PhotoStatus.cleaning:
      return [
        Pill(label: l10n.statusCleaning, icon: Icons.hourglass_top_rounded),
      ];
    case PhotoStatus.unsupported:
      return [
        Pill(
          label: l10n.statusUnsupported,
          icon: Icons.block_rounded,
          tone: Tone.personal,
        ),
      ];
    case PhotoStatus.damaged:
      return [
        Pill(
          label: l10n.statusDamaged,
          icon: Icons.error_outline_rounded,
          tone: Tone.personal,
        ),
      ];
    case PhotoStatus.cleaned:
      return [
        Pill(
          label: l10n.statusCleaned,
          icon: Icons.check_circle_outline_rounded,
          tone: Tone.success,
        ),
      ];
    case PhotoStatus.ready:
      if (r == null || r.removableCount == 0) {
        return [
          Pill(
            label: l10n.statusNoData,
            icon: Icons.check_circle_outline_rounded,
            tone: Tone.success,
          ),
        ];
      }
      return [
        if (showCount) Pill(label: l10n.tagsCount(r.removableCount)),
        if (r.personalCount > 0)
          Pill(
            label: l10n.personalCount(r.personalCount),
            icon: Icons.visibility_outlined,
            tone: Tone.personal,
          ),
      ];
  }
}

// ------------------------------------------------------------- action bar

class _PhotosActionBar extends StatelessWidget {
  const _PhotosActionBar({required this.state});

  final PhotosState state;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final cubit = context.read<PhotosCubit>();

    if (state.cleaning) {
      return BottomActionBar(
        children: [
          Text(
            l10n.cleaningProgress(state.done, state.total),
            style: context.text.titleSmall,
          ),
          const SizedBox(height: Space.md),
          ClipRRect(
            borderRadius: BorderRadius.circular(Radii.pill),
            child: LinearProgressIndicator(
              minHeight: 8,
              value: state.total == 0 ? null : state.done / state.total,
            ),
          ),
          const SizedBox(height: Space.sm),
        ],
      );
    }

    final cleanable = state.cleanable;
    final withData = cleanable.where((i) => i.hasData).length;

    if (withData > 0) {
      final tags = cleanable.fold(
        0,
        (sum, i) => sum + (i.report?.removableCount ?? 0),
      );
      return BottomActionBar(
        caption: l10n.removesAllPhotos(cleanable.length, tags),
        children: [
          PressScale(
            child: FilledButton.icon(
              onPressed: state.analyzing ? null : cubit.clean,
              icon: const Icon(Icons.auto_fix_high_rounded),
              label: Text(l10n.cleanButton(cleanable.length)),
            ),
          ),
        ],
      );
    }

    if (state.cleaned.isNotEmpty && !state.analyzing) {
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
                  onPressed: () => _share(context),
                  icon: const Icon(Icons.ios_share_rounded),
                  label: Text(l10n.share),
                ),
              ),
            ],
          ),
          const SizedBox(height: Space.xs),
          TextButton(onPressed: cubit.clear, child: Text(l10n.cleanMore)),
        ],
      );
    }

    return const SizedBox.shrink();
  }

  Future<void> _save(BuildContext context) async {
    final l10n = context.l10n;
    final count = state.cleaned.length;
    try {
      final ok = await context.read<PhotosCubit>().saveAll();
      if (!context.mounted) return;
      showMessage(
        context,
        ok ? l10n.savedToPhotos(count) : l10n.saveFailed,
        error: !ok,
      );
    } on Object {
      if (context.mounted) showMessage(context, l10n.saveFailed, error: true);
    }
  }

  Future<void> _share(BuildContext context) async {
    try {
      await context.read<PhotosCubit>().shareAll();
    } on Object {
      if (context.mounted) {
        showMessage(context, context.l10n.genericError, error: true);
      }
    }
  }
}

/// Lets the user choose where to pick photos from.
Future<void> showPickSheet(BuildContext context) {
  final l10n = context.l10n;
  final cubit = context.read<PhotosCubit>();
  return showGlassSheet<void>(
    context,
    builder: (sheet) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          Space.lg,
          Space.lg,
          Space.lg,
          Space.lg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            FilledButton.icon(
              onPressed: () {
                Navigator.pop(sheet);
                cubit.pickFromGallery();
              },
              icon: const Icon(Icons.photo_library_outlined),
              label: Text(l10n.pickFromGallery),
            ),
            const SizedBox(height: Space.md),
            OutlinedButton.icon(
              onPressed: () {
                Navigator.pop(sheet);
                cubit.pickFromFiles();
              },
              icon: const Icon(Icons.folder_open_outlined),
              label: Text(l10n.pickFromFiles),
            ),
          ],
        ),
      ),
    ),
  );
}
