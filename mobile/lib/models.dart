// Mirrors web/lib/schema.ts.

import 'api.dart' show PlanStatus;

enum FieldKind { text, multiline, phone, email, url }

class FieldDef {
  const FieldDef(this.key, this.label, [this.kind = FieldKind.text]);
  final String key;
  final String label;
  final FieldKind kind;
}

/// Fields that hold several values (entered separated by ";").
const listFields = {'phones', 'emails', 'social_media'};

/// The review form, in the order a person reads a card. Each maps to a sheet column.
const formFields = [
  FieldDef('name', 'Name'),
  FieldDef('designation', 'Designation'),
  FieldDef('business', 'Business'),
  FieldDef('category', 'Category (type of business)'),
  FieldDef('phones', 'Contacts (separate with ;) → Contact1–3', FieldKind.phone),
  FieldDef('emails', 'Emails (separate with ;) → Email1–2', FieldKind.email),
  FieldDef('website', 'Website', FieldKind.url),
  FieldDef('social_media', 'Social Media (separate with ;)'),
  FieldDef('address', 'Address', FieldKind.multiline),
  FieldDef('city', 'City'),
  FieldDef('state', 'State'),
  FieldDef('country', 'Country'),
  FieldDef('zip_code', 'Zip Code', FieldKind.phone),
  FieldDef('notes', 'Notes', FieldKind.multiline),
];

class ScanResult {
  ScanResult(this.fields, {this.plan, this.cardId});
  final Map<String, dynamic> fields;

  /// The server keeps every scan; saving this id marks that stored card saved (instead of making a second one).
  final String? cardId;

  /// Scans left after this one.
  final PlanStatus? plan;
}

/// A follow-up message drafted by the server's AI.
class Draft {
  Draft(this.subject, this.message);
  final String? subject;
  final String message;
}

/// Nitya's answer about a card: plain text, the web pages it came from, and whether the question was off-topic.
class NityaReply {
  NityaReply(this.answer, this.sources, {this.searched = const [], this.offTopic = false});
  final String answer;
  final List<({String title, String url})> sources;

  /// What was searched on the web for this answer (empty: answered without searching).
  final List<String> searched;
  final bool offTopic;

  static List<({String title, String url})> sourcesFrom(Object? json) => [
        for (final s in (json as List? ?? const []))
          if (s is Map && s['url'] is String) (title: (s['title'] as String?) ?? (s['url'] as String), url: s['url'] as String),
      ];

  static List<String> searchedFrom(Object? json) => [for (final q in (json as List? ?? const [])) if (q is String) q];
}

/// What Nitya found on the web about a card: the business, and the person on it (null: the card names no one).
class NityaResearch {
  NityaResearch.fromJson(Map json)
      : business = replyFrom(json['business'] as Map? ?? const {}),
        person = json['person'] is Map ? replyFrom(json['person'] as Map) : null,
        at = DateTime.tryParse(json['at'] as String? ?? '')?.toLocal() ?? DateTime.now();
  final NityaReply business;
  final NityaReply? person;

  /// When she looked.
  final DateTime at;

  static NityaReply replyFrom(Map j) => NityaReply(
        j['answer'] as String? ?? '',
        NityaReply.sourcesFrom(j['sources']),
        searched: NityaReply.searchedFrom(j['searched']),
      );
}

/// One step of Nitya's research as it streams in: a part that's ready ("business" or "person"), or the whole of it.
class NityaStep {
  NityaStep.part(this.part, NityaReply this.reply) : done = null;
  NityaStep.done(NityaResearch this.done) : part = null, reply = null;
  final String? part;
  final NityaReply? reply;
  final NityaResearch? done;
}

/// A message in a saved Ask Nitya chat: the user's question, or Nitya's answer (`reply`).
class NityaMessage {
  NityaMessage.fromJson(Map json)
      : fromUser = json['role'] == 'user',
        reply = NityaReply(
          json['text'] as String? ?? '',
          NityaReply.sourcesFrom(json['sources']),
          searched: NityaReply.searchedFrom(json['searched']),
          offTopic: json['offTopic'] == true,
        );
  final bool fromUser;
  final NityaReply reply;
}
