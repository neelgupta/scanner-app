/// Email templates on the server (Profile → Email templates): up to 5, each sent from the user's Gmail to the people
/// whose cards they save, right away ("auto") or at a time of day, or only when the user sends it ("manual").
/// See web/lib/email.ts.
library;

import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api.dart';

class EmailAttachment {
  EmailAttachment(this.id, this.filename, this.size);
  final String id;
  final String filename;
  final int size;
}

/// A button under a template email's text: what it says and the link it opens. Clicks are counted (Clicks report).
class TemplateButton {
  TemplateButton(this.label, this.url);
  String label;
  String url;
}

class EmailTemplate {
  EmailTemplate({
    this.id,
    this.title = '',
    this.subject = '',
    this.body = '',
    this.active = true,
    this.event,
    this.mode = 'auto',
    this.sendTime,
    List<EmailAttachment>? attachments,
    List<TemplateButton>? buttons,
  })  : attachments = attachments ?? [],
        buttons = buttons ?? [];

  /// Null for a new one.
  String? id;
  String title;
  String subject;
  String body;
  bool active;

  /// Null: all events.
  String? event;

  /// 'auto' (right after the card is saved), 'scheduled' (at [sendTime]) or 'manual' (only when you send it).
  String mode;

  /// "HH:MM", 24 h.
  String? sendTime;
  List<EmailAttachment> attachments;
  List<TemplateButton> buttons;

  bool get auto => mode == 'auto';
  bool get scheduled => mode == 'scheduled';
  bool get manual => mode == 'manual';

  static EmailTemplate fromJson(Map j) => EmailTemplate(
        id: j['id'] as String,
        title: j['title'] as String,
        subject: j['subject'] as String,
        body: j['body'] as String,
        active: j['active'] as bool,
        event: j['event'] as String?,
        mode: j['mode'] as String,
        sendTime: j['sendTime'] as String?,
        attachments: [
          for (final a in j['attachments'] as List? ?? [])
            EmailAttachment(a['id'] as String, a['filename'] as String, (a['size'] as num).toInt()),
        ],
        buttons: [
          for (final b in j['buttons'] as List? ?? []) TemplateButton(b['label'] as String, b['url'] as String),
        ],
      );

  Map<String, dynamic> toJson(String tz) => {
        'title': title,
        'subject': subject,
        'body': body,
        'active': active,
        'event': event,
        'mode': mode,
        'sendTime': scheduled ? sendTime : null,
        'tz': tz,
        'buttons': [
          for (final b in buttons) {'label': b.label, 'url': b.url},
        ],
      };
}

class SentEmail {
  SentEmail.fromJson(Map j)
      : id = j['id'] as String,
        cardId = j['cardId'] as String,
        templateId = j['templateId'] as String?,
        templateTitle = j['templateTitle'] as String?,
        toEmail = j['toEmail'] as String,
        toName = j['toName'] as String?,
        subject = j['subject'] as String,
        body = j['body'] as String,
        sendAt = DateTime.parse(j['sendAt'] as String).toLocal(),
        status = j['status'] as String,
        error = j['error'] as String?,
        sentAt = j['sentAt'] == null ? null : DateTime.parse(j['sentAt'] as String).toLocal(),
        created = DateTime.parse(j['created'] as String).toLocal(),
        fromEmail = j['fromEmail'] as String?,
        attachments = [for (final a in j['attachments'] as List? ?? []) a as String],
        buttons = [
          for (final b in j['buttons'] as List? ?? [])
            (
              label: b['label'] as String,
              url: b['url'] as String,
              link: b['link'] as String,
              clicks: (b['clicks'] as num?)?.toInt() ?? 0,
            ),
        ];
  final String id;

  /// The saved card it was sent for.
  final String cardId;

  /// Null when the template was deleted since.
  final String? templateId;
  final String? templateTitle;
  final String toEmail;
  final String? toName;
  final String subject;
  final String body;
  final DateTime sendAt;

  /// waiting_gmail, pending, sending, sent, failed or cancelled.
  final String status;
  final String? error;
  final DateTime? sentAt;
  final DateTime created;

  /// The Gmail address it went from (once sent).
  final String? fromEmail;

  /// The files it was sent with (or, not sent yet, the template's files now).
  final List<String> attachments;

  /// Its buttons: where each goes, the tracked link in the email, and how often it was clicked.
  final List<({String label, String url, String link, int clicks})> buttons;

  /// The text with the buttons as "Label: link" lines (sending it from the phone's mail app).
  String get bodyWithButtons =>
      buttons.isEmpty ? body : '$body\n\n${buttons.map((b) => '${b.label}: ${b.link}').join('\n')}';
}

/// Clicks report → Overall: every template email together (all templates and events, deleted templates too).
class OverallReport {
  OverallReport.fromJson(Map j)
      : sent = (j['sent'] as num).toInt(),
        sentWithButtons = (j['sentWithButtons'] as num).toInt(),
        clicks = (j['clicks'] as num).toInt(),
        clickedBy = (j['clickedBy'] as num).toInt(),
        days = [
          for (final d in j['days'] as List)
            (day: DateTime.parse(d['day'] as String), sent: (d['sent'] as num).toInt(), clicks: (d['clicks'] as num).toInt()),
        ],
        topButtons = [
          for (final b in j['topButtons'] as List)
            (
              label: b['label'] as String,
              template: b['template'] as String?,
              clicks: (b['clicks'] as num).toInt(),
              people: (b['people'] as num).toInt(),
            ),
        ],
        events = [
          for (final e in j['events'] as List? ?? [])
            (
              event: e['event'] as String?,
              sent: (e['sent'] as num).toInt(),
              sentWithButtons: (e['sentWithButtons'] as num).toInt(),
              clicks: (e['clicks'] as num).toInt(),
              clickedBy: (e['clickedBy'] as num).toInt(),
            ),
        ],
        recent = [
          for (final r in j['recent'] as List)
            (
              cardId: r['cardId'] as String,
              name: r['name'] as String?,
              email: r['email'] as String,
              label: r['label'] as String,
              template: r['template'] as String?,
              at: DateTime.parse(r['at'] as String).toLocal(),
            ),
        ];
  final int sent;

  /// Sent emails that had buttons: the click rate is out of these.
  final int sentWithButtons;
  final int clicks;
  final int clickedBy;

  /// The last 14 days, oldest first.
  final List<({DateTime day, int sent, int clicks})> days;
  final List<({String label, String? template, int clicks, int people})> topButtons;

  /// Per event the cards were saved under (null: no event), most clicks first.
  final List<({String? event, int sent, int sentWithButtons, int clicks, int clickedBy})> events;

  /// The latest clicks.
  final List<({String cardId, String? name, String email, String label, String? template, DateTime at})> recent;

  /// People who clicked, out of the emails sent with buttons (0–100), or null before any.
  int? get rate => sentWithButtons == 0 ? null : (clickedBy * 100 / sentWithButtons).round().clamp(0, 100);
}

/// Email templates → Clicks: one template's emails sent and its buttons' clicks.
class ClickReport {
  ClickReport.fromJson(Map j)
      : templateId = j['templateId'] as String,
        title = j['title'] as String,
        sent = (j['sent'] as num).toInt(),
        clickedBy = (j['clickedBy'] as num).toInt(),
        buttons = [
          for (final b in j['buttons'] as List)
            (
              label: b['label'] as String,
              url: b['url'] as String,
              clicks: (b['clicks'] as num).toInt(),
              people: (b['people'] as num).toInt(),
            ),
        ],
        people = [for (final p in j['people'] as List) ClickPerson.fromJson(p as Map)];
  final String templateId;
  final String title;

  /// Emails of this template that went out.
  final int sent;

  /// People who clicked any of its buttons.
  final int clickedBy;
  final List<({String label, String url, int clicks, int people})> buttons;

  /// Who clicked, latest first.
  final List<ClickPerson> people;
}

class ClickPerson {
  ClickPerson.fromJson(Map j)
      : cardId = j['cardId'] as String,
        name = j['name'] as String?,
        email = j['email'] as String,
        clicks = (j['clicks'] as num).toInt(),
        last = DateTime.parse(j['last'] as String).toLocal(),
        buttons = [
          for (final b in j['buttons'] as List)
            (label: b['label'] as String, clicks: (b['clicks'] as num).toInt(), last: DateTime.parse(b['last'] as String).toLocal()),
        ];
  final String cardId;
  final String? name;
  final String email;
  final int clicks;
  final DateTime last;
  final List<({String label, int clicks, DateTime last})> buttons;
}

class EmailSetup {
  EmailSetup.fromJson(Map j)
      : templates = [for (final t in j['templates'] as List) EmailTemplate.fromJson(t as Map)],
        gmail = (j['gmail'] as Map?)?['email'] as String?,
        accountKind = (j['account'] as Map?)?['kind'] as String? ?? ((j['gmail'] as Map?) != null ? 'gmail' : null),
        gmailAvailable = j['gmailAvailable'] as bool? ?? false,
        waitingForGmail = (j['waitingForGmail'] as num?)?.toInt() ?? 0,
        maxTemplates = ((j['limits'] as Map?)?['templates'] as num?)?.toInt() ?? 5,
        maxAttachments = ((j['limits'] as Map?)?['attachments'] as num?)?.toInt() ?? 5,
        maxAttachmentBytes = ((j['limits'] as Map?)?['attachmentBytes'] as num?)?.toInt() ?? 5 * 1024 * 1024,
        maxButtons = ((j['limits'] as Map?)?['buttons'] as num?)?.toInt() ?? 3;
  final List<EmailTemplate> templates;

  /// The sending account's address (Gmail or SMTP), or null.
  final String? gmail;

  /// 'gmail' or 'smtp' (an SMTP account is connected in the web portal), or null without an account.
  final String? accountKind;
  bool get isSmtp => accountKind == 'smtp';

  /// The server is set up for Gmail sending (the admin added Google's client secret).
  final bool gmailAvailable;
  final int waitingForGmail;
  final int maxTemplates;
  final int maxAttachments;
  final int maxAttachmentBytes;
  final int maxButtons;
}

class EmailApi {
  EmailApi(this.session);
  final Session session;

  Future<dynamic> _call(String method, String path, [Object? body, Duration timeout = const Duration(seconds: 30)]) async {
    final req = http.Request(method, await Api.uri(path))..headers['Authorization'] = 'Bearer ${session.token}';
    if (body != null) {
      req.headers['Content-Type'] = 'application/json';
      req.body = jsonEncode(body);
    }
    return Api.send(req, timeout);
  }

  Future<EmailSetup> setup() async => EmailSetup.fromJson(await _call('GET', '/email/templates') as Map);

  Future<EmailTemplate> save(EmailTemplate t, String tz) async {
    final json = t.id == null
        ? await _call('POST', '/email/templates', t.toJson(tz))
        : await _call('PUT', '/email/templates/${t.id}', t.toJson(tz));
    return EmailTemplate.fromJson((json as Map)['template'] as Map);
  }

  Future<void> delete(String id) => _call('DELETE', '/email/templates/$id');

  Future<EmailAttachment> attach(String templateId, String filename, String mime, List<int> bytes) async {
    final json = await _call(
      'POST',
      '/email/templates/$templateId/attachments',
      {'filename': filename, 'mime': mime, 'data': base64Encode(bytes)},
      const Duration(seconds: 120),
    ) as Map;
    final a = json['attachment'] as Map;
    return EmailAttachment(a['id'] as String, a['filename'] as String, (a['size'] as num).toInt());
  }

  Future<void> removeAttachment(String templateId, String id) => _call('DELETE', '/email/templates/$templateId/attachments/$id');

  /// Hands the server Google's one-time code; returns the Gmail address now connected.
  Future<String> connectGmail(String code) async {
    final json = await _call('POST', '/email/gmail', {'code': code}) as Map;
    return (json['gmail'] as Map)['email'] as String;
  }

  Future<void> disconnectGmail() => _call('DELETE', '/email/gmail');

  Future<List<SentEmail>> outbox() async {
    final json = await _call('GET', '/email/outbox') as Map;
    return [for (final e in json['emails'] as List) SentEmail.fromJson(e as Map)];
  }

  /// Every email sent (or waiting) for these cards.
  Future<List<SentEmail>> outboxFor(Iterable<String> cardIds) async {
    final json = await _call('GET', '/email/outbox?cards=${cardIds.join(',')}') as Map;
    return [for (final e in json['emails'] as List) SentEmail.fromJson(e as Map)];
  }

  /// Sends the template to the card's person now (from Gmail; or it waits for Gmail to be connected).
  Future<SentEmail> sendNow({required String cardId, required String templateId}) async {
    final json = await _call('POST', '/email/send', {'cardId': cardId, 'templateId': templateId}) as Map;
    return SentEmail.fromJson(json['email'] as Map);
  }

  /// Email templates → Clicks report: everything together, and per template. Days are counted in [tz].
  Future<({OverallReport? overall, List<ClickReport> templates})> report({String? tz}) async {
    final json = await _call('GET', '/email/report${tz == null ? '' : '?tz=${Uri.encodeComponent(tz)}'}') as Map;
    return (
      overall: json['overall'] == null ? null : OverallReport.fromJson(json['overall'] as Map),
      templates: [for (final t in json['templates'] as List) ClickReport.fromJson(t as Map)],
    );
  }

  Future<void> cancel(String id) => _call('DELETE', '/email/outbox/$id');
  Future<void> markSentByHand(String id) => _call('POST', '/email/outbox/$id');
}

/// For connecting Google Drive: also connects that account's Gmail for template emails (one Google screen), when the
/// server can send from Gmail and no sending address is chosen yet. Null (Drive only) otherwise or when offline.
Future<Future<void> Function(String serverCode)?> gmailWithDrive(Session session) async {
  try {
    final setup = await EmailApi(session).setup();
    if (!setup.gmailAvailable || setup.gmail != null) return null;
    return (code) async => EmailApi(session).connectGmail(code);
  } catch (_) {
    return null;
  }
}
