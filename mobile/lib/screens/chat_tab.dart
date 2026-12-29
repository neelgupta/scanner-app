import '../app_icons.dart';
import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../reminders.dart';
import '../app_state.dart';
import '../email_api.dart';
import '../event_picker.dart';
import '../phone_contact.dart';
import '../photo_viewer.dart';
import '../records.dart';
import '../scan_queue.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'email_details.dart';
import 'email_templates_screen.dart';
import 'home_tab.dart';
import '../brand.dart';
import 'filters_screen.dart';
import 'nitya_screen.dart';
import 'plans_screen.dart';

/// Chat: send card photos (camera or gallery) and, if you like, notes by typing or voice. Cards are read in the
/// background (see ScanQueue), so you can keep sending; each one ends up as a contact in your Google Sheet.
/// The history is your saved contacts (photo, what was read, note) plus whatever is still being read.
class ChatTab extends StatefulWidget {
  const ChatTab({super.key, this.onBack});

  /// The back button at the top left (the chat is full screen, without the bottom bar).
  final VoidCallback? onBack;

  @override
  State<ChatTab> createState() => ChatTabState();
}

/// One message, at the time it happened. `target` is the card it's about: a saved Contact or a QueueItem.
sealed class _Msg {
  _Msg(this.target, this.at);
  final Object target;
  final DateTime at;

  /// For messages at the same moment: photo, then reply, then notes.
  int get order;
}

/// A card photo you sent.
class _PhotoMsg extends _Msg {
  _PhotoMsg(super.target, super.at);
  @override
  int get order => 0;
}

/// The AI's reply: the card's details (or why it couldn't be read), quoting the photo.
class _ReplyMsg extends _Msg {
  _ReplyMsg(super.target, super.at);
  @override
  int get order => 1;
}

/// A note you sent.
class _NoteMsg extends _Msg {
  _NoteMsg(super.target, super.at, this.text);
  final String text;
  @override
  int get order => 2;
}

/// The camera, for one card photo (null: closed without one). Used by the Chat and the scan buttons.
Future<XFile?> takeCardPhoto() =>
    ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1600, maxHeight: 1600, imageQuality: 85);

/// The whole chat, oldest first: photos when you sent them, each reply when it came, notes when you sent them.
List<_Msg> _messages(AppState s) {
  final q = s.queue;
  final out = <_Msg>[];
  bool isNote(ChatEvent e) => e.kind == ChatKind.note && e.text != null;

  for (final i in q.items) {
    out.add(_PhotoMsg(i, i.created));
    final logged = q.log.where((e) => isNote(e) && e.queueId == i.id).toList();
    for (final e in logged) {
      out.add(_NoteMsg(i, e.at, e.text!));
    }
    for (final n in i.notes.where((n) => !logged.any((e) => e.text == n))) {
      out.add(_NoteMsg(i, i.created, n));
    }
    if (i.status == QueueStatus.failed) out.add(_ReplyMsg(i, i.failedAt ?? i.created));
  }

  // Cards sent in the chat, and those read in the background from the Scan screen ("Keep scanning").
  final readHere = {for (final e in q.log) if (e.kind == ChatKind.reply && e.cardId != null) e.cardId};
  for (final c in s.contacts.where((c) => c.fromChat || readHere.contains(c.cardId))) {
    final id = c.cardId;
    final key = contactKey(c);
    final reply = id == null ? null : q.log.where((e) => e.kind == ChatKind.reply && e.cardId == id).firstOrNull;
    final photoAt = reply == null
        ? null
        : q.log.where((e) => e.kind == ChatKind.photo && e.queueId == reply.queueId).firstOrNull?.at;
    // Cards from before the chat kept times (or from another phone): everything at the time it was saved.
    final saved = c.date ?? DateTime(2000);
    final replyAt = reply?.at ?? saved;
    if (c['Card'] != null) out.add(_PhotoMsg(c, photoAt ?? saved));
    out.add(_ReplyMsg(c, replyAt));
    // Notes: the contact's note is what counts (it may have been edited on the contact page); the log gives times.
    final remaining = (c.note ?? '').split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty).toList();
    final logged = q.log.where((e) =>
        isNote(e) &&
        ((id != null && e.cardId == id) || (reply?.queueId != null && e.queueId == reply!.queueId) || e.key == key));
    for (final e in logged) {
      if (remaining.remove(e.text)) out.add(_NoteMsg(c, e.at, e.text!));
    }
    for (final l in remaining) {
      out.add(_NoteMsg(c, replyAt, l));
    }
  }

  out.sort((a, b) {
    final t = a.at.compareTo(b.at);
    return t != 0 ? t : a.order.compareTo(b.order);
  });
  return out;
}

/// The card whose photo was sent last (read or not): a note typed without replying is for it. Cards read in the same
/// minute have the same saved time, so it goes by when each photo was sent.
Object? _lastCard(AppState s) {
  final sent = <Object, DateTime>{};
  // Oldest first, so a card's photo comes before its reply.
  for (final m in _messages(s)) {
    if (m is! _NoteMsg) sent.putIfAbsent(m.target, () => m.at);
  }
  Object? last;
  for (final e in sent.entries) {
    if (last == null || !e.value.isBefore(sent[last]!)) last = e.key;
  }
  return last;
}

class ChatTabState extends State<ChatTab> {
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

  /// The header's search box, and the filters: with either in use only the matching cards' messages show.
  final _search = TextEditingController();
  bool _searching = false;
  ContactFilters _filters = const ContactFilters();

  bool _matches(Object target) {
    final q = _searching ? _search.text.trim() : '';
    if (q.isEmpty && _filters.count == 0) return true;
    // A photo not read yet has no details: only "Card scan: Reading" finds it.
    if (target is QueueItem) {
      return q.isEmpty &&
          _filters.contactCount == 0 &&
          _filters.scan.contains(ContactFilters.reading) &&
          target.status != QueueStatus.failed;
    }
    return target is Contact && _filters.matches(target) && target.matches(q);
  }

  final _scroll = ScrollController();

  /// Each card photo's bubble, so tapping a reply or note can scroll to it. By [_photoId].
  final _photoKeys = <String, GlobalKey>{};

  /// The photo just scrolled to: highlighted for a moment, like WhatsApp.
  String? _flash;

  /// Template emails per saved card (by card id), shown under each reply: sent, scheduled, waiting.
  Map<String, List<SentEmail>> _emails = {};
  Set<String> _emailCards = {};
  Timer? _emailPoll;

  /// Keeps [_emails] for the cards in the chat: loads when the cards change, and every 15 s while one is on its way.
  void _watchEmails(Set<String> ids) {
    if (ids.length == _emailCards.length && ids.containsAll(_emailCards)) return;
    _emailCards = ids;
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadEmails());
  }

  Future<void> _loadEmails() async {
    _emailPoll?.cancel();
    if (_emailCards.isEmpty || !mounted) return;
    try {
      final list = await EmailApi(AppScope.read(context).session).outboxFor(_emailCards);
      if (!mounted) return;
      final byCard = <String, List<SentEmail>>{};
      for (final e in list) {
        (byCard[e.cardId] ??= []).add(e);
      }
      setState(() => _emails = byCard);
      final moving = list.any((e) => e.status == 'sending' || (e.status == 'pending' && !e.sendAt.isAfter(DateTime.now())));
      // A card just saved gets its automatic email a moment later: look again soon after new cards too.
      _emailPoll = Timer(Duration(seconds: moving ? 5 : 15), _loadEmails);
    } catch (_) {
      _emailPoll = Timer(const Duration(seconds: 30), _loadEmails);
    }
  }

  /// "Email" on a reply: pick one of the user's templates and send it to this person now.
  Future<void> _email(Contact c) async {
    final e = await sendTemplateEmail(context, c, sent: _emails[c.cardId] ?? const []);
    if (e == null || !mounted) return;
    setState(() => (_emails[c.cardId!] ??= []).insert(0, e));
    _emailPoll?.cancel();
    _emailPoll = Timer(const Duration(seconds: 4), _loadEmails);
  }

  String _photoId(Object target) => switch (target) {
        Contact c => 'c|${_key(c)}',
        QueueItem i => 'q|${i.id}',
        _ => '',
      };

  /// Scrolls up to the photo a reply or note is about and highlights it. Photos are always older than their
  /// replies and notes, so it's further up; if it isn't built yet, scroll up until it is.
  Future<void> _showPhoto(Object target) async {
    final id = _photoId(target);
    final key = _photoKeys.putIfAbsent(id, GlobalKey.new);
    for (var i = 0; i < 60 && key.currentContext == null && _scroll.hasClients; i++) {
      final p = _scroll.position;
      if (p.pixels >= p.maxScrollExtent) {
        if (_hidden == 0) break;
        _more(); // the photo is older than what's built: build more, then keep looking
        await WidgetsBinding.instance.endOfFrame;
        if (!mounted) return;
        continue;
      }
      _scroll.jumpTo((p.pixels + p.viewportDimension * 0.8).clamp(0, p.maxScrollExtent));
      await WidgetsBinding.instance.endOfFrame;
      if (!mounted) return;
    }
    final ctx = key.currentContext;
    if (ctx == null || !ctx.mounted) return;
    await Scrollable.ensureVisible(ctx, alignment: 0.3, duration: const Duration(milliseconds: 350), curve: Curves.easeOutCubic);
    if (!mounted) return;
    setState(() => _flash = id);
    await Future<void>.delayed(const Duration(milliseconds: 1400));
    if (mounted && _flash == id) setState(() => _flash = null);
  }

  Future<void> _saveToPhone(Contact c) async {
    try {
      if (await saveToPhoneContacts(c) && mounted) snack(context, '${c.title} saved to your phone contacts.', kind: Toast.success);
    } on PlatformException catch (e) {
      if (mounted) snack(context, "Couldn't open Contacts: ${e.message ?? e.code}", kind: Toast.error);
    }
  }

  /// "Delete" in a card's ⋮ menu: a photo not read yet comes off the queue; a saved card, after asking, is deleted.
  Future<void> _delete(Object target) async {
    final s = AppScope.read(context);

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
      icon: AppIcons.trash2,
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
    _scroll.addListener(() {
      if (!_scroll.hasClients) return;
      final up = _scroll.offset > 300;
      if (up != _scrolledUp) setState(() => _scrolledUp = up);
      // Close to the oldest built message: build older ones before you reach the top.
      final p = _scroll.position;
      if (p.pixels > p.maxScrollExtent - 600) _more();
    });
  }

  /// Scrolled up from the latest message (the ⌄ button shows).
  bool _scrolledUp = false;

  /// How many of the latest messages the chat builds; older ones are added as you scroll up ([_more]).
  static const _page = 40;
  int _shown = _page;

  /// Older messages not built yet.
  int _hidden = 0;

  /// Near the top: the next [_page] older messages.
  void _more() {
    if (_hidden == 0) return;
    setState(() => _shown += _page);
  }

  /// A row's identity: the day for a date line; else the kind of message, its card and its time.
  String _rowKey(Object row) => switch (row) {
        DateTime d => 'day|${d.toIso8601String()}',
        _PhotoMsg m => 'photo|${_photoId(m.target)}',
        _ReplyMsg m => 'reply|${_photoId(m.target)}',
        _NoteMsg m => 'note|${_photoId(m.target)}|${m.at.microsecondsSinceEpoch}|${m.text.hashCode}',
        _ => '$row',
      };

  void _toLatest() {
    if (!_scroll.hasClients) return;
    _scroll.animateTo(0, duration: const Duration(milliseconds: 350), curve: Curves.easeOutCubic);
  }

  @override
  void dispose() {
    if (_listening) _speech.stop();
    _text.dispose();
    _search.dispose();
    _focus.dispose();
    _scroll.dispose();
    _emailPoll?.cancel();
    super.dispose();
  }

  Future<void> _photo(ImageSource source) async {
    final s = AppScope.read(context);
    final List<XFile> files = source == ImageSource.camera
        ? [?await takeCardPhoto()]
        : await ImagePicker().pickMultiImage(maxWidth: 1600, maxHeight: 1600, imageQuality: 85, limit: 20);
    if (files.isEmpty) return;
    await s.queue.add([for (final f in files) f.path]);
    if (!mounted) return;
    files.length > 1
        ? snack(context, '${files.length} cards queued. They are read in the background.', kind: Toast.info)
        : snack(context, 'Card sent. It is read in the background.', kind: Toast.info);
  }

  Future<void> _send() async {
    final s = AppScope.read(context);
    final text = _text.text.trim();
    if (text.isEmpty) return;
    if (_listening) await _speech.stop();
    try {
      // Replying: that card. Otherwise (or if the replied-to photo is gone): the card sent last.
      final replied = _replyTo;
      final target = replied is Contact || (replied is QueueItem && s.queue.items.contains(replied)) ? replied : _lastCard(s);
      if (target is QueueItem) {
        await s.queue.addNoteToItem(target, text);
      } else if (target is Contact) {
        // The contact may have been reloaded since (new row number): use the current one.
        final current = s.contacts.where((c) => c['Date'] == target['Date'] && c.title == target.title).firstOrNull ?? target;
        await s.queue.addNoteToContact(current, text);
      } else {
        // The mic may have been stopped just above: the screen can be gone by now.
        if (mounted) snack(context, 'Send a card photo first. The note goes with it.', kind: Toast.info);
        return;
      }
      if (!mounted) return;
      _text.clear();
      setState(() => (_listening = false, _replyTo = null));
      snack(context, 'Note added.', kind: Toast.success);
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

  /// "Remind me" under a card: date and time, a notification, and the phone's calendar.
  Future<void> _remind(Contact c) async {
    final s = AppScope.read(context);
    final key = reminderKey(c);
    final choice = await askReminder(context, title: c.title, current: s.reminders[key]);
    if (choice == null || !mounted) return;
    if (choice.remove) return s.removeReminder(key);
    final reminder = CardReminder(cardKey: key, title: c.title, at: choice.at!, note: choice.note);
    final notify = await s.setReminder(reminder);
    final added = !choice.calendar || await addToCalendar(reminder);
    if (!mounted) return;
    if (!notify) {
      await showError(context, 'Notifications are off', "The reminder is saved, but this phone won't notify you until you allow notifications for NoKard in its settings.");
    } else if (!added) {
      await showError(context, 'No calendar app', 'The reminder is set, but no calendar app could be opened on this phone.');
    } else {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Reminder set for ${reminderLabel(reminder.at)}')));
    }
  }

  Widget _bubble(_Msg m, bool deleting, {required bool quote}) {
    final t = m.target;
    final hasPhoto = t is QueueItem || (t is Contact && t['Card'] != null);
    final VoidCallback? showPhoto = hasPhoto ? () => _showPhoto(t) : null;
    return switch (m) {
      _PhotoMsg() => KeyedSubtree(
          key: _photoKeys.putIfAbsent(_photoId(t), GlobalKey.new),
          child: _PhotoBubble(
            target: t,
            at: m.at,
            highlight: _flash == _photoId(t),
          ),
        ),
      _ReplyMsg() => _ReplyBubble(
          target: t,
          at: m.at,
          deleting: deleting,
          onShowPhoto: showPhoto,
          onSave: t is Contact ? () => _saveToPhone(t) : null,
          onRemind: t is Contact ? () => _remind(t) : null,
          reminder: t is Contact ? AppScope.read(context).reminders[reminderKey(t)] : null,
          onNote: () => _reply(t),
          onDelete: () => _delete(t),
          // Email: saved cards with an address (and on the server, so the email can be filled in from them).
          onEmail: t is Contact && t.email != null && t.cardId != null ? () => _email(t) : null,
          emails: t is Contact ? _emails[t.cardId] ?? const [] : const [],
        ),
      _NoteMsg(:final text) => _NoteBubble(target: t, at: m.at, text: text, quote: quote, onShowPhoto: showPhoto),
    };
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    return ListenableBuilder(
      listenable: s.queue,
      builder: (context, _) {
        // Oldest first with a date line where the day changes; then reversed, so the list opens at the bottom.
        final all = _messages(s);
        final msgs = [
          for (final m in all)
            if (_matches(m.target)) m,
        ];
        _watchEmails({
          for (final m in msgs)
            if (m is _ReplyMsg && m.target is Contact && (m.target as Contact).cardId != null) (m.target as Contact).cardId!,
        });
        // Only the latest [_shown] messages are built; scrolling near the top shows the next ones (see initState).
        _hidden = math.max(0, msgs.length - _shown);
        final window = _hidden == 0 ? msgs : msgs.sublist(_hidden);
        final rows = <Object>[];
        DateTime? day;
        for (final m in window) {
          final d = DateTime(m.at.year, m.at.month, m.at.day);
          if (d != day) rows.add(day = d);
          rows.add(m);
        }
        final entries = rows.reversed.toList();
        // Each row's key, so a row keeps its own state (a photo loading, its size) when rows above or below it come
        // and go, instead of Flutter handing it to the message that's now at its position.
        // (Two cards saved at the same minute with the same name would share one: the second gets "#2".)
        final seen = <String, int>{};
        final keys = [
          for (final r in entries)
            if (_rowKey(r) case final k) (seen[k] = (seen[k] ?? 0) + 1) == 1 ? k : '$k#${seen[k]}',
        ];
        final index = {for (final (i, k) in keys.indexed) k: i};
        return Column(
          children: [
            // Header: who you're sending to (NoKard) and the event new cards are saved under.
            Container(
              color: AppColors.surface,
              padding: EdgeInsets.fromLTRB(widget.onBack != null ? 4 : 16, 6, 6, 8),
              child: Row(
                children: [
                  if (widget.onBack != null)
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: 'Back',
                      icon: const Icon(AppIcons.chevronLeft, size: 28),
                      onPressed: widget.onBack,
                    ),
                  const CircleAvatar(radius: 19, backgroundColor: AppColors.navy, child: _ChatMark()),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Builder(
                      builder: (chip) => InkWell(
                        onTap: () => chooseEvent(chip),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('NoKard', style: Theme.of(context).textTheme.titleMedium),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Flexible(
                                  child: Text(
                                    s.currentEvent == null
                                            ? 'No event'
                                            : 'Saving to ${s.currentEvent}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: Theme.of(context).textTheme.bodySmall,
                                  ),
                                ),
                                const Icon(AppIcons.chevronDown, size: 16, color: AppColors.muted),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: _searching ? 'Close search' : 'Search',
                    icon: const Icon(AppIcons.search),
                    onPressed: () => setState(() {
                      _searching = !_searching;
                      _search.clear();
                    }),
                  ),
                  IconButton(
                    tooltip: 'Filters',
                    icon: Badge(
                      isLabelVisible: _filters.count > 0,
                      label: Text('${_filters.count}'),
                      backgroundColor: AppColors.primary,
                      child: const Icon(AppIcons.listFilter),
                    ),
                    onPressed: () async {
                      final picked = await openPage<ContactFilters>(
                        context,
                        FiltersScreen(filters: _filters, contacts: s.contacts, duplicates: false, cardScan: true),
                      );
                      if (picked != null && mounted) setState(() => _filters = picked);
                    },
                  ),
                ],
              ),
            ),
            if (_searching)
              Container(
                color: AppColors.surface,
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
                child: TextField(
                  controller: _search,
                  autofocus: true,
                  onChanged: (_) => setState(() {}),
                  textAlignVertical: TextAlignVertical.center,
                  style: const TextStyle(fontSize: 14),
                  decoration: InputDecoration(
                    hintText: 'Search with name, status, tag, etc...',
                    prefixIcon: const Icon(AppIcons.search, size: 18),
                    fillColor: AppColors.surface,
                    contentPadding: const EdgeInsets.symmetric(vertical: 12),
                    border: _searchBorder,
                    enabledBorder: _searchBorder,
                    focusedBorder: _searchBorder,
                  ),
                ),
              ),
            if (!s.connected && !s.restoring)
              const Padding(padding: EdgeInsets.fromLTRB(16, 0, 16, 8), child: ConnectGooglePanel(collapsible: true))
            else if (s.connected && s.toSync > 0)
              const Padding(padding: EdgeInsets.fromLTRB(16, 0, 16, 8), child: SyncBanner()),
            Expanded(
              // The chat's wallpaper (a faint pattern, like WhatsApp's), with the scroll-to-latest button over it.
              child: CustomPaint(
                painter: const ChatWallpaper(),
                isComplex: true,
                // Scrolling repaints only the list, not the wallpaper under it.
                child: RepaintBoundary(child: Stack(
                  children: [
                    Positioned.fill(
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
                  ? (all.isEmpty ? const _Empty() : const Center(child: Text('No cards match.', style: TextStyle(color: AppColors.muted))))
                  : ListView.builder(
                      controller: _scroll,
                      reverse: true,
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
                      itemCount: entries.length,
                      findChildIndexCallback: (key) => key is ValueKey<String> ? index[key.value] : null,
                      itemBuilder: (context, i) {
                        final row = entries[i];
                        if (row is DateTime) return _DayLine(row, key: ValueKey(keys[i]));
                        final m = row as _Msg;
                        final deleting = m.target is Contact && _deleting.contains(_key(m.target as Contact));
                        // The list is newest first: the one above this on screen is entries[i + 1]. A bubble starts a
                        // run (tail, more space) unless that one is from the same side.
                        final above = i + 1 < entries.length ? entries[i + 1] : null;
                        final first = above is! _Msg || (above is _ReplyMsg) != (m is _ReplyMsg);
                        return _BubbleGroup(
                          key: ValueKey(keys[i]),
                          first: first,
                          child: _Swipe(
                            onReply: () => _reply(m.target),
                            child: Opacity(
                              opacity: deleting ? 0.4 : 1,
                              child: IgnorePointer(
                                ignoring: deleting,
                                // A note says which card it's for only when that isn't the one just above it.
                                child: _bubble(m, deleting, quote: above is! _Msg || above.target != m.target),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                    ),
                    // Scrolled up: a round ⌄ at the bottom right goes back to the latest, like WhatsApp.
                    Positioned(
                      right: 12,
                      bottom: 12,
                      child: AnimatedScale(
                        scale: _scrolledUp ? 1 : 0,
                        duration: const Duration(milliseconds: 160),
                        child: Material(
                          color: AppColors.surface,
                          shape: const CircleBorder(),
                          elevation: 3,
                          child: InkWell(
                            customBorder: const CircleBorder(),
                            onTap: _toLatest,
                            child: const SizedBox(
                              width: 42,
                              height: 42,
                              child: Icon(AppIcons.chevronsDown, color: AppColors.muted),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                )),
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

// ---------- Messages ----------

final _searchBorder = OutlineInputBorder(
  borderRadius: BorderRadius.circular(99),
  borderSide: const BorderSide(color: AppColors.border),
);

String _hm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

/// Time (and status) in the corner of a bubble, like WhatsApp.
class _Stamp extends StatelessWidget {
  const _Stamp(this.at, {this.icon});
  final DateTime at;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(6, 2, 6, 2),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_hm(at), style: const TextStyle(color: AppColors.muted, fontSize: 11.5)),
            if (icon != null) ...[
              const SizedBox(width: 4),
              // Read and saved: blue double tick, like WhatsApp's read receipt.
              Icon(icon, size: 15, color: icon == AppIcons.checkCheck ? const Color(0xFF34B7F1) : AppColors.muted),
            ],
          ],
        ),
      );
}

/// The photo a reply or note is about, in a strip at the top of the bubble (like WhatsApp): "You", what it is, and
/// the photo small.
class _Quote extends StatelessWidget {
  const _Quote({required this.target, this.line = 'Card photo', this.expand = true});
  final Object target;
  final String line;

  /// As wide as the bubble; otherwise only as wide as its words.
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final Widget? thumb = switch (target) {
      Contact c => c['Card'] == null ? null : _DrivePhoto(link: c['Card']!, width: 46, height: 36),
      QueueItem i => ClipRRect(borderRadius: BorderRadius.circular(6), child: Image.file(File(i.photoPath), width: 46, height: 36, fit: BoxFit.cover)),
      _ => null,
    };
    final words = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text('You', style: TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w700)),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(AppIcons.camera, size: 13, color: AppColors.muted),
            const SizedBox(width: 4),
            Flexible(
              child: Text(line, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: AppColors.muted, fontSize: 12.5)),
            ),
          ],
        ),
      ],
    );
    return Container(
      decoration: const BoxDecoration(
        color: _quoteColor,
        borderRadius: BorderRadius.all(Radius.circular(8)),
        border: Border(left: BorderSide(color: AppColors.primary, width: 4)),
      ),
      padding: const EdgeInsets.fromLTRB(8, 5, 5, 5),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          expand ? Expanded(child: words) : Flexible(child: words),
          if (thumb != null) ...[const SizedBox(width: 10), thumb],
        ],
      ),
    );
  }
}

/// A card photo you sent (front, and back when both sides were taken); while it's being read, its status is in the corner.
class _PhotoBubble extends StatelessWidget {
  const _PhotoBubble({required this.target, required this.at, this.highlight = false});
  final Object target;
  final DateTime at;

  /// Just scrolled to from its reply or a note.
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final t = target;
    Widget local(String path) =>
        ClipRRect(borderRadius: BorderRadius.circular(12), child: Image.file(File(path), width: 220, fit: BoxFit.cover));
    // Front, and the back under it when both sides were taken (Front + back). Tap one to see it full screen.
    final full = t is QueueItem
        ? [ViewerPhoto.file(t.photoPath, label: 'Front'), if (t.backPath != null) ViewerPhoto.file(t.backPath!, label: 'Back')]
        : [
            ViewerPhoto.drive((t as Contact)['Card']!, label: 'Front'),
            if (t['Card Back'] != null) ViewerPhoto.drive(t['Card Back']!, label: 'Back'),
          ];
    final photos = [
      for (final (i, p) in full.indexed)
        GestureDetector(
          onTap: () => openPhotoViewer(context, full, initial: i),
          child: p.path != null ? local(p.path!) : _DrivePhoto(link: p.link!),
        ),
    ];
    final Widget photo = photos.length == 1
        ? photos.first
        : Column(mainAxisSize: MainAxisSize.min, children: [photos[0], const SizedBox(height: 4), photos[1]]);
    final stamp = switch (t) {
      QueueItem(status: QueueStatus.failed) => _Stamp(at, icon: AppIcons.circleAlert),
      QueueItem() => _Stamp(at, icon: AppIcons.clock),
      _ => _Stamp(at, icon: AppIcons.checkCheck),
    };
    final bubble = _Mine(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          photo,
          // While it's being read, that's said under the photo, across from the time.
          if (t is QueueItem && t.status != QueueStatus.failed)
            SizedBox(
              width: 220,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Flexible(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(6, 2, 0, 2),
                      child: Text(
                        switch (t.status) {
                          QueueStatus.queued => 'Waiting to read…',
                          QueueStatus.saving => 'Saving card…',
                          _ => 'Reading card…',
                        },
                        style: const TextStyle(color: AppColors.text, fontSize: 13),
                      ),
                    ),
                  ),
                  stamp,
                ],
              ),
            )
          else
            stamp,
        ],
      ),
    );
    return AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      decoration: BoxDecoration(
        color: highlight ? AppColors.primary.withValues(alpha: 0.12) : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
      ),
      child: bubble,
    );
  }
}

/// The AI's reply to a photo: what it read (tap to scroll to the photo), or why it couldn't.
class _ReplyBubble extends StatelessWidget {
  const _ReplyBubble({
    required this.target,
    required this.at,
    this.deleting = false,
    this.onShowPhoto,
    this.onSave,
    this.onRemind,
    this.reminder,
    this.onNote,
    this.onEmail,
    this.onDelete,
    this.emails = const [],
  });
  final Object target;

  /// "Delete" in the ⋮ menu at the card's top right.
  final VoidCallback? onDelete;
  final DateTime at;
  final bool deleting;

  /// "Email": send one of the user's templates to this person.
  final VoidCallback? onEmail;

  /// Template emails for this card (newest first): automatic or sent from here.
  final List<SentEmail> emails;

  /// Tap: scroll to the photo this was read from.
  final VoidCallback? onShowPhoto;

  /// Saved cards: "Save contact" to the phone's contacts.
  final VoidCallback? onSave;

  /// Saved cards: "Remind me", and the reminder already set.
  final VoidCallback? onRemind;
  final CardReminder? reminder;

  /// "Add note": replies to this card (the note box opens with it selected).
  final VoidCallback? onNote;

  @override
  Widget build(BuildContext context) {
    final t = target;
    if (t is QueueItem) {
      final s = AppScope.read(context);
      return _Theirs(
        color: const Color(0xFFFDE8E8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            GestureDetector(onTap: onShowPhoto, child: _Quote(target: t, line: 'Card photo · ${_hm(t.created)}', expand: false)),
            const SizedBox(height: 8),
            Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(AppIcons.circleAlert, size: 18, color: Color(0xFFDC2626)),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    t.error ?? "Couldn't read this card.",
                    style: const TextStyle(fontWeight: FontWeight.w600, color: Color(0xFF991B1B)),
                  ),
                ),
              ],
            ),
            Wrap(
              spacing: 4,
              children: [
                if (t.needsPlan) TextButton(onPressed: () => openPage(context, const PlansScreen()), child: const Text('See plans')),
                TextButton(onPressed: () => s.queue.retry(t), child: const Text('Retry')),
                if (onNote != null) TextButton(onPressed: onNote, child: const Text('Add note')),
                TextButton(
                  onPressed: () => s.queue.remove(t),
                  style: TextButton.styleFrom(foregroundColor: const Color(0xFFDC2626)),
                  child: const Text('Remove'),
                ),
              ],
            ),
            Align(alignment: Alignment.centerRight, child: _Stamp(at)),
          ],
        ),
      );
    }
    final c = t as Contact;
    final width = math.min(MediaQuery.sizeOf(context).width * 0.76, 320.0);
    return Align(
      alignment: Alignment.centerLeft,
      child: SizedBox(
        width: width,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Tapping the photo quote scrolls up to the photo; anywhere else on the card opens its contact page.
            // Holding it: "Remind me" and "Delete".
            GestureDetector(
              onLongPressStart: deleting ? null : (d) => _cardMenu(context, d.globalPosition),
              child: _Theirs(
                fill: true,
                onTap: () => openPage(context, ContactScreen(contact: c)),
                child: _savedCard(context, c),
              ),
            ),
            if (!deleting)
              Padding(
                padding: const EdgeInsets.only(left: _BubbleShape._tail, top: 5),
                child: _TwoColumns(
                  children: [
                    _button(AppIcons.userPlus, 'Save contact', onSave),
                    _button(AppIcons.notebookPen, 'Add note', onNote),
                    _button(AppIcons.mail, 'Email', onEmail),
                    _button(AppIcons.sparkles, 'Ask Nitya', () => openPage(context, NityaScreen(contact: c))),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _cardMenu(BuildContext context, Offset at) async {
    PopupMenuItem<VoidCallback> item(IconData icon, String label, VoidCallback value, [Color color = AppColors.text]) =>
        PopupMenuItem(
          value: value,
          child: Row(
            children: [
              Icon(icon, color: color, size: 20),
              const SizedBox(width: 10),
              Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w600)),
            ],
          ),
        );
    final due = reminder?.at.isAfter(DateTime.now()) ?? false ? reminder!.at : null;
    final screen = MediaQuery.sizeOf(context);
    final picked = await showMenu<VoidCallback>(
      context: context,
      position: RelativeRect.fromLTRB(at.dx, at.dy, screen.width - at.dx, screen.height - at.dy),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      items: [
        if (onRemind != null)
          due == null
              ? item(AppIcons.alarmClockPlus, 'Remind me', onRemind!)
              : item(AppIcons.alarmClockCheck, reminderLabel(due), onRemind!),
        if (onDelete != null) item(AppIcons.trash2, 'Delete', onDelete!, const Color(0xFFDC2626)),
      ],
    );
    picked?.call();
  }

  Widget _button(IconData icon, String label, VoidCallback? onTap) => FilledButton.icon(
        onPressed: onTap,
        style: _smallButton,
        icon: Icon(icon, size: 17),
        label: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
      );

  Widget _savedCard(BuildContext context, Contact c) {
    final photo = c['Card'];
    final due = reminder?.at.isAfter(DateTime.now()) ?? false ? reminder!.at : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (photo != null) ...[
          Material(
            type: MaterialType.transparency,
            child: InkWell(borderRadius: BorderRadius.circular(8), onTap: onShowPhoto, child: _Quote(target: c)),
          ),
          const SizedBox(height: 8),
        ],
        _ContactSummary(contact: c, reminder: due),
        if (emails.isNotEmpty) ...[const SizedBox(height: 8), _EmailStatus(emails: emails)],
        const SizedBox(height: 6),
        InkWell(
          onTap: photo == null
              ? null
              : () => openPhotoViewer(context, [
                    ViewerPhoto.drive(photo, label: 'Front'),
                    if (c['Card Back'] != null) ViewerPhoto.drive(c['Card Back']!, label: 'Back'),
                  ]),
          child: Text(
            photo == null ? 'Saved · tap to see the full details' : 'Saved · tap to see the card photo',
            style: const TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w700),
          ),
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: [
            if (deleting)
              const Text('Deleting…', style: TextStyle(color: Color(0xFFDC2626), fontWeight: FontWeight.w700, fontSize: 12))
            else if (!c.synced)
              const NotSyncedBadge(),
            _Stamp(at),
          ],
        ),
      ],
    );
  }
}

/// The reply's buttons, under its card: white, with purple text.
ButtonStyle get _smallButton => FilledButton.styleFrom(
      backgroundColor: AppColors.surface,
      foregroundColor: AppColors.primary,
      disabledBackgroundColor: AppColors.surface,
      minimumSize: const Size(0, 38),
      padding: const EdgeInsets.symmetric(horizontal: 8),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      visualDensity: VisualDensity.standard,
      elevation: 2,
      shadowColor: cardShadow,
      side: const BorderSide(color: _edgeColor),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 13, fontWeight: FontWeight.w600),
    );

/// Buttons in rows of two, each half the width.
class _TwoColumns extends StatelessWidget {
  const _TwoColumns({required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Column(
        children: [
          for (var i = 0; i < children.length; i += 2)
            Padding(
              padding: EdgeInsets.only(top: i == 0 ? 0 : 5),
              child: Row(
                children: [
                  Expanded(child: children[i]),
                  const SizedBox(width: 6),
                  Expanded(child: i + 1 < children.length ? children[i + 1] : const SizedBox()),
                ],
              ),
            ),
        ],
      );
}

/// A note you sent. With [quote], it shows the card it went to.
class _NoteBubble extends StatelessWidget {
  const _NoteBubble({required this.target, required this.at, required this.text, this.quote = false, this.onShowPhoto});
  final Object target;
  final DateTime at;
  final String text;
  final bool quote;

  /// Tap the quoted card: scroll to its photo.
  final VoidCallback? onShowPhoto;

  @override
  Widget build(BuildContext context) {
    final t = target;
    return _Mine(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (quote)
            GestureDetector(
              onTap: onShowPhoto,
              child: _Quote(target: t, line: t is Contact ? t.title : 'Card photo', expand: false),
            ),
          _NoteText(text),
          _Stamp(at, icon: AppIcons.checkCheck),
        ],
      ),
    );
  }
}

/// "Today", "Yesterday" or "2 Dec" between days.
class _DayLine extends StatelessWidget {
  const _DayLine(this.day, {super.key});
  final DateTime day;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final label = day == today
        ? 'Today'
        : day == today.subtract(const Duration(days: 1))
            ? 'Yesterday'
            : shortDate(day);
    return Center(
      child: Container(
        margin: const EdgeInsets.only(top: 12, bottom: 4),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(99),
          boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 1, offset: Offset(0, 1))],
        ),
        child: Text(label, style: const TextStyle(color: AppColors.muted, fontSize: 12.5, fontWeight: FontWeight.w600)),
      ),
    );
  }
}

class _ContactSummary extends StatelessWidget {
  const _ContactSummary({required this.contact, this.reminder});
  final Contact contact;

  /// The reminder still to come, if one is set.
  final DateTime? reminder;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    // With a link (phone, email), tapping it opens that in its app, not the card; holding it copies it.
    Widget line(IconData icon, String text, {Uri? link}) {
      final row = Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: AppColors.text),
            const SizedBox(width: 6),
            Flexible(child: Text(text, style: const TextStyle(fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis)),
          ],
        ),
      );
      if (link == null) return row;
      return InkWell(
        borderRadius: BorderRadius.circular(6),
        onTap: () => openLink(context, link),
        onLongPress: () async {
          await Clipboard.setData(ClipboardData(text: text));
          if (context.mounted) snack(context, 'Copied.', kind: Toast.info);
        },
        child: row,
      );
    }

    // Each phone and email on its own line. Everything else the scan found is on the contact's page.
    final phones = {for (final k in ['Contact1', 'Contact2', 'Contact3']) ?c[k]};
    final emails = {for (final k in ['Email1', 'Email2']) ?c[k]};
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
        for (final p in phones) line(AppIcons.phone, p, link: whatsappNumber(p).length >= 6 ? phoneUri(p) : null),
        for (final e in emails) line(AppIcons.mail, e, link: e.contains('@') ? emailUri(e) : null),
        if (c.event != null) line(AppIcons.calendar, c.event!),
        if (reminder != null) line(AppIcons.alarmClockCheck, reminderLabel(reminder!)),
      ],
    );
  }
}

/// The event new cards are saved under, in the chat's header: tap to choose another.
/// The white "n" in the header's ink circle.
class _ChatMark extends StatelessWidget {
  const _ChatMark();

  @override
  Widget build(BuildContext context) => const NokardMark(size: 20, color: Colors.white);
}

// ---------- Reply (swipe right or long-press, like WhatsApp) ----------

/// Swipe a card to the right (it follows your finger, then springs back) to reply to it.
class _Swipe extends StatefulWidget {
  const _Swipe({required this.child, required this.onReply});
  final Widget child;
  final VoidCallback onReply;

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
                child: Icon(AppIcons.reply, size: 18, color: AppColors.primary),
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
          IconButton(tooltip: 'Cancel reply', onPressed: onClose, icon: const Icon(AppIcons.x)),
        ],
      ),
    );
  }
}

// ---------- Bubbles ----------

/// The chat's background: the app's light grey with faint icons scattered over it (cards, chats, calls, mail…),
/// like WhatsApp's doodle wallpaper.
class ChatWallpaper extends CustomPainter {
  const ChatWallpaper();

  static const _icons = [
    AppIcons.idCard,
    AppIcons.messageCircle,
    AppIcons.phone,
    AppIcons.mail,
    AppIcons.calendar,
    AppIcons.camera,
    AppIcons.handshake,
    AppIcons.qrCode,
  ];

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0xFFF1EBE3));
    const step = 64.0;
    var n = 0;
    for (var y = 10.0; y < size.height; y += step) {
      final shift = ((y / step).round().isOdd) ? step / 2 : 0.0;
      for (var x = 10.0 + shift; x < size.width; x += step) {
        final icon = _icons[n++ % _icons.length];
        final tp = TextPainter(
          text: TextSpan(
            text: String.fromCharCode(icon.codePoint),
            style: TextStyle(
              fontFamily: icon.fontFamily,
              package: icon.fontPackage,
              fontSize: 22,
              color: const Color(0x14A08A6A),
            ),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        canvas.save();
        canvas.translate(x + 11, y + 11);
        canvas.rotate((n % 3 - 1) * 0.25);
        tp.paint(canvas, const Offset(-11, -11));
        canvas.restore();
      }
    }
  }

  @override
  bool shouldRepaint(ChatWallpaper old) => false;
}

/// Your bubbles: a light lime.
const _mineColor = Color(0xFFE9FFC2);

/// The strip quoting a photo, and the thin lilac edge of the reply's card and buttons.
const _quoteColor = Color(0xFFF4F2FB), _edgeColor = Color(0xFFEAE3F6);

/// Where a bubble sits in a run of bubbles from the same side: the first gets the tail and more space above it.
class _BubbleGroup extends InheritedWidget {
  const _BubbleGroup({super.key, required this.first, required super.child});
  final bool first;

  static bool firstOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<_BubbleGroup>()?.first ?? true;

  @override
  bool updateShouldNotify(_BubbleGroup old) => old.first != first;
}

/// A chat bubble with WhatsApp's little tail at the top corner on the sender's side (the first of a run only).
/// Every bubble keeps [_tail] free on that side, so bubbles in a run line up whether they have a tail or not.
class _BubbleShape extends ShapeBorder {
  const _BubbleShape({required this.right, required this.tail, this.edge});
  final Color? edge;
  final bool right;
  final bool tail;

  static const _tail = 8.0;
  static const _r = 14.0;

  @override
  EdgeInsetsGeometry get dimensions => EdgeInsets.only(left: right ? 0 : _tail, right: right ? _tail : 0);

  Path _path(Rect rect) {
    final b = right
        ? Rect.fromLTRB(rect.left, rect.top, rect.right - _tail, rect.bottom)
        : Rect.fromLTRB(rect.left + _tail, rect.top, rect.right, rect.bottom);
    const r = Radius.circular(_r);
    final path = Path()
      ..addRRect(RRect.fromRectAndCorners(
        b,
        topLeft: !right && tail ? Radius.zero : r,
        topRight: right && tail ? Radius.zero : r,
        bottomLeft: r,
        bottomRight: r,
      ));
    if (!tail) return path;
    // The tail: from the bubble's top corner out to the side, then back in a little lower.
    final x = right ? b.right : b.left;
    final d = right ? 1.0 : -1.0;
    final t = Path()
      ..moveTo(x - d, b.top)
      ..lineTo(x + d * (_tail - 2), b.top)
      ..quadraticBezierTo(x + d * (_tail + 1), b.top + 1, x + d * (_tail - 1), b.top + 3)
      ..lineTo(x - d, b.top + 13)
      ..close();
    return Path.combine(PathOperation.union, path, t);
  }

  @override
  Path getOuterPath(Rect rect, {TextDirection? textDirection}) => _path(rect);

  @override
  Path getInnerPath(Rect rect, {TextDirection? textDirection}) => _path(rect);

  @override
  void paint(Canvas canvas, Rect rect, {TextDirection? textDirection}) {
    if (edge case final color?) {
      canvas.drawPath(
        _path(rect),
        Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1,
      );
    }
  }

  @override
  ShapeBorder scale(double t) => this;
}

const _bubbleShadow = [BoxShadow(color: Color(0x1F000000), blurRadius: 1, offset: Offset(0, 1))];

/// Something you sent: on the right, light blue.
class _Mine extends StatelessWidget {
  const _Mine({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final first = _BubbleGroup.firstOf(context);
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: EdgeInsets.only(top: first ? 8 : 2, left: 52),
        // The shape keeps room on the right for the tail: the content sits inside the bubble.
        padding: const EdgeInsets.fromLTRB(4, 4, 4 + _BubbleShape._tail, 4),
        decoration: ShapeDecoration(color: _mineColor, shape: _BubbleShape(right: true, tail: first), shadows: _bubbleShadow),
        child: child,
      ),
    );
  }
}

/// The app's reply: on the left, in white.
class _Theirs extends StatelessWidget {
  const _Theirs({required this.child, this.onTap, this.color, this.fill = false});

  /// Takes the whole width it's given.
  final bool fill;
  final Widget child;
  final VoidCallback? onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final first = _BubbleGroup.firstOf(context);
    final shape = _BubbleShape(right: false, tail: first, edge: fill ? _edgeColor : null);
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        width: fill ? double.infinity : null,
        margin: EdgeInsets.only(top: first || fill ? 8 : 2, right: fill ? 0 : 52),
        child: DecoratedBox(
          decoration: ShapeDecoration(shape: shape, shadows: _bubbleShadow),
          child: Material(
          color: color ?? AppColors.surface,
          shape: shape,
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: Padding(padding: const EdgeInsets.fromLTRB(10 + _BubbleShape._tail, 8, 10, 6), child: child),
          ),
        ),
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
        child: Text(text, style: const TextStyle(color: AppColors.text, fontSize: 15, height: 1.35)),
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
  late Future<Uint8List> _bytes = AppScope.read(context).photo(widget.link);

  /// Already downloaded (e.g. the same photo is in a bubble above): shown in the first frame.
  late Uint8List? _ready = AppScope.read(context).cachedPhoto(widget.link);

  @override
  void didUpdateWidget(_DrivePhoto old) {
    super.didUpdateWidget(old);
    // Given another photo: load that one (never keep showing the old one).
    if (old.link != widget.link) {
      final s = AppScope.read(context);
      _bytes = s.photo(widget.link);
      _ready = s.cachedPhoto(widget.link);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(widget.width < 100 ? 6 : 12),
      child: SizedBox(
        width: widget.width,
        height: widget.height,
        child: FutureBuilder<Uint8List>(
          future: _bytes,
          initialData: _ready,
          builder: (context, snap) => snap.hasData
              ? Image.memory(
                  snap.data!,
                  fit: BoxFit.cover,
                  gaplessPlayback: true,
                  // Decode at the size shown, not the full ~2000 px photo. Card photos are wider than tall,
                  // so size by the wider of the two (up to 1.8:1) to still cover the box sharply.
                  cacheWidth: (math.max(widget.width, widget.height * 1.8) * MediaQuery.devicePixelRatioOf(context)).round(),
                )
              : Container(
                  color: const Color(0x14000000),
                  child: Center(
                    child: snap.hasError
                        ? const Icon(AppIcons.imageOff, color: AppColors.muted)
                        : const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary)),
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
              child: const Icon(AppIcons.messagesSquare, color: AppColors.primary, size: 34),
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
    // A white box with the gallery and camera inside it, and the mic (send once there's text) beside it.
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Container(
              constraints: const BoxConstraints(minHeight: 46),
              decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(24)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      focusNode: focus,
                      controller: controller,
                      minLines: 1,
                      maxLines: 5,
                      maxLength: 1000,
                      textCapitalization: TextCapitalization.sentences,
                      style: const TextStyle(fontSize: 15),
                      decoration: InputDecoration(
                        hintText: replying ? 'Reply…' : 'Note for last card',
                        counterText: '',
                        isDense: true,
                        contentPadding: const EdgeInsets.fromLTRB(18, 13, 8, 13),
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Choose photos',
                    onPressed: onGallery,
                    icon: const Icon(AppIcons.paperclip, color: AppColors.muted),
                  ),
                  if (!hasText)
                    IconButton(
                      tooltip: 'Take a photo',
                      onPressed: onCamera,
                      icon: const Icon(AppIcons.camera, color: AppColors.muted),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 6),
          SizedBox(
            width: 46,
            height: 46,
            child: hasText && !listening
                ? IconButton.filled(
                    tooltip: 'Send note',
                    onPressed: onSend,
                    style: IconButton.styleFrom(backgroundColor: AppColors.lime),
                    icon: const Icon(AppIcons.send, color: AppColors.text, size: 21),
                  )
                : IconButton.filled(
                    tooltip: listening ? 'Stop' : 'Speak a note',
                    onPressed: listening ? onSend : onMic,
                    style: IconButton.styleFrom(backgroundColor: listening ? AppColors.danger : AppColors.lime),
                    icon: Icon(listening ? AppIcons.square : AppIcons.mic, color: listening ? Colors.white : AppColors.text, size: 22),
                  ),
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

// ---------- Template emails on a reply ----------

/// Under a reply: each template email for this card, e.g. "✉ Thank you · Sent 4:41 PM". Tap one for the email.
class _EmailStatus extends StatelessWidget {
  const _EmailStatus({required this.emails});
  final List<SentEmail> emails;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
      decoration: BoxDecoration(color: AppColors.background, borderRadius: BorderRadius.circular(10)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final e in emails.take(5))
            InkWell(
              // Tap: the whole email (to, subject, message, files, when).
              onTap: () => showEmailDetails(context, e),
              borderRadius: BorderRadius.circular(6),
              child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Builder(builder: (context) {
                final (label, icon, color) = emailState(e);
                return Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(AppIcons.mail, size: 14, color: AppColors.muted),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        e.templateTitle ?? e.subject,
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Icon(icon, size: 13, color: color),
                    const SizedBox(width: 3),
                    Text(label, style: TextStyle(fontSize: 12, color: color, fontWeight: FontWeight.w700)),
                    const Icon(AppIcons.chevronRight, size: 16, color: AppColors.muted),
                  ],
                );
              }),
            ),
            ),
          if (emails.length > 5)
            Text('+${emails.length - 5} more: see them on the contact page',
                style: const TextStyle(fontSize: 12, color: AppColors.muted)),
        ],
      ),
    );
  }
}
