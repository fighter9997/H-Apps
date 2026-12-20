import 'dart:ui' show ImageFilter;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/theme/app_theme.dart';

/// Liquid-glass building blocks: a coloured backdrop, translucent surfaces
/// with a light rim, press feedback and entrance motion.
///
/// Blur is used only on floating chrome (bars, sheets, the tab bar), where
/// it matters most; cards are translucent without blur so long lists stay
/// smooth in the browser.

/// The colours of the glass for the current brightness.
@immutable
class GlassStyle {
  const GlassStyle({
    required this.base,
    required this.blobs,
    required this.fillTop,
    required this.fillBottom,
    required this.chrome,
    required this.rimTop,
    required this.rimBottom,
    required this.shadow,
    required this.bar,
  });

  /// Fill for the frosted top bar: denser than other chrome, so titles stay
  /// readable over the content that scrolls beneath.
  final Color bar;

  /// Flat colour under everything.
  final Color base;

  /// Soft colour fields that the glass picks up.
  final List<Color> blobs;

  /// Card fill, lighter at the top like light falling on glass.
  final Color fillTop;
  final Color fillBottom;

  /// Fill for blurred floating chrome.
  final Color chrome;

  /// Rim: bright at the top edge, faint at the bottom edge.
  final Color rimTop;
  final Color rimBottom;

  final Color shadow;

  static const light = GlassStyle(
    base: Color(0xFFEDEFFA),
    blobs: [Color(0xFF8E8CFF), Color(0xFF5AC8FA), Color(0xFFFF8FC7)],
    fillTop: Color(0xD9FFFFFF),
    fillBottom: Color(0xB3FFFFFF),
    chrome: Color(0xA6FFFFFF),
    rimTop: Color(0xFFFFFFFF),
    rimBottom: Color(0x33FFFFFF),
    shadow: Color(0x1F2B2A7A),
    bar: Color(0xC7F3F4FC),
  );

  static const dark = GlassStyle(
    base: Color(0xFF0A0B12),
    blobs: [Color(0xFF5E5CE6), Color(0xFF1C8FB0), Color(0xFFA34BD6)],
    fillTop: Color(0x1FFFFFFF),
    fillBottom: Color(0x0FFFFFFF),
    chrome: Color(0x8C16172A),
    rimTop: Color(0x4DFFFFFF),
    rimBottom: Color(0x0DFFFFFF),
    shadow: Color(0x66000000),
    bar: Color(0xC20C0D16),
  );

  static GlassStyle of(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? dark : light;
}

/// True when the person asked their phone for less motion.
bool reduceMotion(BuildContext context) =>
    MediaQuery.maybeDisableAnimationsOf(context) ?? false;

/// The coloured background behind every screen. Static, so it costs one
/// paint.
class GlassBackdrop extends StatelessWidget {
  const GlassBackdrop({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final g = GlassStyle.of(context);
    return Stack(
      fit: StackFit.expand,
      children: [
        RepaintBoundary(child: CustomPaint(painter: _BackdropPainter(g))),
        child,
      ],
    );
  }
}

class _BackdropPainter extends CustomPainter {
  const _BackdropPainter(this.g);

  final GlassStyle g;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = g.base);
    // Position (as a share of the screen), radius (share of the shorter
    // side) and strength of each colour field.
    const fields = [
      (Offset(0.95, 0.02), 0.95, 0.55),
      (Offset(0.05, 0.45), 0.85, 0.38),
      (Offset(0.85, 0.95), 0.90, 0.35),
    ];
    for (final (i, (pos, r, a)) in fields.indexed) {
      final center = Offset(pos.dx * size.width, pos.dy * size.height);
      final radius = r * size.shortestSide.clamp(320, 900);
      final color = g.blobs[i];
      canvas.drawCircle(
        center,
        radius,
        Paint()
          ..shader = RadialGradient(
            colors: [
              color.withValues(alpha: a),
              color.withValues(alpha: 0),
            ],
          ).createShader(Rect.fromCircle(center: center, radius: radius)),
      );
    }
  }

  @override
  bool shouldRepaint(_BackdropPainter old) => old.g != g;
}

/// A translucent glass surface with a light rim and a soft shadow.
class Glass extends StatelessWidget {
  const Glass({
    required this.child,
    this.radius = Radii.lg,
    this.blur = 0,
    this.padding,
    this.tint,
    this.shadow = true,
    super.key,
  });

  final Widget child;
  final double radius;

  /// Background blur. Keep it for floating chrome.
  final double blur;
  final EdgeInsetsGeometry? padding;

  /// Optional colour wash, for cards that carry a meaning.
  final Color? tint;
  final bool shadow;

  @override
  Widget build(BuildContext context) {
    final g = GlassStyle.of(context);
    final br = BorderRadius.circular(radius);
    final blurred = blur > 0;
    final top = tint ?? (blurred ? g.chrome : g.fillTop);
    final bottom = tint != null
        ? tint!.withValues(alpha: tint!.a * 0.82)
        : (blurred ? g.chrome : g.fillBottom);

    Widget body = DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: br,
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [top, bottom],
        ),
      ),
      child: CustomPaint(
        foregroundPainter: _RimPainter(br, g.rimTop, g.rimBottom),
        child: padding == null
            ? child
            : Padding(padding: padding!, child: child),
      ),
    );
    if (blurred) {
      body = BackdropFilter(
        filter: ImageFilter.blur(sigmaX: blur, sigmaY: blur),
        child: body,
      );
    }
    body = ClipRRect(borderRadius: br, child: body);
    if (!shadow) return body;
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: br,
        boxShadow: [
          BoxShadow(
            color: g.shadow,
            blurRadius: blurred ? 32 : 24,
            offset: Offset(0, blurred ? 10 : 8),
            spreadRadius: -6,
          ),
        ],
      ),
      child: body,
    );
  }
}

class _RimPainter extends CustomPainter {
  const _RimPainter(this.radius, this.top, this.bottom);

  final BorderRadius radius;
  final Color top;
  final Color bottom;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = (Offset.zero & size).deflate(0.5);
    canvas.drawRRect(
      radius.toRRect(rect),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [top, bottom],
        ).createShader(rect),
    );
  }

  @override
  bool shouldRepaint(_RimPainter old) =>
      old.top != top || old.bottom != bottom || old.radius != radius;
}

/// Shrinks a little while pressed and springs back, like iOS controls.
class Pressable extends StatefulWidget {
  const Pressable({
    required this.child,
    this.onTap,
    this.scale = 0.97,
    this.haptic = true,
    super.key,
  });

  final Widget child;
  final VoidCallback? onTap;
  final double scale;
  final bool haptic;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool _down = false;

  void _set({required bool down}) {
    if (_down != down) setState(() => _down = down);
  }

  @override
  Widget build(BuildContext context) {
    final onTap = widget.onTap;
    final still = reduceMotion(context);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: onTap == null ? null : (_) => _set(down: true),
      onTapUp: onTap == null ? null : (_) => _set(down: false),
      onTapCancel: onTap == null ? null : () => _set(down: false),
      onTap: onTap == null
          ? null
          : () {
              if (widget.haptic) HapticFeedback.selectionClick();
              onTap();
            },
      child: AnimatedScale(
        scale: _down && !still ? widget.scale : 1,
        duration: Duration(milliseconds: _down ? 90 : 340),
        curve: _down ? Curves.easeOut : Curves.easeOutBack,
        child: widget.child,
      ),
    );
  }
}

/// Gives a button (or any control with its own tap handling) the same
/// press-in feel as [Pressable], without taking over its taps.
class PressScale extends StatefulWidget {
  const PressScale({required this.child, this.scale = 0.97, super.key});

  final Widget child;
  final double scale;

  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;

  void _set({required bool down}) {
    if (_down != down) setState(() => _down = down);
  }

  @override
  Widget build(BuildContext context) {
    return Listener(
      onPointerDown: (_) => _set(down: true),
      onPointerUp: (_) => _set(down: false),
      onPointerCancel: (_) => _set(down: false),
      child: AnimatedScale(
        scale: _down && !reduceMotion(context) ? widget.scale : 1,
        duration: Duration(milliseconds: _down ? 90 : 340),
        curve: _down ? Curves.easeOut : Curves.easeOutBack,
        child: widget.child,
      ),
    );
  }
}

/// Fades and lifts its child into place once, after [delay].
class Reveal extends StatefulWidget {
  const Reveal({
    required this.child,
    this.delay = Duration.zero,
    this.offset = 16,
    super.key,
  });

  final Widget child;
  final Duration delay;
  final double offset;

  /// A delay for the item at [index] in a staggered list.
  static Duration stagger(int index, {int step = 45, int max = 8}) =>
      Duration(milliseconds: step * (index < max ? index : max));

  @override
  State<Reveal> createState() => _RevealState();
}

class _RevealState extends State<Reveal> with SingleTickerProviderStateMixin {
  static const _run = Duration(milliseconds: 460);
  late final AnimationController _c;
  late final Animation<double> _t;

  @override
  void initState() {
    super.initState();
    final total = widget.delay + _run;
    final start = widget.delay.inMicroseconds / total.inMicroseconds;
    // The delay is part of the animation, so no timer is left behind.
    _c = AnimationController(vsync: this, duration: total);
    _t = CurvedAnimation(
      parent: _c,
      curve: Interval(start, 1, curve: Curves.easeOutCubic),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_c.isAnimating || _c.isCompleted) return;
    if (reduceMotion(context)) {
      _c.value = 1;
    } else {
      _c.forward();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _t,
      child: widget.child,
      builder: (context, child) {
        final v = _t.value;
        return Opacity(
          opacity: v,
          child: Transform.translate(
            offset: Offset(0, (1 - v) * widget.offset),
            child: child,
          ),
        );
      },
    );
  }
}

/// One choice of a [GlassSegmented] or [GlassTabBar].
class GlassChoice<T> {
  const GlassChoice({
    required this.value,
    required this.label,
    this.icon,
    this.selectedIcon,
  });

  final T value;
  final String label;
  final IconData? icon;
  final IconData? selectedIcon;
}

/// An iOS-style segmented control: a glass track with a thumb that slides
/// to the chosen segment.
class GlassSegmented<T> extends StatelessWidget {
  const GlassSegmented({
    required this.choices,
    required this.selected,
    required this.onChanged,
    super.key,
  });

  final List<GlassChoice<T>> choices;
  final T selected;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    final index = choices.indexWhere((c) => c.value == selected);
    return _SlidingChoices<T>(
      choices: choices,
      index: index < 0 ? 0 : index,
      onChanged: onChanged,
      height: 46,
      vertical: false,
    );
  }
}

/// The floating tab bar at the bottom of the home screen.
class GlassTabBar extends StatelessWidget {
  const GlassTabBar({
    required this.choices,
    required this.index,
    required this.onChanged,
    super.key,
  });

  final List<GlassChoice<int>> choices;
  final int index;
  final ValueChanged<int> onChanged;

  static const height = 64.0;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      minimum: const EdgeInsets.only(bottom: Space.md),
      child: Padding(
        padding: const EdgeInsets.only(top: Space.sm),
        child: Center(
          heightFactor: 1,
          child: SizedBox(
            width: 280,
            child: _SlidingChoices<int>(
              choices: choices,
              index: index,
              onChanged: onChanged,
              height: height,
              vertical: true,
              floating: true,
            ),
          ),
        ),
      ),
    );
  }
}

class _SlidingChoices<T> extends StatelessWidget {
  const _SlidingChoices({
    required this.choices,
    required this.index,
    required this.onChanged,
    required this.height,
    required this.vertical,
    this.floating = false,
  });

  final List<GlassChoice<T>> choices;
  final int index;
  final ValueChanged<T> onChanged;
  final double height;

  /// Icon above the label (tab bar) or beside it (segmented control).
  final bool vertical;
  final bool floating;

  @override
  Widget build(BuildContext context) {
    final scheme = context.scheme;
    final dark = Theme.of(context).brightness == Brightness.dark;
    final n = choices.length;
    final x = n == 1 ? 0.0 : -1 + 2 * index / (n - 1);
    final still = reduceMotion(context);
    final thumb = floating
        ? scheme.primary.withValues(alpha: dark ? 0.30 : 0.14)
        : (dark
              ? Colors.white.withValues(alpha: 0.16)
              : Colors.white.withValues(alpha: 0.96));

    return Glass(
      radius: Radii.pill,
      blur: floating ? 18 : 0,
      shadow: floating,
      child: SizedBox(
        height: height,
        child: Padding(
          padding: const EdgeInsets.all(4),
          child: Stack(
            children: [
              AnimatedAlign(
                alignment: AlignmentDirectional(x, 0),
                duration: Duration(milliseconds: still ? 0 : 420),
                curve: Curves.easeOutBack,
                child: FractionallySizedBox(
                  widthFactor: 1 / n,
                  heightFactor: 1,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: thumb,
                      borderRadius: BorderRadius.circular(Radii.pill),
                      boxShadow: floating
                          ? null
                          : [
                              BoxShadow(
                                color: Colors.black.withValues(alpha: 0.10),
                                blurRadius: 10,
                                offset: const Offset(0, 3),
                              ),
                            ],
                    ),
                  ),
                ),
              ),
              Row(
                children: [
                  for (final (i, c) in choices.indexed)
                    Expanded(
                      child: _ChoiceButton<T>(
                        choice: c,
                        selected: i == index,
                        vertical: vertical,
                        onTap: () {
                          if (i == index) return;
                          HapticFeedback.selectionClick();
                          onChanged(c.value);
                        },
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ChoiceButton<T> extends StatelessWidget {
  const _ChoiceButton({
    required this.choice,
    required this.selected,
    required this.vertical,
    required this.onTap,
  });

  final GlassChoice<T> choice;
  final bool selected;
  final bool vertical;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected
        ? context.scheme.primary
        : context.scheme.onSurfaceVariant;
    final icon = selected ? (choice.selectedIcon ?? choice.icon) : choice.icon;
    final label = Text(
      choice.label,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: (vertical ? context.text.labelMedium : context.text.labelLarge)
          ?.copyWith(
            color: color,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          ),
    );
    return Semantics(
      button: true,
      selected: selected,
      child: Pressable(
        onTap: onTap,
        scale: 0.92,
        haptic: false,
        child: Center(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: vertical
                ? Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (icon != null)
                        AnimatedScale(
                          scale: selected ? 1.08 : 1,
                          duration: const Duration(milliseconds: 260),
                          curve: Curves.easeOutBack,
                          child: Icon(icon, color: color, size: 24),
                        ),
                      const SizedBox(height: 2),
                      label,
                    ],
                  )
                : Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (icon != null) ...[
                        Icon(icon, color: color, size: 18),
                        const SizedBox(width: 6),
                      ],
                      label,
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}

/// A transparent app bar with frosted glass behind it, so content can
/// scroll underneath.
PreferredSizeWidget glassAppBar(
  BuildContext context, {
  Widget? title,
  Widget? leading,
  double? leadingWidth,
  List<Widget>? actions,
  double? titleSpacing,
}) {
  final g = GlassStyle.of(context);
  return AppBar(
    backgroundColor: Colors.transparent,
    title: title,
    leading: leading,
    leadingWidth: leadingWidth,
    actions: actions,
    titleSpacing: titleSpacing,
    automaticallyImplyLeading: false,
    flexibleSpace: ClipRect(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: g.bar,
            border: Border(bottom: BorderSide(color: g.rimBottom)),
          ),
          // The app bar can hand this a loose height; fill it anyway.
          child: const SizedBox.expand(),
        ),
      ),
    ),
  );
}

/// Shows a frosted bottom sheet with a light dimming behind it.
Future<T?> showGlassSheet<T>(
  BuildContext context, {
  required WidgetBuilder builder,
}) {
  final dark = Theme.of(context).brightness == Brightness.dark;
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    elevation: 0,
    showDragHandle: false,
    barrierColor: Colors.black.withValues(alpha: dark ? 0.45 : 0.16),
    builder: (sheet) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(Space.sm, 0, Space.sm, Space.sm),
        child: Glass(
          radius: Radii.xl + 4,
          blur: 24,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: Space.sm),
              Container(
                width: 38,
                height: 5,
                decoration: BoxDecoration(
                  color: sheet.scheme.onSurfaceVariant.withValues(alpha: 0.35),
                  borderRadius: BorderRadius.circular(Radii.pill),
                ),
              ),
              Flexible(child: builder(sheet)),
            ],
          ),
        ),
      ),
    ),
  );
}
