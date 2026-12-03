/// The user's own card ("My card"): kept on this phone, shared as a link/QR to a contact page on the server.
/// The details travel inside the link (?d=...), so the server stores nothing.
library;

import 'dart:convert';

class MyCardInfo {
  const MyCardInfo({required this.name, this.title, this.company, this.phone, this.email, this.website});
  final String name;
  final String? title;
  final String? company;
  final String? phone;
  final String? email;
  final String? website;

  static String? _s(Object? v) {
    final s = v?.toString().trim() ?? '';
    return s.isEmpty ? null : s;
  }

  /// Short keys keep the QR code small. Must match web/lib/card.ts.
  Map<String, String> toJson() => {
        'n': name.trim(),
        if (_s(title) != null) 't': _s(title)!,
        if (_s(company) != null) 'c': _s(company)!,
        if (_s(phone) != null) 'p': _s(phone)!,
        if (_s(email) != null) 'e': _s(email)!,
        if (_s(website) != null) 'w': _s(website)!,
      };

  static MyCardInfo? fromJson(Map<String, dynamic> j) {
    final n = _s(j['n']);
    if (n == null) return null;
    return MyCardInfo(name: n, title: _s(j['t']), company: _s(j['c']), phone: _s(j['p']), email: _s(j['e']), website: _s(j['w']));
  }

  String get roleLine => [title, company].map(_s).whereType<String>().join(' · ');

  /// Public contact page for this card on the server.
  /// The page link for the QR. `username` lets the page show the user's current profile photo.
  String link(String serverUrl, {String? username}) {
    final d = base64Url.encode(utf8.encode(jsonEncode({...toJson(), 'u': ?username}))).replaceAll('=', '');
    return '${serverUrl.replaceAll(RegExp(r'/+$'), '')}/card?d=$d';
  }
}
