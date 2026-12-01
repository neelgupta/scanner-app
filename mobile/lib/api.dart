/// Talks to the Card Scanner server: login and reading cards.
library;

import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// The login is no longer valid (expired, password reset, or account removed).
class SessionExpired extends ApiException {
  SessionExpired(super.message);
}

/// Server address: built in for release builds (build_release.sh), or set in Settings for development.
class ServerConfig {
  static const _builtInUrl = String.fromEnvironment('BACKEND_URL');
  static const isBuiltIn = _builtInUrl != '';
  static const _urlKey = 'backendUrl';

  static Future<String> url() async {
    if (isBuiltIn) return _builtInUrl;
    final p = await SharedPreferences.getInstance();
    return p.getString(_urlKey) ?? '';
  }

  static Future<void> setUrl(String url) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_urlKey, url.trim().replaceAll(RegExp(r'/+$'), ''));
  }
}

/// The logged-in app user.
class Session {
  Session(this.token, this.username, this.name);
  final String token;
  final String username;
  final String? name;

  String get displayName => (name?.isNotEmpty ?? false) ? name! : username;

  static Future<Session?> load() async {
    final p = await SharedPreferences.getInstance();
    final token = p.getString('session.token');
    final username = p.getString('session.username');
    if (token == null || username == null) return null;
    return Session(token, username, p.getString('session.name'));
  }

  Future<void> save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('session.token', token);
    await p.setString('session.username', username);
    name == null ? await p.remove('session.name') : await p.setString('session.name', name!);
  }

  static Future<void> clear() async {
    final p = await SharedPreferences.getInstance();
    for (final k in ['session.token', 'session.username', 'session.name']) {
      await p.remove(k);
    }
  }
}

class Api {
  static http.Client client = http.Client();

  static Future<dynamic> _send(http.BaseRequest req, Duration timeout) async {
    http.Response res;
    try {
      res = await http.Response.fromStream(await client.send(req).timeout(timeout));
    } on TimeoutException {
      throw ApiException('The server took too long to answer. Try again.');
    } on Exception {
      throw ApiException(ServerConfig.isBuiltIn
          ? "Can't reach the server. Check the phone's internet connection and try again."
          : "Can't reach the server at ${req.url.origin}. Check the address in Settings.");
    }
    var detail = 'Server error (${res.statusCode}).';
    if (res.statusCode >= 400) {
      try {
        detail = (jsonDecode(res.body) as Map)['detail'] as String? ?? detail;
      } catch (_) {}
      if (res.statusCode == 401 && !req.url.path.endsWith('/login')) throw SessionExpired(detail);
      throw ApiException(detail);
    }
    return jsonDecode(res.body);
  }

  static Future<Uri> _uri(String path) async {
    final base = await ServerConfig.url();
    if (base.isEmpty) throw ApiException('Set the server address in Settings first.');
    return Uri.parse('$base$path');
  }

  static Future<Session> login(String username, String password) async {
    final req = http.Request('POST', await _uri('/login'))
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'username': username.trim(), 'password': password});
    final json = await _send(req, const Duration(seconds: 30)) as Map;
    final user = json['user'] as Map;
    final session = Session(json['token'] as String, user['username'] as String, user['name'] as String?);
    await session.save();
    return session;
  }

  /// Reads a card. `backPath` is the optional photo of its other side.
  static Future<ScanResult> scanCard(Session session, String imagePath, {String? backPath}) async {
    final req = http.MultipartRequest('POST', await _uri('/scan'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..files.add(await http.MultipartFile.fromPath('image', imagePath, filename: 'card.jpg'));
    if (backPath != null) req.files.add(await http.MultipartFile.fromPath('back', backPath, filename: 'back.jpg'));
    final json = await _send(req, const Duration(seconds: 90)) as Map<String, dynamic>;
    return ScanResult(Map<String, dynamic>.from(json['fields'] as Map));
  }

  /// AI-written follow-up message. `channel` is "whatsapp" or "email".
  static Future<Draft> draft(Session session, {required String channel, required Map<String, String?> contact,
      String? note, List<String> tags = const []}) async {
    final req = http.Request('POST', await _uri('/draft'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({
        'channel': channel,
        'sender': {'name': session.displayName},
        'contact': contact,
        'note': note,
        'tags': tags,
      });
    final json = await _send(req, const Duration(seconds: 60)) as Map;
    return Draft(json['subject'] as String?, json['message'] as String? ?? '');
  }

  /// Asks the server whether this login is still valid. Throws [SessionExpired] when the account was
  /// removed or its password reset; other errors (offline, server down) are left to the caller.
  static Future<void> checkSession(Session session) async {
    final req = http.Request('GET', await _uri('/me'))..headers['Authorization'] = 'Bearer ${session.token}';
    await _send(req, const Duration(seconds: 15));
  }

  static Future<void> checkServer() async {
    await _send(http.Request('GET', await _uri('/health')), const Duration(seconds: 10));
  }
}
