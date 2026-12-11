import 'package:flutter/foundation.dart' show setEquals;
import 'package:flutter/services.dart';
import 'package:font_awesome_flutter/font_awesome_flutter.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../email_api.dart';
import '../main.dart';
import '../phone_contact.dart';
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
      icon: Icons.delete_outline,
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
          appBar: AppBar(
            title: const Text('Contact'),
            actions: [
              IconButton(
                tooltip: 'Delete card',
                icon: const Icon(Icons.delete_outline, color: Color(0xFFDC2626)),
                onPressed: _saving ? null : _delete,
              ),
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: _saving
                    ? const SizedBox(
                        width: 64,
                        child: Center(
                          child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)),
                        ),
                      )
                    : FilledButton(
                        style: FilledButton.styleFrom(
                          minimumSize: const Size(64, 38),
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                        ),
                        onPressed: _dirty ? _save : null,
                        child: const Text('Save'),
                      ),
              ),
            ],
          ),
          body: ListView(
            padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 24)),
            children: [
              Panel(
                child: Column(
                  children: [
                    Row(
                      children: [
                        Initials(_c.initials, size: 56),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(_c.title, style: theme.textTheme.titleLarge),
                              if (_c.roleLine.isNotEmpty)
                                Text(_c.roleLine, style: theme.textTheme.bodySmall?.copyWith(fontSize: 13.5)),
                              const SizedBox(height: 6),
                              StatusBadge(_status),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        _Action(
                          const Icon(Icons.call_rounded),
                          'Call',
                          _c.phone == null ? null : () => openLink(context, phoneUri(_c.phone!)),
                          tone: callTone,
                        ),
                        _Action(
                          const FaIcon(FontAwesomeIcons.whatsapp, size: 24),
                          'WhatsApp',
                          _c.phone == null || _writing != null ? null : () => _send('whatsapp'),
                          busy: _writing == 'whatsapp',
                          tone: whatsappTone,
                        ),
                        _Action(
                          const Icon(Icons.mail_rounded),
                          'Email',
                          _c.email == null || _writing != null ? null : () => _send('email'),
                          busy: _writing == 'email',
                          tone: emailTone,
                        ),
                        _Action(
                          const Icon(Icons.schedule_send_rounded),
                          'Follow up',
                          () => _followUp(null),
                          tone: followUpTone,
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    _AskNityaButton(onTap: () => openPage(context, NityaScreen(contact: _c))),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: _saveToPhone,
                      icon: const Icon(Icons.person_add_alt_1_outlined),
                      label: const Text('Save to phone contacts'),
                    ),
                    if (_c.email != null && _c.cardId != null) ...[
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: _sendTemplate,
                        icon: const Icon(Icons.forward_to_inbox_rounded),
                        label: const Text('Send a template email'),
                      ),
                    ],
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
                    PillChip(
                      t,
                      selected: _tags.contains(t),
                      tone: tagTone(t),
                      onTap: () => _saving ? null : _toggleTag(t),
                    ),
                ],
              ),
              const SectionHeader('Conversation note'),
              VoiceNoteField(controller: _note),
              if (_c['Card'] != null || _c['Card Back'] != null) ...[
                const SectionHeader('Card'),
                _CardPhotos(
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
              const SectionHeader('Details'),
              Panel(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    for (final col in detailColumns)
                      if (_c[col] != null) _DetailRow(label: col, value: _c[col]!, contact: _c),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The card's photos (front, and back if scanned): swipe between them; tap one for full screen.
class _CardPhotos extends StatefulWidget {
  const _CardPhotos({required this.photos});

  /// (Drive link, "Front" / "Back")
  final List<(String, String)> photos;

  @override
  State<_CardPhotos> createState() => _CardPhotosState();
}

class _CardPhotosState extends State<_CardPhotos> {
  final _pages = PageController();
  int _index = 0;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  // openPage keeps the app state reachable in the new page (the gallery loads the photos through it).
  void _open(int index) => openPage<void>(context, _PhotoGallery(photos: widget.photos, initial: index));

  @override
  Widget build(BuildContext context) {
    final photos = widget.photos;
    if (photos.length == 1) return _CardPhoto(link: photos[0].$1, label: photos[0].$2, onOpen: () => _open(0));
    return Column(
      children: [
        AspectRatio(
          aspectRatio: 1.6,
          child: PageView.builder(
            controller: _pages,
            itemCount: photos.length,
            onPageChanged: (i) => setState(() => _index = i),
            itemBuilder: (context, i) => Padding(
              padding: const EdgeInsets.symmetric(horizontal: 2),
              child: _CardPhoto(link: photos[i].$1, label: photos[i].$2, onOpen: () => _open(i)),
            ),
          ),
        ),
        const SizedBox(height: 10),
        // Dots, with the side's name; tap a dot to jump to it.
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 0; i < photos.length; i++)
              GestureDetector(
                onTap: () => _pages.animateToPage(i, duration: const Duration(milliseconds: 250), curve: Curves.easeOut),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  margin: const EdgeInsets.symmetric(horizontal: 4),
                  width: i == _index ? 22 : 8,
                  height: 8,
                  decoration: BoxDecoration(
                    color: i == _index ? AppColors.primary : AppColors.border,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ),
            const SizedBox(width: 8),
            Text('${photos[_index].$2} · swipe for ${photos[(_index + 1) % photos.length].$2.toLowerCase()}',
                style: Theme.of(context).textTheme.bodySmall),
          ],
        ),
      ],
    );
  }
}

/// Full screen: swipe between the photos, pinch to zoom.
class _PhotoGallery extends StatefulWidget {
  const _PhotoGallery({required this.photos, required this.initial});
  final List<(String, String)> photos;
  final int initial;

  @override
  State<_PhotoGallery> createState() => _PhotoGalleryState();
}

class _PhotoGalleryState extends State<_PhotoGallery> {
  late final _pages = PageController(initialPage: widget.initial);
  late int _index = widget.initial;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.read(context);
    final many = widget.photos.length > 1;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text('${widget.photos[_index].$2} of card${many ? '  (${_index + 1}/${widget.photos.length})' : ''}'),
      ),
      body: PageView.builder(
        controller: _pages,
        itemCount: widget.photos.length,
        onPageChanged: (i) => setState(() => _index = i),
        itemBuilder: (context, i) => FutureBuilder<Uint8List>(
          future: s.photo(widget.photos[i].$1), // already downloaded: comes from memory
          builder: (context, snap) => snap.hasData
              ? InteractiveViewer(maxScale: 5, child: Center(child: Image.memory(snap.data!, fit: BoxFit.contain)))
              : Center(
                  child: snap.hasError
                      ? const Text("Couldn't load this photo.", style: TextStyle(color: Colors.white70))
                      : const CircularProgressIndicator(color: Colors.white),
                ),
        ),
      ),
    );
  }
}

/// A card photo from Google Drive, shown in place; tap for full screen.
class _CardPhoto extends StatefulWidget {
  const _CardPhoto({required this.link, required this.label, required this.onOpen});
  final String link;
  final String label;
  final VoidCallback onOpen;

  @override
  State<_CardPhoto> createState() => _CardPhotoState();
}

class _CardPhotoState extends State<_CardPhoto> {
  late Future<Uint8List> _bytes = AppScope.read(context).photo(widget.link);

  @override
  Widget build(BuildContext context) {
    return AspectRatio(
      aspectRatio: 1.6,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(14),
        child: Material(
          color: const Color(0xFFE9ECF2),
          child: FutureBuilder<Uint8List>(
            future: _bytes,
            builder: (context, snap) {
              if (snap.hasError) {
                return InkWell(
                  onTap: () => setState(() => _bytes = AppScope.read(context).photo(widget.link)),
                  child: Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.broken_image_outlined, color: AppColors.muted),
                        const SizedBox(height: 4),
                        Text("Couldn't load · tap to retry", style: Theme.of(context).textTheme.bodySmall),
                      ],
                    ),
                  ),
                );
              }
              if (!snap.hasData) {
                return const Center(
                  child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)),
                );
              }
              return InkWell(
                onTap: widget.onOpen,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Image.memory(snap.data!, fit: BoxFit.cover),
                    Positioned(
                      left: 8,
                      bottom: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.6),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          widget.label,
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12.5),
                        ),
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        ),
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
                decoration: BoxDecoration(
                  color: enabled ? tone.soft : const Color(0xFFF0F1F4),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Center(
                  child: busy
                      ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5, color: tone.strong))
                      : IconTheme.merge(
                          data: IconThemeData(color: enabled ? tone.strong : AppColors.muted),
                          child: icon,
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

  /// A web address as typed on a card ("www.x.com", "x.com/in/y") → https link; null if it isn't one.
  static Uri? _web(String v) {
    final t = v.trim();
    if (t.contains('@') || t.contains(' ') || !t.contains('.')) return null;
    final uri = Uri.tryParse(RegExp(r'^https?://', caseSensitive: false).hasMatch(t) ? t : 'https://$t');
    return uri != null && uri.host.contains('.') ? uri : null;
  }

  /// What tapping it opens (null: plain text), with an icon.
  (Uri, IconData)? _link() {
    switch (label) {
      case 'Email1' || 'Email2':
        return value.contains('@') ? (emailUri(value.trim()), Icons.mail_outline_rounded) : null;
      case 'Contact1' || 'Contact2' || 'Contact3':
        return whatsappNumber(value).length >= 6 ? (phoneUri(value), Icons.call_outlined) : null;
      case 'Website':
        final uri = _web(value);
        return uri == null ? null : (uri, Icons.open_in_new_rounded);
      case 'Address':
        // The whole address (street, city, state, country, zip) on the map.
        final where = ['Address', 'City', 'State', 'Zip Code', 'Country'].map((c) => contact[c]).whereType<String>().join(', ');
        return (
          Uri.parse('https://www.google.com/maps/search/?api=1&query=${Uri.encodeQueryComponent(where)}'),
          Icons.map_outlined,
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
    const linkStyle = TextStyle(fontSize: 14.5, color: AppColors.primary, fontWeight: FontWeight.w600);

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
                child: Text(p, style: linkStyle),
              )
            else
              Text(p, style: const TextStyle(fontSize: 14.5)),
        ],
      );
    } else if (link != null) {
      valueView = InkWell(
        borderRadius: BorderRadius.circular(6),
        onTap: () => openLink(context, link.$1),
        onLongPress: () => _copy(context, value),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Flexible(child: Text(value, style: linkStyle)),
            const SizedBox(width: 6),
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(link.$2, size: 16, color: AppColors.primary),
            ),
          ],
        ),
      );
    } else {
      valueView = SelectableText(value, style: const TextStyle(fontSize: 14.5));
    }

    return Padding(
      padding: EdgeInsets.fromLTRB(16, isPhone ? 2 : 10, isPhone ? 4 : 16, isPhone ? 2 : 10),
      child: Row(
        crossAxisAlignment: isPhone ? CrossAxisAlignment.center : CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 110,
            child: Text(label, style: Theme.of(context).textTheme.bodySmall?.copyWith(fontSize: 13)),
          ),
          Expanded(child: valueView),
          // Phones: WhatsApp too.
          if (isPhone)
            IconButton(
              tooltip: 'WhatsApp',
              onPressed: () => openLink(context, whatsappUri(value)),
              icon: const FaIcon(FontAwesomeIcons.whatsapp, size: 20, color: Color(0xFF25D366)),
            ),
        ],
      ),
    );
  }
}

/// "Ask Nitya": opens the AI chat about this card (answers from the card and the web).
class _AskNityaButton extends StatelessWidget {
  const _AskNityaButton({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        gradient: const LinearGradient(colors: [AppColors.primary, Color(0xFF7C3AED)]),
      ),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: const SizedBox(
            height: 48,
            width: double.infinity,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.auto_awesome, color: Colors.white, size: 20),
                SizedBox(width: 8),
                Text('Ask Nitya', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                SizedBox(width: 6),
                Text('· AI about this card', style: TextStyle(color: Color(0xDDFFFFFF), fontWeight: FontWeight.w500, fontSize: 13)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
