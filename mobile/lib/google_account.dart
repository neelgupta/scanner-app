/// Connects the user's own Google account so cards go into *their* Sheet and Drive.
library;

import 'dart:convert';

import 'package:flutter/foundation.dart' show debugPrint;

import 'package:google_sign_in/google_sign_in.dart';
import 'package:google_sign_in_platform_interface/google_sign_in_platform_interface.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'user_sheet.dart';

/// Only files this app creates; the app can't see anything else in the user's Drive.
const driveScopes = ['https://www.googleapis.com/auth/drive.file'];

/// Hands Google's one-time Gmail code to our server (see EmailApi.connectGmail).
typedef GmailHandoff = Future<void> Function(String serverCode);

/// Sending template emails from the user's Gmail (and knowing which address it is).
const gmailScopes = [
  'https://www.googleapis.com/auth/gmail.send',
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
];

/// Web OAuth client ID from Google Cloud Console (required by Google Sign-In on Android).
const _webClientId = String.fromEnvironment('GOOGLE_WEB_CLIENT_ID');

/// Shown when the user left Drive access unticked on Google's permission screen.
const driveAccessMissing = "NoKard wasn't allowed to use your Google Drive. Connect Google Drive again and, on "
    "Google's screen, tick the box to let NoKard see and edit the files it creates.";

/// True unless Google says this token is missing Drive access (offline or unsure: assume it's fine).
Future<bool> hasDriveAccess(String? token) async {
  if (token == null) return false;
  try {
    final res = await http
        .get(Uri.parse('https://oauth2.googleapis.com/tokeninfo?access_token=${Uri.encodeQueryComponent(token)}'))
        .timeout(const Duration(seconds: 15));
    if (res.statusCode != 200) return true;
    final scopes = ((jsonDecode(res.body) as Map)['scope'] as String? ?? '').split(' ');
    return driveScopes.every(scopes.contains);
  } catch (_) {
    return true;
  }
}

class GoogleNotConnected implements Exception {
  GoogleNotConnected([this.message = 'Connect your Google Drive first.']);
  final String message;
  @override
  String toString() => message;
}

class GoogleAccount {
  GoogleAccount._();
  static final instance = GoogleAccount._();

  bool _initialized = false;
  String? _email;
  String? _accessToken;

  /// The connected Google email for this app user, if any.
  String? get email => _email;
  bool get configured => _webClientId.isNotEmpty;

  Future<void> _init() async {
    if (_initialized) return;
    if (!configured) {
      throw GoogleNotConnected('Google sign-in is not set up in this build (missing GOOGLE_WEB_CLIENT_ID).');
    }
    await GoogleSignIn.instance.initialize(serverClientId: _webClientId);
    _initialized = true;
  }

  static String _key(String appUser) => 'google.email|$appUser';

  /// Restores this app user's earlier connection (no UI). Returns the Google email or null.
  ///
  /// No Google sign-in here: we already know which account was connected, and Drive tokens are asked for that
  /// email directly (see [accessToken]). Google's "lightweight" sign-in shows Android's account picker on every
  /// launch when the phone has more than one Google account that has used the app.
  Future<String?> restore(String appUser) async {
    _email = null;
    _accessToken = null;
    final p = await SharedPreferences.getInstance();
    final saved = p.getString(_key(appUser));
    if (saved == null || !configured) return null;
    _email = saved;
    return _email;
  }

  /// A Drive token for exactly the connected account ([_email]), without an account picker.
  /// With [prompt], Google's consent screen may show (for that account) if access lapsed.
  Future<String?> _tokenFor(String email, {required bool prompt}) async {
    final t = await GoogleSignInPlatform.instance.clientAuthorizationTokensForScopes(
      ClientAuthorizationTokensForScopesParameters(
        request: AuthorizationRequestDetails(scopes: driveScopes, userId: null, email: email, promptIfUnauthorized: prompt),
      ),
    );
    return t?.accessToken;
  }

  /// App logout: forget it in memory only. The connection stays saved for this app user.
  void forget() {
    _email = null;
    _accessToken = null;
  }

  /// "Continue with Google" (logging in to the app): pick a Google account; returns the ID token our server checks.
  /// Returns null when the user closes the account picker.
  Future<String?> loginToken() async {
    await _init();
    final GoogleSignInAccount account;
    try {
      // Hint the Drive scope too, so connecting Drive right after login is one consent, not a second account pick.
      account = await GoogleSignIn.instance.authenticate(scopeHint: driveScopes);
    } on GoogleSignInException catch (e) {
      if (e.code == GoogleSignInExceptionCode.canceled || e.code == GoogleSignInExceptionCode.interrupted) return null;
      throw GoogleNotConnected("Google sign-in didn't work: ${e.description ?? e.code.name}");
    }
    final token = account.authentication.idToken;
    if (token == null) throw GoogleNotConnected("Google didn't return a sign-in token. Try again.");
    _loginAccount = account;
    return token;
  }

  GoogleSignInAccount? _loginAccount;

  /// Right after "Continue with Google": connects Drive with the same Google account (no second account pick;
  /// Google asks once to allow the app's own Drive files). Returns the email, or null if the user said no.
  Future<String?> connectAfterLogin(String appUser, {GmailHandoff? withGmail}) async {
    final account = _loginAccount;
    _loginAccount = null;
    if (account == null) return null;
    try {
      // With [withGmail]: Drive and Gmail on one Google screen (see _askWithGmail).
      await _askWithGmail(account.email, withGmail);
      final authz = await account.authorizationClient.authorizeScopes(driveScopes);
      if (!await hasDriveAccess(authz.accessToken)) return null; // box left unticked: they connect later from Home
      _accessToken = authz.accessToken;
      _email = account.email;
      final p = await SharedPreferences.getInstance();
      await p.setString(_key(appUser), account.email);
      return account.email;
    } on GoogleSignInException {
      return null; // declined or closed: they can connect later from Home
    }
  }

  /// Interactive: choose a Google account and allow access to the app's own Drive files.
  Future<String> connect(String appUser, {GmailHandoff? withGmail}) async {
    await _init();
    final account = await GoogleSignIn.instance.authenticate(scopeHint: [...driveScopes, if (withGmail != null) ...gmailScopes]);
    await _askWithGmail(account.email, withGmail);
    var authz = await account.authorizationClient.authorizeScopes(driveScopes);
    if (!await hasDriveAccess(authz.accessToken)) {
      // Drive access left unticked (or an old token without it): forget that token and ask once more.
      await account.authorizationClient.clearAuthorizationToken(accessToken: authz.accessToken);
      authz = await account.authorizationClient.authorizeScopes(driveScopes);
      if (!await hasDriveAccess(authz.accessToken)) {
        await account.authorizationClient.clearAuthorizationToken(accessToken: authz.accessToken);
        throw GoogleNotConnected(driveAccessMissing);
      }
    }
    _accessToken = authz.accessToken;
    _email = account.email;
    final p = await SharedPreferences.getInstance();
    await p.setString(_key(appUser), account.email);
    return account.email;
  }

  /// Connecting Drive with [withGmail]: one Google screen asks for Drive and for sending email, and the Gmail part
  /// goes to our server (which sends the template emails). The Drive token is then given without asking again.
  /// A Gmail problem (the box unticked, the server refusing) doesn't stop Drive from connecting.
  Future<void> _askWithGmail(String email, GmailHandoff? withGmail) async {
    if (withGmail == null) return;
    final t = await GoogleSignInPlatform.instance.serverAuthorizationTokensForScopes(
      ServerAuthorizationTokensForScopesParameters(
        request: AuthorizationRequestDetails(
          scopes: [...driveScopes, ...gmailScopes],
          userId: null,
          email: email,
          promptIfUnauthorized: true,
        ),
      ),
    );
    if (t == null) return;
    try {
      await withGmail(t.serverAuthCode);
    } catch (e) {
      debugPrint('Gmail not connected with Drive: $e');
    }
  }

  /// Gmail for template emails: asks Google to let NoKard send email from an account (one consent screen) and
  /// returns a one-time code for our server, which keeps the lasting access. Null if the user said no.
  /// - [pickAccount]: the user chooses any Google account on the phone (to send from a different address);
  /// - otherwise the account connected for Drive, or else [preferEmail] (the one they logged in with), or else
  ///   they choose.
  Future<String?> gmailServerCode({bool pickAccount = false, String? preferEmail}) async {
    await _init();
    Future<String?> ask(String email) async {
      final t = await GoogleSignInPlatform.instance.serverAuthorizationTokensForScopes(
        ServerAuthorizationTokensForScopesParameters(
          request: AuthorizationRequestDetails(scopes: gmailScopes, userId: null, email: email, promptIfUnauthorized: true),
        ),
      );
      return t?.serverAuthCode;
    }

    bool cancelled(GoogleSignInException e) =>
        e.code == GoogleSignInExceptionCode.canceled || e.code == GoogleSignInExceptionCode.interrupted;
    try {
      final known = pickAccount ? null : (_email ?? preferEmail);
      if (known != null) {
        try {
          return await ask(known);
        } on GoogleSignInException catch (e) {
          if (cancelled(e)) return null;
          // That account isn't on this phone (e.g. logged in with a password and a non-Google email): choose one.
        }
      }
      final account = await GoogleSignIn.instance.authenticate(scopeHint: gmailScopes);
      return await ask(account.email);
    } on GoogleSignInException catch (e) {
      if (cancelled(e)) return null;
      throw GoogleNotConnected("Gmail access didn't work: ${e.description ?? e.code.name}");
    }
  }

  Future<void> disconnect(String appUser) async {
    forget();
    final p = await SharedPreferences.getInstance();
    await p.remove(_key(appUser));
    if (_initialized) {
      try {
        await GoogleSignIn.instance.disconnect();
      } catch (_) {}
    }
  }

  /// A Drive access token; may show Google's consent screen if access lapsed.
  Future<String> accessToken({bool forceRefresh = false}) async {
    if (_email == null) throw GoogleNotConnected();
    await _init();
    if (forceRefresh && _accessToken != null) {
      await GoogleSignIn.instance.authorizationClient.clearAuthorizationToken(accessToken: _accessToken!);
      _accessToken = null;
    }
    if (_accessToken != null) return _accessToken!;
    final email = _email!;
    final token = await _tokenFor(email, prompt: false) ?? await _tokenFor(email, prompt: true);
    if (token == null) throw GoogleNotConnected('Google Drive access lapsed. Connect Google Drive again.');
    _accessToken = token;
    return token;
  }

  /// The user's sheet/photos, remembered per app user and Google account.
  UserSheet sheetFor(String appUser) => UserSheet(
        tokens: ({bool forceRefresh = false}) => accessToken(forceRefresh: forceRefresh),
        storageKey: '$appUser|${_email ?? ''}',
      );
}
