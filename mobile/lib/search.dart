/// Contact search that understands plain words.
///
/// - Instantly, on the phone: every word you type must appear somewhere on the card, filler words ("card", "from",
///   "people"…) are ignored, accents don't matter, and a country also finds its other names and phone code
///   ("cards from Turkey" finds Türkiye and +90 numbers).
/// - "Search with AI": the server's AI turns the sentence into a search ([SearchPlan]) with synonyms, cities, job
///   titles and dates ("CEOs in solar from the Middle East I met last week"). Only the sentence goes to the AI.
library;

import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api.dart';
import 'records.dart';

/// Lower case, without accents (Türkiye → turkiye, İstanbul → istanbul).
String fold(String s) {
  const from = 'àáâãäåāăąçćčďèéêëēėęěğģìíîïīįıķĺļľłñńņňòóôõöøōőřśşšţťùúûüūůűųýÿźżžß';
  const to = 'aaaaaaaaacccdeeeeeeeeggiiiiiiikllllnnnnoooooooorsssttuuuuuuuuyyzzzs';
  final lower = s.replaceAll('İ', 'i').toLowerCase();
  final out = StringBuffer();
  for (final ch in lower.split('')) {
    final i = from.indexOf(ch);
    out.write(i >= 0 ? to[i] : ch);
  }
  return out.toString();
}

const _filler = {
  'card', 'cards', 'contact', 'contacts', 'people', 'person', 'persons', 'from', 'in', 'at', 'of', 'the', 'a', 'an',
  'and', 'with', 'who', 'whose', 'is', 'are', 'all', 'show', 'find', 'me', 'my', 'get', 'list', 'search', 'for',
  'based', 'located', 'live', 'lives', 'which', 'that', 'those', 'any', 'some', 'to', 'on', 'by', 'i', 'met',
};

/// Each country's names (folded) and phone code: one of them typed finds them all.
const _countries = [
  ['turkey', 'turkiye', '+90'],
  ['india', 'bharat', '+91'],
  ['uae', 'u.a.e', 'united arab emirates', 'emirates', '+971'],
  ['saudi arabia', 'saudi', 'ksa', 'k.s.a', '+966'],
  ['qatar', '+974'],
  ['oman', '+968'],
  ['kuwait', '+965'],
  ['bahrain', '+973'],
  ['egypt', '+20'],
  ['usa', 'u.s.a', 'united states', 'america', '+1'],
  ['uk', 'u.k', 'united kingdom', 'england', 'britain', 'great britain', 'scotland', 'wales', '+44'],
  ['germany', 'deutschland', '+49'],
  ['france', '+33'],
  ['italy', 'italia', '+39'],
  ['spain', 'espana', '+34'],
  ['netherlands', 'holland', 'nederland', '+31'],
  ['china', 'prc', '+86'],
  ['japan', '+81'],
  ['south korea', 'korea', '+82'],
  ['singapore', '+65'],
  ['malaysia', '+60'],
  ['indonesia', '+62'],
  ['thailand', '+66'],
  ['vietnam', 'viet nam', '+84'],
  ['australia', '+61'],
  ['canada', '+1'],
  ['pakistan', '+92'],
  ['bangladesh', '+880'],
  ['sri lanka', '+94'],
  ['nepal', '+977'],
  ['south africa', '+27'],
  ['nigeria', '+234'],
  ['kenya', '+254'],
  ['russia', 'russian federation', '+7'],
  ['brazil', 'brasil', '+55'],
  ['mexico', '+52'],
  ['iran', '+98'],
  ['iraq', '+964'],
  ['jordan', '+962'],
  ['lebanon', '+961'],
  ['israel', '+972'],
  ['switzerland', 'schweiz', 'suisse', '+41'],
  ['poland', 'polska', '+48'],
  ['portugal', '+351'],
  ['greece', '+30'],
  ['sweden', '+46'],
  ['hong kong', '+852'],
  ['taiwan', '+886'],
  ['philippines', '+63'],
  ['new zealand', '+64'],
];

/// Whether [term] (folded) is on the card text [hay] (folded). Phone codes match at the start of a number. Short
/// words (3 letters or fewer) match at the start of a word, so typing "rey" finds Reyhanli while "ey" doesn't find
/// every "they"; with [whole] (a country's short name), only the whole word ("uk" isn't found inside "ukraine").
bool _has(String hay, String term, {bool whole = false}) {
  // "+90" finds "+90 532…" and "+90532…", not "+1 290…".
  if (term.startsWith('+')) return RegExp('(^|[^0-9+])${RegExp.escape(term)}').hasMatch(hay);
  if (term.length <= 3) {
    final end = whole ? '(\$|[^a-z0-9])' : '';
    return RegExp('(^|[^a-z0-9])${RegExp.escape(term)}$end').hasMatch(hay);
  }
  return hay.contains(term);
}

/// Columns that are the app's own bookkeeping, not what's on the card: never searched (a photo link is a Google
/// Drive address, so "drive" or "google" would find every card with a photo; Source "Chat" every card sent there).
const _notSearched = {'Card', 'Card Back', cardIdColumn, 'Source'};

/// The card's text for searching: every column but [_notSearched], folded.
String _text(Contact c, [Iterable<String>? fields]) => fold(
      (fields ?? c.record.keys)
          .where((f) => !_notSearched.contains(f))
          .map((f) => c.record[f])
          .whereType<String>()
          .join('\n'),
    );

/// Instant search: every word (or country) typed must be on the card.
bool smartMatch(Contact c, String query) {
  var q = fold(query.trim());
  if (q.isEmpty) return true;
  final groups = <List<String>>[];
  // Countries' names: whole words only (typed words can be the start of one).
  final countryGroups = <List<String>>{};
  // Countries first (some are two words): "saudi arabia" → its names and +966.
  for (final names in _countries) {
    for (final n in names.where((n) => !n.startsWith('+'))) {
      if (RegExp('(^|[^a-z])${RegExp.escape(n)}(\$|[^a-z])').hasMatch(q)) {
        // Both +1 countries: the name only (the code would find the other one too).
        final g = names.contains('+1') ? names.where((x) => x != '+1').toList() : names;
        groups.add(g);
        countryGroups.add(g);
        q = q.replaceAll(RegExp('(^|[^a-z])${RegExp.escape(n)}(?=\$|[^a-z])'), ' ');
        break;
      }
    }
  }
  for (final w in q.split(RegExp(r'[\s,;]+'))) {
    final word = w.replaceAll(RegExp(r'^[^\w+@]+|[^\w@.]+$'), '');
    if (word.isEmpty || _filler.contains(word)) continue;
    groups.add([word]);
  }
  if (groups.isEmpty) return true;
  final hay = _text(c);
  return groups.every((g) => g.any((t) => _has(hay, t, whole: countryGroups.contains(g))));
}

/// What the AI made of a sentence: the phone runs it over the contacts.
class SearchPlan {
  SearchPlan.fromJson(Map j)
      : groups = [
          for (final g in j['groups'] as List? ?? [])
            (
              fields: [for (final f in (g as Map)['fields'] as List? ?? []) f as String],
              any: [for (final w in g['any'] as List? ?? []) fold(w as String)],
            ),
        ],
        hotOnly = j['hotOnly'] as bool? ?? false,
        from = DateTime.tryParse(j['from'] as String? ?? ''),
        to = DateTime.tryParse(j['to'] as String? ?? ''),
        label = j['label'] as String? ?? '';

  /// A card must match every group: one of its words in one of its columns (any column when none are given).
  final List<({List<String> fields, List<String> any})> groups;
  final bool hotOnly;
  final DateTime? from;
  final DateTime? to;

  /// "Cards from Turkey".
  final String label;

  bool matches(Contact c) {
    if (hotOnly && !c.isHot) return false;
    if (from != null || to != null) {
      final d = c.date;
      if (d == null) return false;
      if (from != null && d.isBefore(from!)) return false;
      if (to != null && !d.isBefore(to!.add(const Duration(days: 1)))) return false;
    }
    for (final g in groups) {
      final hay = _text(c, g.fields.isEmpty ? null : g.fields);
      if (!g.any.any((t) => _has(hay, t))) return false;
    }
    return true;
  }
}

/// Asks the server's AI what [query] means. [events] and [tags] are the user's own, so their names can be used.
Future<SearchPlan> aiSearch(Session session, String query, {Iterable<String> events = const [], Iterable<String> tags = const []}) async {
  final now = DateTime.now();
  final req = http.Request('POST', await Api.uri('/search'))
    ..headers['Authorization'] = 'Bearer ${session.token}'
    ..headers['Content-Type'] = 'application/json'
    ..body = jsonEncode({
      'q': query,
      'events': events.take(100).toList(),
      'tags': tags.take(100).toList(),
      'today': '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}',
    });
  final json = await Api.send(req, const Duration(seconds: 45)) as Map;
  return SearchPlan.fromJson(json['plan'] as Map);
}
