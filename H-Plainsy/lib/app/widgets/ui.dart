import 'package:material_ui/material_ui.dart';
import 'package:plainsy/app/widgets/glass.dart';
import 'package:plainsy/theme/app_theme.dart';

/// Small building blocks shared by both tools, so every screen uses the
/// same shapes, spacing and colours.

/// Tone of a [Pill] or [IconBadge].
enum Tone { neutral, primary, personal, success }

class _ToneColors {
  const _ToneColors(this.bg, this.fg);
  final Color bg;
  final Color fg;
}

_ToneColors _tone(BuildContext context, Tone tone) {
  final c = context.colors;
  final s = context.scheme;
  return switch (tone) {
    Tone.neutral => _ToneColors(c.subtle, s.onSurfaceVariant),
    Tone.primary => _ToneColors(s.primaryContainer, s.onPrimaryContainer),
    Tone.personal => _ToneColors(c.personalContainer, c.onPersonalContainer),
    Tone.success => _ToneColors(c.successContainer, c.onSuccessContainer),
  };
}

/// A rounded label with an optional icon.
class Pill extends StatelessWidget {
  const Pill({
    required this.label,
    this.icon,
    this.tone = Tone.neutral,
    super.key,
  });

  final String label;
  final IconData? icon;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    final t = _tone(context, tone);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: t.bg,
        borderRadius: BorderRadius.circular(Radii.pill),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 14, color: t.fg),
            const SizedBox(width: Space.xs),
          ],
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: context.text.labelMedium?.copyWith(color: t.fg),
            ),
          ),
        ],
      ),
    );
  }
}

/// A square icon on a tinted background.
class IconBadge extends StatelessWidget {
  const IconBadge(
    this.icon, {
    this.tone = Tone.primary,
    this.size = 44,
    super.key,
  });

  final IconData icon;
  final Tone tone;
  final double size;

  @override
  Widget build(BuildContext context) {
    final t = _tone(context, tone);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: t.bg,
        borderRadius: BorderRadius.circular(size * 0.32),
      ),
      child: Icon(icon, color: t.fg, size: size * 0.5),
    );
  }
}

/// A glass card with the app's padding. With [onTap] it presses in.
class AppCard extends StatelessWidget {
  const AppCard({
    required this.child,
    this.padding = const EdgeInsets.all(Space.lg),
    this.onTap,
    this.color,
    super.key,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  /// A colour wash for cards that carry a meaning (success, warning).
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final card = Glass(tint: color, padding: padding, child: child);
    if (onTap == null) return card;
    return Semantics(
      button: true,
      child: Pressable(onTap: onTap, child: card),
    );
  }
}

/// A large number with a label under it.
class StatTile extends StatelessWidget {
  const StatTile({
    required this.value,
    required this.label,
    this.tone = Tone.neutral,
    super.key,
  });

  final String value;
  final String label;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    final color = switch (tone) {
      Tone.personal => context.colors.personal,
      Tone.success => context.colors.success,
      Tone.primary => context.scheme.primary,
      Tone.neutral => context.scheme.onSurface,
    };
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(value, style: context.text.headlineSmall?.copyWith(color: color)),
        const SizedBox(height: 2),
        Text(
          label,
          style: context.text.labelMedium?.copyWith(
            color: context.scheme.onSurfaceVariant,
          ),
        ),
      ],
    );
  }
}

/// A title row above a block of content.
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.title, {this.trailing, super.key});

  final String title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsetsDirectional.only(
        start: Space.xs,
        bottom: Space.sm,
      ),
      child: Row(
        children: [
          Expanded(child: Text(title, style: context.text.titleMedium)),
          ?trailing,
        ],
      ),
    );
  }
}

/// Floating panel at the bottom of a screen for the main action, with an
/// optional caption above it that says what the action will do.
class BottomActionBar extends StatelessWidget {
  const BottomActionBar({required this.children, this.caption, super.key});

  final List<Widget> children;
  final String? caption;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      minimum: const EdgeInsets.only(bottom: Space.sm),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(Space.md, 0, Space.md, Space.sm),
        child: Glass(
          radius: Radii.xl,
          blur: 20,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              Space.md,
              Space.md,
              Space.md,
              Space.md,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (caption != null) ...[
                  Text(
                    caption!,
                    textAlign: TextAlign.center,
                    style: context.text.bodySmall?.copyWith(
                      color: context.scheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: Space.sm),
                ],
                ...children,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The back button used on every inner screen: a clear pill with a label.
class BackPill extends StatelessWidget {
  const BackPill({required this.label, super.key});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsetsDirectional.only(start: Space.sm),
      child: Center(
        child: Semantics(
          button: true,
          child: Pressable(
            onTap: () => Navigator.of(context).maybePop(),
            child: Glass(
              radius: Radii.pill,
              shadow: false,
              padding: const EdgeInsetsDirectional.fromSTEB(8, 7, 14, 7),
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // Mirrors itself in right-to-left layouts.
                    Icon(
                      Icons.chevron_left_rounded,
                      size: 22,
                      color: context.scheme.primary,
                    ),
                    const SizedBox(width: 2),
                    Text(
                      label,
                      style: context.text.labelLarge?.copyWith(
                        color: context.scheme.primary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Keeps every tab alive and cross-fades between them.
class FadeIndexedStack extends StatelessWidget {
  const FadeIndexedStack({
    required this.index,
    required this.children,
    super.key,
  });

  final int index;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        for (final (i, child) in children.indexed)
          IgnorePointer(
            ignoring: i != index,
            child: ExcludeSemantics(
              excluding: i != index,
              // The fade runs outside TickerMode, so a tab that is leaving
              // still finishes fading out.
              child: AnimatedOpacity(
                opacity: i == index ? 1 : 0,
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOut,
                child: AnimatedScale(
                  scale: i == index ? 1 : 0.985,
                  duration: const Duration(milliseconds: 320),
                  curve: Curves.easeOutCubic,
                  child: TickerMode(enabled: i == index, child: child),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// Padding for a scrolling screen under the glass app bar and above the
/// floating bars, so content can slide beneath them.
EdgeInsets screenPadding(
  BuildContext context, {
  double top = Space.sm,
  double bottom = Space.xl,
}) {
  final insets = MediaQuery.paddingOf(context);
  return EdgeInsets.fromLTRB(
    Space.lg,
    insets.top + top,
    Space.lg,
    insets.bottom + bottom,
  );
}

/// Text direction for user content: right-to-left when it starts with an
/// Arabic-script letter, left-to-right when it starts with a Latin one.
TextDirection? contentDirection(String text) {
  for (final r in text.runes) {
    if ((r >= 0x0590 && r <= 0x08FF) || (r >= 0xFB1D && r <= 0xFEFC)) {
      return TextDirection.rtl;
    }
    if ((r >= 0x41 && r <= 0x5A) ||
        (r >= 0x61 && r <= 0x7A) ||
        (r >= 0xC0 && r <= 0x24F)) {
      return TextDirection.ltr;
    }
  }
  return null;
}

void showMessage(BuildContext context, String message, {bool error = false}) {
  final messenger = ScaffoldMessenger.of(context)..hideCurrentSnackBar();
  messenger.showSnackBar(
    SnackBar(
      content: Text(message),
      backgroundColor: error ? context.colors.personal : null,
    ),
  );
}
