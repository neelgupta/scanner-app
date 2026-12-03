/// Connects the user's own Google account so cards go into *their* Sheet and Drive.
library;

import 'package:google_sign_in/google_sign_in.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'user_sheet.dart';

/// Only files this app creates; the app can't see anything else in the user's Drive.
const driveScopes = ['https://www.googleapis.com/auth/drive.file'];

/// Web OAuth client ID from Google Cloud Console (required by Google Sign-In on Android).
const _webClientId = String.fromEnvironment('GOOGLE_WEB_CLIENT_ID');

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
  GoogleSignInAccount? _account;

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

  /// Restores this app user's earlier connection silently (no UI). Returns the Google email or null.
  Future<String?> restore(String appUser) async {
    _email = null;
    _accessToken = null;
    _account = null;
    final p = await SharedPreferences.getInstance();
    final saved = p.getString(_key(appUser));
    if (saved == null || !configured) return null;
    try {
      await _init();
      final account = await GoogleSignIn.instance.attemptLightweightAuthentication();
      if (account != null && account.email.toLowerCase() != saved.toLowerCase()) {
        // The phone is signed in to a different Google account (another app user connected theirs).
        return null;
      }
      _account = account;
    } catch (_) {
      // Offline or similar: keep the saved connection; a token is requested when saving.
    }
    _email = saved;
    return _email;
  }

  /// App logout: forget it in memory only. The connection stays saved for this app user.
  void forget() {
    _email = null;
    _accessToken = null;
    _account = null;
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
  Future<String?> connectAfterLogin(String appUser) async {
    final account = _loginAccount;
    _loginAccount = null;
    if (account == null) return null;
    try {
      final authz = await account.authorizationClient.authorizeScopes(driveScopes);
      _accessToken = authz.accessToken;
      _account = account;
      _email = account.email;
      final p = await SharedPreferences.getInstance();
      await p.setString(_key(appUser), account.email);
      return account.email;
    } on GoogleSignInException {
      return null; // declined or closed: they can connect later from Home
    }
  }

  /// Interactive: choose a Google account and allow access to the app's own Drive files.
  Future<String> connect(String appUser) async {
    await _init();
    final account = await GoogleSignIn.instance.authenticate(scopeHint: driveScopes);
    final authz = await account.authorizationClient.authorizeScopes(driveScopes);
    _accessToken = authz.accessToken;
    _account = account;
    _email = account.email;
    final p = await SharedPreferences.getInstance();
    await p.setString(_key(appUser), account.email);
    return account.email;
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
    final client = _account?.authorizationClient ?? GoogleSignIn.instance.authorizationClient;
    if (forceRefresh && _accessToken != null) {
      await client.clearAuthorizationToken(accessToken: _accessToken!);
      _accessToken = null;
    }
    if (_accessToken != null) return _accessToken!;
    final authz = await client.authorizationForScopes(driveScopes) ?? await client.authorizeScopes(driveScopes);
    _accessToken = authz.accessToken;
    return _accessToken!;
  }

  /// The user's sheet/photos, remembered per app user and Google account.
  UserSheet sheetFor(String appUser) => UserSheet(
        tokens: ({bool forceRefresh = false}) => accessToken(forceRefresh: forceRefresh),
        storageKey: '$appUser|${_email ?? ''}',
      );
}
