import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'screens/login_screen.dart';
import 'screens/shell_screen.dart';
import 'theme.dart';
import 'activity.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Activity.init();
  final session = await Session.load();
  runApp(CardScannerApp(session: session));
}

class CardScannerApp extends StatelessWidget {
  const CardScannerApp({super.key, this.session});
  final Session? session;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'NoKard',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: session == null ? const LoginScreen() : ShellScreen(session: session!),
    );
  }
}

/// Clears the login and returns to the login screen (used on logout and when a session expires).
Future<void> goToLogin(BuildContext context, {String? message}) async {
  await Activity.stop();
  await Session.clear();
  if (!context.mounted) return;
  Navigator.of(context).pushAndRemoveUntil(
    MaterialPageRoute(builder: (_) => LoginScreen(message: message)),
    (_) => false,
  );
}
