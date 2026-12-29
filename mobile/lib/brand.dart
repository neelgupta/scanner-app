/// The NoKard logo: the mark drawn (so it stays sharp at any size), and the full logo from logo.png.
library;

import 'package:material_ui/material_ui.dart';

import 'theme.dart';

/// The "n": an ink arch standing on two purple dots.
class NokardMark extends StatelessWidget {
  const NokardMark({super.key, this.size = 56, this.color = AppColors.navy});

  /// The arch's colour (white on a dark circle).
  final Color color;

  /// The mark's height.
  final double size;

  @override
  Widget build(BuildContext context) => CustomPaint(size: Size(size * 84 / 90, size), painter: _MarkPainter(color));
}

class _MarkPainter extends CustomPainter {
  const _MarkPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 84, size.height / 90);
    final arch = Path()
      ..moveTo(15, 75)
      ..lineTo(15, 39)
      ..arcToPoint(const Offset(69, 39), radius: const Radius.circular(27))
      ..lineTo(69, 75);
    canvas.drawPath(
      arch,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 22,
    );
    final dot = Paint()..color = AppColors.primary;
    canvas.drawCircle(const Offset(15, 75), 15, dot);
    canvas.drawCircle(const Offset(69, 75), 15, dot);
  }

  @override
  bool shouldRepaint(_MarkPainter old) => old.color != color;
}

/// The mark over "nokard.", as on the opening screen.
class NokardLogo extends StatelessWidget {
  const NokardLogo({super.key});

  @override
  Widget build(BuildContext context) =>
      Image.asset('assets/brand/nokard_logo.png', width: 160, filterQuality: FilterQuality.medium, semanticLabel: 'NoKard');
}

/// Shown while the app starts.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) => const Scaffold(
        body: AppBackground(
          child: SafeArea(
            child: Column(
              children: [
                Expanded(child: Center(child: NokardLogo())),
                SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 2.5)),
                SizedBox(height: 40),
              ],
            ),
          ),
        ),
      );
}
