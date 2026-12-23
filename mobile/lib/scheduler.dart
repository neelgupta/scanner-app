/// Scheduled follow-ups: the message is saved on the phone, and at the chosen time a notification
/// ("3 follow-ups ready to send") opens the Follow-ups tab where each one is sent in one tap.
/// WhatsApp doesn't let apps send by themselves, so the user still taps Send.
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:timezone/data/latest_all.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;
import 'activity.dart';
import 'push.dart';
import 'reminders.dart';

class ScheduledFollowUp {
  ScheduledFollowUp({
    required this.id,
    required this.title,
    required this.contactDate,
    required this.channel,
    required this.to,
    required this.message,
    required this.at,
    this.subject,
  });

  final String id;

  /// Contact name (or business), and the card's Date — together they find the sheet row again.
  final String title;
  final String? contactDate;

  /// 'whatsapp' or 'email'; `to` is the phone number or email address.
  final String channel;
  final String to;
  final String? subject;
  final String message;
  final DateTime at;

  bool get isDue => !at.isAfter(DateTime.now());

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'contactDate': contactDate,
        'channel': channel,
        'to': to,
        'subject': subject,
        'message': message,
        'at': at.toIso8601String(),
      };

  static ScheduledFollowUp fromJson(Map<String, dynamic> j) => ScheduledFollowUp(
        id: j['id'] as String,
        title: j['title'] as String,
        contactDate: j['contactDate'] as String?,
        channel: j['channel'] as String,
        to: j['to'] as String,
        subject: j['subject'] as String?,
        message: j['message'] as String,
        at: DateTime.parse(j['at'] as String),
      );
}

/// A send-time choice on the Follow up screen.
class SendTime {
  const SendTime(this.label, this.at, {this.short});
  final String label;

  /// null = send now.
  final DateTime? at;

  /// For the button: "Schedule for 7 PM".
  final String? short;
}

String _hourLabel(DateTime d) {
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  final m = d.minute == 0 ? '' : ':${d.minute.toString().padLeft(2, '0')}';
  return '$h$m ${d.hour < 12 ? 'AM' : 'PM'}';
}

String timeLabel(DateTime d, [DateTime? now]) {
  final n = now ?? DateTime.now();
  final today = DateTime(n.year, n.month, n.day);
  final day = DateTime(d.year, d.month, d.day);
  final diff = day.difference(today).inDays;
  final dayLabel = switch (diff) {
    0 => 'Today',
    1 => 'Tomorrow',
    -1 => 'Yesterday',
    _ => '${d.day}/${d.month}',
  };
  return '$dayLabel at ${_hourLabel(d)}';
}

/// "Send now", the evening batch (7 PM today, or tomorrow once it's past 6:30 PM) and tomorrow 10 AM.
List<SendTime> sendTimes([DateTime? now]) {
  final n = now ?? DateTime.now();
  final today7 = DateTime(n.year, n.month, n.day, 19);
  final evening = n.isBefore(today7.subtract(const Duration(minutes: 30))) ? today7 : today7.add(const Duration(days: 1));
  final tomorrow10 = DateTime(n.year, n.month, n.day + 1, 10);
  return [
    const SendTime('Send now', null),
    SendTime('${timeLabel(evening, n)} (batch with others)', evening, short: _hourLabel(evening)),
    SendTime(timeLabel(tomorrow10, n), tomorrow10, short: 'tomorrow ${_hourLabel(tomorrow10)}'),
  ];
}

/// One notification per time slot (minute), so everyone scheduled for 7 PM shares one reminder.
int slotId(DateTime at) => (at.millisecondsSinceEpoch ~/ 60000) % 0x7fffffff;

/// Title and body of a slot's reminder.
(String, String) reminderText(List<ScheduledFollowUp> inSlot) {
  if (inSlot.length == 1) {
    final f = inSlot.single;
    return ('Follow up with ${f.title}', 'Your ${f.channel == 'email' ? 'email' : 'WhatsApp'} message is ready. Tap to send.');
  }
  final names = inSlot.map((f) => f.title).toList();
  final shown = names.take(3).join(', ');
  return (
    '${inSlot.length} follow-ups ready to send',
    names.length > 3 ? '$shown and ${names.length - 3} more' : shown,
  );
}

class FollowUpScheduler {
  FollowUpScheduler._();
  static final instance = FollowUpScheduler._();

  final _plugin = FlutterLocalNotificationsPlugin();
  bool _ready = false;

  /// Fires when the user taps a reminder: "followups", or `card:<key>` for a card's reminder.
  final opened = StreamController<String>.broadcast();

  /// Where a tapped notification goes. The app has one notification plugin and whoever set it up last gets every tap,
  /// so push.dart hands taps here too.
  static void routeTap(String? payload) {
    if (payload != null && (payload == 'followups' || payload.startsWith('card:'))) {
      instance.opened.add(payload);
    } else {
      Push.opened.add(payload);
    }
  }

  /// Set up notifications and the phone's time zone. Safe to call more than once.
  Future<void> init() async {
    if (_ready) return;
    try {
      tzdata.initializeTimeZones();
      final zone = await FlutterTimezone.getLocalTimezone();
      tz.setLocalLocation(tz.getLocation(zone.identifier));
    } catch (_) {
      // Unknown zone name: fall back to UTC offsets from DateTime, which TZDateTime.from handles.
    }
    try {
      await _plugin.initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('@mipmap/ic_launcher'),
          iOS: DarwinInitializationSettings(
            requestAlertPermission: false,
            requestBadgePermission: false,
            requestSoundPermission: false,
          ),
        ),
        onDidReceiveNotificationResponse: (r) => routeTap(r.payload),
      );
      final launch = await _plugin.getNotificationAppLaunchDetails();
      if (launch?.didNotificationLaunchApp ?? false) {
        // Let the app finish building first.
        final payload = launch!.notificationResponse?.payload;
        Future<void>.delayed(const Duration(milliseconds: 600), () => routeTap(payload));
      }
      _ready = true;
    } catch (_) {
      // No notification support (tests, unsupported platform): scheduling still saves the list.
    }
  }

  /// False only when the phone says notifications aren't allowed.
  Future<bool> _askPermission() async {
    try {
      final android = await _plugin
          .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
          ?.requestNotificationsPermission();
      final ios = await _plugin
          .resolvePlatformSpecificImplementation<IOSFlutterLocalNotificationsPlugin>()
          ?.requestPermissions(alert: true, badge: true, sound: true);
      return android != false && ios != false;
    } catch (_) {
      return true;
    }
  }

  // ---------- Reminders on cards ("Remind me" in the Chat) ----------

  String _remindersKey(String user) => 'reminders|$user';

  /// One per card; well above the follow-ups' slot ids (minutes since 1970).
  int _reminderId(String cardKey) => 0x40000000 + (cardKey.hashCode & 0x3fffffff);

  Future<Map<String, CardReminder>> loadReminders(String user) async {
    final raw = (await SharedPreferences.getInstance()).getString(_remindersKey(user));
    if (raw == null) return {};
    try {
      return {
        for (final j in jsonDecode(raw) as List)
          if (CardReminder.fromJson(Map<String, dynamic>.from(j as Map)) case final r) r.cardKey: r,
      };
    } catch (_) {
      return {};
    }
  }

  Future<void> _saveReminders(String user, Map<String, CardReminder> all) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_remindersKey(user), jsonEncode([for (final r in all.values) r.toJson()]));
  }

  /// Saves the reminder and schedules its notification. notify is false when the phone won't show one.
  Future<({Map<String, CardReminder> all, bool notify})> setReminder(String user, CardReminder r) async {
    Activity.action('reminder_set');
    var notify = await _askPermission();
    final all = {...await loadReminders(user), r.cardKey: r};
    await _saveReminders(user, all);
    try {
      await _plugin.cancel(id: _reminderId(r.cardKey));
      await _plugin.zonedSchedule(
        id: _reminderId(r.cardKey),
        title: 'Reminder: ${r.title}',
        body: r.note.isEmpty ? 'Time to follow up.' : r.note,
        payload: 'card:${r.cardKey}',
        scheduledDate: tz.TZDateTime.from(r.at, tz.local),
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails(
            'reminders',
            'Reminders',
            channelDescription: 'Reminders you set on a card',
            importance: Importance.high,
            priority: Priority.high,
          ),
          iOS: DarwinNotificationDetails(),
        ),
      );
    } catch (_) {
      notify = false;
    }
    return (all: all, notify: notify);
  }

  Future<Map<String, CardReminder>> removeReminder(String user, String cardKey) async {
    final all = await loadReminders(user)..remove(cardKey);
    await _saveReminders(user, all);
    try {
      await _plugin.cancel(id: _reminderId(cardKey));
    } catch (_) {}
    return all;
  }

  String _key(String user) => 'scheduled|$user';

  /// Forgets the user's scheduled follow-ups and their reminders (their account was deleted).
  Future<void> forgetAll(String user) async {
    final p = await SharedPreferences.getInstance();
    await p.remove(_key(user));
    await p.remove(_remindersKey(user));
    try {
      await _plugin.cancelAll();
    } catch (_) {}
  }

  Future<List<ScheduledFollowUp>> load(String user) async {
    final p = await SharedPreferences.getInstance();
    final raw = p.getString(_key(user));
    if (raw == null) return [];
    try {
      return [for (final j in jsonDecode(raw) as List) ScheduledFollowUp.fromJson(Map<String, dynamic>.from(j as Map))]
        ..sort((a, b) => a.at.compareTo(b.at));
    } catch (_) {
      return [];
    }
  }

  Future<void> _save(String user, List<ScheduledFollowUp> items) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_key(user), jsonEncode([for (final f in items) f.toJson()]));
  }

  /// Shows (or replaces, or removes) the reminder for one time slot.
  Future<void> _refreshSlot(List<ScheduledFollowUp> all, DateTime at) async {
    if (!_ready) return;
    final id = slotId(at);
    final inSlot = all.where((f) => slotId(f.at) == id).toList();
    try {
      await _plugin.cancel(id: id);
      if (inSlot.isEmpty || !at.isAfter(DateTime.now())) return;
      final (title, body) = reminderText(inSlot);
      await _plugin.zonedSchedule(
        id: id,
        title: title,
        body: body,
        payload: 'followups',
        scheduledDate: tz.TZDateTime.from(at, tz.local),
        // Inexact: may arrive a few minutes late, but needs no special "exact alarm" permission.
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails(
            'follow_ups',
            'Follow-up reminders',
            channelDescription: 'Reminds you when scheduled follow-up messages are ready to send',
            importance: Importance.high,
            priority: Priority.high,
          ),
          iOS: DarwinNotificationDetails(),
        ),
      );
    } catch (_) {}
  }

  Future<List<ScheduledFollowUp>> add(String user, ScheduledFollowUp item) async {
    Activity.action('followup_scheduled');
    await _askPermission();
    final all = [...await load(user), item]..sort((a, b) => a.at.compareTo(b.at));
    await _save(user, all);
    await _refreshSlot(all, item.at);
    return all;
  }

  Future<List<ScheduledFollowUp>> remove(String user, String id) async {
    final all = await load(user);
    final gone = all.where((f) => f.id == id).toList();
    final left = all.where((f) => f.id != id).toList();
    await _save(user, left);
    for (final g in gone) {
      await _refreshSlot(left, g.at);
    }
    return left;
  }
}
