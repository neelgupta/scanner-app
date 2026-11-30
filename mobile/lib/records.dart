/// The sheet's columns and how a reviewed card becomes one row.
library;

const tabTitle = 'Cards';

const columns = [
  'Date', 'Name', 'Designation', 'Business', 'Address', 'City', 'State', 'Country', 'Zip Code', 'Website',
  'Category', 'Social Media', 'Notes', 'Email1', 'Email2', 'Contact1', 'Contact2', 'Contact3', 'Card',
];

/// One saved card, keyed by column header. `Card` is the photo link (or null).
typedef SavedRecord = Map<String, String?>;

const _maxEmails = 2;
const _maxContacts = 3;

String? _clean(Object? v) {
  final s = v?.toString().trim() ?? '';
  return s.isEmpty ? null : s;
}

List<String> _list(Object? v) =>
    (v is List ? v : const []).map(_clean).whereType<String>().toList();

String _timestamp(DateTime d) {
  String p(int n) => n.toString().padLeft(2, '0');
  return '${d.year}-${p(d.month)}-${p(d.day)} ${p(d.hour)}:${p(d.minute)}';
}

/// Builds the row for one card. Extra emails/phones that don't fit the columns are kept in Notes.
SavedRecord buildRecord(Map<String, dynamic> f, String? cardLink, {DateTime? now}) {
  final emails = _list(f['emails']);
  final phones = _list(f['phones']);
  final notes = [
    _clean(f['notes']),
    if (emails.length > _maxEmails) 'More emails: ${emails.skip(_maxEmails).join(', ')}',
    if (phones.length > _maxContacts) 'More contacts: ${phones.skip(_maxContacts).join(', ')}',
  ].whereType<String>().join('\n');
  final social = _list(f['social_media']).join('; ');

  return {
    'Date': _timestamp(now ?? DateTime.now()),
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
  };
}

/// Cell value for Sheets USER_ENTERED input:
/// Date stays unprefixed (a real date), Card becomes a "View card" link, and everything else gets a
/// leading apostrophe so it stays text (no "+91…" turned into a number, nothing ever run as a formula).
String toCell(String column, String? value) {
  if (value == null) return '';
  if (column == 'Date') return value;
  if (column == 'Card') return '=HYPERLINK("${value.replaceAll('"', '""')}","View card")';
  return "'$value";
}

/// The URL inside a =HYPERLINK("url","label") formula, or null.
String? linkFromFormula(String? formula) {
  final m = RegExp(r'^=HYPERLINK\("((?:[^"]|"")*)"', caseSensitive: false).firstMatch(formula ?? '');
  return m?.group(1)?.replaceAll('""', '"');
}

String? _v(SavedRecord r, String k) => (r[k]?.isNotEmpty ?? false) ? r[k] : null;

String recordTitle(SavedRecord r) => _v(r, 'Name') ?? _v(r, 'Business') ?? 'Card';

String recordSubtitle(SavedRecord r) =>
    [if (_v(r, 'Name') != null) _v(r, 'Business'), _v(r, 'Date')].whereType<String>().join(' · ');

/// Columns shown when a saved card is expanded (Date/Name/Business are in the title).
const detailColumns = [
  'Designation', 'Category', 'Contact1', 'Contact2', 'Contact3', 'Email1', 'Email2', 'Website', 'Social Media',
  'Address', 'City', 'State', 'Country', 'Zip Code', 'Notes',
];
