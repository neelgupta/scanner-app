import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final session = await Session.load();
  runApp(CardScannerApp(session: session));
}

class CardScannerApp extends StatelessWidget {
  const CardScannerApp({super.key, this.session});
  final Session? session;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Card Scanner',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF1F5FD6)),
        inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder(), isDense: true),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), textStyle: const TextStyle(fontSize: 16)),
        ),
        outlinedButtonTheme: OutlinedButtonThemeData(
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), textStyle: const TextStyle(fontSize: 16)),
        ),
      ),
      home: session == null ? const LoginScreen() : HomeScreen(session: session!),
    );
  }
}

/// Clears the login and returns to the login screen (used on logout and when a session expires).
Future<void> goToLogin(BuildContext context, {String? message}) async {
  await Session.clear();
  if (!context.mounted) return;
  Navigator.of(context).pushAndRemoveUntil(
    MaterialPageRoute(builder: (_) => LoginScreen(message: message)),
    (_) => false,
  );
}
