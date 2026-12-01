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
      decoration: BoxDecoration(color: dark ? AppColors.navy : AppColors.primarySoft, shape: BoxShape.circle),
      child: Text(
        text,
        style: TextStyle(
          color: dark ? Colors.white : AppColors.navy,
          fontWeight: FontWeight.w700,
          fontSize: size * 0.34,
        ),
      ),
    );
  }
}

/// Small coloured status label (HOT, WARM, QUOTED…).
class StatusBadge extends StatelessWidget {
  const StatusBadge(this.status, {super.key});
  final String status;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (status) {
      'Hot' => (AppColors.hotSoft, AppColors.hot),
      'Quoted' || 'Followed up' => (AppColors.goodSoft, AppColors.good),
      'Cold' => (const Color(0xFFEEF0F3), AppColors.muted),
      _ => (AppColors.primarySoft, AppColors.primary),
    };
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
