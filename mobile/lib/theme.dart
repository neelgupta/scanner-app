/// Colours and styles from the NoKard design.
library;

import 'package:cupertino_ui/cupertino_ui.dart' show CupertinoPageTransitionsBuilder;
import 'package:material_ui/material_ui.dart';

class AppColors {
  static const navy = Color(0xFF0E0E10); // the design's ink: logo, dark screens, dark chips
  static const navySoft = Color(0xFF232228); // tiles on the dark screens
  static const primary = Color(0xFF7C5CFF); // purple: links, icons, selected things
  static const primarySoft = Color(0xFFEEEAFF);
  static const lime = Color(0xFFC6FF3D); // the main buttons, always with ink text
  static const limeSoft = Color(0x99C6FF3D);
  static const banner = Color(0xCC7C5CFF); // purple at 80%: "Saving cards in"
  static const background = Color(0xFFFFFCF7);
  static const surface = Colors.white;
  static const field = Color(0xFFFFF6E9); // text boxes
  static const fieldBorder = Color(0xFFF2E6EB);
  static const border = Color(0xFFEDE8F7);
  static const text = Color(0xFF0E0E10);
  static const muted = Color(0xFF6B6975);
  static const danger = Color(0xFFD92D4A);
  static const hot = Color(0xFFB45309);
  static const hotSoft = Color(0xFFFDF1D8);
  static const good = Color(0xFF15803D);
  static const goodSoft = Color(0xFFE1F4E8);
  static const scanGreen = lime;
}

/// The soft shadow under cards: a Material's [cardElevation] and [cardShadow], or [cardBoxShadow] on a box.
const cardElevation = 3.0;
const cardShadow = Color(0x40403070);
const cardBoxShadow = [BoxShadow(color: Color(0x14403070), blurRadius: 10, offset: Offset(0, 3))];

/// The headings' typeface; everything else is in Inter.
const headingFont = 'Bricolage';

/// The off-white page with the design's faint green and lilac glows.
class AppBackground extends StatelessWidget {
  const AppBackground({super.key, required this.child});
  final Widget child;

  static Widget _glow(Alignment at, Color color, Widget child) => DecoratedBox(
        decoration: BoxDecoration(
          gradient: RadialGradient(center: at, radius: 0.9, colors: [color, color.withValues(alpha: 0)]),
        ),
        child: child,
      );

  @override
  Widget build(BuildContext context) => ColoredBox(
        color: AppColors.background,
        child: _glow(
          const Alignment(1.1, -0.9),
          const Color(0x22C6FF3D),
          _glow(
            const Alignment(-1.2, 0.35),
            const Color(0x1A8CF07A),
            _glow(const Alignment(1.2, 0.5), const Color(0x1A7C5CFF), _glow(const Alignment(-1.1, -0.7), const Color(0x147C5CFF), child)),
          ),
        ),
      );
}

/// Every page sits on [AppBackground] (scaffolds are see-through), and slides in as the platform normally does.
class _OnBackground extends PageTransitionsBuilder {
  const _OnBackground(this.inner);
  final PageTransitionsBuilder inner;

  @override
  Widget buildTransitions<T>(PageRoute<T> route, BuildContext context, Animation<double> animation,
          Animation<double> secondaryAnimation, Widget child) =>
      inner.buildTransitions(route, context, animation, secondaryAnimation, AppBackground(child: child));
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.primary,
    primary: AppColors.primary,
    surface: AppColors.surface,
  );
  const radius = BorderRadius.all(Radius.circular(16));
  const buttonText = TextStyle(fontFamily: 'Inter', fontSize: 15, fontWeight: FontWeight.w600);
  TextStyle heading(double size) =>
      TextStyle(fontFamily: headingFont, fontSize: size, fontWeight: FontWeight.w700, color: AppColors.text);
  OutlineInputBorder outline(Color color, [double width = 1]) =>
      OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: color, width: width));
  return ThemeData(
    fontFamily: 'Inter',
    colorScheme: scheme,
    scaffoldBackgroundColor: Colors.transparent,
    canvasColor: AppColors.background,
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: _OnBackground(PredictiveBackPageTransitionsBuilder()),
        TargetPlatform.iOS: _OnBackground(CupertinoPageTransitionsBuilder()),
        TargetPlatform.linux: _OnBackground(ZoomPageTransitionsBuilder()),
        TargetPlatform.macOS: _OnBackground(CupertinoPageTransitionsBuilder()),
        TargetPlatform.windows: _OnBackground(ZoomPageTransitionsBuilder()),
      },
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: Colors.transparent,
      foregroundColor: AppColors.text,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: heading(20),
    ),
    textTheme: TextTheme(
      headlineMedium: heading(26),
      headlineSmall: heading(23),
      titleLarge: heading(20),
      titleMedium: heading(16),
      bodyLarge: const TextStyle(letterSpacing: 0, fontSize: 15, color: AppColors.text),
      bodyMedium: const TextStyle(letterSpacing: 0, fontSize: 14, color: AppColors.text),
      bodySmall: const TextStyle(letterSpacing: 0, fontSize: 12.5, color: AppColors.muted),
      labelSmall: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.6, color: AppColors.muted),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: AppColors.field,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      hintStyle: const TextStyle(color: AppColors.muted, fontSize: 14),
      border: outline(AppColors.fieldBorder),
      enabledBorder: outline(AppColors.fieldBorder),
      focusedBorder: outline(AppColors.primary, 1.5),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: AppColors.lime,
        foregroundColor: AppColors.text,
        minimumSize: const Size.fromHeight(55),
        shape: const StadiumBorder(),
        textStyle: buttonText,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(55),
        backgroundColor: AppColors.surface,
        foregroundColor: AppColors.text,
        side: const BorderSide(color: AppColors.border),
        shape: const StadiumBorder(),
        textStyle: buttonText,
      ),
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: AppColors.lime,
      foregroundColor: AppColors.text,
    ),
    checkboxTheme: CheckboxThemeData(
      side: const BorderSide(color: AppColors.border, width: 1.5),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(5)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: AppColors.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
      titleTextStyle: heading(19),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: AppColors.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      dragHandleColor: Color(0xFFD4D4D8),
      dragHandleSize: Size(36, 4),
    ),
    dividerTheme: const DividerThemeData(color: AppColors.border),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
  );
}

/// White rounded card with a thin border, as used throughout the design.
class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.onTap, this.color});
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Material(
      elevation: cardElevation,
      shadowColor: cardShadow,
      color: color ?? AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: AppColors.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
    );
  }
}

/// Round initials avatar (e.g. "AS").
class Initials extends StatelessWidget {
  const Initials(this.text, {super.key, this.size = 44, this.dark = false});
  final String text;
  final double size;
  final bool dark;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: dark ? AppColors.navy : AppColors.primarySoft, shape: BoxShape.circle),
      child: Text(
        text,
        style: TextStyle(
          color: dark ? Colors.white : AppColors.primary,
          fontWeight: FontWeight.w700,
          fontSize: size * 0.34,
        ),
      ),
    );
  }
}

/// Small coloured status label (HOT, WARM, QUOTED…).
/// A colour pair: a light background and a strong colour for text, icons and borders.
class Tone {
  const Tone(this.soft, this.strong);
  final Color soft;
  final Color strong;
}

const _red = Tone(Color(0xFFFDE8E8), Color(0xFFDC2626));
const _amber = Tone(Color(0xFFFEF3C7), Color(0xFFB45309));
const _green = Tone(AppColors.goodSoft, AppColors.good);
const _purple = Tone(Color(0xFFF1E8FD), Color(0xFF7C3AED));
const _slate = Tone(Color(0xFFEEF0F3), Color(0xFF64748B));
const _blue = Tone(AppColors.primarySoft, AppColors.primary);
const _teal = Tone(Color(0xFFDDF4F1), Color(0xFF0F766E));
const _indigo = Tone(Color(0xFFE8EAFD), Color(0xFF4338CA));

// Actions, in the colours people associate with them (used on the contact page, lists and follow-ups).
const callTone = Tone(Color(0xFFEAF2FF), Color(0xFF2F7BFF)); // phone blue
const whatsappTone = Tone(Color(0xFFE2F8EA), Color(0xFF4CAF50)); // WhatsApp green
const emailTone = Tone(Color(0xFFFDEDEC), Color(0xFFEA4335)); // Gmail red
const followUpTone = Tone(AppColors.primarySoft, AppColors.primary); // purple
const aiTone = Tone(Color(0xFFEDE8FF), AppColors.primary); // Nitya sparkle
const sendTone = Tone(Color(0xFFEAF6CF), Color(0xFF79B600)); // follow up: olive on lime
const blueTone = _blue;
const greenTone = _green;
const amberTone = _amber;
const redTone = _red;

/// Each lead status has its own colour, used wherever it appears.
Tone statusTone(String status) => switch (status) {
  'New' => _blue,
  'Hot' => _red,
  'Warm' => _amber,
  'Followed up' => _green,
  'Quoted' => _purple,
  'Cold' => _slate,
  _ => _blue,
};

/// The built-in tags have colours that match their meaning; tags the user adds get one from a palette
/// (always the same one for the same tag).
Tone tagTone(String tag) => switch (tag) {
  'Hot lead' => _red,
  'Interested' => _green,
  'Needs quote' => _purple,
  'Commercial' => _teal,
  'Distributor' => _indigo,
  'Cold' => _slate,
  _ => _customTones[tag.toLowerCase().codeUnits.fold<int>(0, (h, c) => (h * 31 + c) & 0x7fffffff) % _customTones.length],
};

const _customTones = [
  Tone(Color(0xFFFCE7F3), Color(0xFFBE185D)), // pink
  Tone(Color(0xFFE0F2FE), Color(0xFF0369A1)), // sky
  Tone(Color(0xFFFFEDD5), Color(0xFFC2410C)), // orange
  Tone(Color(0xFFECFCCB), Color(0xFF4D7C0F)), // lime
  Tone(Color(0xFFF3E8FF), Color(0xFF9333EA)), // violet
  Tone(Color(0xFFCCFBF1), Color(0xFF0F766E)), // teal
];

class StatusBadge extends StatelessWidget {
  const StatusBadge(this.status, {super.key});
  final String status;

  @override
  Widget build(BuildContext context) {
    final tone = statusTone(status);
    final (bg, fg) = (tone.soft, tone.strong);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8)),
      child: Text(
        status.toUpperCase(),
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 0.4),
      ),
    );
  }
}
