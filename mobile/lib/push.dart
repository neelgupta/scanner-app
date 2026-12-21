/// Push notifications (Firebase Cloud Messaging): when someone new becomes active on My network within the distance
/// the user chose, the server sends a notification. The phone's token is registered with the server while My network
/// is on, and removed when it's turned off or the user logs out. Does nothing when Firebase isn't set up
/// (no google-services.json). Never gets in the user's way: every failure is ignored.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';

class Push {
  Push._();

  /// A "nearby" notification was tapped: the app opens My network.
  static final opened = StreamController<void>.broadcast();

  static const _channel = AndroidNotificationChannel(
    'nearby',
    'Nearby people',
    description: 'When someone near you turns on My network',
    importance: Importance.high,
  );
  static final _local = FlutterLocalNotificationsPlugin();
  static bool _listening = false;
  static Session? _session;
  static String? _token;

  static bool get _firebaseReady => Firebase.apps.isNotEmpty;

  /// Called when the app opens for a logged-in user: if My network is on, makes sure this phone is registered.
  static Future<void> start(Session session) async {
    _session = session;
    if (!_firebaseReady) return;
    try {
      await _listen();
      if ((await SharedPreferences.getInstance()).getBool('network.active') == true) await enable(session);
    } catch (_) {}
  }

  /// My network was turned on: asks to show notifications (once) and registers this phone with the server.
  static Future<void> enable(Session session) async {
    _session = session;
    if (!_firebaseReady) return;
    try {
      await _listen();
      final settings = await FirebaseMessaging.instance.requestPermission();
      if (settings.authorizationStatus == AuthorizationStatus.denied) return;
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null) await _register(session, token);
    } catch (_) {}
  }

  /// My network was turned off, or the user logged out: this phone stops getting nearby notifications.
  static Future<void> disable() async {
    final session = _session;
    final token = _token;
    _token = null;
    if (session == null || token == null) return;
    try {
      await _call(session, 'DELETE', token);
    } catch (_) {}
  }

  static Future<void> _listen() async {
    if (_listening) return;
    _listening = true;
    await _local.initialize(
      settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
      onDidReceiveNotificationResponse: (_) => opened.add(null),
    );
    await _local
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
        ?.createNotificationChannel(_channel);
    FirebaseMessaging.instance.onTokenRefresh.listen((t) {
      final s = _session;
      if (s != null && _token != null) _register(s, t);
    });
    // The app is open: Android doesn't show a notification by itself, so show it here.
    FirebaseMessaging.onMessage.listen((m) {
      final n = m.notification;
      if (n == null || !Platform.isAndroid) return;
      _local.show(
        id: m.hashCode,
        title: n.title,
        body: n.body,
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(_channel.id, _channel.name, importance: Importance.high, priority: Priority.high),
        ),
      );
    });
    // Tapped while the app was in the background, or closed.
    FirebaseMessaging.onMessageOpenedApp.listen((_) => opened.add(null));
    final first = await FirebaseMessaging.instance.getInitialMessage();
    if (first != null) Future<void>.delayed(const Duration(milliseconds: 600), () => opened.add(null));
  }

  static Future<void> _register(Session session, String token) async {
    _token = token;
    await _call(session, 'POST', token);
  }

  static Future<void> _call(Session session, String method, String token) async {
    final req = http.Request(method, await Api.uri('/push-token'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'token': token, 'platform': Platform.isIOS ? 'ios' : 'android'});
    await Api.send(req, const Duration(seconds: 20));
  }
}
