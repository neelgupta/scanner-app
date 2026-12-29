/// Talks to the NoKard server: login, sign-up, reading cards and plans.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'models.dart';
import 'activity.dart';

/// A card as saved on the server.
class ServerCard {
  ServerCard({required this.id, required this.record, required this.synced, required this.hasFront, required this.hasBack});
  final String id;
  final Map<String, String?> record;

  /// In the user's Google Sheet too.
  final bool synced;
  final bool hasFront;
  final bool hasBack;
}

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
    this.unlimited = false,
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

  /// An unlimited account (set in the admin panel): no plans, limits or payments are shown anywhere.
  final bool unlimited;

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
      unlimited: j['unlimited'] as bool? ?? false,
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
        status = j['status'] as String? ?? 'paid',
        method = j['method'] as String?,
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

  /// "paid", "refunded" or "failed" (the payment didn't go through).
  final String status;

  /// Razorpay's name for how it was paid ("upi", "card", "netbanking"…), when known.
  final String? method;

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

/// The account as the server has it now (from /me).
typedef Account = ({
  PlanStatus? plan,
  String? name,
  String? photoUrl,
  String? email,
  String? phone,
  String? appLink,
  bool usernameAuto,
  String? loginName,
});

/// The logged-in app user.
/// The user's events on the server, most recently used first, and the current one (null: "No event"), with the
/// visitor forms of those that have one.
class EventList {
  EventList.fromJson(Map j)
      : events = [for (final e in j['events'] as List? ?? []) e as String],
        current = j['current'] as String?,
        forms = [for (final f in j['forms'] as List? ?? []) EventForm.fromJson(f as Map)];
  final List<String> events;
  final String? current;
  final List<EventForm> forms;
}

/// The kinds of answer a visitor form's field can ask for.
const fieldTypes = {
  'short': 'Short text',
  'long': 'Long text',
  'phone': 'Phone',
  'email': 'Email',
  'website': 'Website',
  'number': 'Number',
};

/// One question on an event's visitor form.
class FormFieldSpec {
  const FormFieldSpec(this.label, this.type, this.required);
  FormFieldSpec.fromJson(Map j)
      : label = j['label'] as String,
        type = j['type'] as String,
        required = j['required'] as bool? ?? false;
  final String label;
  final String type;
  final bool required;
  Map<String, Object> toJson() => {'label': label, 'type': type, 'required': required};
}

/// An event's visitor form: visitors open its link (from the QR code) and send their details.
class EventForm {
  EventForm.fromJson(Map j)
      : name = j['name'] as String,
        formId = j['formId'] as String,
        fields = [for (final f in j['fields'] as List? ?? []) FormFieldSpec.fromJson(f as Map)],
        responses = j['responses'] as int? ?? 0;
  final String name;
  final String formId;
  final List<FormFieldSpec> fields;
  final int responses;

  Map<String, Object> toJson() =>
      {'name': name, 'formId': formId, 'fields': [for (final f in fields) f.toJson()], 'responses': responses};
}

/// What one visitor sent: the questions as they were asked, with the answers.
class FormResponse {
  FormResponse.fromJson(Map j)
      : created = DateTime.parse(j['created'] as String).toLocal(),
        answers = [
          for (final a in j['answers'] as List)
            (label: (a as Map)['label'] as String, type: a['type'] as String, value: a['value'] as String),
        ];
  final DateTime created;
  final List<({String label, String type, String value})> answers;
}

class Session {
  Session(this.token, this.username, this.name);
  final String token;
  final String username;

  /// The full name; updated when the admin renames the user (see AppState.refreshAccount).
  String? name;

  /// Link to the profile photo (null without one); updated when it changes.
  String? photoUrl;

  /// From the account (sign-up or the admin panel): used to fill My card.
  String? email;
  String? phone;

  /// The username was made from the email (email-only or Google sign-up), and the one picked since, if any.
  bool usernameAuto = false;
  String? loginName;

  bool get needsUsername => usernameAuto && loginName == null;

  /// Staff only: the link to the latest app, to share on WhatsApp from the account menu. Null for other users.
  String? appLink;

  String get displayName => (name?.isNotEmpty ?? false) ? name! : username;

  static Future<Session?> load() async {
    final p = await SharedPreferences.getInstance();
    final token = p.getString('session.token');
    final username = p.getString('session.username');
    if (token == null || username == null) return null;
    return Session(token, username, p.getString('session.name'))
      ..photoUrl = p.getString('session.photo')
      ..email = p.getString('session.email')
      ..phone = p.getString('session.phone')
      ..usernameAuto = p.getBool('session.usernameAuto') ?? false
      ..loginName = p.getString('session.loginName')
      ..appLink = p.getString('session.appLink');
  }

  Future<void> save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('session.token', token);
    await p.setString('session.username', username);
    name == null ? await p.remove('session.name') : await p.setString('session.name', name!);
    photoUrl == null ? await p.remove('session.photo') : await p.setString('session.photo', photoUrl!);
    email == null ? await p.remove('session.email') : await p.setString('session.email', email!);
    phone == null ? await p.remove('session.phone') : await p.setString('session.phone', phone!);
    await p.setBool('session.usernameAuto', usernameAuto);
    loginName == null ? await p.remove('session.loginName') : await p.setString('session.loginName', loginName!);
    appLink == null ? await p.remove('session.appLink') : await p.setString('session.appLink', appLink!);
  }

  static Future<void> clear() async {
    final p = await SharedPreferences.getInstance();
    for (final k in ['session.token', 'session.username', 'session.name', 'session.photo', 'session.email', 'session.phone', 'session.appLink', 'session.usernameAuto', 'session.loginName']) {
      await p.remove(k);
    }
  }
}

class Api {
  static http.Client client = http.Client();

  static Future<dynamic> _send(http.BaseRequest req, Duration timeout) async {
    // Which app and version this is, for the admin panel's User activity.
    req.headers['X-Client'] = Activity.client;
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

  /// For the other API files (email templates): the same request handling and errors.
  static Future<dynamic> send(http.BaseRequest req, Duration timeout) => _send(req, timeout);
  static Future<Uri> uri(String path) => _uri(path);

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

  /// Sign-up with email and password; the rest is added later (Complete your profile). New accounts get the free scans.
  static Future<Session> register({required String email, required String password, String? code}) async {
    final req = http.Request('POST', await _uri('/register'))
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'email': email.trim().toLowerCase(), 'password': password, 'code': ?code});
    return _startSession(await _send(req, const Duration(seconds: 60)) as Map);
  }

  static Future<Map> _post(String path, Map<String, Object?> body) async {
    final req = http.Request('POST', await _uri(path))
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode(body);
    return await _send(req, const Duration(seconds: 30)) as Map;
  }

  /// Emails a sign-up code. False: the server sends none (no mailbox set up), so sign up without one.
  static Future<bool> requestSignupCode(String email) async {
    final json = await _post('/register/code', {'email': email.trim().toLowerCase()});
    return json['required'] as bool? ?? true;
  }

  static Future<void> forgotPassword(String login) => _post('/password/forgot', {'login': login.trim()});

  static Future<void> resetPassword({required String login, required String code, required String password}) =>
      _post('/password/reset', {'login': login.trim(), 'code': code.trim(), 'password': password});

  /// "Continue with Google": logs in (or signs up) with the Google ID token. needsPhone: the account has no
  /// mobile number yet (Google doesn't share it), so the app asks for it next.
  static Future<({Session session, bool needsPhone, bool created})> googleLogin(String idToken) async {
    final req = http.Request('POST', await _uri('/auth/google'))
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'idToken': idToken});
    final json = await _send(req, const Duration(seconds: 45)) as Map;
    return (
      session: await _startSession(json),
      needsPhone: json['needsPhone'] as bool? ?? false,
      created: json['created'] as bool? ?? false,
    );
  }

  /// Screens opened and things done on the phone (lib/activity.dart).
  static Future<void> sendActivity(Session session, List<Map<String, Object?>> events) async {
    final req = http.Request('POST', await _uri('/activity'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'events': events});
    await _send(req, const Duration(seconds: 20));
  }

  /// Deletes the user's account and erases their data on the server, for good (they typed DELETE to confirm).
  static Future<void> deleteAccount(Session session) async {
    final req = http.Request('DELETE', await _uri('/me'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'confirm': 'DELETE'});
    await _send(req, const Duration(seconds: 60));
  }

  /// Saves the user's own mobile number (normalized, e.g. +919876543210).
  static Future<void> setMyPhone(Session session, String phone) async {
    final req = http.Request('PATCH', await _uri('/me'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'phone': phone});
    await _send(req, const Duration(seconds: 30));
    session.phone = phone;
    await session.save();
  }

  /// Saves the details from Complete your profile; the ones not given stay as they are.
  static Future<void> updateProfile(Session session, {String? name, String? phone, String? loginName}) async {
    final req = http.Request('PATCH', await _uri('/me'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'name': ?name, 'phone': ?phone, 'loginName': ?loginName});
    await _send(req, const Duration(seconds: 30));
    session
      ..name = name ?? session.name
      ..phone = phone ?? session.phone
      ..loginName = loginName ?? session.loginName;
    await session.save();
  }

  /// Changes the user's own profile photo (a JPEG), or removes it (null). Returns the new photo link.
  static Future<String?> setMyPhoto(Session session, List<int>? jpeg) async {
    final req = http.Request('PATCH', await _uri('/me'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'photo': jpeg == null ? null : 'data:image/jpeg;base64,${base64Encode(jpeg)}'});
    final json = await _send(req, const Duration(seconds: 60)) as Map;
    return json['photoUrl'] as String?;
  }

  static Future<Session> _startSession(Map json) async {
    final user = json['user'] as Map;
    final session = Session(json['token'] as String, user['username'] as String, user['name'] as String?)
      ..photoUrl = user['photoUrl'] as String?
      ..email = user['email'] as String?
      ..phone = user['phone'] as String?
      ..usernameAuto = user['usernameAuto'] as bool? ?? false
      ..loginName = user['loginName'] as String?
      ..appLink = user['appLink'] as String?;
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

  /// The user's events ("Saving to"), most recently used first, and the one new cards are saved under now.
  static Future<EventList> events(Session session) async {
    final req = http.Request('GET', await _uri('/events'))..headers['Authorization'] = 'Bearer ${session.token}';
    return EventList.fromJson(await _send(req, const Duration(seconds: 30)) as Map);
  }

  /// Adds an event, or marks it as just used (the current one stays as it is).
  static Future<EventList> useEvent(Session session, String name) async {
    final req = http.Request('POST', await _uri('/events'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'name': name});
    return EventList.fromJson(await _send(req, const Duration(seconds: 30)) as Map);
  }

  /// Renames an event (merged with [to] if the user already has one by that name).
  static Future<EventList> renameEvent(Session session, String name, String to) async {
    final req = http.Request('PATCH', await _uri('/events'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'name': name, 'to': to});
    return EventList.fromJson(await _send(req, const Duration(seconds: 30)) as Map);
  }

  /// Takes an event out of the user's list (cards saved under it keep it).
  static Future<EventList> deleteEvent(Session session, String name) async {
    final req = http.Request('DELETE', await _uri('/events'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'name': name});
    return EventList.fromJson(await _send(req, const Duration(seconds: 30)) as Map);
  }

  /// Sets the event new cards are saved under (added if new), or none ("No event").
  static Future<EventList> setCurrentEvent(Session session, String? name) async {
    final req = http.Request('PUT', await _uri('/events/current'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'name': name});
    return EventList.fromJson(await _send(req, const Duration(seconds: 30)) as Map);
  }

  /// The plans the user has bought, newest first.
  /// Sets an event's visitor form (the event is added if new).
  static Future<EventList> saveEventForm(Session session, String name, List<FormFieldSpec> fields) async {
    final req = http.Request('PUT', await _uri('/events/form'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'name': name, 'fields': [for (final f in fields) f.toJson()]});
    return EventList.fromJson(await _send(req, const Duration(seconds: 30)) as Map);
  }

  static Future<List<FormResponse>> eventResponses(Session session, String name) async {
    final req = http.Request('GET', await _uri('/events/responses?name=${Uri.encodeQueryComponent(name)}'))
      ..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 30)) as Map;
    return [for (final r in json['responses'] as List? ?? []) FormResponse.fromJson(r as Map)];
  }

  static Future<List<Purchase>> purchases(Session session) async {
    final req = http.Request('GET', await _uri('/billing/history?failed=1'))..headers['Authorization'] = 'Bearer ${session.token}';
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
    return ScanResult(
      Map<String, dynamic>.from(json['fields'] as Map),
      plan: PlanStatus.fromJson(json['plan']),
      cardId: json['cardId'] as String?,
    );
  }

  // ---------- Saved cards (every card is kept on the server; "drive" says if it's in the user's Sheet yet) ----------

  static ServerCard _card(Map json) => ServerCard(
        id: json['id'] as String,
        record: {for (final e in (json['record'] as Map).entries) e.key as String: e.value as String?},
        synced: json['drive'] == 'synced',
        hasFront: json['hasFront'] == true,
        hasBack: json['hasBack'] == true,
      );

  /// Saves a card (details and photos). Returns its id.
  /// `scanId`: the cardId the scan returned (the server already has it; this marks it saved).
  /// Saves a card. With a `scanId` the server already has the front photo (stored when it was scanned), so it isn't
  /// uploaded again (much quicker on mobile data); if the server no longer has that scan, it's sent after all.
  static Future<String> createCard(Session session, Map<String, String?> record,
      {String? frontPath, String? backPath, String? scanId}) async {
    Future<String> send({required bool withFront}) async {
      final req = http.MultipartRequest('POST', await _uri('/cards'))
        ..headers['Authorization'] = 'Bearer ${session.token}'
        ..fields['record'] = jsonEncode(record);
      if (scanId != null) req.fields['scanId'] = scanId;
      if (withFront && frontPath != null) req.files.add(await http.MultipartFile.fromPath('front', frontPath, filename: 'card.jpg'));
      // The back may have been added after the scan (Scan back side), so it's always sent.
      if (backPath != null) req.files.add(await http.MultipartFile.fromPath('back', backPath, filename: 'back.jpg'));
      final json = await _send(req, const Duration(seconds: 90)) as Map;
      return (json['card'] as Map)['id'] as String;
    }

    if (scanId == null || frontPath == null) return send(withFront: true);
    try {
      return await send(withFront: false);
    } on ApiException catch (e) {
      if (!e.message.contains('Send the photos')) rethrow;
      return send(withFront: true);
    }
  }

  /// The user's saved cards; `notSynced` for only the ones not in their Google Sheet yet.
  static Future<List<ServerCard>> listCards(Session session, {bool notSynced = false}) async {
    final req = http.Request('GET', await _uri(notSynced ? '/cards?drive=not_synced' : '/cards'))
      ..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 30)) as Map;
    return [for (final c in json['cards'] as List) _card(c as Map)];
  }

  /// Changes some columns and/or marks the card synced to the user's Google Sheet.
  static Future<void> updateCard(Session session, String id, {Map<String, String?>? record, bool? synced}) async {
    final req = http.Request('PATCH', await _uri('/cards/$id'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({
        'record': ?record,
        if (synced != null) 'drive': synced ? 'synced' : 'not_synced',
      });
    await _send(req, const Duration(seconds: 30));
  }

  static Future<void> deleteCard(Session session, String id) async {
    final req = http.Request('DELETE', await _uri('/cards/$id'))..headers['Authorization'] = 'Bearer ${session.token}';
    await _send(req, const Duration(seconds: 30));
  }

  static final Map<String, Uint8List> _photoCache = {};

  /// A saved card's photo (front or back), kept in memory once loaded.
  static Future<Uint8List> cardPhoto(Session session, String id, {bool back = false}) async {
    final key = '$id/${back ? 'back' : 'front'}';
    final cached = _photoCache[key];
    if (cached != null) return cached;
    final req = http.Request('GET', await _uri('/cards/$id/photo${back ? '?side=back' : ''}'))
      ..headers['Authorization'] = 'Bearer ${session.token}';
    http.Response res;
    try {
      res = await http.Response.fromStream(await client.send(req).timeout(const Duration(seconds: 60)));
    } on Exception {
      throw ApiException("Couldn't load the photo. Check the phone's internet connection.");
    }
    if (res.statusCode == 401) throw SessionExpired('Your login has expired. Log in again.');
    if (res.statusCode >= 400) throw ApiException("Couldn't load the photo (${res.statusCode}).");
    return _photoCache[key] = res.bodyBytes;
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

  /// Ask Nitya: a question about one card. `card` is its details, `history` the chat so far (role "user" or
  /// "nitya"); the question and answer are kept in the chat named `cardKey`. The server looks them up on the web,
  /// so this can take a while.
  static Future<NityaReply> askNitya(Session session,
      {required String cardKey,
      required Map<String, Object?> card,
      required List<Map<String, String>> history,
      required String question}) async {
    final req = http.Request('POST', await _uri('/ask'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'cardKey': cardKey, 'card': card, 'history': history, 'question': question});
    final json = await _send(req, const Duration(seconds: 95)) as Map;
    return NityaReply(
      json['answer'] as String? ?? '',
      NityaReply.sourcesFrom(json['sources']),
      searched: NityaReply.searchedFrom(json['searched']),
      offTopic: json['offTopic'] == true,
    );
  }

  /// What Nitya found about a card before, or null if she hasn't researched it yet.
  static Future<NityaResearch?> nityaResearch(Session session, String cardKey) async {
    final req = http.Request('GET', (await _uri('/ask/research')).replace(queryParameters: {'card': cardKey}))
      ..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 20)) as Map;
    return json['research'] is Map ? NityaResearch.fromJson(json['research'] as Map) : null;
  }

  /// Ask Nitya: researches the card on the web (the business and the person) and keeps it. Takes a minute or two.
  static Future<NityaResearch> researchCard(Session session, {required String cardKey, required Map<String, Object?> card}) async {
    final req = http.Request('POST', await _uri('/ask/research'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({'cardKey': cardKey, 'card': card});
    final json = await _send(req, const Duration(seconds: 200)) as Map;
    return NityaResearch.fromJson(json['research'] as Map);
  }

  /// Ask Nitya's research, streamed: each part as soon as it's ready, then the whole of it. Throws like the other
  /// calls (ApiException, SessionExpired) when it can't be done.
  static Stream<NityaStep> researchCardStream(Session session, {required String cardKey, required Map<String, Object?> card}) async* {
    final req = http.Request('POST', await _uri('/ask/research'))
      ..headers['Authorization'] = 'Bearer ${session.token}'
      ..headers['Content-Type'] = 'application/json'
      ..headers['Accept'] = 'application/x-ndjson'
      ..body = jsonEncode({'cardKey': cardKey, 'card': card});
    http.StreamedResponse res;
    try {
      res = await client.send(req).timeout(const Duration(seconds: 30));
    } on TimeoutException {
      throw ApiException('The server took too long to answer. Try again.');
    } on Exception {
      throw ApiException(ServerConfig.isBuiltIn
          ? "Can't reach the server. Check the phone's internet connection and try again."
          : "Can't reach the server at ${req.url.origin}. Check the address in Settings.");
    }
    if (res.statusCode >= 400) {
      var detail = 'Server error (${res.statusCode}).';
      try {
        detail = (jsonDecode(await res.stream.bytesToString()) as Map)['detail'] as String? ?? detail;
      } catch (_) {}
      if (res.statusCode == 401) throw SessionExpired(detail);
      throw ApiException(detail);
    }
    final lines = res.stream
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        // The server sends a line at least every 10 s while it works.
        .timeout(const Duration(seconds: 60), onTimeout: (sink) => sink.addError(ApiException('Nitya stopped answering. Try again.')));
    try {
      await for (final line in lines) {
        if (line.trim().isEmpty) continue;
        final o = jsonDecode(line);
        if (o is! Map) continue;
        if (o['error'] is String) throw ApiException(o['error'] as String);
        if (o['part'] is String && o['reply'] is Map) {
          yield NityaStep.part(o['part'] as String, NityaResearch.replyFrom(o['reply'] as Map));
        } else if (o['research'] is Map) {
          // {"done": true, "research": …}, or an older server's single answer.
          yield NityaStep.done(NityaResearch.fromJson(o['research'] as Map));
          return;
        }
      }
    } on ApiException {
      rethrow;
    } on Exception {
      throw ApiException('The connection was lost. Try again.');
    }
    throw ApiException('The connection was lost. Try again.');
  }

  /// The saved Ask Nitya chat about a card, oldest first.
  static Future<List<NityaMessage>> nityaChat(Session session, String cardKey) async {
    final req = http.Request('GET', (await _uri('/ask')).replace(queryParameters: {'card': cardKey}))
      ..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 20)) as Map;
    return [for (final m in (json['messages'] as List? ?? const [])) if (m is Map) NityaMessage.fromJson(m)];
  }

  /// Clears the saved Ask Nitya chat about a card.
  static Future<void> clearNityaChat(Session session, String cardKey) async {
    final req = http.Request('DELETE', (await _uri('/ask')).replace(queryParameters: {'card': cardKey}))
      ..headers['Authorization'] = 'Bearer ${session.token}';
    await _send(req, const Duration(seconds: 20));
  }

  /// Asks the server whether this login is still valid, and returns the user's scan allowance.
  /// Throws [SessionExpired] when the account was removed or its password reset; other errors (offline,
  /// server down) are left to the caller.
  /// Checks the login is still valid, and returns the account as the server has it now
  /// (the plan, and the full name, which the admin can change).
  static Future<Account> checkSession(Session session) async {
    final req = http.Request('GET', await _uri('/me'))..headers['Authorization'] = 'Bearer ${session.token}';
    final json = await _send(req, const Duration(seconds: 15));
    if (json is! Map) {
      return (
        plan: null,
        name: session.name,
        photoUrl: session.photoUrl,
        email: session.email,
        phone: session.phone,
        appLink: session.appLink,
        usernameAuto: session.usernameAuto,
        loginName: session.loginName,
      );
    }
    return (
      plan: PlanStatus.fromJson(json['plan']),
      name: json['name'] as String?,
      photoUrl: json['photoUrl'] as String?,
      email: json['email'] as String?,
      phone: json['phone'] as String?,
      appLink: json['appLink'] as String?,
      usernameAuto: json['usernameAuto'] as bool? ?? false,
      loginName: json['loginName'] as String?,
    );
  }

  static Future<void> checkServer() async {
    await _send(http.Request('GET', await _uri('/health')), const Duration(seconds: 10));
  }
}
