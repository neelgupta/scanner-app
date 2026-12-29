import '../brand_icon.dart';
import '../app_icons.dart';
import 'package:flutter/foundation.dart' show setEquals;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../email_api.dart';
import '../main.dart';
import '../phone_contact.dart';
import '../photo_viewer.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import '../voice_note.dart';
import 'email_details.dart';
import 'email_templates_screen.dart';
import 'follow_up_screen.dart';
import 'nitya_screen.dart';

/// One saved contact: quick actions, status, tags, note, the card photos and everything read from the card.
/// Status, tag and note changes are kept on screen until Save, then written to the sheet in one update.
class ContactScreen extends StatefulWidget {
  const ContactScreen({super.key, required this.contact});
  final Contact contact;

  @override
  State<ContactScreen> createState() => _ContactScreenState();
}

class _ContactScreenState extends State<ContactScreen> {
  late Contact _c = widget.contact;
  late final _note = TextEditingController(text: _c.note ?? '');
  // Unsaved edits.
  late String _status = _c.status;
  late Set<String> _tags = _c.tags.toSet();

  /// Template emails sent (or waiting) to this person, newest first. Null while loading or for a card not on the
  /// server.
  List<SentEmail>? _emails;

  Future<void> _loadEmails() async {
    final id = _c.cardId;
    if (id == null) return;
    try {
      final list = await EmailApi(AppScope.read(context).session).outboxFor([id]);
      if (mounted) setState(() => _emails = list);
    } catch (_) {}
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadEmails());
  }
  bool _saving = false;
  // 'whatsapp' / 'email' while that message is being written.
  String? _writing;

  bool get _dirty => _status != _c.status || !setEquals(_tags, _c.tags.toSet()) || _note.text.trim() != (_c.note ?? '');

  /// Everything changed since the last save, in one update.
  Future<void> _save() async {
    final note = _note.text.trim();
    final tags = [..._c.tags.where(_tags.contains), ..._tags.where((t) => !_c.tags.contains(t))];
    await _update({
      if (_status != _c.status) 'Status': _status,
      if (!setEquals(_tags, _c.tags.toSet())) 'Tags': tags.isEmpty ? null : joinTags(tags),
      if (note != (_c.note ?? '')) 'Conversation Note': note.isEmpty ? null : note,
    }, done: 'Saved.');
  }

  /// Leaving with unsaved edits: save, discard or stay.
  Future<bool> _confirmLeave() async {
    if (!_dirty) return true;
    final choice = await showDialog<String>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Save your changes?'),
        content: const Text('You changed the status, tags or note of this contact.'),
        actionsPadding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        // Two equal buttons side by side.
        actions: [
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48)),
                  onPressed: () => Navigator.pop(c, 'discard'),
                  child: const Text('Discard'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FilledButton(
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 48)),
                  onPressed: () => Navigator.pop(c, 'save'),
                  child: const Text('Save'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
    if (choice == 'save') {
      await _save();
      return mounted && !_dirty;
    }
    return choice == 'discard';
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _update(Map<String, String?> changes, {String? done}) async {
    setState(() => _saving = true);
    try {
      final updated = await AppScope.read(context).updateContact(_c, changes);
      if (!mounted) return;
      setState(() => (_c = updated, _status = updated.status, _tags = updated.tags.toSet()));
      if (done != null) snack(context, done);
    } catch (e) {
      if (mounted) showError(context, "Couldn't update your sheet", e);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    final ok = await confirm(
      context,
      icon: AppIcons.trash2,
      title: 'Delete ${_c.title}?',
      message:
          'This removes the card from your Google Sheet and moves its photos to the Google Drive trash '
          '(you can restore them there for 30 days). Contacts saved on your phone are not affected.',
      confirmLabel: 'Delete',
      danger: true,
    );
    if (!ok || !mounted) return;
    setState(() => _saving = true);
    final s = AppScope.read(context);
    final close = showBusy(context, 'Deleting ${_c.title}…');
    try {
      await s.deleteContact(_c);
      close();
      if (!mounted) return;
      snack(context, '${_c.title} deleted.');
      Navigator.pop(context);
    } catch (e) {
      close();
      if (mounted) {
        setState(() => _saving = false);
        showError(context, "Couldn't delete the card", e);
      }
    }
  }

  Future<void> _saveToPhone() async {
    try {
      if (await saveToPhoneContacts(_c) && mounted) snack(context, '${_c.title} saved to your phone contacts.');
    } on PlatformException catch (e) {
      if (mounted) showError(context, "Couldn't open Contacts", e.message ?? e.code);
    }
  }

  /// "Send a template email": one of the user's templates, from their Gmail, now (e.g. a manual one).
  Future<void> _sendTemplate() async {
    final e = await sendTemplateEmail(context, _c, sent: _emails ?? const []);
    if (e == null || !mounted) return;
    setState(() => _emails = [e, ...?_emails]);
    Future.delayed(const Duration(seconds: 4), () {
      if (mounted) _loadEmails();
    });
  }

  /// WhatsApp / Email: the AI writes the message (and email subject) from the contact's note, tags and event,
  /// including edits here that aren't saved yet, then WhatsApp or the email app opens with it filled in.
  /// If the AI isn't available, a short friendly message is used instead.
  Future<void> _send(String channel) async {
    final s = AppScope.read(context);
    final note = _note.text.trim();
    setState(() => _writing = channel);
    String? subject;
    String message;
    try {
      final d = await Api.draft(
        s.session,
        channel: channel,
        contact: {
          'name': _c['Name'],
          'designation': _c.designation,
          'business': _c.business,
          'category': _c['Category'],
          'event': _c.event,
          'scanned': _c['Date'],
        },
        note: note.isEmpty ? null : note,
        tags: _tags.toList(),
      );
      (subject, message) = (d.subject, d.message);
    } on SessionExpired catch (e) {
      if (mounted) {
        setState(() => _writing = null);
        await goToLogin(context, message: e.message);
      }
      return;
    } on ApiException {
      final first = (_c['Name'] ?? '').split(' ').first;
      final hi = first.isEmpty ? 'Hi' : 'Hi $first';
      final where = _c.event == null ? '' : ' at ${_c.event}';
      subject = 'Great meeting you$where';
      message = channel == 'email'
          ? '$hi,\n\nIt was great meeting you$where. I would be happy to help with anything you need. '
              'Could we set up a quick call this week?\n\nBest regards,\n${s.session.displayName}'
          : '$hi, great meeting you$where! Happy to help with anything you need. Could we do a quick call this week?';
    }
    if (!mounted) return;
    setState(() => _writing = null);
    await openLink(
      context,
      channel == 'whatsapp' ? whatsappUri(_c.phone!, message) : emailUri(_c.email!, subject: subject ?? '', body: message),
    );
  }

  /// Follow up opens the drafting screen, which writes the message from the contact's note and tags,
  /// including edits made here that aren't saved yet.
  Future<void> _followUp(String? channel) async {
    final note = _note.text.trim();
    final draft = _c.copyWith({
      'Status': _status,
      'Tags': _tags.isEmpty ? null : joinTags(_tags.toList()),
      'Conversation Note': note.isEmpty ? null : note,
    });
    await openPage(context, FollowUpScreen(contact: draft, channel: channel));
    if (!mounted) return;
    // Pick up a status change made there (e.g. "Followed up" after sending), unless the user is mid-edit here.
    final fresh = AppScope.read(context).contacts.where((x) => x.sameAs(_c));
    if (fresh.isNotEmpty) {
      final wasDirty = _dirty;
      setState(() => (_c = fresh.first, _status = wasDirty ? _status : fresh.first.status));
    }
  }

  void _toggleTag(String t) => setState(() => _tags.contains(t) ? _tags.remove(t) : _tags.add(t));

  /// "Details", with what kind of business it is and the country on the right.
  Widget _detailsHeading(BuildContext context) {
    final about = [_c['Category'], _c['Country']].whereType<String>().join(' · ');
    return Padding(
      padding: const EdgeInsets.only(top: 22, bottom: 10),
      child: Row(
        children: [
          Text('Details', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontSize: 17)),
          const SizedBox(width: 12),
          Expanded(
            child: Text(about,
                textAlign: TextAlign.end,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.bodySmall),
          ),
        ],
      ),
    );
  }

  /// The detail rows: the address's parts make one row, and category and country are in the heading.
  List<(String, String)> _detailRows() {
    const parts = ['Address', 'City', 'State', 'Zip Code'];
    final address = parts.map((c) => _c[c]).whereType<String>().join(', ');
    return [
      for (final col in detailColumns)
        if (col == 'Address') ...[
          if (address.isNotEmpty) (col, address),
        ] else if (!parts.contains(col) && col != 'Category' && col != 'Country' && _c[col] != null)
          (col, _c[col]!),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final tagChoices = {...s.allTags, ..._c.tags}.toList();

    return ListenableBuilder(
      listenable: _note,
      builder: (context, _) => PopScope(
        canPop: !_dirty,
        onPopInvokedWithResult: (didPop, _) async {
          if (didPop) return;
          if (await _confirmLeave() && context.mounted) Navigator.pop(context);
        },
        child: Scaffold(
          appBar: PageHeader(
            'Contact',
            actions: [
              CircleButton(
                icon: AppIcons.trash2,
                tooltip: 'Delete card',
                color: AppColors.danger,
                onPressed: _saving ? null : _delete,
              ),
            ],
          ),
          // Only while there's something to save.
          bottomNavigationBar: !_dirty && !_saving
              ? null
              : SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                    child: FilledButton(
                      onPressed: _saving ? null : _save,
                      child: _saving
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
                          : const Text('Save changes'),
                    ),
                  ),
                ),
          body: ListView(
            padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 24)),
            children: [
              Panel(
                padding: const EdgeInsets.all(14),
                child: Column(
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Initials(_c.initials, size: 50),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(_c.title, style: theme.textTheme.titleMedium?.copyWith(fontSize: 17)),
                              if (_c.roleLine.isNotEmpty) Text(_c.roleLine, style: theme.textTheme.bodySmall),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        StatusBadge(_status),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        _Action(
                          const BrandIcon.call(size: 22),
                          'Call',
                          _c.phone == null ? null : () => openLink(context, phoneUri(_c.phone!)),
                          tone: callTone,
                        ),
                        _Action(
                          const BrandIcon.whatsapp(size: 24),
                          'WhatsApp',
                          _c.phone == null || _writing != null ? null : () => _send('whatsapp'),
                          busy: _writing == 'whatsapp',
                          tone: whatsappTone,
                        ),
                        _Action(
                          const BrandIcon.gmail(size: 22),
                          'Email',
                          _c.email == null || _writing != null ? null : () => _send('email'),
                          busy: _writing == 'email',
                          tone: emailTone,
                        ),
                        _Action(
                          const Icon(AppIcons.send),
                          'Follow up',
                          () => _followUp(null),
                          tone: sendTone,
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    _AskNityaButton(onTap: () => openPage(context, NityaScreen(contact: _c))),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: _SmallAction(icon: AppIcons.userPlus, label: 'Save contact', onTap: _saveToPhone),
                        ),
                        if (_c.email != null && _c.cardId != null) ...[
                          const SizedBox(width: 8),
                          Expanded(
                            child: _SmallAction(icon: AppIcons.mail, label: 'Email template', onTap: _sendTemplate),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
              const SectionHeader('Status'),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final st in statuses)
                    PillChip(
                      st,
                      selected: _status == st,
                      tone: statusTone(st),
                      onTap: () => _saving ? null : setState(() => _status = st),
                    ),
                ],
              ),
              const SectionHeader('Tags'),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final t in tagChoices)
                    PillChip(t, selected: _tags.contains(t), tone: tagTone(t), onTap: () => _saving ? null : _toggleTag(t)),
                ],
              ),
              const SizedBox(height: 16),
              VoiceNoteField(controller: _note, hint: 'Add a conversation note'),
              _detailsHeading(context),
              Panel(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    for (final (i, (label, value)) in _detailRows().indexed) ...[
                      if (i > 0) const Divider(height: 1, indent: 14, endIndent: 14),
                      _DetailRow(label: label, value: value, contact: _c),
                    ],
                  ],
                ),
              ),
              if (_c['Card'] != null || _c['Card Back'] != null) ...[
                const SizedBox(height: 16),
                _CardPhotoRow(
                  photos: [
                    if (_c['Card'] != null) (_c['Card']!, 'Front'),
                    if (_c['Card Back'] != null) (_c['Card Back']!, 'Back'),
                  ],
                ),
              ],
              if (_emails?.isNotEmpty ?? false) ...[
                SectionHeader('Emails (${_emails!.length})'),
                EmailList(emails: _emails!),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// The card's photos as one row: a small picture of the front; tap for full screen, and swipe there for the back.
class _CardPhotoRow extends StatefulWidget {
  const _CardPhotoRow({required this.photos});

  /// (Drive link, "Front" / "Back")
  final List<(String, String)> photos;

  @override
  State<_CardPhotoRow> createState() => _CardPhotoRowState();
}

class _CardPhotoRowState extends State<_CardPhotoRow> {
  late Future<Uint8List> _bytes = AppScope.read(context).photo(widget.photos.first.$1);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final photos = widget.photos;
    return Panel(
      padding: const EdgeInsets.all(12),
      onTap: () => openPhotoViewer(context, [for (final (link, label) in photos) ViewerPhoto.drive(link, label: label)]),
      child: Row(
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Container(
              width: 104,
              height: 64,
              color: const Color(0xFFE9ECF2),
              child: FutureBuilder<Uint8List>(
                future: _bytes,
                builder: (context, snap) {
                  if (snap.hasData) return Image.memory(snap.data!, fit: BoxFit.cover);
                  if (snap.hasError) {
                    return IconButton(
                      tooltip: "Couldn't load · tap to retry",
                      icon: const Icon(AppIcons.imageOff, color: AppColors.muted),
                      onPressed: () => setState(() => _bytes = AppScope.read(context).photo(photos.first.$1)),
                    );
                  }
                  return const Center(
                    child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                  );
                },
              ),
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Card photo', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
                Text(photos.length > 1 ? 'Front and back' : '${photos.first.$2} side', style: theme.textTheme.bodySmall),
              ],
            ),
          ),
          const Icon(AppIcons.chevronRight, color: AppColors.muted),
        ],
      ),
    );
  }
}

class _Action extends StatelessWidget {
  const _Action(this.icon, this.label, this.onTap, {required this.tone, this.busy = false});
  final Widget icon;
  final String label;
  final VoidCallback? onTap;

  /// The action's own colour (tinted background, strong icon). Grey when it can't be used.
  final Tone tone;

  /// Shows a spinner in place of the icon (the message is being written).
  final bool busy;


  @override
  Widget build(BuildContext context) {
    final enabled = onTap != null || busy;
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Column(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(color: enabled ? tone.soft : const Color(0xFFF0F1F4), shape: BoxShape.circle),
                child: Center(
                  child: busy
                      ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5, color: tone.strong))
                      : Opacity(
                          opacity: enabled ? 1 : 0.35,
                          child: IconTheme.merge(data: IconThemeData(color: tone.strong), child: icon),
                        ),
                ),
              ),
              const SizedBox(height: 6),
              Text(busy ? 'Writing…' : label, style: TextStyle(fontSize: 12.5, color: enabled ? AppColors.text : AppColors.muted)),
            ],
          ),
        ),
      ),
    );
  }
}

/// One detail of the card. Emails, phones, website, social links and the address can be tapped (email app, dialer
/// or WhatsApp, browser, Google Maps); long-press copies the value.
class _DetailRow extends StatelessWidget {
  const _DetailRow({required this.label, required this.value, required this.contact});
  final String label;
  final String value;
  final Contact contact;

  static Uri? _web(String v) => webUri(v);

  /// What tapping it opens (null: plain text), with an icon.
  (Uri, IconData)? _link() {
    switch (label) {
      case 'Email1' || 'Email2':
        return value.contains('@') ? (emailUri(value.trim()), AppIcons.mail) : null;
      case 'Contact1' || 'Contact2' || 'Contact3':
        return whatsappNumber(value).length >= 6 ? (phoneUri(value), AppIcons.phone) : null;
      case 'Website':
        final uri = _web(value);
        return uri == null ? null : (uri, AppIcons.externalLink);
      case 'Address':
        // The whole address (street, city, state, country, zip) on the map.
        final where = ['Address', 'City', 'State', 'Zip Code', 'Country'].map((c) => contact[c]).whereType<String>().join(', ');
        return (
          Uri.parse('https://www.google.com/maps/search/?api=1&query=${Uri.encodeQueryComponent(where)}'),
          AppIcons.map,
        );
      default:
        return null;
    }
  }

  Future<void> _copy(BuildContext context, String text) async {
    await Clipboard.setData(ClipboardData(text: text));
    if (context.mounted) snack(context, '$label copied.', kind: Toast.info);
  }

  @override
  Widget build(BuildContext context) {
    final link = _link();
    final isPhone = label.startsWith('Contact') && link != null;
    const valueStyle = TextStyle(fontSize: 14, fontWeight: FontWeight.w500);

    Widget valueView;
    if (label == 'Social Media') {
      // Several, separated by ";": each one that's a web address is its own link.
      final parts = value.split(RegExp(r'\s*;\s*')).where((p) => p.isNotEmpty).toList();
      valueView = Wrap(
        spacing: 12,
        runSpacing: 6,
        children: [
          for (final p in parts)
            if (_web(p) case final uri?)
              InkWell(
                onTap: () => openLink(context, uri),
                onLongPress: () => _copy(context, p),
                child: Text(p, style: valueStyle.copyWith(color: AppColors.primary)),
              )
            else
              Text(p, style: valueStyle),
        ],
      );
    } else if (link != null) {
      valueView = InkWell(
        onTap: () => openLink(context, link.$1),
        onLongPress: () => _copy(context, value),
        child: Text(value, style: valueStyle),
      );
    } else {
      valueView = SelectableText(value, style: valueStyle);
    }

    Widget action(String tip, Widget icon, Tone tone, VoidCallback onTap) => IconButton(
          tooltip: tip,
          style: IconButton.styleFrom(backgroundColor: tone.soft, foregroundColor: tone.strong, fixedSize: const Size(36, 36)),
          padding: EdgeInsets.zero,
          onPressed: onTap,
          icon: icon,
        );

    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 8, 8, 8),
      child: Row(
        children: [
          Icon(_icon, size: 19, color: AppColors.primary),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [valueView, Text(_name, style: Theme.of(context).textTheme.bodySmall?.copyWith(fontSize: 11.5))],
            ),
          ),
          if (isPhone) ...[
            action('Call', const BrandIcon.call(), callTone, () => openLink(context, link.$1)),
            action('WhatsApp', const BrandIcon.whatsapp(), whatsappTone,
                () => openLink(context, whatsappUri(value))),
          ] else if (link != null)
            action(
              'Open',
              switch (label) {
                'Website' => const BrandIcon.globe(),
                'Address' => const BrandIcon.pin(),
                _ => const BrandIcon.gmail(size: 17),
              },
              label == 'Website' ? amberTone : emailTone,
              () => openLink(context, link.$1),
            ),
        ],
      ),
    );
  }

  String get _name => switch (label) {
        'Contact1' => 'Mobile 1',
        'Contact2' => 'Mobile 2',
        'Contact3' => 'Mobile 3',
        'Email1' => 'Email',
        'Email2' => 'Email 2',
        _ => label,
      };

  IconData get _icon => switch (label) {
        'Contact1' || 'Contact2' || 'Contact3' => AppIcons.phone,
        'Email1' || 'Email2' => AppIcons.mail,
        'Website' || 'Social Media' => AppIcons.globe,
        'Address' || 'City' || 'State' || 'Country' || 'Zip Code' => AppIcons.mapPin,
        'Event' || 'Date' => AppIcons.calendar,
        _ => AppIcons.text,
      };
}

/// An outlined pill under Ask Nitya ("Save contact", "Email template").
class _SmallAction extends StatelessWidget {
  const _SmallAction({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => OutlinedButton.icon(
        style: OutlinedButton.styleFrom(minimumSize: const Size(0, 42), padding: const EdgeInsets.symmetric(horizontal: 10)),
        onPressed: onTap,
        icon: Icon(icon, size: 18),
        label: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
      );
}

/// "Ask Nitya": opens the AI chat about this card (answers from the card and the web).
class _AskNityaButton extends StatelessWidget {
  const _AskNityaButton({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(99),
        color: AppColors.primary,
      ),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          borderRadius: BorderRadius.circular(99),
          onTap: onTap,
          child: const SizedBox(
            height: 48,
            width: double.infinity,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                BrandIcon.sparkles(color: Colors.white, size: 20),
                SizedBox(width: 8),
                Flexible(
                  child: Text(
                    'Ask Nitya about this card',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 14),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
