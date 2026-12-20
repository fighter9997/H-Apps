import 'package:material_ui/material_ui.dart';

/// Spacing scale used everywhere, so screens line up.
abstract final class Space {
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;
}

/// Corner radii.
abstract final class Radii {
  static const double sm = 10;
  static const double md = 16;
  static const double lg = 22;
  static const double xl = 28;
  static const double pill = 999;
}

/// One short, light page transition for every platform: the new page fades
/// in while sliding a little from the reading direction. It draws a single
/// layer, so it stays smooth in the browser as well.
class SoftSlideTransitionsBuilder extends PageTransitionsBuilder {
  const SoftSlideTransitionsBuilder();

  @override
  Duration get transitionDuration => const Duration(milliseconds: 340);

  @override
  Duration get reverseTransitionDuration => const Duration(milliseconds: 260);

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final curved = CurvedAnimation(
      parent: animation,
      curve: Curves.easeOutQuart,
      reverseCurve: Curves.easeInCubic,
    );
    final offset = Tween<Offset>(
      begin: Offset(rtl ? -0.12 : 0.12, 0),
      end: Offset.zero,
    ).animate(curved);
    final behind = Tween<double>(begin: 1, end: 0.6).animate(
      CurvedAnimation(parent: secondaryAnimation, curve: Curves.easeOut),
    );
    return FadeTransition(
      opacity: behind,
      child: FadeTransition(
        opacity: curved,
        child: SlideTransition(position: offset, child: child),
      ),
    );
  }
}

/// Colours with a meaning, defined once per brightness.
@immutable
class AppColors extends ThemeExtension<AppColors> {
  const AppColors({
    required this.personal,
    required this.personalContainer,
    required this.onPersonalContainer,
    required this.success,
    required this.successContainer,
    required this.onSuccessContainer,
    required this.subtle,
    required this.hairline,
  });

  final Color personal;
  final Color personalContainer;
  final Color onPersonalContainer;
  final Color success;
  final Color successContainer;
  final Color onSuccessContainer;

  /// Quiet fill for chips, counters and inset panels.
  final Color subtle;

  /// Thin borders between rows.
  final Color hairline;

  static const light = AppColors(
    personal: Color(0xFFD93A42),
    personalContainer: Color(0xFFFDE8E9),
    onPersonalContainer: Color(0xFF9E1C24),
    success: Color(0xFF1F8A5B),
    successContainer: Color(0xFFDDF4E8),
    onSuccessContainer: Color(0xFF125C3B),
    subtle: Color(0x145856D6),
    hairline: Color(0x1F2A2C55),
  );

  static const dark = AppColors(
    personal: Color(0xFFFF6B71),
    personalContainer: Color(0xFF3F1C20),
    onPersonalContainer: Color(0xFFFFB3B6),
    success: Color(0xFF4CD195),
    successContainer: Color(0xFF15352A),
    onSuccessContainer: Color(0xFFA6EBC9),
    subtle: Color(0x14FFFFFF),
    hairline: Color(0x1AFFFFFF),
  );

  @override
  AppColors copyWith({
    Color? personal,
    Color? personalContainer,
    Color? onPersonalContainer,
    Color? success,
    Color? successContainer,
    Color? onSuccessContainer,
    Color? subtle,
    Color? hairline,
  }) {
    return AppColors(
      personal: personal ?? this.personal,
      personalContainer: personalContainer ?? this.personalContainer,
      onPersonalContainer: onPersonalContainer ?? this.onPersonalContainer,
      success: success ?? this.success,
      successContainer: successContainer ?? this.successContainer,
      onSuccessContainer: onSuccessContainer ?? this.onSuccessContainer,
      subtle: subtle ?? this.subtle,
      hairline: hairline ?? this.hairline,
    );
  }

  @override
  AppColors lerp(ThemeExtension<AppColors>? other, double t) {
    if (other is! AppColors) return this;
    Color mix(Color a, Color b) => Color.lerp(a, b, t)!;
    return AppColors(
      personal: mix(personal, other.personal),
      personalContainer: mix(personalContainer, other.personalContainer),
      onPersonalContainer: mix(onPersonalContainer, other.onPersonalContainer),
      success: mix(success, other.success),
      successContainer: mix(successContainer, other.successContainer),
      onSuccessContainer: mix(onSuccessContainer, other.onSuccessContainer),
      subtle: mix(subtle, other.subtle),
      hairline: mix(hairline, other.hairline),
    );
  }
}

extension AppThemeX on BuildContext {
  AppColors get colors => Theme.of(this).extension<AppColors>()!;
  ColorScheme get scheme => Theme.of(this).colorScheme;
  TextTheme get text => Theme.of(this).textTheme;
}

abstract final class AppTheme {
  static const fontFamily = 'IBMPlexSansArabic';
  static const _seed = Color(0xFF5856D6);

  static ThemeData get light => _build(Brightness.light);
  static ThemeData get dark => _build(Brightness.dark);

  static ThemeData _build(Brightness brightness) {
    final isDark = brightness == Brightness.dark;
    final base = ColorScheme.fromSeed(seedColor: _seed, brightness: brightness);
    final scheme = base.copyWith(
      primary: isDark ? const Color(0xFF9A98FF) : const Color(0xFF5250D4),
      onPrimary: isDark ? const Color(0xFF14123D) : Colors.white,
      onSurface: isDark ? const Color(0xFFF2F3FA) : const Color(0xFF0F1120),
      onSurfaceVariant: isDark
          ? const Color(0xFFB3B7CB)
          : const Color(0xFF474C63),
      surface: isDark ? const Color(0xFF12131A) : const Color(0xFFF7F8FC),
      surfaceContainerLowest: isDark
          ? const Color(0xFF0E0F15)
          : const Color(0xFFFFFFFF),
      surfaceContainerLow: isDark
          ? const Color(0xFF1A1B24)
          : const Color(0xFFFFFFFF),
      surfaceContainer: isDark
          ? const Color(0xFF1E2029)
          : const Color(0xFFF1F2F9),
      surfaceContainerHigh: isDark
          ? const Color(0xFF262833)
          : const Color(0xFFEAECF5),
      outlineVariant: isDark
          ? const Color(0xFF2E3140)
          : const Color(0xFFE3E5F0),
    );
    final colors = isDark ? AppColors.dark : AppColors.light;

    final typography = Typography.material2021();
    final text = _textTheme(isDark ? typography.white : typography.black)
        .apply(bodyColor: scheme.onSurface, displayColor: scheme.onSurface);

    const buttonShape = StadiumBorder();
    const buttonSize = Size.fromHeight(54);
    final buttonText = text.titleMedium?.copyWith(fontWeight: FontWeight.w600);
    OutlineInputBorder field(Color c, [double w = 1]) => OutlineInputBorder(
      borderRadius: BorderRadius.circular(Radii.lg),
      borderSide: BorderSide(color: c, width: w),
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      fontFamily: fontFamily,
      textTheme: text,
      // Screens are drawn over the glass backdrop.
      scaffoldBackgroundColor: Colors.transparent,
      canvasColor: Colors.transparent,
      extensions: [colors],
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: SoftSlideTransitionsBuilder(),
          TargetPlatform.iOS: SoftSlideTransitionsBuilder(),
          TargetPlatform.macOS: SoftSlideTransitionsBuilder(),
          TargetPlatform.windows: SoftSlideTransitionsBuilder(),
          TargetPlatform.linux: SoftSlideTransitionsBuilder(),
          TargetPlatform.fuchsia: SoftSlideTransitionsBuilder(),
        },
      ),
      splashFactory: InkRipple.splashFactory,
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: text.titleLarge,
      ),
      cardTheme: CardThemeData(
        color: scheme.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(Radii.lg),
          side: BorderSide(color: colors.hairline),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          // A waiting button keeps its colour, only softer, so it never
          // reads as broken.
          disabledBackgroundColor: scheme.primary.withValues(alpha: 0.45),
          disabledForegroundColor: scheme.onPrimary.withValues(alpha: 0.9),
          minimumSize: buttonSize,
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: buttonSize,
          shape: buttonShape,
          textStyle: buttonText,
          foregroundColor: scheme.primary,
          backgroundColor: isDark
              ? Colors.white.withValues(alpha: 0.08)
              : Colors.white.withValues(alpha: 0.6),
          side: BorderSide(
            color: isDark
                ? Colors.white.withValues(alpha: 0.16)
                : Colors.white.withValues(alpha: 0.95),
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          shape: buttonShape,
          textStyle: text.labelLarge,
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        indicatorColor: scheme.primaryContainer,
        elevation: 0,
        height: 68,
        labelTextStyle: WidgetStatePropertyAll(text.labelMedium),
      ),
      switchTheme: SwitchThemeData(
        thumbIcon: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected)
              ? const Icon(Icons.check_rounded, size: 16)
              : null,
        ),
      ),
      dividerTheme: DividerThemeData(
        color: colors.hairline,
        thickness: 1,
        space: 1,
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(Radii.md),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(Radii.lg)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: isDark
            ? Colors.white.withValues(alpha: 0.06)
            : Colors.white.withValues(alpha: 0.7),
        contentPadding: const EdgeInsets.all(Space.lg),
        border: field(colors.hairline),
        enabledBorder: field(colors.hairline),
        focusedBorder: field(scheme.primary, 1.6),
      ),
    );
  }

  static TextTheme _textTheme(TextTheme base) {
    TextStyle? s(TextStyle? t, double size, FontWeight w, [double h = 1.4]) =>
        t?.copyWith(
          fontSize: size,
          fontWeight: w,
          height: h,
          letterSpacing: 0,
          fontFamily: fontFamily,
        );
    return base.copyWith(
      headlineMedium: s(base.headlineMedium, 26, FontWeight.w700, 1.3),
      headlineSmall: s(base.headlineSmall, 22, FontWeight.w700, 1.3),
      titleLarge: s(base.titleLarge, 20, FontWeight.w700, 1.35),
      titleMedium: s(base.titleMedium, 16, FontWeight.w600),
      titleSmall: s(base.titleSmall, 14, FontWeight.w600),
      bodyLarge: s(base.bodyLarge, 16, FontWeight.w400, 1.6),
      bodyMedium: s(base.bodyMedium, 14, FontWeight.w400, 1.55),
      bodySmall: s(base.bodySmall, 12.5, FontWeight.w400, 1.5),
      labelLarge: s(base.labelLarge, 14, FontWeight.w600),
      labelMedium: s(base.labelMedium, 12.5, FontWeight.w500),
      labelSmall: s(base.labelSmall, 11.5, FontWeight.w500),
    );
  }
}
