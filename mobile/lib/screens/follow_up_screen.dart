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
  late String _channel = widget.channel ?? (_contact.phone == null && _contact.email != null ? 'email' : 'whatsapp');
  final _message = TextEditingController();
  final _subject = TextEditingController();
  bool _drafting = false;
  bool _fromTemplate = false;
  final _drafts = <String, (String?, String)>{}; // per channel, so switching back keeps edits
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

  Future<void> _draft({bool force = false}) async {
    final saved = _drafts[_channel];
    if (saved != null && !force) {
      _subject.text = saved.$1 ?? '';
      _message.text = saved.$2;
      return;
    }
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

  void _switch(String channel) {
    if (channel == _channel) return;
    _drafts[_channel] = (_subject.text, _message.text);
    setState(() => _channel = channel);
    _draft();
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
    final time = await showTimePicker(context: context, initialTime: const TimeOfDay(hour: 10, minute: 0));
    if (time == null || !mounted) return;
    final at = DateTime(day.year, day.month, day.day, time.hour, time.minute);
    if (!at.isAfter(DateTime.now())) {
      snack(context, 'Pick a time in the future.');
      return;
    }
    setState(() => (_when = -1, _customAt = at));
  }

  Future<void> _schedule(DateTime at) async {
    final text = _message.text.trim();
    if (text.isEmpty) return;
    final s = AppScope.read(context);
    await s.scheduleFollowUp(ScheduledFollowUp(
      id: '${DateTime.now().microsecondsSinceEpoch}',
      title: _contact.title,
      contactDate: _contact['Date'],
      channel: _channel,
      to: _channel == 'whatsapp' ? _contact.phone! : _contact.email!,
      subject: _channel == 'email' ? _subject.text.trim() : null,
      message: text,
      at: at,
    ));
    if (!mounted) return;
    snack(context, 'Scheduled for ${timeLabel(at).toLowerCase()}. You\'ll get a reminder to send it.');
    Navigator.pop(context);
  }

  Future<void> _send() async {
    final text = _message.text.trim();
    if (text.isEmpty) return;
    final uri = _channel == 'whatsapp'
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

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final canWhatsApp = _contact.phone != null;
    final canEmail = _contact.email != null;
    final canSend = _channel == 'whatsapp' ? canWhatsApp : canEmail;
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Row(
                children: [
                  IconButton(
                    tooltip: 'Back',
                    style: IconButton.styleFrom(
                      backgroundColor: AppColors.surface,
                      side: const BorderSide(color: AppColors.border),
                      fixedSize: const Size(46, 46),
                    ),
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.chevron_left),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Follow up', style: theme.textTheme.titleLarge),
                        Text(
                          [_contact.title, if (_contact['Name'] != null) _contact.business].whereType<String>().join(' · '),
                          style: theme.textTheme.bodySmall?.copyWith(fontSize: 13),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 8, 20, 16)),
                children: [
                  Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(color: const Color(0xFFE6E8EF), borderRadius: BorderRadius.circular(14)),
                    child: Row(
                      children: [
                        _Segment('WhatsApp', on: _channel == 'whatsapp', onTap: () => _switch('whatsapp')),
                        _Segment('Email', on: _channel == 'email', onTap: () => _switch('email')),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      const Icon(Icons.auto_awesome, size: 16, color: AppColors.primary),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          _drafting
                              ? 'Writing a draft…'
                              : _fromTemplate
                                  ? 'Template · AI draft unavailable'
                                  : 'AI draft · from your note and tags',
                          style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w700, fontSize: 13.5),
                        ),
                      ),
                      TextButton(
                        onPressed: _drafting ? null : () => _draft(force: true),
                        child: const Text('Rewrite'),
                      ),
                    ],
                  ),
                  if (_channel == 'email') ...[
                    TextField(
                      controller: _subject,
                      decoration: const InputDecoration(labelText: 'Subject'),
                      textCapitalization: TextCapitalization.sentences,
                    ),
                    const SizedBox(height: 10),
                  ],
                  Stack(
                    children: [
                      TextField(
                        controller: _message,
                        minLines: 6,
                        maxLines: 14,
                        textCapitalization: TextCapitalization.sentences,
                        style: const TextStyle(fontSize: 15.5, height: 1.45),
                        decoration: const InputDecoration(contentPadding: EdgeInsets.all(16)),
                      ),
                      if (_drafting)
                        const Positioned.fill(
                          child: Center(child: CircularProgressIndicator()),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  if (!canSend)
                    Text(
                      _channel == 'whatsapp' ? 'No phone number on this card.' : 'No email address on this card.',
                      style: const TextStyle(color: AppColors.hot, fontWeight: FontWeight.w600),
                    )
                  else
                    Text(
                      _channel == 'whatsapp'
                          ? 'Opens WhatsApp to ${_contact.phone} with this message. Tap Send there.'
                          : 'Opens your email app to ${_contact.email} with this message.',
                      style: theme.textTheme.bodySmall?.copyWith(fontSize: 13),
                    ),
                  const SizedBox(height: 22),
                  Text('When to send', style: theme.textTheme.titleMedium?.copyWith(fontSize: 17)),
                  const SizedBox(height: 10),
                  for (final (i, t) in _times.indexed)
                    _TimeOption(t.label, on: _when == i, onTap: () => setState(() => _when = i)),
                  _TimeOption(
                    _customAt == null ? 'Pick a date and time…' : timeLabel(_customAt!),
                    on: _when == -1,
                    icon: Icons.event_outlined,
                    onTap: _pickTime,
                  ),
                  const SizedBox(height: 6),
                  if (_sendAt != null)
                    Text(
                      "You'll get a reminder at that time with the message ready; tap Send in WhatsApp/email then.",
                      style: theme.textTheme.bodySmall?.copyWith(fontSize: 12.5),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
              child: _sendAt != null
                  ? FilledButton.icon(
                      onPressed: canSend && !_drafting ? () => _schedule(_sendAt!) : null,
                      icon: const Icon(Icons.schedule),
                      label: Text(
                        'Schedule for ${_when >= 0 ? _times[_when].short : timeLabel(_customAt!).toLowerCase()}',
                      ),
                    )
                  : FilledButton.icon(
                      onPressed: canSend && !_drafting ? _send : null,
                      icon: Icon(_channel == 'whatsapp' ? Icons.chat : Icons.email_outlined),
                      label: Text(_channel == 'whatsapp' ? 'Send on WhatsApp' : 'Send email'),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Segment extends StatelessWidget {
  const _Segment(this.label, {required this.on, required this.onTap});
  final String label;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(
            color: on ? AppColors.surface : Colors.transparent,
            borderRadius: BorderRadius.circular(11),
            boxShadow: on ? const [BoxShadow(color: Color(0x14000000), blurRadius: 6, offset: Offset(0, 2))] : null,
          ),
          alignment: Alignment.center,
          child: Text(label,
              style: TextStyle(fontWeight: FontWeight.w700, color: on ? AppColors.text : AppColors.muted, fontSize: 15)),
        ),
      ),
    );
  }
}

class _TimeOption extends StatelessWidget {
  const _TimeOption(this.label, {required this.on, required this.onTap, this.icon});
  final String label;
  final bool on;
  final VoidCallback onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: on ? AppColors.primarySoft : AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: on ? AppColors.primary : AppColors.border, width: on ? 1.2 : 1),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
            child: Row(
              children: [
                Expanded(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15))),
                if (icon != null) Icon(icon, size: 20, color: AppColors.muted),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
