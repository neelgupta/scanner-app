/// "Save to phone contacts": opens the phone's own New contact screen, filled in from a saved card.
/// The user checks it and taps Save there, so the app needs no contacts permission.
library;

import 'package:flutter_contacts/flutter_contacts.dart' as fc;

import 'records.dart';
import 'activity.dart';

/// Splits "Amit Kumar Sharma" into first "Amit Kumar" and last "Sharma".
fc.Name? _name(String? full) {
  final parts = (full ?? '').trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return null;
  if (parts.length == 1) return fc.Name(first: parts.first);
  return fc.Name(first: parts.sublist(0, parts.length - 1).join(' '), last: parts.last);
}

/// The phone-contact version of a saved card.
fc.Contact toPhoneContact(Contact c) {
  final phones = ['Contact1', 'Contact2', 'Contact3'].map((k) => c[k]).whereType<String>().toList();
  final emails = ['Email1', 'Email2'].map((k) => c[k]).whereType<String>().toList();
  final hasAddress = ['Address', 'City', 'State', 'Zip Code', 'Country'].any((k) => c[k] != null);
  final website = c['Website'];
  final notes = [
    if (c.event != null) 'Met at ${c.event}',
    if (c.note != null) c.note!,
    if (c.tags.isNotEmpty) 'Tags: ${c.tags.join(', ')}',
  ].join('\n');

  return fc.Contact(
    // A card with only a business name is saved under that name.
    name: _name(c['Name'] ?? c['Business']),
    organizations: [
      if (c['Business'] != null || c['Designation'] != null)
        fc.Organization(name: c['Business'], jobTitle: c['Designation']),
    ],
    phones: [
      for (final (i, p) in phones.indexed)
        fc.Phone(number: p, label: fc.Label(i == 0 ? fc.PhoneLabel.mobile : fc.PhoneLabel.work)),
    ],
    emails: [for (final e in emails) fc.Email(address: e, label: const fc.Label(fc.EmailLabel.work))],
    addresses: [
      if (hasAddress)
        fc.Address(
          street: c['Address'],
          city: c['City'],
          state: c['State'],
          postalCode: c['Zip Code'],
          country: c['Country'],
          label: const fc.Label(fc.AddressLabel.work),
        ),
    ],
    websites: [
      if (website != null)
        fc.Website(url: website.startsWith('http') ? website : 'https://$website', label: const fc.Label(fc.WebsiteLabel.work)),
    ],
    notes: [if (notes.isNotEmpty) fc.Note(note: notes)],
  );
}

/// Opens the phone's New contact screen. Returns true if the user saved it.
Future<bool> saveToPhoneContacts(Contact c) async {
  final id = await fc.FlutterContacts.native.showCreator(contact: toPhoneContact(c));
  if (id != null) Activity.action('saved_to_phone');
  return id != null;
}
