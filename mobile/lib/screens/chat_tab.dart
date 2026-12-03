import 'dart:io';
import 'dart:typed_data';

import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../app_state.dart';
import '../records.dart';
import '../scan_queue.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'home_tab.dart';
import 'plans_screen.dart';

/// Chat: send card photos (camera or gallery) and, if you like, notes by typing or voice. Cards are read in the
/// background (see ScanQueue), so you can keep sending; each one ends up as a contact in your Google Sheet.
/// The history is your saved contacts (photo, what was read, note) plus whatever is still being read.
class ChatTab extends StatefulWidget {
  const ChatTab({super.key});

  @override
  State<ChatTab> createState() => _ChatTabState();
}

/// One block of the conversation: a saved contact, or a card still in the queue.
sealed class _Entry {
  DateTime get at;
}

class _SavedEntry extends _Entry {
  _SavedEntry(this.contact);
  final Contact contact;
  @override
  DateTime get at => contact.date ?? DateTime(2000);
}

class _QueuedEntry extends _Entry {
  _QueuedEntry(this.item);
  final QueueItem item;
  @override
  DateTime get at => item.created;
}

class _ChatTabState extends State<ChatTab> {
  final _text = TextEditingController();
  static final _speech = SpeechToText();
  bool _listening = false;
  String _before = '';
  final _focus = FocusNode();

  /// Saved cards being deleted right now (by Date + name): shown dimmed with "Deleting…".
  final _deleting = <String>{};
  static String _key(Contact c) => '${c['Date']}|${c.title}';

  /// The card being replied to (a saved Contact or a QueueItem), like a WhatsApp reply. Null: the latest card.
  Object? _replyTo;

  /// Long-press on a card: Reply, Open contact, Delete.
  Future<void> _actions(Object target) async {
    final s = AppScope.read(context);
    final busy = target is QueueItem && (target.status == QueueStatus.reading || target.status == QueueStatus.saving);
    final choice = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(leading: const Icon(Icons.reply_rounded), title: const Text('Reply'), onTap: () => Navigator.pop(c, 'reply')),
            if (target is Contact)
              ListTile(leading: const Icon(Icons.person_outline), title: const Text('Open contact'), onTap: () => Navigator.pop(c, 'open')),
            ListTile(
              enabled: !busy,
              leading: Icon(Icons.delete_outline, color: busy ? AppColors.muted : const Color(0xFFDC2626)),
              title: Text('Delete', style: TextStyle(color: busy ? AppColors.muted : const Color(0xFFDC2626))),
              subtitle: busy ? const Text('Wait until this card has been read') : null,
              onTap: () => Navigator.pop(c, 'delete'),
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (!mounted || choice == null) return;
    if (choice == 'reply') return _reply(target);
    if (choice == 'open' && target is Contact) return openPage(context, ContactScreen(contact: target));
    if (choice != 'delete') return;

    if (target is QueueItem) {
      // Not read or saved yet: nothing in the Sheet, just take it off the queue.
      if (_replyTo == target) setState(() => _replyTo = null);
      await s.queue.remove(target);
      if (mounted) snack(context, 'Photo deleted.', kind: Toast.success);
      return;
    }
    final c = target as Contact;
    final ok = await confirm(
      context,
      icon: Icons.delete_outline,
      title: 'Delete ${c.title}?',
      message:
          'This removes the card from your Google Sheet and moves its photos to the Google Drive trash '
          '(you can restore them there for 30 days).',
      confirmLabel: 'Delete',
      danger: true,
    );
    if (!ok || !mounted) return;
    try {
      // The contact may have been reloaded since (new row number): delete the current one.
      final current = s.contacts.where((x) => x['Date'] == c['Date'] && x.title == c.title).firstOrNull ?? c;
      setState(() => _deleting.add(_key(c)));
      await s.deleteContact(current);
      if (_replyTo == c) setState(() => _replyTo = null);
      if (mounted) snack(context, '${c.title} deleted.', kind: Toast.success);
    } catch (e) {
      if (mounted) snack(context, "Couldn't delete: $e", kind: Toast.error);
    } finally {
      if (mounted) setState(() => _deleting.remove(_key(c)));
    }
  }

  void _reply(Object target) {
    setState(() => _replyTo = target);
    _focus.requestFocus();
  }

  @override
  void initState() {
    super.initState();
    _text.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    if (_listening) _speech.stop();
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _photo(ImageSource source) async {
    final s = AppScope.read(context);
    final picker = ImagePicker();
    final List<XFile> files = source == ImageSource.camera
        ? [?await picker.pickImage(source: ImageSource.camera, maxWidth: 2000, maxHeight: 2000, imageQuality: 90)]
        : await picker.pickMultiImage(maxWidth: 2000, maxHeight: 2000, imageQuality: 90, limit: 20);
    if (files.isEmpty) return;
    await s.queue.add([for (final f in files) f.path]);
    if (mounted && files.length > 1) snack(context, '${files.length} cards queued. They are read in the background.', kind: Toast.info);
  }

  Future<void> _send() async {
    final s = AppScope.read(context);
    final text = _text.text.trim();
    if (text.isEmpty) return;
    if (_listening) await _speech.stop();
    try {
      final target = _replyTo;
      if (target is QueueItem && s.queue.items.contains(target)) {
        await s.queue.addNoteToItem(target, text);
      } else if (target is Contact) {
        // The contact may have been reloaded since (new row number): use the current one.
        final current = s.contacts.where((c) => c['Date'] == target['Date'] && c.title == target.title).firstOrNull ?? target;
        await s.queue.addNoteToContact(current, text);
      } else {
        final to = await s.queue.addNote(text);
        if (!mounted) return;
        if (to == null) {
          snack(context, 'Send a card photo first. The note goes with it.', kind: Toast.info);
          return;
        }
      }
      if (!mounted) return;
      _text.clear();
      setState(() => (_listening = false, _replyTo = null));
    } catch (e) {
      if (mounted) snack(context, "Couldn't add the note: $e", kind: Toast.error);
    }
  }

  Future<void> _mic() async {
    if (_listening) {
      await _speech.stop();
      if (mounted) setState(() => _listening = false);
      return;
    }
    final ok = await _speech.initialize(
      onStatus: (st) {
        if ((st == 'done' || st == 'notListening') && mounted) setState(() => _listening = false);
      },
      onError: (_) {
        if (mounted) setState(() => _listening = false);
      },
    );
    if (!mounted) return;
    if (!ok) {
      snack(context, 'Voice notes need microphone permission and speech recognition on this phone.');
      return;
    }
    final t = _text.text.trim();
    _before = t.isEmpty ? '' : '$t ';
    setState(() => _listening = true);
    await _speech.listen(
      onResult: (SpeechRecognitionResult r) {
        _text.text = '$_before${r.recognizedWords}';
        _text.selection = TextSelection.collapsed(offset: _text.text.length);
      },
      listenOptions: SpeechListenOptions(listenMode: ListenMode.dictation, partialResults: true, cancelOnError: true),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    return ListenableBuilder(
      listenable: s.queue,
      builder: (context, _) {
        final q = s.queue;
        // Newest at the bottom, like a chat; the list is reversed so it opens at the bottom.
        final entries = <_Entry>[
          for (final c in s.contacts) _SavedEntry(c),
          for (final i in q.items) _QueuedEntry(i),
        ]..sort((a, b) => b.at.compareTo(a.at));
        final busy = q.waiting;
        return Column(
          children: [
            // Header
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Chat', style: Theme.of(context).textTheme.headlineMedium),
                        Text(
                          busy > 0
                              ? 'Reading $busy ${busy == 1 ? 'card' : 'cards'} in the background…'
                              : 'Send card photos. Notes are optional.',
                          style: Theme.of(context).textTheme.bodySmall?.copyWith(fontSize: 13.5),
                        ),
                      ],
                    ),
                  ),
                  if (busy > 0) const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)),
                ],
              ),
            ),
            if (!s.connected && !s.restoring)
              const Padding(padding: EdgeInsets.fromLTRB(20, 0, 20, 8), child: ConnectGooglePanel()),
            Expanded(
              child: entries.isEmpty && (s.restoring || s.loading)
                  // Opening the chat: the saved cards are still coming from Google.
                  ? const Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          CircularProgressIndicator(),
                          SizedBox(height: 14),
                          Text('Loading your cards…', style: TextStyle(color: AppColors.muted)),
                        ],
                      ),
                    )
                  : entries.isEmpty
                  ? const _Empty()
                  : ListView.builder(
                      reverse: true,
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
                      itemCount: entries.length,
                      itemBuilder: (context, i) => switch (entries[i]) {
                        _SavedEntry(:final contact) => _Swipe(
                            onReply: () => _reply(contact),
                            onLongPress: () => _actions(contact),
                            child: _SavedBlock(contact: contact, deleting: _deleting.contains(_key(contact))),
                          ),
                        _QueuedEntry(:final item) => _Swipe(
                            onReply: () => _reply(item),
                            onLongPress: () => _actions(item),
                            child: _QueuedBlock(item: item),
                          ),
                      },
                    ),
            ),
            if (_replyTo != null)
              _ReplyStrip(
                target: _replyTo!,
                onClose: () => setState(() => _replyTo = null),
              ),
            _Composer(
              focus: _focus,
              replying: _replyTo != null,
              controller: _text,
              listening: _listening,
              onCamera: () => _photo(ImageSource.camera),
              onGallery: () => _photo(ImageSource.gallery),
              onMic: _mic,
              onSend: _send,
            ),
          ],
        );
      },
    );
  }
}

// ---------- Blocks ----------

/// A saved card: your photo, what was read (tap to open the contact), and your note.
class _SavedBlock extends StatelessWidget {
  const _SavedBlock({required this.contact, this.deleting = false});
  final Contact contact;

  /// Being deleted: dimmed, with "Deleting…" over it.
  final bool deleting;

  @override
  Widget build(BuildContext context) {
    if (!deleting) return _content(context);
    return Stack(
      alignment: Alignment.center,
      children: [
        Opacity(opacity: 0.35, child: IgnorePointer(child: _content(context))),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(99),
            boxShadow: const [BoxShadow(color: Color(0x22000000), blurRadius: 12, offset: Offset(0, 3))],
          ),
          child: const Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFFDC2626))),
              SizedBox(width: 10),
              Text('Deleting…', style: TextStyle(fontWeight: FontWeight.w700, color: Color(0xFFDC2626))),
            ],
          ),
        ),
      ],
    );
  }

  Widget _content(BuildContext context) {
    final c = contact;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        children: [
          if (c['Card'] != null) _Mine(child: _DrivePhoto(link: c['Card']!)),
          _Theirs(
            onTap: () => openPage(context, ContactScreen(contact: c)),
            child: _ContactSummary(contact: c),
          ),
          // Each note (the first one, then each reply) as its own bubble.
          if (c.note != null)
            for (final n in c.note!.split('\n').where((l) => l.trim().isNotEmpty)) _Mine(child: _NoteText(n)),
          if (c.date != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(timeLabelShort(c.date!), style: const TextStyle(color: AppColors.muted, fontSize: 11.5)),
            ),
        ],
      ),
    );
  }
}

/// A card still being read: your photo, its status, and any notes you sent with it.
class _QueuedBlock extends StatelessWidget {
  const _QueuedBlock({required this.item});
  final QueueItem item;

  @override
  Widget build(BuildContext context) {
    final s = AppScope.read(context);
    final failed = item.status == QueueStatus.failed;
    final (icon, text) = switch (item.status) {
      QueueStatus.queued => (Icons.schedule_rounded, s.connected ? 'Queued' : 'Waiting for Google Drive'),
      QueueStatus.reading => (Icons.document_scanner_outlined, 'Reading the card…'),
      QueueStatus.saving => (Icons.cloud_upload_outlined, 'Saving to your Google Sheet…'),
      QueueStatus.failed => (Icons.error_outline_rounded, item.error ?? "Couldn't read this card."),
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        children: [
          _Mine(child: ClipRRect(borderRadius: BorderRadius.circular(12), child: Image.file(File(item.photoPath), width: 220, fit: BoxFit.cover))),
          for (final n in item.notes) _Mine(child: _NoteText(n)),
          _Theirs(
            color: failed ? const Color(0xFFFDE8E8) : null,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (item.status == QueueStatus.reading || item.status == QueueStatus.saving)
                      const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    else
                      Icon(icon, size: 18, color: failed ? const Color(0xFFDC2626) : AppColors.muted),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        text,
                        style: TextStyle(fontWeight: FontWeight.w600, color: failed ? const Color(0xFF991B1B) : AppColors.text),
                      ),
                    ),
                  ],
                ),
                if (failed)
                  Wrap(
                    spacing: 4,
                    children: [
                      if (item.needsPlan)
                        TextButton(onPressed: () => openPage(context, const PlansScreen()), child: const Text('See plans')),
                      TextButton(onPressed: () => s.queue.retry(item), child: const Text('Retry')),
                      TextButton(
                        onPressed: () => s.queue.remove(item),
                        style: TextButton.styleFrom(foregroundColor: const Color(0xFFDC2626)),
                        child: const Text('Remove'),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ContactSummary extends StatelessWidget {
  const _ContactSummary({required this.contact});
  final Contact contact;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    Widget line(IconData icon, String text) => Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 15, color: AppColors.primary),
              const SizedBox(width: 6),
              Flexible(child: Text(text, style: const TextStyle(fontSize: 13.5), overflow: TextOverflow.ellipsis)),
            ],
          ),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.check_circle_rounded, size: 16, color: AppColors.good),
            const SizedBox(width: 6),
            Flexible(child: Text(c.title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5))),
          ],
        ),
        if (c.roleLine.isNotEmpty) Text(c.roleLine, style: const TextStyle(color: AppColors.muted, fontSize: 13)),
        if (c.phone != null) line(Icons.call_rounded, c.phone!),
        if (c.email != null) line(Icons.mail_rounded, c.email!),
        const SizedBox(height: 4),
        const Text('Saved · tap to open', style: TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w700)),
      ],
    );
  }
}

// ---------- Reply (swipe right or long-press, like WhatsApp) ----------

/// Swipe a card to the right (it follows your finger, then springs back) or long-press it, to reply to it.
class _Swipe extends StatefulWidget {
  const _Swipe({required this.child, required this.onReply, required this.onLongPress});
  final Widget child;
  final VoidCallback onReply;
  final VoidCallback onLongPress;

  @override
  State<_Swipe> createState() => _SwipeState();
}

class _SwipeState extends State<_Swipe> {
  double _dx = 0;
  static const _trigger = 64.0;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.translucent,
      onLongPress: widget.onLongPress,
      onHorizontalDragUpdate: (d) => setState(() => _dx = (_dx + d.delta.dx).clamp(0, 90)),
      onHorizontalDragEnd: (_) {
        if (_dx >= _trigger) widget.onReply();
        setState(() => _dx = 0);
      },
      onHorizontalDragCancel: () => setState(() => _dx = 0),
      child: Stack(
        alignment: Alignment.centerLeft,
        children: [
          Opacity(
            opacity: (_dx / _trigger).clamp(0, 1),
            child: const Padding(
              padding: EdgeInsets.only(left: 6),
              child: CircleAvatar(
                radius: 15,
                backgroundColor: AppColors.primarySoft,
                child: Icon(Icons.reply_rounded, size: 18, color: AppColors.primary),
              ),
            ),
          ),
          AnimatedContainer(
            duration: Duration(milliseconds: _dx == 0 ? 180 : 0),
            transform: Matrix4.translationValues(_dx, 0, 0),
            child: widget.child,
          ),
        ],
      ),
    );
  }
}

/// Above the typing box while replying: which card the note goes to, with ✕ to cancel.
class _ReplyStrip extends StatelessWidget {
  const _ReplyStrip({required this.target, required this.onClose});
  final Object target;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final (String title, Widget? thumb) = switch (target) {
      Contact c => (c.title, c['Card'] == null ? null : _DrivePhoto(link: c['Card']!, width: 44, height: 30)),
      QueueItem i => (
          'The card you sent at ${i.created.hour.toString().padLeft(2, '0')}:${i.created.minute.toString().padLeft(2, '0')}',
          ClipRRect(borderRadius: BorderRadius.circular(6), child: Image.file(File(i.photoPath), width: 44, height: 30, fit: BoxFit.cover)),
        ),
      _ => ('the card', null),
    };
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 8, 6, 8),
      decoration: const BoxDecoration(
        color: AppColors.primarySoft,
        border: Border(top: BorderSide(color: AppColors.border), left: BorderSide(color: AppColors.primary, width: 4)),
      ),
      child: Row(
        children: [
          ?thumb,
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Replying to', style: TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w800)),
                Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
              ],
            ),
          ),
          IconButton(tooltip: 'Cancel reply', onPressed: onClose, icon: const Icon(Icons.close_rounded)),
        ],
      ),
    );
  }
}

// ---------- Bubbles ----------

/// Something you sent: on the right, in blue.
class _Mine extends StatelessWidget {
  const _Mine({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: const EdgeInsets.only(top: 6, left: 60),
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(
          color: AppColors.primary,
          borderRadius: const BorderRadius.only(
            topLeft: Radius.circular(16),
            topRight: Radius.circular(16),
            bottomLeft: Radius.circular(16),
            bottomRight: Radius.circular(4),
          ),
        ),
        child: child,
      ),
    );
  }
}

/// The app's reply: on the left, in white.
class _Theirs extends StatelessWidget {
  const _Theirs({required this.child, this.onTap, this.color});
  final Widget child;
  final VoidCallback? onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(top: 6, right: 60),
        child: Material(
          color: color ?? AppColors.surface,
          shape: const RoundedRectangleBorder(
            borderRadius: BorderRadius.only(
              topLeft: Radius.circular(16),
              topRight: Radius.circular(16),
              bottomLeft: Radius.circular(4),
              bottomRight: Radius.circular(16),
            ),
            side: BorderSide(color: AppColors.border),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(onTap: onTap, child: Padding(padding: const EdgeInsets.fromLTRB(14, 10, 14, 10), child: child)),
        ),
      ),
    );
  }
}

class _NoteText extends StatelessWidget {
  const _NoteText(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
        child: Text(text, style: const TextStyle(color: Colors.white, fontSize: 15, height: 1.35)),
      );
}

/// A saved card's photo, loaded from the user's Google Drive.
class _DrivePhoto extends StatefulWidget {
  const _DrivePhoto({required this.link, this.width = 220, this.height = 138});
  final String link;
  final double width;
  final double height;

  @override
  State<_DrivePhoto> createState() => _DrivePhotoState();
}

class _DrivePhotoState extends State<_DrivePhoto> {
  late final Future<Uint8List> _bytes = AppScope.read(context).sheet.photo(widget.link);

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(widget.width < 100 ? 6 : 12),
      child: SizedBox(
        width: widget.width,
        height: widget.height,
        child: FutureBuilder<Uint8List>(
          future: _bytes,
          builder: (context, snap) => snap.hasData
              ? Image.memory(snap.data!, fit: BoxFit.cover)
              : Container(
                  color: const Color(0x33FFFFFF),
                  child: Center(
                    child: snap.hasError
                        ? const Icon(Icons.image_not_supported_outlined, color: Colors.white70)
                        : const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)),
                  ),
                ),
        ),
      ),
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: const BoxDecoration(color: AppColors.primarySoft, shape: BoxShape.circle),
              child: const Icon(Icons.forum_outlined, color: AppColors.primary, size: 34),
            ),
            const SizedBox(height: 14),
            Text('Snap cards, keep going', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 6),
            const Text(
              'Take or choose photos of business cards. They are read in the background and saved to your Google Sheet. '
              'Add a note by typing or speaking, if you like.',
              textAlign: TextAlign.center,
              style: TextStyle(color: AppColors.muted, height: 1.4),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------- Composer ----------

class _Composer extends StatelessWidget {
  const _Composer({
    required this.focus,
    required this.replying,
    required this.controller,
    required this.listening,
    required this.onCamera,
    required this.onGallery,
    required this.onMic,
    required this.onSend,
  });
  final FocusNode focus;
  final bool replying;
  final TextEditingController controller;
  final bool listening;
  final VoidCallback onCamera;
  final VoidCallback onGallery;
  final VoidCallback onMic;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    final hasText = controller.text.trim().isNotEmpty;
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
      decoration: const BoxDecoration(color: AppColors.surface, border: Border(top: BorderSide(color: AppColors.border))),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          IconButton(tooltip: 'Take a photo', onPressed: onCamera, icon: const Icon(Icons.photo_camera_rounded, color: AppColors.primary)),
          IconButton(tooltip: 'Choose photos', onPressed: onGallery, icon: const Icon(Icons.photo_library_outlined, color: AppColors.primary)),
          Expanded(
            child: TextField(
              focusNode: focus,
              controller: controller,
              minLines: 1,
              maxLines: 4,
              maxLength: 1000,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(
                hintText: listening
                    ? 'Listening… speak your note'
                    : replying
                        ? 'Your note for this card'
                        : 'Note for the last card (optional)',
                counterText: '',
                isDense: true,
                contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                filled: true,
                fillColor: AppColors.background,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(22), borderSide: BorderSide.none),
              ),
            ),
          ),
          const SizedBox(width: 6),
          hasText && !listening
              ? IconButton.filled(
                  tooltip: 'Send note',
                  onPressed: onSend,
                  style: IconButton.styleFrom(backgroundColor: AppColors.primary),
                  icon: const Icon(Icons.send_rounded, color: Colors.white),
                )
              : IconButton.filled(
                  tooltip: listening ? 'Stop' : 'Speak a note',
                  onPressed: listening ? onSend : onMic,
                  style: IconButton.styleFrom(backgroundColor: listening ? const Color(0xFFDC2626) : AppColors.navy),
                  icon: Icon(listening ? Icons.stop_rounded : Icons.mic_rounded, color: Colors.white),
                ),
        ],
      ),
    );
  }
}

/// "Today 10:42", "Yesterday 18:05" or "2 Dec 18:05".
String timeLabelShort(DateTime d) {
  final now = DateTime.now();
  final t = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  final day = DateTime(d.year, d.month, d.day);
  final today = DateTime(now.year, now.month, now.day);
  if (day == today) return 'Today $t';
  if (day == today.subtract(const Duration(days: 1))) return 'Yesterday $t';
  return '${shortDate(d)} $t';
}
