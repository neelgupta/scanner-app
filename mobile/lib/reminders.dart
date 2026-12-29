/// "Remind me" on a card in the Chat: a date and time, a notification on the phone, and (Android) the same event
/// added to the phone's calendar. The calendar app opens filled in, so no calendar permission is needed.
library;

import 'app_icons.dart';
import 'dart:io' show Platform;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'records.dart';
import 'ui.dart';

class CardReminder {
  CardReminder({required this.cardKey, required this.title, required this.at, this.note = ''});

  /// Which card: see [reminderKey].
  final String cardKey;
  final String title;
  final DateTime at;
  final String note;

  Map<String, dynamic> toJson() => {'cardKey': cardKey, 'title': title, 'at': at.toIso8601String(), 'note': note};

  static CardReminder fromJson(Map<String, dynamic> j) => CardReminder(
        cardKey: j['cardKey'] as String,
        title: j['title'] as String,
        at: DateTime.parse(j['at'] as String),
        note: j['note'] as String? ?? '',
      );
}

/// A card's identity for its reminder: its server id, or (older cards) when it was saved and the name.
String reminderKey(Contact c) => c.cardId ?? '${c['Date']}|${c.title}';

const _weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// "Mon, 4 Jan, 10:00 AM".
String reminderLabel(DateTime d) {
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  final year = d.year == DateTime.now().year ? '' : ' ${d.year}';
  return '${_weekdays[d.weekday - 1]}, ${d.day} ${_months[d.month - 1]}$year, $h:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'AM' : 'PM'}';
}

const _calendar = MethodChannel('nokard/calendar');

bool get canAddToCalendar => Platform.isAndroid;

/// Opens the calendar app's New event screen, filled in. False when the phone has no calendar app.
Future<bool> addToCalendar(CardReminder r) async {
  try {
    return await _calendar.invokeMethod<bool>('insert', {
          'title': 'Follow up: ${r.title}',
          'description': r.note,
          'start': r.at.millisecondsSinceEpoch,
          'end': r.at.add(const Duration(minutes: 30)).millisecondsSinceEpoch,
        }) ??
        false;
  } on PlatformException {
    return false;
  } on MissingPluginException {
    return false;
  }
}

/// What the reminder sheet was closed with: a time to set, or [remove].
typedef ReminderChoice = ({DateTime? at, String note, bool calendar, bool remove});

Future<ReminderChoice?> askReminder(BuildContext context, {required String title, CardReminder? current}) =>
    showModalBottomSheet<ReminderChoice>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ReminderSheet(title: title, current: current),
    );

class _ReminderSheet extends StatefulWidget {
  const _ReminderSheet({required this.title, this.current});
  final String title;
  final CardReminder? current;

  @override
  State<_ReminderSheet> createState() => _ReminderSheetState();
}

class _ReminderSheetState extends State<_ReminderSheet> {
  late final _note = TextEditingController(text: widget.current?.note ?? '');
  late DateTime? _at = widget.current?.at;
  bool _calendarToo = canAddToCalendar;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  List<(String, DateTime)> get _quick {
    final n = DateTime.now();
    final daysToMonday = (DateTime.monday - n.weekday + 7) % 7;
    return [
      ('In 1 hour', n.add(const Duration(hours: 1))),
      ('Tomorrow 10 AM', DateTime(n.year, n.month, n.day + 1, 10)),
      ('Next Monday 10 AM', DateTime(n.year, n.month, n.day + (daysToMonday == 0 ? 7 : daysToMonday), 10)),
    ];
  }

  Future<void> _pick() async {
    final now = DateTime.now();
    final start = _at != null && _at!.isAfter(now) ? _at! : now.add(const Duration(days: 1));
    final date = await showDatePicker(context: context, initialDate: start, firstDate: now, lastDate: DateTime(now.year + 3));
    if (date == null || !mounted) return;
    final time = await pickTime(context, TimeOfDay.fromDateTime(_at ?? DateTime(0, 1, 1, 10)));
    if (time == null || !mounted) return;
    setState(() => (_at = DateTime(date.year, date.month, date.day, time.hour, time.minute), _error = null));
  }

  void _set() {
    final at = _at;
    if (at == null || !at.isAfter(DateTime.now())) {
      setState(() => _error = 'Choose a date and time that is still to come.');
      return;
    }
    Navigator.pop<ReminderChoice>(context, (at: at, note: _note.text.trim(), calendar: _calendarToo, remove: false));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.viewInsetsOf(context).bottom),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('Remind me about ${widget.title}', style: theme.textTheme.titleMedium),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              children: [
                for (final (label, at) in _quick)
                  ActionChip(label: Text(label), onPressed: () => setState(() => (_at = at, _error = null))),
              ],
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(AppIcons.calendar),
              title: Text(_at == null ? 'Pick date and time' : reminderLabel(_at!)),
              trailing: const Icon(AppIcons.calendarCog),
              onTap: _pick,
            ),
            TextField(
              controller: _note,
              maxLength: 200,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(labelText: 'Note (optional)', hintText: 'Send the quote', counterText: ''),
            ),
            if (canAddToCalendar)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Also add to phone calendar'),
                subtitle: const Text('Your calendar opens; tap Save there'),
                value: _calendarToo,
                onChanged: (v) => setState(() => _calendarToo = v),
              ),
            if (_error != null) Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontWeight: FontWeight.w600)),
            const SizedBox(height: 10),
            FilledButton(onPressed: _set, child: const Text('Set reminder')),
            if (widget.current != null)
              TextButton(
                onPressed: () => Navigator.pop<ReminderChoice>(context, (at: null, note: '', calendar: false, remove: true)),
                style: TextButton.styleFrom(foregroundColor: const Color(0xFFDC2626)),
                child: const Text('Remove reminder'),
              ),
          ],
        ),
      ),
    );
  }
}
