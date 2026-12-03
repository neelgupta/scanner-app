/// Everything the screens share: the login, the Google connection, the saved contacts,
/// events ("Saving to") and custom tags.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'google_account.dart';
import 'my_card.dart';
import 'records.dart';
import 'scan_queue.dart';
import 'scheduler.dart';
import 'user_sheet.dart';

class AppState extends ChangeNotifier {
  AppState(this.session);

  final Session session;
  final GoogleAccount google = GoogleAccount.instance;

  String get user => session.username;

  // ---------- Plan (free scans or a bought plan; kept on the server) ----------

  /// Null until the server has answered (or when offline): scanning is then allowed and the server decides.
  PlanStatus? plan;

  void setPlan(PlanStatus? p) {
    if (p == null) return;
    plan = p;
    notifyListeners();
  }

  /// The account as the server has it now: plan, full name, photo, email and mobile (an admin may have changed them).
  void setAccount(Account me) {
    if (me.plan != null) plan = me.plan;
    final name = (me.name?.trim().isEmpty ?? true) ? null : me.name!.trim();
    if (name != session.name || me.photoUrl != session.photoUrl || me.email != session.email || me.phone != session.phone) {
      session
        ..name = name
        ..photoUrl = me.photoUrl
        ..email = me.email
        ..phone = me.phone;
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
    await FollowUpScheduler.instance.init();
    scheduled = await FollowUpScheduler.instance.load(user);
    googleEmail = await google.restore(user);
    restoring = false;
    notifyListeners();
    if (connected) await reload();
    await queue.load();
  }

  Future<String> connectGoogle() async {
    final email = await google.connect(user);
    googleEmail = email;
    notifyListeners();
    await sheet.sheetId(); // find or create the user's sheet straight away
    await reload();
    queue.pump(); // cards waiting in the Chat queue can be saved now
    return email;
  }

  Future<void> disconnectGoogle() async {
    await google.disconnect(user);
    googleEmail = null;
    contacts = [];
    notifyListeners();
  }

  /// App logout: keeps the Google connection saved for this user's next login.
  void forgetGoogle() => google.forget();

  // ---------- Contacts ----------

  List<Contact> contacts = [];
  bool loading = false;
  String? loadError;

  int _reloadGen = 0;

  Future<void> reload() async {
    // Pull to refresh also picks up account changes (e.g. the admin renamed the user).
    unawaited(refreshAccount());
    if (!connected) return;
    // Several reloads can overlap (each background save starts one): only the newest one's result is used,
    // so a slower, older read can't put back an out-of-date list.
    final mine = ++_reloadGen;
    loading = true;
    notifyListeners();
    try {
      final list = await sheet.list();
      if (mine != _reloadGen) return;
      contacts = list;
      loadError = null;
    } catch (e) {
      if (mine == _reloadGen) loadError = '$e';
    } finally {
      if (mine == _reloadGen) {
        loading = false;
        notifyListeners();
      }
    }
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

  /// Saves a scanned card (photos to Drive, row to the sheet) and refreshes the list.
  Future<SaveResult> saveCard(
    Map<String, dynamic> fields, {
    required String frontPath,
    String? backPath,
    List<String> tags = const [],
    String? note,
  }) async {
    final name = [fields['name'], fields['business']]
        .whereType<String>()
        .where((s) => s.trim().isNotEmpty)
        .join(' - ')
        .replaceAll(RegExp(r'[\\/:*?"<>|]'), '');
    final date = DateTime.now().toIso8601String().substring(0, 10);
    final result = await sheet.save(
      fields,
      photo: await File(frontPath).readAsBytes(),
      backPhoto: backPath == null ? null : await File(backPath).readAsBytes(),
      photoName: '$date ${name.isEmpty ? 'card' : name}.jpg',
      event: currentEvent,
      tags: tags,
      note: note,
    );
    // Show it right away; the reload brings its sheet row number (needed for later updates).
    contacts = [Contact(result.record, 0), ...contacts];
    notifyListeners();
    reload();
    return result;
  }

  /// Changes cells of a saved card (Status, Tags, Conversation Note…) and updates the list.
  Future<Contact> updateContact(Contact contact, Map<String, String?> changes) async {
    var target = contact;
    if (target.row <= 0) {
      // Just saved: find its row first.
      await reload();
      target = contacts.firstWhere(
        (c) => c['Date'] == contact['Date'] && c.title == contact.title,
        orElse: () => throw StateError('Could not find this card in your sheet. Pull down to refresh.'),
      );
    }
    await sheet.update(target.row, changes);
    final updated = target.copyWith(changes);
    contacts = [for (final c in contacts) c.row == target.row ? updated : c];
    notifyListeners();
    return updated;
  }

  /// Deletes a saved card from the sheet (photos go to the Drive trash) and drops any scheduled follow-up.
  Future<void> deleteContact(Contact contact) async {
    var target = contact;
    if (target.row <= 0) {
      await reload();
      target = contacts.firstWhere(
        (c) => c['Date'] == contact['Date'] && c.title == contact.title,
        orElse: () => throw StateError('Could not find this card in your sheet. Pull down to refresh.'),
      );
    }
    await sheet.delete(target);
    final f = scheduledFor(target);
    if (f != null) scheduled = await FollowUpScheduler.instance.remove(user, f.id);
    // Rows below it moved up by one, so reload to get the new row numbers.
    contacts = contacts.where((c) => c.row != target.row).toList();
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

  // ---------- Events and tags (kept on this phone, per user) ----------

  List<String> events = [];
  String? currentEvent;
  List<String> customTags = [];
  MyCardInfo? myCard;

  List<String> get allTags => [...defaultTags, ...customTags.where((t) => !defaultTags.contains(t))];

  String _k(String name) => '$name|$user';

  Future<void> _loadPrefs() async {
    final p = await SharedPreferences.getInstance();
    events = p.getStringList(_k('events')) ?? [];
    currentEvent = p.getString(_k('event.current'));
    customTags = p.getStringList(_k('tags')) ?? [];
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
    if (e == null || e.isEmpty) {
      currentEvent = null;
      await p.remove(_k('event.current'));
    } else {
      currentEvent = e;
      events = [e, ...events.where((x) => x != e)].take(20).toList();
      await p.setString(_k('event.current'), e);
      await p.setStringList(_k('events'), events);
    }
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
}
