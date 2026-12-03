import 'package:font_awesome_flutter/font_awesome_flutter.dart';
import 'package:material_ui/material_ui.dart';

import '../theme.dart';

/// Shared look for Log in and Create account: a gradient header with the app badge and tagline,
/// and a white rounded sheet with the form that overlaps it. Scrolls when the keyboard is open.
class AuthLayout extends StatelessWidget {
  const AuthLayout({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
    this.pills = const [],
    this.topLeft,
    this.topRight,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;

  /// Small highlights under the tagline (e.g. "10 free scans").
  final List<HeaderPill> pills;
  final Widget? topLeft;
  final Widget? topRight;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final top = MediaQuery.paddingOf(context).top;
    return Scaffold(
      backgroundColor: AppColors.background,
      body: LayoutBuilder(
        builder: (context, box) => SingleChildScrollView(
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: box.maxHeight),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Header
                Container(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [AppColors.navy, Color(0xFF1E3A8A), AppColors.primary],
                    ),
                  ),
                  child: Stack(
                    children: [
                      const Positioned(right: -60, top: -40, child: _Circle(size: 200, alpha: 0.07)),
                      const Positioned(left: -50, bottom: 10, child: _Circle(size: 140, alpha: 0.05)),
                      Padding(
                        padding: EdgeInsets.fromLTRB(24, top + 8, 24, 52),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SizedBox(
                              height: 48,
                              child: Row(
                                children: [
                                  ?topLeft,
                                  const Spacer(),
                                  ?topRight,
                                ],
                              ),
                            ),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Container(
                                  width: 52,
                                  height: 52,
                                  decoration: BoxDecoration(
                                    color: Colors.white,
                                    borderRadius: BorderRadius.circular(16),
                                    boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 16, offset: Offset(0, 6))],
                                  ),
                                  child: const Icon(Icons.document_scanner_rounded, color: AppColors.primary, size: 28),
                                ),
                                const SizedBox(width: 14),
                                const Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('NoCard', style: TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800)),
                                    Text('Business card scanner',
                                        style: TextStyle(color: Color(0xFFB9C6F7), fontSize: 13, fontWeight: FontWeight.w600)),
                                  ],
                                ),
                              ],
                            ),
                            const SizedBox(height: 22),
                            const Text(
                              'Turn every handshake\ninto a lead.',
                              style: TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800, height: 1.2),
                            ),
                            if (pills.isNotEmpty) ...[
                              const SizedBox(height: 16),
                              Wrap(spacing: 8, runSpacing: 8, children: pills),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                // Form sheet, pulled up over the header
                Transform.translate(
                  offset: const Offset(0, -28),
                  child: Container(
                    constraints: BoxConstraints(minHeight: box.maxHeight * 0.45),
                    decoration: const BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
                    ),
                    padding: const EdgeInsets.fromLTRB(24, 28, 24, 24),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(title, style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
                        const SizedBox(height: 4),
                        Text(subtitle, style: theme.textTheme.bodySmall?.copyWith(fontSize: 14)),
                        const SizedBox(height: 22),
                        ...children,
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A rounded highlight in the header: icon + text.
class HeaderPill extends StatelessWidget {
  const HeaderPill(this.icon, this.text, {super.key, this.color});
  final IconData icon;
  final String text;

  /// Filled colour (e.g. green for "free scans"); a translucent white otherwise.
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(
        color: color ?? Colors.white.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 15, color: Colors.white),
          const SizedBox(width: 6),
          Text(text, style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

/// A problem with the form, shown above the button.
class AuthError extends StatelessWidget {
  const AuthError(this.message, {super.key});
  final String message;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(top: 14),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFFFDE8E8),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0x33DC2626)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.error_outline_rounded, color: Color(0xFFDC2626), size: 20),
          const SizedBox(width: 10),
          Expanded(child: Text(message, style: const TextStyle(color: Color(0xFF991B1B), fontWeight: FontWeight.w600))),
        ],
      ),
    );
  }
}

/// Round translucent button for the header (back, settings).
class HeaderButton extends StatelessWidget {
  const HeaderButton({super.key, required this.icon, required this.tooltip, required this.onTap});
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: tooltip,
      onPressed: onTap,
      style: IconButton.styleFrom(backgroundColor: Colors.white.withValues(alpha: 0.12), fixedSize: const Size(44, 44)),
      icon: Icon(icon, color: Colors.white),
    );
  }
}

class _Circle extends StatelessWidget {
  const _Circle({required this.size, required this.alpha});
  final double size;
  final double alpha;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: alpha)),
      );
}

/// "Continue with Google": white button with the Google "G", as Google's sign-in guidelines ask.
class GoogleButton extends StatelessWidget {
  const GoogleButton({super.key, required this.onPressed, this.busy = false});
  final VoidCallback? onPressed;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    return OutlinedButton(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.text,
        side: const BorderSide(color: AppColors.border),
      ),
      onPressed: busy ? null : onPressed,
      child: busy
          ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
          : const Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                FaIcon(FontAwesomeIcons.google, size: 18, color: Color(0xFF4285F4)),
                SizedBox(width: 10),
                Text('Continue with Google', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5)),
              ],
            ),
    );
  }
}

/// A line with a word in the middle, e.g. "or".
class OrDivider extends StatelessWidget {
  const OrDivider(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        const Expanded(child: Divider()),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Text(text, style: Theme.of(context).textTheme.bodySmall),
        ),
        const Expanded(child: Divider()),
      ],
    );
  }
}
