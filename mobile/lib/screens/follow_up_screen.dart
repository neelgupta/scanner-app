import '../app_icons.dart';
import 'package:font_awesome_flutter/font_awesome_flutter.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../main.dart';
import '../records.dart';
import '../scheduler.dart';
import '../theme.dart';
import '../ui.dart';

/// Follow up with one contact: an AI draft (from the note and tags) sent through WhatsApp or email.
/// The phone's WhatsApp / mail app opens with the message ready; the user taps Send there.
class FollowUpScreen extends StatefulWidget {
  const FollowUpScreen({super.key, required this.contact, this.channel});
  final Contact contact;

  /// 'whatsapp' or 'email' to start on that channel (from the contact page's buttons).
  final String? channel;

  @override
  State<FollowUpScreen> createState() => _FollowUpScreenState();
}

class _FollowUpScreenState extends State<FollowUpScreen> {
  late Contact _contact = widget.contact;
  /// One draft for both buttons: written as an email (it has a subject) when there's an address.
  late final String _channel = widget.channel ?? (_contact.email != null ? 'email' : 'whatsapp');
  final _message = TextEditingController();
  final _subject = TextEditingController();
  bool _drafting = false;
  bool _fromTemplate = false;
  late final List<SendTime> _times = sendTimes();
  int _when = 0; // index into _times, or -1 for _customAt
  DateTime? _customAt;

  DateTime? get _sendAt => _when < 0 ? _customAt : _times[_when].at;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _draft());
  }

  @override
  void dispose() {
    _message.dispose();
    _subject.dispose();
    super.dispose();
  }

  String get _firstName => (_contact['Name'] ?? '').split(' ').first;

  /// Used when the AI isn't available: a plain, friendly message.
  (String?, String) _template(String sender) {
    final hi = _firstName.isEmpty ? 'Hi' : 'Hi $_firstName';
    final where = _contact.event == null ? '' : ' at ${_contact.event}';
    if (_channel == 'email') {
      return (
        'Great meeting you$where',
        '$hi,\n\nIt was great meeting you$where. I would be happy to help with anything you need — '
            'could we set up a quick call this week?\n\nBest regards,\n$sender'
      );
    }
    return (null, '$hi, great meeting you$where! Happy to help with anything you need. Could we do a quick call this week?');
  }

  Future<void> _draft() async {
    final s = AppScope.read(context);
    setState(() => _drafting = true);
    try {
      final d = await Api.draft(
        s.session,
        channel: _channel,
        contact: {
          'name': _contact['Name'],
          'designation': _contact.designation,
          'business': _contact.business,
          'category': _contact['Category'],
          'event': _contact.event,
          'scanned': _contact['Date'],
        },
        note: _contact.note,
        tags: _contact.tags,
      );
      _subject.text = d.subject ?? '';
      _message.text = d.message;
      _fromTemplate = false;
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
      return;
    } on ApiException {
      final t = _template(s.session.displayName);
      _subject.text = t.$1 ?? '';
      _message.text = t.$2;
      _fromTemplate = true;
    } finally {
      if (mounted) setState(() => _drafting = false);
    }
  }

  Future<void> _pickTime() async {
    final now = DateTime.now();
    final day = await showDatePicker(
      context: context,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 60)),
      initialDate: now,
    );
    if (day == null || !mounted) return;
    final time = await pickTime(context, const TimeOfDay(hour: 10, minute: 0));
    if (time == null || !mounted) return;
    final at = DateTime(day.year, day.month, day.day, time.hour, time.minute);
    if (!at.isAfter(DateTime.now())) {
      snack(context, 'Pick a time in the future.');
      return;
    }
    setState(() => (_when = -1, _customAt = at));
  }

  Future<void> _schedule(String channel, DateTime at) async {
    final text = _message.text.trim();
    if (text.isEmpty) return;
    final s = AppScope.read(context);
    await s.scheduleFollowUp(ScheduledFollowUp(
      id: '${DateTime.now().microsecondsSinceEpoch}',
      title: _contact.title,
      contactDate: _contact['Date'],
      channel: channel,
      to: channel == 'whatsapp' ? _contact.phone! : _contact.email!,
      subject: channel == 'email' ? _subject.text.trim() : null,
      message: text,
      at: at,
    ));
    if (!mounted) return;
    snack(context, 'Scheduled for ${timeLabel(at).toLowerCase()}. You\'ll get a reminder to send it.');
    Navigator.pop(context);
  }

  Future<void> _send(String channel) async {
    final text = _message.text.trim();
    if (text.isEmpty) return;
    final uri = channel == 'whatsapp'
        ? whatsappUri(_contact.phone!, text)
        : emailUri(_contact.email!, subject: _subject.text.trim(), body: text);
    if (!await openLink(context, uri) || !mounted) return;
    if (!_contact.isFollowUpDue) return;
    // We can't see whether it was sent, so ask when they come back.
    final sent = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Did you send it?'),
        content: Text('Mark ${_contact.title} as followed up.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Not yet')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Yes, sent')),
        ],
      ),
    );
    if (sent != true || !mounted) return;
    try {
      // Update the contact as saved in the sheet: the one passed in may carry the contact page's unsaved edits.
      final s = AppScope.read(context);
      final stored = s.contacts.where((c) => c.sameAs(_contact)).firstOrNull ?? _contact;
      _contact = await s.updateContact(stored, {'Status': 'Followed up'});
      if (mounted) {
        snack(context, '${_contact.title} marked as followed up.');
        Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) showError(context, "Couldn't update the status", e);
    }
  }

  /// Sends now, or schedules it when a later time is chosen. Null when it can't be used.
  VoidCallback? _action(String channel, bool possible) {
    if (!possible || _drafting) return null;
    final at = _sendAt;
    return at == null ? () => _send(channel) : () => _schedule(channel, at);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final canWhatsApp = _contact.phone != null;
    final canEmail = _contact.email != null;
    OutlineInputBorder outline(Color color) =>
        OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: color));
    InputDecoration box(String? hint) => InputDecoration(
          hintText: hint,
          fillColor: AppColors.surface,
          contentPadding: const EdgeInsets.all(14),
          border: outline(AppColors.border),
          enabledBorder: outline(AppColors.border),
          focusedBorder: outline(AppColors.primary),
        );
    final small = theme.textTheme.bodySmall;
    final times = [
      for (final (i, t) in _times.indexed) _TimeOption(t.label, on: _when == i, onTap: () => setState(() => _when = i)),
      _TimeOption(_customAt == null ? 'Pick date and time' : timeLabel(_customAt!), on: _when == -1, onTap: _pickTime),
    ];
    return Scaffold(
      appBar: PageHeader(
        'Follow up',
        subtitle: [_contact.title, if (_contact['Name'] != null) _contact.business].whereType<String>().join(' · '),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
        children: [
          Row(
            children: [
              const Icon(AppIcons.sparkles, size: 15, color: AppColors.primary),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  _drafting
                      ? 'Writing a draft…'
                      : _fromTemplate
                          ? 'Template · AI draft unavailable'
                          : 'AI draft from your note and tags',
                  style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w600, fontSize: 13),
                ),
              ),
              TextButton(onPressed: _drafting ? null : _draft, child: const Text('Rewrite')),
            ],
          ),
          if (canEmail) ...[
            TextField(controller: _subject, decoration: box('Subject'), textCapitalization: TextCapitalization.sentences),
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 4, 2, 10),
              child: Text('Subject is used for email only, not WhatsApp', style: small?.copyWith(fontSize: 11.5)),
            ),
          ],
          if (_drafting)
            const _Writing()
          else
            TextField(
              controller: _message,
              minLines: 8,
              maxLines: 16,
              textCapitalization: TextCapitalization.sentences,
              style: const TextStyle(fontSize: 14, height: 1.45),
              decoration: box(null),
            ),
          const SizedBox(height: 18),
          Text('When to send', style: theme.textTheme.titleMedium?.copyWith(fontSize: 15)),
          const SizedBox(height: 10),
          for (var i = 0; i < times.length; i += 2)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: [
                  Expanded(child: times[i]),
                  const SizedBox(width: 8),
                  Expanded(child: i + 1 < times.length ? times[i + 1] : const SizedBox()),
                ],
              ),
            ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: _action('whatsapp', canWhatsApp),
                      icon: const FaIcon(FontAwesomeIcons.whatsapp, size: 18),
                      label: const Text('WhatsApp'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
                      onPressed: _action('email', canEmail),
                      icon: const Icon(AppIcons.mail, size: 19),
                      label: const Text('Email'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                !canWhatsApp && !canEmail
                    ? 'No phone number or email on this card.'
                    : _sendAt == null
                        ? 'Opens the app with this message. Tap send there.'
                        : "You'll get a reminder then, with the message ready.",
                textAlign: TextAlign.center,
                style: small,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Grey lines where the draft will appear.
class _Writing extends StatelessWidget {
  const _Writing();

  @override
  Widget build(BuildContext context) => Panel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final width in [0.4, 0.95, 1.0, 0.8, 0.9, 0.3, 0.35])
              FractionallySizedBox(
                widthFactor: width,
                child: Container(
                  height: 10,
                  margin: const EdgeInsets.symmetric(vertical: 6),
                  decoration: BoxDecoration(color: AppColors.primarySoft, borderRadius: BorderRadius.circular(5)),
                ),
              ),
          ],
        ),
      );
}

/// One "when to send" choice.
class _TimeOption extends StatelessWidget {
  const _TimeOption(this.label, {required this.on, required this.onTap});
  final String label;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: on ? AppColors.primarySoft : AppColors.surface,
      shape: StadiumBorder(side: BorderSide(color: on ? AppColors.primary : AppColors.border)),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
          child: Text(label,
              textAlign: TextAlign.center,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w500, fontSize: 13)),
        ),
      ),
    );
  }
}
