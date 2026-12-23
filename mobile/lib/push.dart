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

import 'api.dart';
import 'scheduler.dart';

class Push {
  Push._();

  /// A "nearby" notification was tapped: the app opens My network.
  /// A notification was tapped: its type (the push's data "type"), so each kind can open its own screen.
  static final opened = StreamController<String?>.broadcast();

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

  /// Called when the app opens for a logged-in user: asks to show notifications (once) and registers this phone, so
  /// offers, plan and come-back reminders reach everyone, not only people who turned on My network. Nearby alerts
  /// still need My network on (the server only sends them to people sharing their location).
  static Future<void> start(Session session) async {
    _session = session;
    if (!_firebaseReady) return;
    try {
      await _listen();
      await enable(session);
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
      onDidReceiveNotificationResponse: (r) => FollowUpScheduler.routeTap(r.payload),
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
        payload: m.data['type'] as String?,
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(_channel.id, _channel.name, importance: Importance.high, priority: Priority.high),
        ),
      );
    });
    // Tapped while the app was in the background, or closed.
    FirebaseMessaging.onMessageOpenedApp.listen((m) => opened.add(m.data['type'] as String?));
    final first = await FirebaseMessaging.instance.getInitialMessage();
    if (first != null) Future<void>.delayed(const Duration(milliseconds: 600), () => opened.add(first.data['type'] as String?));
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
