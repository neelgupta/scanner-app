/// User activity: tells the server which screens the user opens and a few things only the phone sees (opened
/// WhatsApp, connected Google Drive, …), so the admin panel's User activity shows where people stop. Batched: sent
/// every 20 seconds, when 20 are waiting, or when the app goes to the background. Never gets in the user's way:
/// failures are retried with the next batch and otherwise dropped.
library;

import 'dart:async';

import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'api.dart';

class Activity {
  Activity._();

  static Session? _session;
  static final List<Map<String, Object?>> _queue = [];
  static Timer? _timer;
  static bool _sending = false;
  /// The screen the user is on (actions are recorded against it), and the last one sent (not sent twice in a row).
  static String? _lastScreen;
  static String? _lastSent;

  /// "app/1.2.0+5": sent with every request (X-Client), so the panel knows it's the app and which version.
  static String client = 'app';

  /// Reads the app version once, at start-up.
  static Future<void> init() async {
    try {
      final info = await PackageInfo.fromPlatform();
      client = 'app/${info.version}+${info.buildNumber}';
    } catch (_) {}
  }

  /// Starts recording for this login (the shell calls it when it opens).
  static void start(Session session) {
    _session = session;
    // Crashlytics reports carry the username, so a crash can be looked up for a user.
    try {
      FirebaseCrashlytics.instance.setUserIdentifier(session.username);
    } catch (_) {}
    _timer ??= Timer.periodic(const Duration(seconds: 20), (_) => flush());
  }

  /// Sends what's waiting and stops (logging out, account deleted).
  static Future<void> stop() async {
    // A batch on its way: wait for it (up to 5 s), so the last events (logging out) aren't skipped.
    for (var i = 0; _sending && i < 100; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    await flush();
    _timer?.cancel();
    _timer = null;
    _session = null;
    _queue.clear();
    _lastScreen = null;
    _lastSent = null;
  }

  /// A screen was opened ("plans", "contact", …). The same screen twice in a row counts once.
  static void screen(String name) {
    _lastScreen = name;
    if (name == _lastSent) return;
    _lastSent = name;
    _add({'kind': 'screen', 'name': name});
  }

  /// Back from a page: opening the same page again counts again.
  static void back() => _lastSent = null;

  /// Something done on the phone (see CLIENT_ACTIONS on the server), on the screen last opened.
  static void action(String name, {String? error}) =>
      _add({'kind': 'action', 'name': name, 'screen': _lastScreen, if (error != null) 'error': error.length > 300 ? error.substring(0, 300) : error});

  /// The screen name of a page widget: PlansScreen → plans, MyCardScreen → my_card.
  static String nameOf(Object page) => page.runtimeType
      .toString()
      .replaceAll(RegExp(r'(Screen|Page|Tab)$'), '')
      .replaceAllMapped(RegExp(r'(?<=[a-z0-9])([A-Z])'), (m) => '_${m[1]}')
      .toLowerCase();

  static void _add(Map<String, Object?> e) {
    if (_session == null) return;
    _queue.add({...e, 'at': DateTime.now().toUtc().toIso8601String()});
    if (_queue.length > 200) _queue.removeRange(0, _queue.length - 200);
    if (_queue.length >= 20) flush();
  }

  static Future<void> flush() async {
    final session = _session;
    if (session == null || _queue.isEmpty || _sending) return;
    _sending = true;
    final batch = List.of(_queue.take(100));
    try {
      await Api.sendActivity(session, batch);
      _queue.removeRange(0, batch.length);
    } catch (_) {
      // Offline or the server is down: try again with the next batch.
    } finally {
      _sending = false;
    }
  }
}
