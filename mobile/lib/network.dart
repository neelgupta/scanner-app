/// My network: app users who turn it on share where they are, and see the others who did within 1–30 km.
/// The server keeps who is on (the same on every phone); turning it off forgets the location. The location is sent
/// while the app is open (opening it, coming back to it, and every minute on the map), never in the background.
library;

import 'dart:convert';

import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'activity.dart';
import 'push.dart';

const minKm = 1;
const maxKm = 30;
const defaultKm = 5;

class NearbyPerson {
  NearbyPerson.fromJson(Map j)
      : id = j['id'] as String,
        name = j['name'] as String,
        phone = j['phone'] as String?,
        lat = (j['lat'] as num).toDouble(),
        lng = (j['lng'] as num).toDouble(),
        km = (j['km'] as num).toDouble(),
        updated = DateTime.parse(j['updated'] as String).toLocal(),
        photoUrl = j['photoUrl'] as String?;
  final String id;
  final String name;

  /// Their WhatsApp number (+ and country code), or null if they have none.
  final String? phone;
  final double lat;
  final double lng;
  final double km;

  /// When their location was last sent.
  final DateTime updated;
  final String? photoUrl;

  String get initials {
    // "Rahul Verma (test)" → "RV": words in brackets and anything that isn't a letter are left out.
    final letters = name.replaceAll(RegExp(r'\([^)]*\)'), ' ').replaceAll(RegExp(r'[^\p{L}\s]', unicode: true), '');
    final parts = letters.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    return (parts.first[0] + (parts.length > 1 ? parts.last[0] : '')).toUpperCase();
  }
}

class NetworkStatus {
  NetworkStatus.fromJson(Map j)
      : active = j['active'] as bool? ?? false,
        km = (j['km'] as num?)?.toInt() ?? defaultKm,
        lat = ((j['me'] as Map?)?['lat'] as num?)?.toDouble(),
        lng = ((j['me'] as Map?)?['lng'] as num?)?.toDouble(),
        people = [for (final p in j['people'] as List? ?? []) NearbyPerson.fromJson(p as Map)];
  final bool active;
  final int km;

  /// Where the user was last seen (null when off).
  final double? lat;
  final double? lng;
  final List<NearbyPerson> people;
}

/// Why the location couldn't be read, in words for the user, and which settings page would fix it.
class LocationProblem implements Exception {
  LocationProblem(this.message, {this.openAppSettings = false, this.openLocationSettings = false});
  final String message;
  final bool openAppSettings;
  final bool openLocationSettings;
  @override
  String toString() => message;
}

class Network {
  static const _kmKey = 'network.km';
  static const _activeKey = 'network.active';

  /// The distance chosen on this phone (default 5 km).
  static Future<int> savedKm() async {
    final km = (await SharedPreferences.getInstance()).getInt(_kmKey) ?? defaultKm;
    return km.clamp(minKm, maxKm);
  }

  static Future<void> saveKm(int km) async => (await SharedPreferences.getInstance()).setInt(_kmKey, km);

  /// Remembered so the app knows, when it opens, whether to send the location (the server has the real answer).
  static Future<void> _remember(Session session, NetworkStatus s) async {
    final p = await SharedPreferences.getInstance();
    final was = p.getBool(_activeKey) == true;
    if (s.active && !was) Activity.action('network_on');
    if (s.active && !was) Push.enable(session);
    if (!s.active && was) Push.disable();
    await p.setBool(_activeKey, s.active);
  }

  static Future<NetworkStatus> _call(Session session, String method, int km, [Map<String, Object?>? body]) async {
    final req = http.Request(method, await Api.uri('/network?km=$km'))..headers['Authorization'] = 'Bearer ${session.token}';
    if (body != null) {
      req.headers['Content-Type'] = 'application/json';
      req.body = jsonEncode(body);
    }
    final status = NetworkStatus.fromJson(await Api.send(req, const Duration(seconds: 30)) as Map);
    await _remember(session, status);
    return status;
  }

  /// Whether it's on, and the people near where the user was last seen.
  static Future<NetworkStatus> status(Session session, int km) => _call(session, 'GET', km);

  /// Turns it on, or updates where the user is. `phone` is the WhatsApp number to share (null: the account's).
  static Future<NetworkStatus> share(Session session, Position at, int km, {String? phone}) =>
      _call(session, 'PUT', km, {'lat': at.latitude, 'lng': at.longitude, 'km': km, 'phone': ?phone});

  /// Turns it off: the server forgets the location.
  static Future<NetworkStatus> stop(Session session, int km) => _call(session, 'DELETE', km);

  /// Where the phone is now. With `ask`, asks for the permission if it hasn't been answered yet.
  static Future<Position> currentPosition({bool ask = true}) async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw LocationProblem('Location is off on this phone. Turn it on to use My network.', openLocationSettings: true);
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied && ask) permission = await Geolocator.requestPermission();
    if (permission == LocationPermission.deniedForever) {
      throw LocationProblem('NoKard isn\'t allowed to use your location. Allow it in Settings to use My network.',
          openAppSettings: true);
    }
    if (permission == LocationPermission.denied || permission == LocationPermission.unableToDetermine) {
      throw LocationProblem('My network needs your location to show you to people near you, and them to you.');
    }
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 20)),
      );
    } catch (_) {
      // Indoors (an expo hall) a fix can take long: the last known place is good enough.
      final last = await Geolocator.getLastKnownPosition();
      if (last != null) return last;
      throw LocationProblem("Couldn't find where you are. Try again near a window or outside.");
    }
  }

  static DateTime? _lastSent;

  /// The app was opened or came back: if My network is on, send where the user is now (at most every 5 minutes).
  /// Never asks for anything; quietly does nothing without permission or a connection.
  static Future<void> refreshIfActive(Session session, {String? phone}) async {
    final p = await SharedPreferences.getInstance();
    if (p.getBool(_activeKey) != true) return;
    if (_lastSent != null && DateTime.now().difference(_lastSent!) < const Duration(minutes: 5)) return;
    _lastSent = DateTime.now();
    try {
      await share(session, await currentPosition(ask: false), await savedKm(), phone: phone);
    } catch (_) {
      _lastSent = null; // try again next time
    }
  }
}
