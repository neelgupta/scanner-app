/// Everything the screens share: the login, the Google connection, the saved contacts,
/// events ("Saving to"), custom tags and the weekly goal.
library;

import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'google_account.dart';
import 'records.dart';
import 'user_sheet.dart';

class AppState extends ChangeNotifier {
  AppState(this.session);

  final Session session;
  final GoogleAccount google = GoogleAccount.instance;

  String get user => session.username;

  // ---------- Google ----------

  String? googleEmail;
  bool restoring = true;

  bool get connected => googleEmail != null;
  UserSheet get sheet => google.sheetFor(user);

  Future<void> start() async {
    await _loadPrefs();
    googleEmail = await google.restore(user);
    restoring = false;
    notifyListeners();
    if (connected) await reload();
  }

  Future<String> connectGoogle() async {
    final email = await google.connect(user);
    googleEmail = email;
    notifyListeners();
    await sheet.sheetId(); // find or create the user's sheet straight away
    await reload();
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

  Future<void> reload() async {
    if (!connected) return;
    loading = true;
    notifyListeners();
    try {
      contacts = await sheet.list();
      loadError = null;
    } catch (e) {
      loadError = '$e';
    } finally {
      loading = false;
      notifyListeners();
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
    final due = contacts.where((c) => c.isFollowUpDue).toList();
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

  // ---------- Events, tags, goal (kept on this phone, per user) ----------

  List<String> events = [];
  String? currentEvent;
  List<String> customTags = [];
  int weeklyGoal = 50;

  List<String> get allTags => [...defaultTags, ...customTags.where((t) => !defaultTags.contains(t))];

  String _k(String name) => '$name|$user';

  Future<void> _loadPrefs() async {
    final p = await SharedPreferences.getInstance();
    events = p.getStringList(_k('events')) ?? [];
    currentEvent = p.getString(_k('event.current'));
    customTags = p.getStringList(_k('tags')) ?? [];
    weeklyGoal = p.getInt(_k('goal')) ?? 50;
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

  Future<void> setWeeklyGoal(int goal) async {
    weeklyGoal = goal.clamp(1, 1000);
    final p = await SharedPreferences.getInstance();
    await p.setInt(_k('goal'), weeklyGoal);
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
