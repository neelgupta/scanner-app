/// Colours and styles from the NoCard design.
library;

import 'package:material_ui/material_ui.dart';

class AppColors {
  static const navy = Color(0xFF131B2E); // scan screen, hero card, avatars
  static const navySoft = Color(0xFF1E2840); // tiles on the dark screens
  static const primary = Color(0xFF3459E6);
  static const primarySoft = Color(0xFFE7ECFD);
  static const background = Color(0xFFF3F4F8);
  static const surface = Colors.white;
  static const border = Color(0xFFE3E6EE);
  static const text = Color(0xFF111827);
  static const muted = Color(0xFF6B7280);
  static const hot = Color(0xFFB45309);
  static const hotSoft = Color(0xFFFDF1D8);
  static const good = Color(0xFF15803D);
  static const goodSoft = Color(0xFFE1F4E8);
  static const scanGreen = Color(0xFF34D399);
}

/// `fontFamily` is only set by the screen previews (phones use their system font).
ThemeData buildTheme({String? fontFamily}) {
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.primary,
    primary: AppColors.primary,
    surface: AppColors.surface,
  );
  const radius = BorderRadius.all(Radius.circular(14));
  return ThemeData(
    fontFamily: fontFamily,
    colorScheme: scheme,
    scaffoldBackgroundColor: AppColors.background,
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.background,
      foregroundColor: AppColors.text,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
    ),
    textTheme: const TextTheme(
      headlineMedium: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: AppColors.text),
      headlineSmall: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: AppColors.text),
      titleLarge: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: AppColors.text),
      titleMedium: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: AppColors.text),
      bodyLarge: TextStyle(fontSize: 15, color: AppColors.text),
      bodyMedium: TextStyle(fontSize: 14, color: AppColors.text),
      bodySmall: TextStyle(fontSize: 12.5, color: AppColors.muted),
      labelSmall: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.6, color: AppColors.muted),
    ),
    inputDecorationTheme: const InputDecorationTheme(
      filled: true,
      fillColor: AppColors.surface,
      isDense: true,
      contentPadding: EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: AppColors.border)),
      enabledBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: AppColors.border)),
      focusedBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: AppColors.primary, width: 1.5)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        shape: const RoundedRectangleBorder(borderRadius: radius),
        textStyle: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, fontFamily: fontFamily),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        foregroundColor: AppColors.text,
        side: const BorderSide(color: AppColors.border),
        shape: const RoundedRectangleBorder(borderRadius: radius),
        textStyle: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, fontFamily: fontFamily),
      ),
    ),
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
      decoration: BoxDecoration(color: dark ? AppColors.navy : personTone(text).soft, shape: BoxShape.circle),
      child: Text(
        text,
        style: TextStyle(
          color: dark ? Colors.white : personTone(text).strong,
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
const callTone = Tone(Color(0xFFDCFCE7), Color(0xFF16A34A)); // phone green
const whatsappTone = Tone(Color(0xFFD9FBE6), Color(0xFF25D366)); // WhatsApp green
const emailTone = Tone(Color(0xFFFDE8E7), Color(0xFFEA4335)); // mail red
const followUpTone = Tone(Color(0xFFF1E8FD), Color(0xFF7C3AED)); // purple
const aiTone = Tone(Color(0xFFF3E8FF), Color(0xFF9333EA)); // AI sparkle violet
const blueTone = _blue;
const greenTone = _green;
const amberTone = _amber;
const redTone = _red;

/// A colour for a person's initials circle, always the same for the same name.
Tone personTone(String text) =>
    _personTones[text.toUpperCase().codeUnits.fold<int>(7, (h, c) => (h * 31 + c) & 0x7fffffff) % _personTones.length];

const _personTones = [
  Tone(Color(0xFFDBEAFE), Color(0xFF1D4ED8)), // blue
  Tone(Color(0xFFDCFCE7), Color(0xFF15803D)), // green
  Tone(Color(0xFFFFEDD5), Color(0xFFC2410C)), // orange
  Tone(Color(0xFFF3E8FF), Color(0xFF7E22CE)), // purple
  Tone(Color(0xFFFCE7F3), Color(0xFFBE185D)), // pink
  Tone(Color(0xFFCCFBF1), Color(0xFF0F766E)), // teal
  Tone(Color(0xFFFEF3C7), Color(0xFFA16207)), // amber
  Tone(Color(0xFFE0E7FF), Color(0xFF4338CA)), // indigo
];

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
