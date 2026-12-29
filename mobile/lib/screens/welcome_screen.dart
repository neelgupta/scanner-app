import 'package:material_ui/material_ui.dart';

import '../theme.dart';
import 'login_screen.dart';
import 'register_screen.dart';

/// The first screen when nobody is logged in: what NoKard does, Get started and Login.
class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  static const _rows = [
    ['📇 Scan business cards', '🤖 AI fills the contact', '🏷️ Tag your leads'],
    ['📗 Save to your Google Sheet', '🔍 Research with Nitya', '📅 Group by event'],
    ['⏰ Follow-up reminders', '🔥 Track hot leads', '🔳 Share your QR'],
    ['✉️ Template emails', '🤖 AI fills the contact', '📗 Save to your Google Sheet'],
  ];

  /// Login is underneath, so both Back from Sign up and "Already have an account?" land on it.
  void _open(BuildContext context, {required bool signUp}) {
    final navigator = Navigator.of(context)..push(MaterialPageRoute(builder: (_) => const LoginScreen()));
    if (signUp) navigator.push(MaterialPageRoute(builder: (_) => const RegisterScreen()));
  }

  @override
  Widget build(BuildContext context) {
    const title = TextStyle(fontFamily: headingFont, fontSize: 36, height: 1.1, color: AppColors.text);
    const bold = TextStyle(fontWeight: FontWeight.w700);
    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: box.maxHeight),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Padding(
                    padding: EdgeInsets.fromLTRB(24, 48, 24, 24),
                    child: Column(
                      children: [
                        Text.rich(
                          TextSpan(children: [
                            TextSpan(text: "Let's grow\n", style: bold),
                            TextSpan(text: 'your network\n'),
                            TextSpan(text: 'effortless', style: bold),
                          ]),
                          textAlign: TextAlign.center,
                          style: title,
                        ),
                        SizedBox(height: 14),
                        Text('Only smart connections.', style: TextStyle(color: AppColors.muted, fontSize: 14)),
                      ],
                    ),
                  ),
                  Column(
                    children: [
                      for (final (i, row) in _rows.indexed)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: _Marquee(labels: row, reverse: i.isOdd),
                        ),
                    ],
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(24, 24, 24, 16),
                    child: Column(
                      children: [
                        const Text.rich(
                          TextSpan(children: [
                            TextSpan(text: '10 free scans', style: bold),
                            TextSpan(text: ' for every new account.'),
                          ]),
                          style: TextStyle(color: AppColors.muted, fontSize: 13),
                        ),
                        const SizedBox(height: 16),
                        FilledButton(onPressed: () => _open(context, signUp: true), child: const Text('Get started')),
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Flexible(child: Text('I already have an account.')),
                            TextButton(onPressed: () => _open(context, signUp: false), child: const Text('Login')),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One row of feature chips drifting sideways for ever (still when the phone asks for no animations).
class _Marquee extends StatefulWidget {
  const _Marquee({required this.labels, required this.reverse});
  final List<String> labels;
  final bool reverse;

  @override
  State<_Marquee> createState() => _MarqueeState();
}

class _MarqueeState extends State<_Marquee> with SingleTickerProviderStateMixin {
  late final _move = AnimationController(vsync: this, duration: const Duration(seconds: 30));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    MediaQuery.disableAnimationsOf(context) ? _move.stop() : _move.repeat();
  }

  @override
  void dispose() {
    _move.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Two identical halves side by side: sliding by one half and starting again is seamless.
    final half = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final label in widget.labels)
          Container(
            margin: const EdgeInsets.only(right: 10),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(99),
              border: Border.all(color: AppColors.border),
            ),
            child: Text(label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500)),
          ),
      ],
    );
    return SizedBox(
      height: 40,
      child: ClipRect(
        child: OverflowBox(
          alignment: Alignment.centerLeft,
          maxWidth: double.infinity,
          child: AnimatedBuilder(
            animation: _move,
            builder: (context, child) => FractionalTranslation(
              translation: Offset(widget.reverse ? (_move.value - 1) / 2 : -_move.value / 2, 0),
              child: child,
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [half, half]),
          ),
        ),
      ),
    );
  }
}
