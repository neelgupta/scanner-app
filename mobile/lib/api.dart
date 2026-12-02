/// Talks to the Card Scanner server: login, sign-up, reading cards and plans.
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

/// No scans left (free scans used, or the plan ended / ran out): the app shows the plans.
class PaymentRequired extends ApiException {
  PaymentRequired(super.message);
}

/// The user's scan allowance, from the server (free scans or a plan).
class PlanStatus {
  PlanStatus({
    required this.state,
    this.reason,
    required this.canScan,
    this.scansLeft,
    required this.scansUsed,
    this.scanLimit,
    this.planName,
    this.expiresAt,
    required this.freeScans,
    this.limitReached = false,
  });

  /// "free", "active" or "none".
  final String state;

  /// When state is "none": "free_used" or "expired".
  final String? reason;
  final bool canScan;

  /// null = no limit. On a plan the limit is soft (fair use): scanning carries on past it.
  final int? scansLeft;
  final int scansUsed;
  final int? scanLimit;
  final String? planName;
  final DateTime? expiresAt;
  final int freeScans;

  /// On a plan and past its fair-use limit (still scanning; only the admin is shown this).
  final bool limitReached;

  bool get onPlan => state == 'active';
  bool get onFree => state == 'free';

  static PlanStatus? fromJson(Object? j) {
    if (j is! Map) return null;
    return PlanStatus(
      state: j['state'] as String? ?? 'free',
      reason: j['reason'] as String?,
      canScan: j['canScan'] as bool? ?? true,
      scansLeft: (j['scansLeft'] as num?)?.toInt(),
      scansUsed: (j['scansUsed'] as num?)?.toInt() ?? 0,
      scanLimit: (j['scanLimit'] as num?)?.toInt(),
      planName: j['planName'] as String?,
      expiresAt: DateTime.tryParse(j['expiresAt'] as String? ?? '')?.toLocal(),
      freeScans: (j['freeScans'] as num?)?.toInt() ?? 0,
      limitReached: j['limitReached'] as bool? ?? false,
    );
  }

  /// Why there are no scans left, in the words the app shows.
  String get blockedMessage => switch (reason) {
        'expired' => 'Your plan has ended. Buy a plan to keep scanning.',
        _ => "You've used your $freeScans free scans. Buy a plan to keep scanning.",
      };
}

/// A plan the user can buy. Money is in paise (₹1 = 100).
class PlanOffer {
  PlanOffer.fromJson(Map j)
      : id = j['id'] as String,
        name = j['name'] as String,
        description = j['description'] as String?,
        price = (j['price'] as num).toInt(),
        gstPercent = (j['gstPercent'] as num).toDouble(),
        gst = (j['gst'] as num).toInt(),
        total = (j['total'] as num).toInt(),
        durationDays = (j['durationDays'] as num).toInt(),
        scanLimit = (j['scanLimit'] as num?)?.toInt(),
        features = [for (final f in j['features'] as List? ?? []) f as String];

  final String id;
  final String name;
  final String? description;
  final int price;
  final double gstPercent;
  final int gst;
  final int total;
  final int durationDays;
  final int? scanLimit;
  final List<String> features;
}

/// What the Plans screen shows.
class BillingInfo {
  BillingInfo(this.plan, this.plans, this.paymentsEnabled, this.pendingUrl);
  final PlanStatus? plan;
  final List<PlanOffer> plans;
  final bool paymentsEnabled;

  /// A payment link opened earlier that isn't paid yet.
  final String? pendingUrl;
}

/// A plan the user bought (Purchase history). Money is in paise.
class Purchase {
  Purchase.fromJson(Map j)
      : id = j['id'] as String,
        planName = j['planName'] as String,
        amount = (j['amount'] as num).toInt(),
        gst = (j['gst'] as num).toInt(),
        total = (j['total'] as num).toInt(),
        paidAt = DateTime.parse(j['paidAt'] as String).toLocal(),
        paymentId = j['paymentId'] as String?,
        invoiceNo = j['invoiceNo'] as String?,
        invoiceUrl = j['invoiceUrl'] as String?;

  /// Our order reference.
  final String id;
  final String planName;

  /// Price before GST.
  final int amount;
  final int gst;
  final int total;
  final DateTime paidAt;

  /// Razorpay's payment ID (what support and bank statements refer to).
  final String? paymentId;

  /// GST invoice number, e.g. NC/26-27/0001.
  final String? invoiceNo;

  /// The invoice PDF (a signed link that works in the browser for a day). Null until invoices are set up.
  final String? invoiceUrl;
}

/// Indian digit grouping: 2,000 · 1,00,000.
String indianNumber(int n) {
  final d = '${n.abs()}';
  if (d.length <= 3) return n < 0 ? '-$d' : d;
  var rest = d.substring(0, d.length - 3);
  final parts = <String>[d.substring(d.length - 3)];
  while (rest.length > 2) {
    parts.insert(0, rest.substring(rest.length - 2));
    rest = rest.substring(0, rest.length - 2);
  }
  if (rest.isNotEmpty) parts.insert(0, rest);
  return '${n < 0 ? '-' : ''}${parts.join(',')}';
}

/// "₹3,999" or "₹4,718.82".
String rupees(int paise) {
  final frac = paise % 100;
  final whole = indianNumber(paise ~/ 100);
  return frac == 0 ? '₹$whole' : '₹$whole.${frac.toString().padLeft(2, '0')}';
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
      if (res.statusCode == 402) throw PaymentRequired(detail);
      throw ApiException(detail);
    }
    return jsonDecode(res.body);
  }

  static Future<Uri> _uri(String path) async {
    final base = await ServerConfig.url();
    if (base.isEmpty) throw ApiException('Set the server address in Settings first.');
    final uri = Uri.tryParse('$base$path');
    if (uri == null || !uri.hasAuthority) throw ApiException('The server address "$base" isn\'t valid.');
    return uri;
  }

  static Future<Session> login(String username, String password) async {
    final req = http.Request('POST', await _uri('/login'))
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'username': username.trim(), 'password': password});
    return _startSession(await _send(req, const Duration(seconds: 30)) as Map);
  }

  /// Creates an account (the email is the username) and logs in. New accounts get the free scans.
  static Future<Session> register({required String username, required String name, required String password}) async {
    final req = http.Request('POST', await _uri('/register'))
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'username': username.trim(), 'name': name.trim(), 'password': password});
    return _startSession(await _send(req, const Duration(seconds: 30)) as Map);
  }

  static Future<Session> _startSession(Map json) async {
    final user = json['user'] as Map;
    final session = Session(json['token'] as String, user['username'] as String, user['name'] as String?);
    await session.save();
    return session;
  }

  /// The user's allowance and the plans on sale. Also picks up a payment just made in the browser.
  static Future<BillingInfo> billing(Session session) async {
    final req = http.Request('GET', await _uri('/billing'))..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 30)) as Map;
    return BillingInfo(
      PlanStatus.fromJson(json['plan']),
      [for (final p in json['plans'] as List? ?? []) PlanOffer.fromJson(p as Map)],
      json['paymentsEnabled'] as bool? ?? false,
      (json['pending'] as Map?)?['url'] as String?,
    );
  }

  /// The plans the user has bought, newest first.
  static Future<List<Purchase>> purchases(Session session) async {
    final req = http.Request('GET', await _uri('/billing/history'))..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 30)) as Map;
    return [for (final p in json['purchases'] as List? ?? []) Purchase.fromJson(p as Map)];
  }

  /// Starts buying a plan: returns the payment page (Razorpay) to open in the browser.
  static Future<Uri> checkout(Session session, String planId) async {
    final req = http.Request('POST', await _uri('/billing/checkout'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'planId': planId});
    final json = await _send(req, const Duration(seconds: 30)) as Map;
    return Uri.parse(json['url'] as String);
  }

  /// Reads a card. `backPath` is the optional photo of its other side.
  static Future<ScanResult> scanCard(Session session, String imagePath, {String? backPath}) async {
    final req = http.MultipartRequest('POST', await _uri('/scan'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..files.add(await http.MultipartFile.fromPath('image', imagePath, filename: 'card.jpg'));
    if (backPath != null) req.files.add(await http.MultipartFile.fromPath('back', backPath, filename: 'back.jpg'));
    final json = await _send(req, const Duration(seconds: 90)) as Map<String, dynamic>;
    return ScanResult(Map<String, dynamic>.from(json['fields'] as Map), plan: PlanStatus.fromJson(json['plan']));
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

  /// Asks the server whether this login is still valid, and returns the user's scan allowance.
  /// Throws [SessionExpired] when the account was removed or its password reset; other errors (offline,
  /// server down) are left to the caller.
  static Future<PlanStatus?> checkSession(Session session) async {
    final req = http.Request('GET', await _uri('/me'))..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 15));
    return json is Map ? PlanStatus.fromJson(json['plan']) : null;
  }

  static Future<void> checkServer() async {
    await _send(http.Request('GET', await _uri('/health')), const Duration(seconds: 10));
  }
}
