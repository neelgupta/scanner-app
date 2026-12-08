/// Email templates on the server (Profile → Email templates): up to 5, each sent from the user's Gmail to the people
/// whose cards they save, right away ("auto") or at a time of day. See web/lib/email.ts.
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
  }) : attachments = attachments ?? [];

  /// Null for a new one.
  String? id;
  String title;
  String subject;
  String body;
  bool active;

  /// Null: all events.
  String? event;

  /// 'auto' (right after the card is saved) or 'scheduled' (at [sendTime]).
  String mode;

  /// "HH:MM", 24 h.
  String? sendTime;
  List<EmailAttachment> attachments;

  bool get auto => mode == 'auto';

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
      );

  Map<String, dynamic> toJson(String tz) => {
        'title': title,
        'subject': subject,
        'body': body,
        'active': active,
        'event': event,
        'mode': mode,
        'sendTime': auto ? null : sendTime,
        'tz': tz,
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
        attachments = [for (final a in j['attachments'] as List? ?? []) a as String];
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
}

class EmailSetup {
  EmailSetup.fromJson(Map j)
      : templates = [for (final t in j['templates'] as List) EmailTemplate.fromJson(t as Map)],
        gmail = (j['gmail'] as Map?)?['email'] as String?,
        gmailAvailable = j['gmailAvailable'] as bool? ?? false,
        waitingForGmail = (j['waitingForGmail'] as num?)?.toInt() ?? 0,
        maxTemplates = ((j['limits'] as Map?)?['templates'] as num?)?.toInt() ?? 5,
        maxAttachments = ((j['limits'] as Map?)?['attachments'] as num?)?.toInt() ?? 5,
        maxAttachmentBytes = ((j['limits'] as Map?)?['attachmentBytes'] as num?)?.toInt() ?? 5 * 1024 * 1024;
  final List<EmailTemplate> templates;

  /// The connected Gmail address, or null.
  final String? gmail;

  /// The server is set up for Gmail sending (the admin added Google's client secret).
  final bool gmailAvailable;
  final int waitingForGmail;
  final int maxTemplates;
  final int maxAttachments;
  final int maxAttachmentBytes;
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
