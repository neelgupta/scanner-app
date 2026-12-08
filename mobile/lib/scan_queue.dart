/// Background scanning, for the Chat tab and the Scan screen's "Keep scanning" mode: photos are queued on the phone and read in batches (up to 3 at once) while
/// the user carries on. Each read card is saved (on our server, and in the user's Google Sheet when Drive is connected), with any notes
/// sent after it. The queue and its photos are kept on the phone, so they continue after the app is reopened.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

import 'api.dart';
import 'app_state.dart';
import 'google_account.dart';
import 'records.dart';
import 'user_sheet.dart';

enum QueueStatus { queued, reading, saving, failed }

enum ChatKind { photo, reply, note }

/// One message in the Chat tab, with when it happened: a photo you sent, the AI's reply with the card's details,
/// or a note you sent. Kept on the phone so the chat shows things in the order they happened (like WhatsApp).
class ChatEvent {
  ChatEvent({required this.kind, required this.at, this.queueId, this.cardId, this.key, this.text});

  final ChatKind kind;
  final DateTime at;

  /// The photo in the queue it's about (until it's saved, and after: the reply links it to the card).
  final String? queueId;

  /// The saved card it's about (its id on our server).
  final String? cardId;

  /// A card saved before cards had ids: "Date|Name".
  final String? key;

  /// A note's text.
  final String? text;

  Map<String, dynamic> toJson() => {
        'kind': kind.name,
        'at': at.toIso8601String(),
        'queueId': ?queueId,
        'cardId': ?cardId,
        'key': ?key,
        'text': ?text,
      };

  static ChatEvent fromJson(Map<String, dynamic> j) => ChatEvent(
        kind: ChatKind.values.byName(j['kind'] as String),
        at: DateTime.parse(j['at'] as String),
        queueId: j['queueId'] as String?,
        cardId: j['cardId'] as String?,
        key: j['key'] as String?,
        text: j['text'] as String?,
      );
}

/// "Date|Name": identifies a saved card that has no id.
String contactKey(Contact c) => '${c['Date']}|${c.title}';

class QueueItem {
  QueueItem({
    required this.id,
    required this.photoPath,
    required this.created,
    List<String>? notes,
    this.backPath,
    this.fromScan = false,
    this.event,
  }) : notes = notes ?? [];

  final String id;

  /// The card photo, copied into the app's own storage.
  final String photoPath;

  /// The back of the card, when it was taken too (Scan screen with Front + back).
  final String? backPath;

  /// Taken on the Scan screen ("Keep scanning"), not sent in the chat: saved with Source "Scan".
  final bool fromScan;
  final DateTime created;

  /// The event chosen when the card was sent ("Saving to"), saved with it even if the choice changes meanwhile.
  final String? event;

  /// Notes sent after this photo (typed or spoken). Optional.
  final List<String> notes;
  QueueStatus status = QueueStatus.queued;

  /// Why it failed, in words for the user.
  String? error;

  /// Out of scans: needs a plan before retrying.
  bool needsPlan = false;

  /// When it failed (the AI's "couldn't read" reply is shown then).
  DateTime? failedAt;

  Map<String, dynamic> toJson() => {'id': id, 'photo': photoPath, 'back': ?backPath, 'scan': fromScan, 'event': ?event,
        'created': created.toIso8601String(), 'notes': notes,
        'failed': status == QueueStatus.failed ? error : null, 'needsPlan': needsPlan,
        'failedAt': failedAt?.toIso8601String()};

  static QueueItem fromJson(Map<String, dynamic> j) {
    final item = QueueItem(
      id: j['id'] as String,
      photoPath: j['photo'] as String,
      created: DateTime.parse(j['created'] as String),
      notes: [for (final n in j['notes'] as List? ?? []) n as String],
      backPath: j['back'] as String?,
      fromScan: j['scan'] as bool? ?? false,
      event: j['event'] as String?,
    );
    if (j['failed'] != null) {
      item
        ..status = QueueStatus.failed
        ..error = j['failed'] as String
        ..needsPlan = j['needsPlan'] as bool? ?? false
        ..failedAt = DateTime.tryParse(j['failedAt'] as String? ?? '');
    }
    return item;
  }
}

class ScanQueue extends ChangeNotifier {
  ScanQueue(this._state);
  final AppState _state;

  /// Oldest first. Saved cards leave the queue (they're in the user's Sheet then).
  List<QueueItem> items = [];
  static const _batch = 3;
  int _running = 0;
  Directory? _dir;

  int get waiting => items.where((i) => i.status != QueueStatus.failed).length;
  int get failed => items.where((i) => i.status == QueueStatus.failed).length;

  Future<Directory> _folder() async {
    if (_dir != null) return _dir!;
    final base = await getApplicationDocumentsDirectory();
    final safe = _state.user.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    return _dir = await Directory('${base.path}/scan_queue/$safe').create(recursive: true);
  }

  Future<File> get _file async => File('${(await _folder()).path}/queue.json');
  Future<File> get _logFile async => File('${(await _folder()).path}/chat_log.json');

  /// What happened in the chat and when (oldest first).
  List<ChatEvent> log = [];

  void _log(ChatEvent e) {
    log.add(e);
    if (log.length > 3000) log = log.sublist(log.length - 3000);
    _persistLog();
  }

  Future<void> _persistLog() async {
    try {
      await (await _logFile).writeAsString(jsonEncode([for (final e in log) e.toJson()]));
    } catch (e) {
      debugPrint('Chat log: $e');
    }
  }

  /// The saved card a queued photo became, if it has been saved.
  String? cardIdFor(String queueId) =>
      log.where((e) => e.kind == ChatKind.reply && e.queueId == queueId).firstOrNull?.cardId;

  /// The log entry for a note to this card.
  ChatEvent _noteTo(Contact c, String text) =>
      ChatEvent(kind: ChatKind.note, at: DateTime.now(), cardId: c.cardId, key: c.cardId == null ? contactKey(c) : null, text: text);

  /// Loads what was waiting when the app was last closed, and carries on.
  Future<void> load() async {
    try {
      final f = await _file;
      if (await f.exists()) {
        final list = jsonDecode(await f.readAsString()) as List;
        items = [for (final j in list) QueueItem.fromJson(Map<String, dynamic>.from(j as Map))];
        items.removeWhere((i) => !File(i.photoPath).existsSync());
      }
      final lf = await _logFile;
      if (await lf.exists()) {
        final list = jsonDecode(await lf.readAsString()) as List;
        log = [for (final j in list) ChatEvent.fromJson(Map<String, dynamic>.from(j as Map))];
      }
    } catch (e) {
      debugPrint('Scan queue: $e');
    }
    notifyListeners();
    pump();
  }

  Future<void> _persist() async {
    try {
      await (await _file).writeAsString(jsonEncode([for (final i in items) i.toJson()]));
    } catch (e) {
      debugPrint('Scan queue: $e');
    }
  }

  /// Adds photos (each one is a card). Returns straight away; reading happens in the background.
  Future<void> add(List<String> photoPaths) async {
    final dir = await _folder();
    for (final path in photoPaths) {
      final id = '${DateTime.now().microsecondsSinceEpoch}';
      final copy = await File(path).copy('${dir.path}/$id.jpg');
      final now = DateTime.now();
      items.add(QueueItem(id: id, photoPath: copy.path, created: now, event: _state.currentEvent));
      _log(ChatEvent(kind: ChatKind.photo, at: now, queueId: id));
    }
    notifyListeners();
    await _persist();
    pump();
  }

  /// One card from the Scan screen ("Keep scanning"): the front and, if taken, the back. Returns straight away.
  Future<void> addCard(String front, {String? back}) async {
    final dir = await _folder();
    final id = '${DateTime.now().microsecondsSinceEpoch}';
    final copy = await File(front).copy('${dir.path}/$id.jpg');
    final backCopy = back == null ? null : await File(back).copy('${dir.path}/${id}_back.jpg');
    final now = DateTime.now();
    items.add(QueueItem(id: id, photoPath: copy.path, backPath: backCopy?.path, created: now, fromScan: true, event: _state.currentEvent));
    _log(ChatEvent(kind: ChatKind.photo, at: now, queueId: id));
    notifyListeners();
    await _persist();
    pump();
  }

  /// A note for the latest card: the newest one still in the queue, or else the newest saved contact.
  /// Returns who it went to, or null when there's no card yet.
  Future<String?> addNote(String text) async {
    final note = text.trim();
    if (note.isEmpty) return null;
    if (items.isNotEmpty) {
      await addNoteToItem(items.last, note);
      return 'the card you just sent';
    }
    final c = _state.contacts.where((c) => c.fromChat).firstOrNull;
    if (c == null) return null;
    await addNoteToContact(c, note);
    return c.title;
  }

  /// A reply on a card still in the queue: saved with it once it's read.
  Future<void> addNoteToItem(QueueItem item, String text) async {
    final note = _oneLine(text);
    if (note.isEmpty || !items.contains(item)) return;
    item.notes.add(note);
    _log(ChatEvent(kind: ChatKind.note, at: DateTime.now(), queueId: item.id, text: note));
    notifyListeners();
    await _persist();
  }

  /// A reply on a saved card: added to that contact's note in the Sheet.
  Future<void> addNoteToContact(Contact c, String text) async {
    final note = _oneLine(text);
    if (note.isEmpty) return;
    await _state.updateContact(c, {'Conversation Note': [if (c.note != null) c.note!, note].join('\n')});
    _log(_noteTo(c, note));
    notifyListeners();
  }

  /// Each note is one line of the contact's Conversation Note.
  static String _oneLine(String text) => text.trim().replaceAll(RegExp(r'\s*\n\s*'), ' ');

  void retry(QueueItem item) {
    item
      ..status = QueueStatus.queued
      ..error = null
      ..needsPlan = false
      ..failedAt = null;
    notifyListeners();
    _persist();
    pump();
  }

  Future<void> remove(QueueItem item) async {
    items.remove(item);
    notifyListeners();
    await _persist();
    await _deletePhotos(item);
  }

  Future<void> _deletePhotos(QueueItem item) async {
    for (final p in [item.photoPath, ?item.backPath]) {
      try {
        await File(p).delete();
      } catch (_) {}
    }
  }

  /// Starts reading queued cards, up to 3 at a time. Waits while the user is out of scans. Cards are saved on our
  /// server even without Google Drive (they go to the Sheet once it's connected).
  void pump() {
    if (items.any((i) => i.needsPlan && i.status == QueueStatus.failed)) return;
    while (_running < _batch) {
      final next = items.where((i) => i.status == QueueStatus.queued).firstOrNull;
      if (next == null) return;
      _running++;
      unawaited(_process(next).whenComplete(() {
        _running--;
        pump();
      }));
    }
  }

  Future<void> _process(QueueItem item) async {
    item.status = QueueStatus.reading;
    notifyListeners();
    try {
      final result = await Api.scanCard(_state.session, item.photoPath, backPath: item.backPath);
      _state.setPlan(result.plan);
      item.status = QueueStatus.saving;
      notifyListeners();
      final saved = await _state.saveCard(
        result.fields,
        frontPath: item.photoPath,
        backPath: item.backPath,
        note: item.notes.isEmpty ? null : item.notes.join('\n'),
        fromChat: !item.fromScan,
        scanId: result.cardId,
        event: item.event,
      );
      // Notes sent while it was being saved go onto the saved contact.
      final late = item.notes.join('\n');
      if (late.isNotEmpty && late != (saved.record['Conversation Note'] ?? '')) {
        try {
          await _state.updateContact(Contact(saved.record, 0), {'Conversation Note': late});
        } catch (_) {}
      }
      _log(ChatEvent(kind: ChatKind.reply, at: DateTime.now(), queueId: item.id, cardId: saved.record[cardIdColumn]));
      items.remove(item);
      await _persist();
      await _deletePhotos(item);
    } on PaymentRequired catch (e) {
      _fail(item, e.message, needsPlan: true);
    } on SessionExpired catch (e) {
      _fail(item, e.message);
    } on ApiException catch (e) {
      _fail(item, e.message);
    } on GoogleNotConnected catch (e) {
      _fail(item, e.message);
    } on GoogleApiException catch (e) {
      _fail(item, "Couldn't save to your Google Sheet: ${e.message}");
    } catch (e) {
      _fail(item, 'Something went wrong: $e');
    }
    notifyListeners();
  }

  void _fail(QueueItem item, String message, {bool needsPlan = false}) {
    item
      ..status = QueueStatus.failed
      ..error = message
      ..needsPlan = needsPlan
      ..failedAt = DateTime.now();
    _persist();
  }
}
