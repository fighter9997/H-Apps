import 'dart:async';

import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/app/incoming_share.dart';
import 'package:plainsy/app/widgets/glass.dart';
import 'package:plainsy/app/widgets/ui.dart';
import 'package:plainsy/l10n/l10n.dart';
import 'package:plainsy/photos/cubit/photos_cubit.dart';
import 'package:plainsy/photos/view/photos_page.dart';
import 'package:plainsy/settings/settings_cubit.dart';
import 'package:plainsy/text_cleaner/cubit/text_cleaner_cubit.dart';
import 'package:plainsy/text_cleaner/view/text_cleaner_page.dart';
import 'package:plainsy/theme/app_theme.dart';

/// The two tools behind a bottom bar, with settings in the top bar.
/// Photos or text shared to Plainsy open in the right tool.
class HomeShell extends StatefulWidget {
  const HomeShell({this.incoming = const NoIncomingShare(), super.key});

  final IncomingShare incoming;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _tab = 0;
  StreamSubscription<SharedPayload>? _shares;

  @override
  void initState() {
    super.initState();
    _shares = widget.incoming.updates.listen(_receive);
    unawaited(
      widget.incoming.initial().then((p) {
        if (p != null) _receive(p);
      }),
    );
  }

  @override
  void dispose() {
    unawaited(_shares?.cancel());
    super.dispose();
  }

  void _receive(SharedPayload payload) {
    if (!mounted) return;
    FocusScope.of(context).unfocus();
    if (payload.files.isNotEmpty) {
      setState(() => _tab = 0);
      unawaited(context.read<PhotosCubit>().addFiles(payload.files));
    } else if (payload.text != null) {
      setState(() => _tab = 1);
      context.read<TextCleanerCubit>().receive(payload.text!);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Scaffold(
      extendBody: true,
      extendBodyBehindAppBar: true,
      appBar: glassAppBar(
        context,
        titleSpacing: Space.lg,
        title: Row(
          children: [
            const _AppMark(),
            const SizedBox(width: Space.md),
            Flexible(
              child: AnimatedSwitcher(
                duration: const Duration(milliseconds: 220),
                transitionBuilder: (child, a) => FadeTransition(
                  opacity: a,
                  child: SlideTransition(
                    position: Tween(
                      begin: const Offset(0, 0.25),
                      end: Offset.zero,
                    ).animate(a),
                    child: child,
                  ),
                ),
                child: Text(
                  _tab == 0 ? l10n.photosTitle : l10n.textTitle,
                  key: ValueKey(_tab),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsetsDirectional.only(end: Space.md),
            child: Tooltip(
              message: l10n.settings,
              child: Semantics(
                button: true,
                label: l10n.settings,
                child: Pressable(
                  onTap: () => showSettingsSheet(context),
                  scale: 0.9,
                  child: const Glass(
                    radius: Radii.pill,
                    shadow: false,
                    padding: EdgeInsets.all(9),
                    child: Icon(Icons.tune_rounded, size: 22),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
      body: FadeIndexedStack(
        index: _tab,
        children: const [PhotosPage(), TextCleanerPage()],
      ),
      bottomNavigationBar: GlassTabBar(
        index: _tab,
        onChanged: (i) {
          FocusScope.of(context).unfocus();
          setState(() => _tab = i);
        },
        choices: [
          GlassChoice(
            value: 0,
            icon: Icons.photo_library_outlined,
            selectedIcon: Icons.photo_library_rounded,
            label: l10n.navPhotos,
          ),
          GlassChoice(
            value: 1,
            icon: Icons.text_fields_rounded,
            selectedIcon: Icons.text_snippet_rounded,
            label: l10n.navText,
          ),
        ],
      ),
    );
  }
}

/// The app's mark: a small gradient tile with a sparkle.
class _AppMark extends StatelessWidget {
  const _AppMark();

  @override
  Widget build(BuildContext context) {
    final p = context.scheme.primary;
    return Container(
      width: 34,
      height: 34,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(11),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color.lerp(p, const Color(0xFF5AC8FA), 0.35)!,
            p,
            Color.lerp(p, const Color(0xFFBF5AF2), 0.45)!,
          ],
        ),
        boxShadow: [
          BoxShadow(
            color: p.withValues(alpha: 0.35),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: const Icon(
        Icons.auto_awesome_rounded,
        color: Colors.white,
        size: 18,
      ),
    );
  }
}

Future<void> showSettingsSheet(BuildContext context) {
  final cubit = context.read<SettingsCubit>();
  return showGlassSheet<void>(
    context,
    builder: (_) =>
        BlocProvider.value(value: cubit, child: const _SettingsSheet()),
  );
}

class _SettingsSheet extends StatelessWidget {
  const _SettingsSheet();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final state = context.watch<SettingsCubit>().state;
    final cubit = context.read<SettingsCubit>();
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(
        Space.lg,
        Space.md,
        Space.lg,
        Space.lg,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.settings, style: context.text.titleLarge),
          const SizedBox(height: Space.xl),
          SectionHeader(l10n.appearance),
          GlassSegmented<ThemeMode>(
            choices: [
              GlassChoice(
                value: ThemeMode.system,
                icon: Icons.brightness_auto_outlined,
                label: l10n.themeSystem,
              ),
              GlassChoice(
                value: ThemeMode.light,
                icon: Icons.light_mode_outlined,
                label: l10n.themeLight,
              ),
              GlassChoice(
                value: ThemeMode.dark,
                icon: Icons.dark_mode_outlined,
                label: l10n.themeDark,
              ),
            ],
            selected: state.themeMode,
            onChanged: cubit.setThemeMode,
          ),
          const SizedBox(height: Space.xl),
          SectionHeader(l10n.language),
          GlassSegmented<String>(
            choices: const [
              GlassChoice(value: 'ar', label: 'العربية'),
              GlassChoice(value: 'en', label: 'English'),
            ],
            selected: state.locale.languageCode,
            onChanged: (code) => cubit.setLocale(Locale(code)),
          ),
          const SizedBox(height: Space.xl),
          SectionHeader(l10n.photosSettings),
          AppCard(
            padding: const EdgeInsets.symmetric(vertical: Space.xs),
            child: SwitchListTile(
              value: state.autoSave,
              onChanged: (v) => cubit.setAutoSave(enabled: v),
              title: Text(l10n.autoSaveTitle, style: context.text.titleSmall),
              subtitle: Text(
                l10n.autoSaveBody,
                style: context.text.bodySmall?.copyWith(
                  color: context.scheme.onSurfaceVariant,
                ),
              ),
              contentPadding: const EdgeInsets.symmetric(horizontal: Space.lg),
            ),
          ),
          const SizedBox(height: Space.xl),
          SectionHeader(l10n.about),
          AppCard(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const IconBadge(Icons.lock_outline_rounded, tone: Tone.success),
                const SizedBox(width: Space.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${l10n.appName} · ${l10n.version('1.0.0')}',
                        style: context.text.titleSmall,
                      ),
                      const SizedBox(height: Space.xs),
                      Text(
                        l10n.privacyNote,
                        style: context.text.bodySmall?.copyWith(
                          color: context.scheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
