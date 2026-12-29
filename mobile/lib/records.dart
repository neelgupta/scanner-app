/// The sheet's columns and how a scanned card becomes one row.
library;

import 'search.dart';

const tabTitle = 'Cards';

/// The first 19 are the original columns; the last five were added with the new design.
/// Older sheets get the new headers added automatically (see UserSheet).
const columns = [
  'Date', 'Name', 'Designation', 'Business', 'Address', 'City', 'State', 'Country', 'Zip Code', 'Website',
  'Category', 'Social Media', 'Notes', 'Email1', 'Email2', 'Contact1', 'Contact2', 'Contact3', 'Card',
  'Card Back', 'Event', 'Tags', 'Status', 'Conversation Note', 'NoCard ID', 'Source',
];

/// The card's id on our server (every saved card is kept there too).
const cardIdColumn = 'NoCard ID';

/// Photo "links" of cards not in the user's Google Sheet yet: the photo is on our server.
const serverPhotoPrefix = 'nocard:';
String serverPhotoLink(String id, {bool back = false}) => '$serverPhotoPrefix$id${back ? '#back' : ''}';

/// Columns that hold a photo link, written as =HYPERLINK(...).
const linkColumns = {'Card': 'View card', 'Card Back': 'View back'};

/// One saved card, keyed by column header.
typedef SavedRecord = Map<String, String?>;

const _maxEmails = 2;
const _maxContacts = 3;

String? _clean(Object? v) {
  final s = v?.toString().trim() ?? '';
  return s.isEmpty ? null : s;
}

/// The first of each value with the same key, in order.
List<String> _unique(List<String> values, String Function(String) key) {
  final seen = <String>{};
  return [for (final v in values) if (seen.add(key(v))) v];
}

List<String> _list(Object? v) => (v is List ? v : const []).map(_clean).whereType<String>().toList();

String timestamp(DateTime d) {
  String p(int n) => n.toString().padLeft(2, '0');
  return '${d.year}-${p(d.month)}-${p(d.day)} ${p(d.hour)}:${p(d.minute)}';
}

// ---------- Lead status and tags ----------

const statuses = ['New', 'Hot', 'Warm', 'Followed up', 'Quoted', 'Cold'];

/// Statuses that still need a follow-up.
const followUpDue = {'New', 'Hot', 'Warm'};

const defaultTags = ['Hot lead', 'Interested', 'Needs quote', 'Commercial', 'Distributor', 'Cold'];

/// Status for a newly scanned card, from its quick tags.
String statusFromTags(List<String> tags) {
  if (tags.contains('Hot lead')) return 'Hot';
  if (tags.contains('Cold')) return 'Cold';
  return 'New';
}

String joinTags(List<String> tags) => tags.join(', ');
List<String> splitTags(String? s) =>
    (s ?? '').split(',').map((t) => t.trim()).where((t) => t.isNotEmpty).toList();

/// Builds the row for one card. Extra emails/phones that don't fit the columns are kept in Notes.
SavedRecord buildRecord(
  Map<String, dynamic> f,
  String? cardLink, {
  String? backLink,
  String? event,
  List<String> tags = const [],
  String? status,
  String? note,
  DateTime? now,
}) {
  // The same email or phone read twice is kept once (so a second, different one gets Email2 / Contact2).
  final emails = _unique(_list(f['emails']), (e) => e.toLowerCase());
  final phones = _unique(_list(f['phones']), (p) {
    final d = p.replaceAll(RegExp(r'\D'), '');
    return d.length > 10 ? d.substring(d.length - 10) : (d.isEmpty ? p : d);
  });
  final notes = [
    _clean(f['notes']),
    if (emails.length > _maxEmails) 'More emails: ${emails.skip(_maxEmails).join(', ')}',
    if (phones.length > _maxContacts) 'More contacts: ${phones.skip(_maxContacts).join(', ')}',
  ].whereType<String>().join('\n');
  final social = _list(f['social_media']).join('; ');

  return {
    'Date': timestamp(now ?? DateTime.now()),
    'Name': _clean(f['name']),
    'Designation': _clean(f['designation']),
    'Business': _clean(f['business']),
    'Address': _clean(f['address']),
    'City': _clean(f['city']),
    'State': _clean(f['state']),
    'Country': _clean(f['country']),
    'Zip Code': _clean(f['zip_code']),
    'Website': _clean(f['website']),
    'Category': _clean(f['category']),
    'Social Media': social.isEmpty ? null : social,
    'Notes': notes.isEmpty ? null : notes,
    'Email1': emails.isNotEmpty ? emails[0] : null,
    'Email2': emails.length > 1 ? emails[1] : null,
    'Contact1': phones.isNotEmpty ? phones[0] : null,
    'Contact2': phones.length > 1 ? phones[1] : null,
    'Contact3': phones.length > 2 ? phones[2] : null,
    'Card': cardLink,
    'Card Back': backLink,
    'Event': _clean(event),
    'Tags': tags.isEmpty ? null : joinTags(tags),
    'Status': status ?? statusFromTags(tags),
    'Conversation Note': _clean(note),
  };
}

/// Cell value for Sheets USER_ENTERED input:
/// Date stays unprefixed (a real date), photo links become "View card" links, and everything else gets a
/// leading apostrophe so it stays text (no "+91…" turned into a number, nothing ever run as a formula).
String toCell(String column, String? value) {
  if (value == null) return '';
  if (column == 'Date') return value;
  final label = linkColumns[column];
  if (label != null) return '=HYPERLINK("${value.replaceAll('"', '""')}","$label")';
  return "'$value";
}

/// The URL inside a =HYPERLINK("url","label") formula, or null.
String? linkFromFormula(String? formula) {
  final m = RegExp(r'^=HYPERLINK\("((?:[^"]|"")*)"', caseSensitive: false).firstMatch(formula ?? '');
  return m?.group(1)?.replaceAll('""', '"');
}

/// Spreadsheet column letter for a 0-based index (A..Z, AA..).
String columnLetter(int index) {
  var n = index + 1;
  var s = '';
  while (n > 0) {
    final r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = (n - 1) ~/ 26;
  }
  return s;
}

// ---------- A saved row, as the app shows it ----------

class Contact {
  Contact(this.record, this.row, {this.synced = true});

  /// Values by column header.
  final SavedRecord record;

  /// 1-based sheet row (row 1 is the header); 0 when not in the sheet (yet).
  final int row;

  /// In the user's Google Sheet. False: saved on our server only, until Google Drive is connected and it syncs.
  final bool synced;

  /// Sent in the Chat tab (shown there), rather than scanned with the camera.
  bool get fromChat => _v('Source') == 'Chat';

  /// A visitor filled it in through an event's QR code (everything else was scanned).
  bool get fromQr => _v('Source') == 'QR';

  /// Its id on our server (cards saved before this existed have none).
  String? get cardId => _v(cardIdColumn);

  /// The same card (another copy of it, e.g. after a reload).
  bool sameAs(Contact other) {
    if (cardId != null && cardId == other.cardId) return true;
    if (row > 0 && row == other.row && synced && other.synced) return true;
    return identical(this, other);
  }

  String? _v(String k) => (record[k]?.trim().isNotEmpty ?? false) ? record[k]!.trim() : null;
  String? operator [](String k) => _v(k);

  String get title => _v('Name') ?? _v('Business') ?? 'Card';
  String? get designation => _v('Designation');
  String? get business => _v('Business');
  String? get phone => _v('Contact1') ?? _v('Contact2') ?? _v('Contact3');
  String? get email => _v('Email1') ?? _v('Email2');
  String? get event => _v('Event');
  String? get city => _v('City');
  String? get note => _v('Conversation Note');
  String get status => _v('Status') ?? 'New';
  List<String> get tags => splitTags(_v('Tags'));
  bool get isFollowUpDue => followUpDue.contains(status);
  bool get isHot => status == 'Hot' || tags.contains('Hot lead');

  DateTime? get date => DateTime.tryParse((_v('Date') ?? '').replaceFirst(' ', 'T'));

  /// "Director · Sunrise Energy" (or whatever is known).
  String get roleLine => [
        designation,
        if (_v('Name') != null) business,
      ].whereType<String>().join(' · ');

  String get initials {
    final words = title.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    if (words.isEmpty) return '?';
    final first = words.first[0];
    final second = words.length > 1 ? words[1][0] : '';
    return (first + second).toUpperCase();
  }

  /// Search in plain words ("cards from Turkey"): see search.dart.
  bool matches(String query) => smartMatch(this, query);

  Contact copyWith(Map<String, String?> changes) => Contact({...record, ...changes}, row, synced: synced);
}

/// Columns shown on a contact's page (name, role and business are in its header).
const detailColumns = [
  'Contact1', 'Contact2', 'Contact3', 'Email1', 'Email2', 'Website', 'Social Media', 'Category', 'Address', 'City',
  'State', 'Country', 'Zip Code', 'Notes', 'Event', 'Date',
];

/// Cards that look like the same person: they share an email address or a phone number (any of each). Nothing is
/// changed; the Contacts list's "Duplicates" filter shows them side by side.
class DuplicateGroup {
  DuplicateGroup(this.contacts, this.sharedEmails, this.sharedPhones);

  /// Newest first.
  final List<Contact> contacts;

  /// Every email / phone found on more than one of them (as written on a card).
  final List<String> sharedEmails;
  final List<String> sharedPhones;

  /// In full, e.g. "Same email: sk@komal.com · Same phone: +91 98911 15403, 011-4757 3435".
  String get reason => [
        if (sharedEmails.isNotEmpty) 'Same email: ${sharedEmails.join(', ')}',
        if (sharedPhones.isNotEmpty) 'Same phone: ${sharedPhones.join(', ')}',
      ].join('  ·  ');
}

/// Whether two values of a column mean the same (case and spacing don't matter; phones by their last 10 digits).
bool sameValue(String column, String? a, String? b) {
  String norm(String? v) {
    final t = (v ?? '').trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    if (column.startsWith('Contact')) {
      final d = t.replaceAll(RegExp(r'\D'), '');
      return d.length > 10 ? d.substring(d.length - 10) : d;
    }
    return t;
  }

  return norm(a) == norm(b);
}

/// Groups of 2+ cards sharing an email or phone. A card can only be in one group (cards linked through different
/// emails/phones end up together). Groups with the newest card first.
List<DuplicateGroup> duplicateGroups(List<Contact> all) {
  // Emails: lower case. Phones: digits only, the last 10 (so +91 98765 43210, 098765 43210 and 9876543210 match);
  // shorter than 8 digits is ignored (extensions, bad reads).
  String? emailKey(String? v) {
    final e = v?.trim().toLowerCase() ?? '';
    return e.contains('@') ? 'e:$e' : null;
  }

  String? phoneKey(String? v) {
    final d = (v ?? '').replaceAll(RegExp(r'\D'), '');
    if (d.length < 8) return null;
    return 'p:${d.length > 10 ? d.substring(d.length - 10) : d}';
  }

  final parent = List<int>.generate(all.length, (i) => i);
  int find(int i) => parent[i] == i ? i : parent[i] = find(parent[i]);
  final firstWith = <String, int>{};
  final shown = <String, String>{}; // key -> the value as written on a card
  for (var i = 0; i < all.length; i++) {
    final c = all[i];
    final keys = <String, String>{
      for (final col in ['Email1', 'Email2']) ?emailKey(c[col]): c[col] ?? '',
      for (final col in ['Contact1', 'Contact2', 'Contact3']) ?phoneKey(c[col]): c[col] ?? '',
    };
    for (final MapEntry(key: k, value: v) in keys.entries) {
      shown[k] ??= v;
      final j = firstWith[k];
      if (j == null) {
        firstWith[k] = i;
      } else {
        parent[find(i)] = find(j);
      }
    }
  }

  final groups = <int, List<int>>{};
  for (var i = 0; i < all.length; i++) {
    (groups[find(i)] ??= []).add(i);
  }
  final out = <DuplicateGroup>[];
  for (final members in groups.values.where((g) => g.length > 1)) {
    // What they share: the first key found on two of them (an email before a phone).
    final counts = <String, int>{};
    for (final i in members) {
      final c = all[i];
      final keys = {
        for (final col in ['Email1', 'Email2']) ?emailKey(c[col]),
        for (final col in ['Contact1', 'Contact2', 'Contact3']) ?phoneKey(c[col]),
      };
      for (final k in keys) {
        counts[k] = (counts[k] ?? 0) + 1;
      }
    }
    final shared = counts.entries.where((e) => e.value > 1).map((e) => e.key).toList();
    out.add(DuplicateGroup(
      [for (final i in members) all[i]],
      [for (final k in shared) if (k.startsWith('e:')) shown[k]!],
      [for (final k in shared) if (k.startsWith('p:')) shown[k]!],
    ));
  }
  return out;
}
