/// Field rules shared by sign-up and the profile: the same ones the server and the admin panel use.
library;

import 'package:flutter/services.dart';

final _username = RegExp(r'^[a-z0-9][a-z0-9._@+-]{1,63}$');
final _email = RegExp(r'^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$');

String? checkUsername(String? v) {
  final t = (v ?? '').trim().toLowerCase();
  if (t.isEmpty) return 'Choose a username.';
  return _username.hasMatch(t) ? null : '2–64 characters: letters, numbers and . _ @ - (no spaces).';
}

String? checkName(String? v) {
  final t = (v ?? '').trim();
  if (t.isEmpty) return 'Enter your full name.';
  return t.length < 2 ? 'Name is too short.' : null;
}

String? checkEmail(String? v) {
  final t = (v ?? '').trim();
  if (t.isEmpty) return 'Enter your email.';
  return _email.hasMatch(t) ? null : 'Enter a valid email, e.g. name@company.com.';
}

String? checkPassword(String? v) => (v ?? '').length < 8 ? 'At least 8 characters.' : null;

/// "98765 43210" → "+919876543210"; "+44 20 7946 0958" → "+442079460958"; null if it isn't a valid number.
String? normalizePhone(String raw) {
  final v = raw.replaceAll(RegExp(r'[\s()-]'), '');
  if (RegExp(r'^[6-9]\d{9}$').hasMatch(v)) return '+91$v';
  if (RegExp(r'^0[6-9]\d{9}$').hasMatch(v)) return '+91${v.substring(1)}';
  if (v.startsWith('+91')) return RegExp(r'^\+91[6-9]\d{9}$').hasMatch(v) ? v : null;
  if (RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(v)) return v;
  return null;
}

/// Optional: blank is fine.
String? checkWebsite(String? v) {
  final t = (v ?? '').trim();
  if (t.isEmpty) return null;
  return _website.hasMatch(t) ? null : 'Enter a valid website, e.g. company.com.';
}

final _website = RegExp(r'^(https?://)?([A-Za-z0-9-]+\.)+[A-Za-z]{2,}(:\d+)?(/\S*)?$', caseSensitive: false);

String? checkPhone(String? v) {
  final t = (v ?? '').trim();
  if (t.isEmpty) return 'Enter your mobile number.';
  if (normalizePhone(t) != null) return null;
  if (t.replaceAll(' ', '').startsWith('+91')) return 'After +91, enter the 10-digit mobile number (starts with 6–9).';
  return t.startsWith('+')
      ? 'Country code + number: 8 to 15 digits.'
      : 'Enter a 10-digit mobile number starting with 6–9, or add the country code (+…).';
}

/// Most digits a phone number can have: 10 (11 with a leading 0), +91 and 10, or 15 with another country code.
int _maxDigits(String text) {
  final t = text.replaceAll(' ', '');
  if (t.startsWith('+91')) return 12;
  if (t.startsWith('+')) return 15;
  if (t.startsWith('0')) return 11;
  return 10;
}

/// For a mobile number field: only digits, spaces and a leading "+", and no more digits than a number has.
final phoneInput = <TextInputFormatter>[
  FilteringTextInputFormatter.allow(RegExp(r'[0-9+ ]')),
  TextInputFormatter.withFunction((old, next) {
    final t = next.text;
    if (t.indexOf('+') > 0 || '+'.allMatches(t).length > 1) return old;
    return t.replaceAll(RegExp(r'[^0-9]'), '').length > _maxDigits(t) ? old : next;
  }),
];

/// For email / username fields: no spaces.
final noSpaces = FilteringTextInputFormatter.deny(RegExp(r'\s'));
