/// The sheet's columns and how a scanned card becomes one row.
library;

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
  final emails = _list(f['emails']);
  final phones = _list(f['phones']);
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

  bool matches(String query) {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return true;
    return record.values.whereType<String>().any((v) => v.toLowerCase().contains(q));
  }

  Contact copyWith(Map<String, String?> changes) => Contact({...record, ...changes}, row, synced: synced);
}

/// Columns shown on a contact's page (name, role and business are in its header).
const detailColumns = [
  'Contact1', 'Contact2', 'Contact3', 'Email1', 'Email2', 'Website', 'Social Media', 'Category', 'Address', 'City',
  'State', 'Country', 'Zip Code', 'Notes', 'Event', 'Date',
];
