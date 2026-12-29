/// Everything the screens share: the login, the Google connection, the saved contacts,
/// events ("Saving to") and custom tags.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'email_api.dart';
import 'google_account.dart';
import 'my_card.dart';
import 'records.dart';
import 'reminders.dart';
import 'scan_queue.dart';
import 'scheduler.dart';
import 'user_sheet.dart';
import 'activity.dart';

class AppState extends ChangeNotifier {
  AppState(this.session);

  final Session session;
  final GoogleAccount google = GoogleAccount.instance;

  String get user => session.username;

  // ---------- Plan (free scans or a bought plan; kept on the server) ----------

  /// Null until the server has answered (or when offline): scanning is then allowed and the server decides.
  PlanStatus? plan;

  /// An unlimited account: the app shows nothing about plans, scan limits or payments.
  bool get unlimited => plan?.unlimited == true;

  void setPlan(PlanStatus? p) {
    if (p == null) return;
    plan = p;
    notifyListeners();
  }

  /// The account as the server has it now: plan, full name, photo, email and mobile (an admin may have changed them).
  void setAccount(Account me) {
    if (me.plan != null) plan = me.plan;
    final name = (me.name?.trim().isEmpty ?? true) ? null : me.name!.trim();
    if (name != session.name ||
        me.photoUrl != session.photoUrl ||
        me.email != session.email ||
        me.phone != session.phone ||
        me.appLink != session.appLink ||
        me.usernameAuto != session.usernameAuto ||
        me.loginName != session.loginName) {
      session
        ..name = name
        ..photoUrl = me.photoUrl
        ..email = me.email
        ..phone = me.phone
        ..appLink = me.appLink
        ..usernameAuto = me.usernameAuto
        ..loginName = me.loginName;
      session.save(); // so the next app start shows it too
    }
    notifyListeners();
  }

  /// After the user changed their own photo.
  void setPhoto(String? url) {
    session.photoUrl = url;
    session.save();
    notifyListeners();
  }

  /// Asks the server for the account again (pull to refresh). Offline or expired logins are left to the
  /// shell's check, which runs when the app opens or comes back.
  Future<void> refreshAccount() async {
    try {
      setAccount(await Api.checkSession(session));
    } catch (_) {}
  }

  // ---------- Google ----------

  String? googleEmail;
  bool restoring = true;

  bool get connected => googleEmail != null;
  UserSheet get sheet => google.sheetFor(user);

  /// The Chat tab's background scanning queue (see scan_queue.dart).
  late final ScanQueue queue = ScanQueue(this);

  Future<void> start() async {
    await _loadPrefs();
    unawaited(syncEvents());
    await FollowUpScheduler.instance.init();
    scheduled = await FollowUpScheduler.instance.load(user);
    reminders = await FollowUpScheduler.instance.loadReminders(user);
    googleEmail = await google.restore(user);
    restoring = false;
    notifyListeners();
    await reload();
    await queue.load();
    // Cards not in the Sheet yet aren't synced by themselves: the app asks first (see shouldAskToSync).
  }

  Future<String> connectGoogle() async {
    // One Google screen for Drive and Gmail (template emails), unless a sending address is already chosen.
    final email = await google.connect(user, withGmail: await gmailWithDrive(session));
    Activity.action('google_connected');
    googleEmail = email;
    driveNotice = null;
    // Shown as loading straight away: finding (or creating) the Sheet takes a few seconds.
    loading = true;
    notifyListeners();
    try {
      await sheet.sheetId(); // find or create the user's sheet straight away
    } finally {
      await reload();
    }
    // Cards saved before Drive was connected: the app asks whether to sync them (shouldAskToSync), not automatic.
    return email;
  }

  Future<void> disconnectGoogle() async {
    final drive = googleEmail;
    Activity.action('google_disconnected');
    await google.disconnect(user);
    // Disconnecting removes all of NoKard's access to that Google account, Gmail sending included: tell the server,
    // so template emails wait instead of failing. A different sending account stays connected.
    try {
      final api = EmailApi(session);
      final setup = await api.setup();
      if (drive != null && setup.gmail?.toLowerCase() == drive.toLowerCase()) await api.disconnectGmail();
    } catch (_) {}
    googleEmail = null;
    _sheetContacts = [];
    notifyListeners();
    // Every card is on our server too: show them from there (the Chat and Contacts stay as they were).
    await reload();
  }

  /// App logout: keeps the Google connection saved for this user's next login.
  void forgetGoogle() => google.forget();

  /// Deletes the account on the server (erasing its data there), then everything NoKard kept for it on this phone:
  /// scheduled follow-ups and their reminders, the scan queue and chat, cached card photos, saved settings, and
  /// NoKard's access to the Google account. The Google Sheet and Drive photos stay in the user's own Google account.
  /// Throws (and changes nothing on the phone) if the server couldn't delete it.
  Future<void> deleteAccount() async {
    await Api.deleteAccount(session);
    try {
      await google.disconnect(user);
    } catch (_) {}
    await FollowUpScheduler.instance.forgetAll(user);
    final safe = user.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    for (final dir in [
      () async => Directory('${(await getApplicationDocumentsDirectory()).path}/scan_queue/$safe'),
      () async => Directory('${(await getApplicationSupportDirectory()).path}/photo_cache/$safe'),
    ]) {
      try {
        final d = await dir();
        if (await d.exists()) await d.delete(recursive: true);
      } catch (_) {}
    }
    // Every saved setting except the server address (the login goes with them).
    final p = await SharedPreferences.getInstance();
    for (final k in p.getKeys().where((k) => k != 'backendUrl')) {
      await p.remove(k);
    }
  }

  // ---------- Contacts ----------
  //
  // Every saved card is kept on our server. Cards in the user's Google Sheet ("synced") are read from the Sheet;
  // cards not in it yet (saved before Google Drive was connected) come from the server until they're synced.

  List<Contact> _sheetContacts = [];

  /// Saved on our server only, not in the Google Sheet yet. Newest first.
  List<Contact> unsynced = [];

  /// Google Drive not connected: the cards that are in the user's Sheet, read from our server instead (every card
  /// is kept there, photos too), so the Chat and Contacts still show them. Empty while Drive is connected.
  List<Contact> _serverCopies = [];

  /// "Remind me" on cards, by [reminderKey].
  Map<String, CardReminder> reminders = {};

  /// Returns false when the phone won't show the notification (not allowed).
  Future<bool> setReminder(CardReminder r) async {
    final result = await FollowUpScheduler.instance.setReminder(session.username, r);
    reminders = result.all;
    notifyListeners();
    return result.notify;
  }

  Future<void> removeReminder(String cardKey) async {
    reminders = await FollowUpScheduler.instance.removeReminder(session.username, cardKey);
    notifyListeners();
  }

  /// All the user's cards, newest first.
  List<Contact> get contacts {
    final fromServer = [...unsynced, ..._serverCopies];
    if (fromServer.isEmpty) return _sheetContacts;
    // A card in both lists: changed while Drive wasn't connected (the Sheet's copy is out of date until it syncs),
    // or just synced (both the same). Show our server's copy.
    final onServer = {for (final c in fromServer) c.cardId};
    final all = [...fromServer, ..._sheetContacts.where((c) => c.cardId == null || !onServer.contains(c.cardId))];
    all.sort((a, b) => (b['Date'] ?? '').compareTo(a['Date'] ?? ''));
    return all;
  }

  bool loading = false;
  String? loadError;

  /// Why Google Drive was disconnected (shown on the Connect Google Drive panel until connected again).
  String? driveNotice;

  int _reloadGen = 0;

  static Contact _fromServer(ServerCard c) => Contact(
    {
      for (final col in columns) col: c.record[col],
      cardIdColumn: c.id,
      'Card': c.hasFront ? serverPhotoLink(c.id) : null,
      'Card Back': c.hasBack ? serverPhotoLink(c.id, back: true) : null,
    },
    0,
    synced: c.synced,
  );

  Future<void> reload() async {
    // Pull to refresh also picks up account changes (e.g. the admin renamed the user).
    unawaited(refreshAccount());
    // Several reloads can overlap (each background save starts one): only the newest one's result is used,
    // so a slower, older read can't put back an out-of-date list.
    final mine = ++_reloadGen;
    loading = true;
    notifyListeners();
    try {
      // With Drive: the Sheet, plus the cards not in it yet. Without: every card, from our server.
      final results = await Future.wait([
        Api.listCards(session, notSynced: connected).then((l) => [for (final c in l) _fromServer(c)]),
        connected ? sheet.list() : Future.value(<Contact>[]),
      ]);
      if (mine != _reloadGen) return;
      unsynced = results[0].where((c) => !c.synced).toList();
      _serverCopies = results[0].where((c) => c.synced).toList();
      _sheetContacts = results[1];
      loadError = null;
    } on GoogleApiException catch (e) {
      if (mine != _reloadGen) return;
      if (e.message == driveAccessMissing) {
        // Connected without Drive access: undo it, so Home shows Connect Google Drive again with the reason.
        await google.disconnect(user);
        googleEmail = null;
        _sheetContacts = [];
        driveNotice = e.message;
        loadError = null;
        try {
          final all = [for (final c in await Api.listCards(session)) _fromServer(c)];
          unsynced = all.where((c) => !c.synced).toList();
          _serverCopies = all.where((c) => c.synced).toList();
        } catch (_) {}
      } else {
        loadError = '$e';
      }
    } catch (e) {
      if (mine == _reloadGen) loadError = '$e';
    } finally {
      if (mine == _reloadGen) {
        loading = false;
        notifyListeners();
      }
    }
  }

  /// Card photos by link, for the whole app: one download per photo, however many places show it at once
  /// (chat bubble, quotes, reply bar, contact page). A failed download is forgotten, so it's tried again.
  final _photos = <String, Future<Uint8List>>{};
  final _photoBytes = <String, Uint8List>{};

  /// A photo already downloaded, to show at once (no loading frame).
  Uint8List? cachedPhoto(String link) => _photoBytes[link];

  /// A card's photo: from this phone's photo cache, else from Google Drive (or from our server for a card not
  /// synced yet), then kept in the cache so it's downloaded only once.
  Future<Uint8List> photo(String link) {
    final cached = _photos[link];
    if (cached != null) return cached;
    final f = _photoFromDiskOrNetwork(link);
    _photos[link] = f;
    f.then((b) => _photoBytes[link] = b, onError: (_) {
      if (identical(_photos[link], f)) _photos.remove(link);
    });
    return f;
  }

  Future<Uint8List> _photoFromDiskOrNetwork(String link) async {
    final file = await _photoFile(link);
    if (file != null) {
      try {
        if (await file.exists()) {
          final bytes = await file.readAsBytes();
          if (bytes.isNotEmpty) {
            unawaited(file.setLastModified(DateTime.now()).catchError((_) {})); // recently seen: kept longest
            return bytes;
          }
        }
      } catch (_) {} // unreadable: download it again
    }
    final Uint8List bytes;
    if (link.startsWith(serverPhotoPrefix)) {
      final ref = link.substring(serverPhotoPrefix.length);
      bytes = await Api.cardPhoto(session, ref.replaceFirst('#back', ''), back: ref.endsWith('#back'));
    } else {
      bytes = await sheet.photo(link);
    }
    if (file != null && bytes.isNotEmpty) {
      // Written under a temporary name, then renamed: a half-written file is never read as the photo.
      final tmp = File('${file.path}.part');
      unawaited(tmp.writeAsBytes(bytes, flush: true).then((t) => t.rename(file.path)).then((_) => _trimPhotoCache(), onError: (_) {}));
    }
    return bytes;
  }

  /// Card photos saved on this phone, one folder per user. A photo never changes once saved (a new photo is a new
  /// link), so a cached one is never out of date.
  Future<Directory?>? _photoDir;
  Future<Directory?> _photoFolder() => _photoDir ??= () async {
        try {
          final base = await getApplicationSupportDirectory();
          final safe = user.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
          return await Directory('${base.path}/photo_cache/$safe').create(recursive: true);
        } catch (_) {
          return null; // no cache: photos still load, just from the network each time
        }
      }();

  Future<File?> _photoFile(String link) async {
    final dir = await _photoFolder();
    if (dir == null) return null;
    // FNV-1a hash of the link as the file name (links are long and full of characters a file name can't have).
    var h = 0xcbf29ce484222325;
    for (final c in utf8.encode(link)) {
      h = (h ^ c) * 0x100000001b3;
    }
    return File('${dir.path}/${h.toUnsigned(64).toRadixString(16)}.img');
  }

  /// The photo cache is kept under ~300 MB: past that, the photos seen longest ago go first.
  static const _photoCacheBytes = 300 * 1024 * 1024;
  bool _trimming = false;
  int _photoWrites = 0;

  Future<void> _trimPhotoCache() async {
    if (_trimming || _photoWrites++ % 20 != 0) return; // checked on the first new photo, then every 20th
    _trimming = true;
    try {
      final dir = await _photoFolder();
      if (dir == null) return;
      final files = <(File, FileStat)>[
        await for (final e in dir.list())
          if (e is File && e.path.endsWith('.img')) (e, await e.stat()),
      ];
      var total = files.fold<int>(0, (n, f) => n + f.$2.size);
      if (total <= _photoCacheBytes) return;
      files.sort((a, b) => a.$2.modified.compareTo(b.$2.modified));
      for (final (file, stat) in files) {
        if (total <= _photoCacheBytes * 0.8) break;
        try {
          await file.delete();
          total -= stat.size;
        } catch (_) {}
      }
    } catch (_) {
    } finally {
      _trimming = false;
    }
  }

  // ---------- Syncing to Google Drive ----------

  bool syncing = false;

  /// Cards the user answered "Not now" to (by card id): not asked about again. "Sync now" still syncs them.
  Set<String> _syncDeclined = {};

  /// Cards deleted while Google Drive wasn't connected (by card id): their rows still need to go from the Sheet.
  /// Kept on this phone.
  Set<String> _sheetDeletes = {};
  int get sheetDeletes => _sheetDeletes.length;

  Future<void> _setSheetDeletes(Set<String> ids) async {
    _sheetDeletes = ids;
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_k('sheet.deletes'), ids.toList());
  }

  /// What the next sync does: cards to add to (or update in) the Sheet, and deleted cards to take out of it.
  int get toSync => unsynced.length + _sheetDeletes.length;

  /// Drive is connected and there's something to sync the user hasn't been asked about: the app asks whether to
  /// sync (never automatic).
  bool get shouldAskToSync =>
      connected &&
      !syncing &&
      !loading &&
      (unsynced.any((c) => c.cardId != null && !_syncDeclined.contains(c.cardId)) ||
          _sheetDeletes.any((id) => !_syncDeclined.contains(id)));

  /// "Not now": these cards stay in NoKard only, until the user syncs them.
  Future<void> declineSync() async {
    _syncDeclined = {..._syncDeclined, ...unsynced.map((c) => c.cardId).whereType<String>(), ..._sheetDeletes};
    notifyListeners();
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_k('sync.declined'), _syncDeclined.toList());
  }

  /// Puts the cards saved before Google Drive was connected into the user's Sheet (photos to Drive) and marks them
  /// synced on the server. Returns how many were synced. Stops at the first Google error (tried again next time).
  Future<int> syncToDrive() async {
    if (syncing || !connected) return 0;
    syncing = true;
    notifyListeners();
    var done = 0;
    try {
      final seen = <String>{};
      // Cards saved while this runs are picked up by the next round.
      while (true) {
        final pending = (await Api.listCards(session, notSynced: true)).where((c) => seen.add(c.id)).toList();
        if (pending.isEmpty) break;
        // Already in the Sheet: changed while Drive wasn't connected (or synced before, but marking it on the server
        // failed). Its row gets the cells that differ.
        final inSheet = {for (final c in _sheetContacts) if (c.cardId != null && c.row > 0) c.cardId!: c};
        for (final card in pending.reversed) {
          // Oldest first, so the Sheet keeps the order they were saved in.
          final row = inSheet[card.id];
          if (row != null) {
            final changes = {
              for (final col in columns)
                if (!linkColumns.containsKey(col) && col != cardIdColumn && (card.record[col] ?? '') != (row.record[col] ?? ''))
                  col: card.record[col],
            };
            if (changes.isNotEmpty) await sheet.update(row.row, changes);
          } else {
            final front = card.hasFront ? await photo('$serverPhotoPrefix${card.id}') : null;
            final back = card.hasBack ? await photo('$serverPhotoPrefix${card.id}#back') : null;
            final record = {for (final col in columns) col: card.record[col], cardIdColumn: card.id};
            await sheet.saveRecord(record, photo: front, backPhoto: back, photoName: _photoName(record));
          }
          await Api.updateCard(session, card.id, synced: true);
          unsynced = unsynced.where((c) => c.cardId != card.id).toList();
          done++;
          notifyListeners();
        }
      }
      // Cards deleted while Drive wasn't connected: their rows go (photos to the Drive trash). One at a time, each
      // with fresh row numbers (the rows below move up).
      for (final id in _sheetDeletes.toList()) {
        final row = (await sheet.list()).where((c) => c.cardId == id && c.row > 0).firstOrNull;
        if (row != null) await sheet.delete(row);
        await _setSheetDeletes(_sheetDeletes.where((x) => x != id).toSet());
        done++;
        notifyListeners();
      }
    } finally {
      syncing = false;
      notifyListeners();
      if (done > 0) unawaited(reload());
      queue.pump();
    }
    return done;
  }

  static String _photoName(SavedRecord r) {
    final name = [
      r['Name'],
      r['Business'],
    ].whereType<String>().where((s) => s.trim().isNotEmpty).join(' - ').replaceAll(RegExp(r'[\\/:*?"<>|]'), '');
    final date = (r['Date'] ?? DateTime.now().toIso8601String()).substring(0, 10);
    return '$date ${name.isEmpty ? 'card' : name}.jpg';
  }

  int get savedToday {
    final now = DateTime.now();
    return contacts.where((c) {
      final d = c.date;
      return d != null && d.year == now.year && d.month == now.month && d.day == now.day;
    }).length;
  }

  int get savedThisWeek {
    final now = DateTime.now();
    final monday = DateTime(now.year, now.month, now.day).subtract(Duration(days: now.weekday - 1));
    return contacts.where((c) => c.date != null && !c.date!.isBefore(monday)).length;
  }

  List<Contact> get dueFollowUps {
    // Contacts with a scheduled message are listed under Scheduled instead.
    final due = contacts.where((c) => c.isFollowUpDue && scheduledFor(c) == null).toList();
    // Hot first, then newest.
    due.sort((a, b) {
      if (a.isHot != b.isHot) return a.isHot ? -1 : 1;
      return (b['Date'] ?? '').compareTo(a['Date'] ?? '');
    });
    return due;
  }

  /// Saves a scanned card: always on our server first, then (with Google Drive connected) photos to Drive and a row
  /// in the Sheet. Without Drive, or if Google fails, it stays "not synced" and goes to the Sheet later.
  Future<SaveResult> saveCard(
    Map<String, dynamic> fields, {
    required String frontPath,
    String? backPath,
    List<String> tags = const [],
    String? note,
    bool fromChat = false,
    String? scanId,
    String? event = _currentEvent,
  }) async {
    final base = {
      // The event the card was sent with (background queue), or else the one chosen now.
      ...buildRecord(fields, null, event: identical(event, _currentEvent) ? currentEvent : event, tags: tags, note: note),
      'Source': fromChat ? 'Chat' : 'Scan',
    };
    final id = await Api.createCard(session, base, frontPath: frontPath, backPath: backPath, scanId: scanId);
    final record = <String, String?>{...base, cardIdColumn: id};

    String? warning;
    if (connected && !syncing) {
      try {
        final result = await sheet.saveRecord(
          record,
          photo: await File(frontPath).readAsBytes(),
          backPhoto: backPath == null ? null : await File(backPath).readAsBytes(),
          photoName: _photoName(record),
        );
        try {
          await Api.updateCard(session, id, synced: true);
        } catch (_) {
          // Marked next time it syncs (it's found in the Sheet then).
        }
        // Show it right away; the reload brings its sheet row number (needed for later updates).
        _sheetContacts = [Contact(result.record, 0), ..._sheetContacts];
        notifyListeners();
        unawaited(reload());
        return result;
      } on GoogleNotConnected catch (e) {
        warning = 'Saved. ${e.message}';
      } on GoogleApiException catch (e) {
        warning = "Saved, but not in your Google Sheet yet (${e.message}). It'll sync later.";
      }
    }
    warning ??= 'Saved. Connect Google Drive to sync it to your Sheet.';
    unsynced = [
      _fromServer(ServerCard(id: id, record: record, synced: false, hasFront: true, hasBack: backPath != null)),
      ...unsynced,
    ];
    notifyListeners();
    return SaveResult(record, warning);
  }

  /// The current copy of a contact in the list (it may have been reloaded since the screen got it).
  Contact _current(Contact contact) => contacts.where((c) => c.sameAs(contact)).firstOrNull ?? contact;

  /// Changes cells of a saved card (Status, Tags, Conversation Note…) and updates the list.
  Future<Contact> updateContact(Contact contact, Map<String, String?> changes) async {
    var target = _current(contact);
    // Not in the Sheet yet: the change is made on our server, and goes to the Sheet when the card syncs.
    if (!target.synced) {
      await Api.updateCard(session, target.cardId!, record: changes);
      final updated = target.copyWith(changes);
      unsynced = [for (final c in unsynced) c.sameAs(target) ? updated : c];
      notifyListeners();
      return updated;
    }
    // In the Sheet, but Drive isn't connected: changed on our server and marked not synced, so the next sync
    // updates its row in the Sheet.
    if (!connected) {
      await Api.updateCard(session, target.cardId!, record: changes, synced: false);
      final updated = Contact({...target.record, ...changes}, 0, synced: false);
      _serverCopies = _serverCopies.where((c) => !c.sameAs(target)).toList();
      unsynced = [updated, ...unsynced.where((c) => !c.sameAs(target))];
      notifyListeners();
      return updated;
    }
    if (target.row <= 0) {
      // Just saved: find its row first.
      await reload();
      target = contacts.firstWhere(
        (c) =>
            c.synced && c.row > 0 && (c.sameAs(contact) || (c['Date'] == contact['Date'] && c.title == contact.title)),
        orElse: () => throw StateError('Could not find this card in your sheet. Pull down to refresh.'),
      );
    }
    await sheet.update(target.row, changes);
    final id = target.cardId;
    if (id != null) unawaited(Api.updateCard(session, id, record: changes).catchError((_) {}));
    final updated = target.copyWith(changes);
    _sheetContacts = [for (final c in _sheetContacts) c.row == target.row ? updated : c];
    notifyListeners();
    return updated;
  }

  /// Deletes a saved card from the sheet (photos go to the Drive trash) and drops any scheduled follow-up and reminder.
  /// On our server it's only hidden (the data stays).
  Future<void> deleteContact(Contact contact) async {
    var target = _current(contact);
    final f = scheduledFor(target);
    final reminder = reminderKey(target);
    if (reminders.containsKey(reminder)) await removeReminder(reminder);
    if (!target.synced || !connected) {
      await Api.deleteCard(session, target.cardId!);
      // In the Sheet, but Drive isn't connected: its row is removed from the Sheet at the next sync.
      if (target.synced) await _setSheetDeletes({..._sheetDeletes, target.cardId!});
      unsynced = unsynced.where((c) => !c.sameAs(target)).toList();
      _serverCopies = _serverCopies.where((c) => !c.sameAs(target)).toList();
      if (f != null) scheduled = await FollowUpScheduler.instance.remove(user, f.id);
      notifyListeners();
      return;
    }
    if (target.row <= 0) {
      await reload();
      target = contacts.firstWhere(
        (c) =>
            c.synced && c.row > 0 && (c.sameAs(contact) || (c['Date'] == contact['Date'] && c.title == contact.title)),
        orElse: () => throw StateError('Could not find this card in your sheet. Pull down to refresh.'),
      );
    }
    await sheet.delete(target);
    final id = target.cardId;
    if (id != null) unawaited(Api.deleteCard(session, id).catchError((_) {}));
    if (f != null) scheduled = await FollowUpScheduler.instance.remove(user, f.id);
    // Rows below it moved up by one, so reload to get the new row numbers.
    _sheetContacts = _sheetContacts.where((c) => c.row != target.row).toList();
    notifyListeners();
    await reload();
  }

  // ---------- Scheduled follow-ups (kept on this phone) ----------

  List<ScheduledFollowUp> scheduled = [];

  ScheduledFollowUp? scheduledFor(Contact c) {
    for (final f in scheduled) {
      if (f.title == c.title && f.contactDate == c['Date']) return f;
    }
    return null;
  }

  Contact? contactFor(ScheduledFollowUp f) {
    for (final c in contacts) {
      if (f.title == c.title && f.contactDate == c['Date']) return c;
    }
    return null;
  }

  Future<void> scheduleFollowUp(ScheduledFollowUp item) async {
    // One scheduled message per contact: a new one replaces the old.
    for (final old in scheduled.where((f) => f.title == item.title && f.contactDate == item.contactDate).toList()) {
      scheduled = await FollowUpScheduler.instance.remove(user, old.id);
    }
    scheduled = await FollowUpScheduler.instance.add(user, item);
    notifyListeners();
  }

  Future<void> cancelScheduled(ScheduledFollowUp item) async {
    scheduled = await FollowUpScheduler.instance.remove(user, item.id);
    notifyListeners();
  }

  /// After the user sent a scheduled message: drop it and mark the contact Followed up.
  Future<void> scheduledSent(ScheduledFollowUp item) async {
    scheduled = await FollowUpScheduler.instance.remove(user, item.id);
    notifyListeners();
    final c = contactFor(item);
    if (c != null && c.isFollowUpDue) await updateContact(c, {'Status': 'Followed up'});
  }

  // ---------- Events and tags ----------
  //
  // Events are kept on our server (so they survive a reinstall and are the same on every phone), with a copy here for
  // when the phone is offline. So is the event chosen now ("Saving to"): the same on every phone. The tags and My card
  // are kept on this phone, per user.

  List<String> events = [];
  String? currentEvent;

  /// The events with a visitor form. Kept on the phone too, so the QR code shows without the internet.
  List<EventForm> eventForms = [];
  EventForm? formFor(String? event) => eventForms.where((f) => f.name == event).firstOrNull;

  /// saveCard's default: the event chosen now.
  static const _currentEvent = '\u0000current';
  List<String> customTags = [];
  MyCardInfo? myCard;

  List<String> get allTags => [...defaultTags, ...customTags.where((t) => !defaultTags.contains(t))];

  String _k(String name) => '$name|$user';

  Future<void> _loadPrefs() async {
    final p = await SharedPreferences.getInstance();
    events = p.getStringList(_k('events')) ?? [];
    currentEvent = p.getString(_k('event.current'));
    try {
      final raw = p.getString(_k('events.forms'));
      eventForms = [for (final f in raw == null ? [] : jsonDecode(raw) as List) EventForm.fromJson(f as Map)];
    } catch (_) {}
    // Never sent (chosen before it was kept on the server): send it, unless there's none.
    _currentEventUnsent = p.getBool(_k('event.current.unsent')) ?? currentEvent != null;
    // Events made on this phone the server may not have yet. Never kept (an older app): all of them, once.
    _eventsUnsent = (p.getStringList(_k('events.unsent')) ?? events).toSet();
    customTags = p.getStringList(_k('tags')) ?? [];
    _syncDeclined = (p.getStringList(_k('sync.declined')) ?? []).toSet();
    _sheetDeletes = (p.getStringList(_k('sheet.deletes')) ?? []).toSet();
    try {
      final raw = p.getString(_k('mycard'));
      myCard = raw == null ? null : MyCardInfo.fromJson(Map<String, dynamic>.from(jsonDecode(raw) as Map));
    } catch (_) {
      myCard = null;
    }
  }

  Future<void> setEvent(String? event) async {
    final p = await SharedPreferences.getInstance();
    final e = event?.trim();
    _eventChoice++;
    if (e == null || e.isEmpty) {
      currentEvent = null;
      await p.remove(_k('event.current'));
    } else {
      currentEvent = e;
      events = [e, ...events.where((x) => x != e)].take(_maxEvents).toList();
      await p.setString(_k('event.current'), e);
      await p.setStringList(_k('events'), events);
      await _setEventsUnsent({..._eventsUnsent, e});
    }
    notifyListeners();
    await _markCurrentEventUnsent(true);
    // Offline: it's sent the next time the app opens or comes back (syncEvents).
    await _sendCurrentEvent();
  }

  static const _maxEvents = 100;

  /// The current event was changed on this phone and the server doesn't have it yet.
  bool _currentEventUnsent = false;

  /// Counts the user's choices, so an answer from the server that left before the latest one doesn't undo it.
  int _eventChoice = 0;

  Future<void> _markCurrentEventUnsent(bool unsent) async {
    _currentEventUnsent = unsent;
    final p = await SharedPreferences.getInstance();
    await p.setBool(_k('event.current.unsent'), unsent);
  }

  /// Sends this phone's current event (or "No event") to the server, and takes its list back.
  Future<void> _sendCurrentEvent() async {
    final choice = _eventChoice;
    try {
      final r = await Api.setCurrentEvent(session, currentEvent);
      if (choice != _eventChoice) return; // chosen again meanwhile: that one is being sent
      await _markCurrentEventUnsent(false);
      if (currentEvent != null) await _setEventsUnsent(_eventsUnsent.difference({currentEvent}));
      await _setEvents(r);
    } catch (_) {}
  }

  /// Takes the server's events and current event, sending it any events made on this phone that it doesn't have
  /// (made offline, or before events were kept on the server) and the current event if it was changed here offline.
  /// Runs when the app opens and when it comes back, so a choice made on another phone shows here.
  Future<void> syncEvents() async {
    if (_syncingEvents) return;
    _syncingEvents = true;
    final choice = _eventChoice;
    try {
      var server = await Api.events(session);
      // Only events made here and not sent yet: one missing from the server for another reason was renamed or
      // deleted (maybe on another phone), and mustn't come back.
      final missing = events.where((e) => _eventsUnsent.contains(e) && !server.events.contains(e)).toList();
      // Oldest first, so the server keeps this phone's order.
      for (final e in missing.reversed) {
        server = await Api.useEvent(session, e);
      }
      await _setEventsUnsent({});
      if (choice != _eventChoice) return; // the user picked one meanwhile: setEvent sends it
      if (_currentEventUnsent) {
        await _sendCurrentEvent();
        return;
      }
      if (server.current != currentEvent) {
        currentEvent = server.current;
        final p = await SharedPreferences.getInstance();
        server.current == null ? await p.remove(_k('event.current')) : await p.setString(_k('event.current'), server.current!);
      }
      await _setEvents(server);
    } catch (_) {
      // Offline or an older server: what's on this phone is used.
    } finally {
      _syncingEvents = false;
    }
  }

  bool _syncingEvents = false;

  Set<String> _eventsUnsent = {};

  Future<void> _setEventsUnsent(Set<String> names) async {
    _eventsUnsent = names;
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_k('events.unsent'), names.toList());
  }

  /// Takes the server's answer to a rename or delete: its list and current event.
  Future<void> _takeEvents(EventList r) async {
    if (r.current != currentEvent) {
      currentEvent = r.current;
      final p = await SharedPreferences.getInstance();
      r.current == null ? await p.remove(_k('event.current')) : await p.setString(_k('event.current'), r.current!);
    }
    await _setEvents(r);
  }

  /// Renames an event, and the cards saved under it (in the Sheet and on our server). Needs the internet.
  /// Returns how many cards were renamed.
  Future<int> renameEvent(String from, String to) async {
    final name = to.trim();
    if (name.isEmpty || name == from) return 0;
    _eventChoice++; // an older answer from the server mustn't bring the old name back
    await _setEventsUnsent(_eventsUnsent.difference({from}));
    await _takeEvents(await Api.renameEvent(session, from, name));
    var renamed = 0;
    for (final c in contacts.where((c) => c.event?.trim() == from).toList()) {
      await updateContact(c, {'Event': name});
      renamed++;
    }
    return renamed;
  }

  /// Takes an event out of the list. Cards saved under it keep it. If it was the one chosen, new cards get none.
  Future<void> deleteEvent(String name) async {
    _eventChoice++;
    await _setEventsUnsent(_eventsUnsent.difference({name}));
    await _takeEvents(await Api.deleteEvent(session, name));
  }

  /// Saves an event's visitor form and chooses the event. Needs the internet.
  Future<void> saveEventForm(String name, List<FormFieldSpec> fields) async {
    await _setEvents(await Api.saveEventForm(session, name, fields));
    await setEvent(name);
  }

  Future<void> _setEvents(EventList r) async {
    events = r.events.take(_maxEvents).toList();
    eventForms = r.forms;
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_k('events'), events);
    await p.setString(_k('events.forms'), jsonEncode([for (final f in eventForms) f.toJson()]));
    notifyListeners();
  }

  Future<void> addTag(String tag) async {
    final t = tag.trim();
    if (t.isEmpty || allTags.contains(t)) return;
    customTags = [...customTags, t];
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_k('tags'), customTags);
    notifyListeners();
  }

  Future<void> setMyCard(MyCardInfo card) async {
    myCard = card;
    final p = await SharedPreferences.getInstance();
    await p.setString(_k('mycard'), jsonEncode(card.toJson()));
    notifyListeners();
  }
}

/// Makes the AppState available to every screen: `AppScope.of(context)`.
class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child}) : super(notifier: state);

  static AppState of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;

  /// Without rebuilding when it changes (for button handlers).
  static AppState read(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()!.notifier!;

  /// Like [read], or null where there is no AppScope (the login screens).
  static AppState? maybeRead(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()?.notifier;
}
