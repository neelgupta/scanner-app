import 'dart:ui';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'screens/login_screen.dart';
import 'screens/shell_screen.dart';
import 'theme.dart';
import 'activity.dart';
import 'push.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Activity.init();
  await _startCrashReports();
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
  await Push.disable();
  await Activity.stop();
  await Session.clear();
  if (!context.mounted) return;
  Navigator.of(context).pushAndRemoveUntil(
    MaterialPageRoute(builder: (_) => LoginScreen(message: message)),
    (_) => false,
  );
}

/// Sends crashes to Firebase Crashlytics and records "App crashed" in the user's activity. Needs
/// android/app/google-services.json (and ios/Runner/GoogleService-Info.plist); without it the app runs as before.
Future<void> _startCrashReports() async {
  try {
    await Firebase.initializeApp();
  } catch (_) {
    return;
  }
  final crashlytics = FirebaseCrashlytics.instance;
  await crashlytics.setCrashlyticsCollectionEnabled(true);
  FlutterError.onError = (details) {
    crashlytics.recordFlutterFatalError(details);
    Activity.action('app_crashed', error: details.exceptionAsString());
  };
  PlatformDispatcher.instance.onError = (error, stack) {
    crashlytics.recordError(error, stack, fatal: true);
    Activity.action('app_crashed', error: error.toString());
    return true;
  };
}
