import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../app_state.dart';
import '../email_api.dart';
import '../event_picker.dart';
import '../phone_contact.dart';
import '../records.dart';
import '../scan_queue.dart';
import '../search.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'email_details.dart';
import 'email_templates_screen.dart';
import 'home_tab.dart';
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

/// A note you sent, quoting the card it's for.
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

  final _scroll = ScrollController();

  /// Each card photo's bubble, so tapping a reply or note can scroll to it. By [_photoId].
  final _photoKeys = <String, GlobalKey>{};

  /// The photo just scrolled to: highlighted for a moment, like WhatsApp.
  String? _flash;

  /// Filter (header button): which cards the chat shows. A card's photo, reply and notes show or hide together.
  bool _showFilters = false;
  _Show _show = _Show.all;

  /// Null: every event; '': cards with no event; else that event.
  String? _eventFilter;
  final _search = TextEditingController();

  bool get _filtering => _show != _Show.all || _eventFilter != null || _search.text.trim().isNotEmpty;

  /// "Search with AI" on the search box's text ([_aiFor]): dropped when the text changes.
  SearchPlan? _ai;
  String? _aiFor;
  bool _aiBusy = false;

  bool get _aiOn => _ai != null && _aiFor == _search.text.trim();

  Future<void> _askAi() async {
    final q = _search.text.trim();
    if (q.isEmpty || _aiBusy) return;
    final s = AppScope.read(context);
    FocusScope.of(context).unfocus();
    setState(() => _aiBusy = true);
    try {
      final plan = await aiSearch(
        s.session,
        q,
        events: {...s.events, for (final c in s.contacts) ?c.event},
        tags: {for (final c in s.contacts) ...c.tags, ...s.allTags},
      );
      if (mounted && _search.text.trim() == q) {
        setState(() {
          _ai = plan;
          _aiFor = q;
        });
      }
    } catch (e) {
      if (mounted) await showError(context, "Couldn't search with AI", e);
    } finally {
      if (mounted) setState(() => _aiBusy = false);
    }
  }

  void _clearFilters() => setState(() {
        _ai = null;
        _show = _Show.all;
        _eventFilter = null;
        _search.clear();
      });

  /// Cards sharing an email or phone with another card ("Duplicates"), worked out when that filter is on.
  Set<Contact> _duplicates = Set.identity();

  bool _matches(Object t, Set<Object> withNotes) {
    final c = t is Contact ? t : null;
    final i = t is QueueItem ? t : null;
    final emails = c?.cardId == null ? const <SentEmail>[] : (_emails[c!.cardId] ?? const <SentEmail>[]);
    final ok = switch (_show) {
      _Show.all => true,
      _Show.saved => c != null,
      _Show.reading => i != null && i.status != QueueStatus.failed,
      _Show.failed => i != null && i.status == QueueStatus.failed,
      _Show.hot => c?.isHot ?? false,
      _Show.emailed => emails.any((e) => e.status == 'sent'),
      // Saved with an address, and no email sent or on its way (failed or cancelled ones don't count).
      _Show.notEmailed => c != null && c.email != null && !emails.any((e) => e.status != 'failed' && e.status != 'cancelled'),
      _Show.notes => withNotes.contains(t),
      _Show.duplicates => c != null && _duplicates.contains(c),
    };
    if (!ok) return false;
    if (_eventFilter != null) {
      final ev = (c?.event ?? i?.event ?? '').trim().toLowerCase();
      if (_eventFilter!.isEmpty ? ev.isNotEmpty : ev != _eventFilter!.toLowerCase()) return false;
    }
    final q = _search.text.trim().toLowerCase();
    if (q.isNotEmpty && (c == null || !(_aiOn ? _ai!.matches(c) : c.matches(q)))) return false;
    return true;
  }

  Future<void> _pickEventFilter(List<String> events) async {
    const all = '\u0000all';
    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (c) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.7),
          child: ListView(
            shrinkWrap: true,
            children: [
              const Padding(
                padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Text('Show cards from', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              ),
              ListTile(
                leading: const Icon(Icons.all_inclusive_rounded),
                title: const Text('All events'),
                selected: _eventFilter == null,
                onTap: () => Navigator.pop(c, all),
              ),
              ListTile(
                leading: const Icon(Icons.block),
                title: const Text('No event'),
                selected: _eventFilter == '',
                onTap: () => Navigator.pop(c, ''),
              ),
              for (final e in events)
                ListTile(
                  leading: const Icon(Icons.event_outlined),
                  title: Text(e),
                  selected: e == _eventFilter,
                  onTap: () => Navigator.pop(c, e),
                ),
            ],
          ),
        ),
      ),
    );
    if (picked == null || !mounted) return;
    setState(() => _eventFilter = picked == all ? null : picked);
  }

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
    final api = EmailApi(AppScope.read(context).session);
    EmailSetup setup;
    try {
      setup = await api.setup();
    } catch (e) {
      if (mounted) await showError(context, "Couldn't load your templates", e);
      return;
    }
    if (!mounted) return;
    final sent = _emails[c.cardId] ?? const <SentEmail>[];
    final picked = await showModalBottomSheet<EmailTemplate>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheet) => _EmailSheet(contact: c, setup: setup, sent: sent),
    );
    if (picked == null || !mounted) return;
    if (picked.id == null) {
      // "Create a template" / "Connect Gmail": the Email templates page.
      await openPage(context, const EmailTemplatesScreen());
      return;
    }
    try {
      final e = await api.sendNow(cardId: c.cardId!, templateId: picked.id!);
      if (!mounted) return;
      snack(
        context,
        e.status == 'waiting_gmail'
            ? 'Saved. It goes to ${c.email} once you connect Gmail (Profile → Email templates).'
            : 'Sending "${picked.title}" to ${c.email}…',
        kind: e.status == 'waiting_gmail' ? Toast.info : Toast.success,
      );
      setState(() => (_emails[c.cardId!] ??= []).insert(0, e));
      _emailPoll?.cancel();
      _emailPoll = Timer(const Duration(seconds: 4), _loadEmails);
    } catch (e) {
      if (mounted) await showError(context, "Couldn't send the email", e);
    }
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
    final key = _photoKeys[id];
    if (key == null) return;
    for (var i = 0; i < 60 && key.currentContext == null && _scroll.hasClients; i++) {
      final p = _scroll.position;
      if (p.pixels >= p.maxScrollExtent) break;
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
    _scroll.dispose();
    _emailPoll?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _photo(ImageSource source) async {
    final s = AppScope.read(context);
    final List<XFile> files = source == ImageSource.camera
        ? [?await takeCardPhoto()]
        : await ImagePicker().pickMultiImage(maxWidth: 1600, maxHeight: 1600, imageQuality: 85, limit: 20);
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

  Widget _bubble(_Msg m, bool deleting) {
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
          onNote: () => _reply(t),
          // Email: saved cards with an address (and on the server, so the email can be filled in from them).
          onEmail: t is Contact && t.email != null && t.cardId != null ? () => _email(t) : null,
          emails: t is Contact ? _emails[t.cardId] ?? const [] : const [],
        ),
      _NoteMsg(:final text) => _NoteBubble(target: t, at: m.at, text: text, onShowPhoto: showPhoto),
    };
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    return ListenableBuilder(
      listenable: s.queue,
      builder: (context, _) {
        final q = s.queue;
        // Oldest first with a date line where the day changes; then reversed, so the list opens at the bottom.
        final msgs = _messages(s);
        _watchEmails({
          for (final m in msgs)
            if (m is _ReplyMsg && m.target is Contact && (m.target as Contact).cardId != null) (m.target as Contact).cardId!,
        });
        final filtering = _filtering;
        _duplicates = _show == _Show.duplicates
            ? (Set<Contact>.identity()..addAll(duplicateGroups(s.contacts).expand((g) => g.contacts)))
            : Set.identity();
        final withNotes = Set<Object>.identity()..addAll([for (final m in msgs) if (m is _NoteMsg) m.target]);
        final match = Map<Object, bool>.identity();
        final shown = filtering ? msgs.where((m) => match[m.target] ??= _matches(m.target, withNotes)).toList() : msgs;
        final matched = match.values.where((v) => v).length;
        // Events to filter by: the ones chosen before and the ones the chat's cards were saved under.
        final events = <String>{
          ...s.events,
          for (final m in msgs)
            if (m is _ReplyMsg) ?(switch (m.target) { Contact c => c.event, QueueItem i => i.event, _ => null })?.trim(),
        }.where((e) => e.isNotEmpty).toList();
        final rows = <Object>[];
        DateTime? day;
        for (final m in shown) {
          final d = DateTime(m.at.year, m.at.month, m.at.day);
          if (d != day) rows.add(day = d);
          rows.add(m);
        }
        final entries = rows.reversed.toList();
        final busy = q.waiting;
        return Column(
          children: [
            // Header
            Padding(
              // Tight: the chat gets the room. (Was 12 above, 8 below.)
              padding: EdgeInsets.fromLTRB(widget.onBack != null ? 6 : 20, 4, 12, 2),
              child: Row(
                children: [
                  if (widget.onBack != null) ...[
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: 'Back',
                      icon: const Icon(Icons.arrow_back_rounded),
                      onPressed: widget.onBack,
                    ),
                    const SizedBox(width: 2),
                  ],
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Chat', style: Theme.of(context).textTheme.headlineMedium),
                        // Only while cards are being read (no standing hint: it took space).
                        if (busy > 0)
                          Text(
                            'Reading $busy ${busy == 1 ? 'card' : 'cards'} in the background…',
                            style: Theme.of(context).textTheme.bodySmall?.copyWith(fontSize: 13.5),
                          ),
                      ],
                    ),
                  ),
                  if (busy > 0) const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)),
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    tooltip: 'Filter',
                    onPressed: () => setState(() => _showFilters = !_showFilters),
                    icon: Badge(
                      isLabelVisible: filtering,
                      smallSize: 9,
                      backgroundColor: AppColors.primary,
                      child: Icon(
                        Icons.filter_list_rounded,
                        color: filtering || _showFilters ? AppColors.primary : AppColors.text,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            // Saving to: the event new cards go under (same choice as on the Scan screen).
            _EventBar(event: s.currentEvent, onTap: () => chooseEvent(context)),
            if (_showFilters || filtering)
              _FilterBar(
                open: _showFilters,
                search: _search,
                show: _show,
                event: _eventFilter,
                filtering: filtering,
                count: matched,
                onShow: (v) => setState(() => _show = v),
                onEvent: () => _pickEventFilter(events),
                onSearch: () => setState(() {}),
                onOpen: () => setState(() => _showFilters = true),
                onClear: _clearFilters,
                // A sentence and Enter: the AI search.
                onSubmit: (q) {
                  if (q.trim().split(RegExp(r'\s+')).length >= 3 || matched == 0) _askAi();
                },
                ai: _search.text.trim().isEmpty
                    ? null
                    : AiSearchRow(
                        on: _aiOn,
                        busy: _aiBusy,
                        label: _aiOn ? _ai!.label : null,
                        count: matched,
                        query: _search.text.trim(),
                        onAsk: _askAi,
                        onOff: () => setState(() => _ai = null),
                      ),
              ),
            if (!s.connected && !s.restoring)
              const Padding(padding: EdgeInsets.fromLTRB(16, 0, 16, 8), child: ConnectGooglePanel(collapsible: true))
            else if (s.connected && s.toSync > 0)
              const Padding(padding: EdgeInsets.fromLTRB(16, 0, 16, 8), child: SyncBanner()),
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
                  : entries.isEmpty && filtering
                  ? _NoMatch(onClear: _clearFilters)
                  : entries.isEmpty
                  ? const _Empty()
                  : ListView.builder(
                      controller: _scroll,
                      reverse: true,
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
                      itemCount: entries.length,
                      itemBuilder: (context, i) {
                        final row = entries[i];
                        if (row is DateTime) return _DayLine(row);
                        final m = row as _Msg;
                        final deleting = m.target is Contact && _deleting.contains(_key(m.target as Contact));
                        return _Swipe(
                          onReply: () => _reply(m.target),
                          onLongPress: () => _actions(m.target),
                          child: Opacity(
                            opacity: deleting ? 0.4 : 1,
                            child: IgnorePointer(ignoring: deleting, child: _bubble(m, deleting)),
                          ),
                        );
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

// ---------- Messages ----------

String _hm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

/// Time (and status) in the corner of a bubble, like WhatsApp.
class _Stamp extends StatelessWidget {
  const _Stamp(this.at, {this.onDark = false, this.icon, this.busy = false, this.label});
  final DateTime at;
  final bool onDark;
  final IconData? icon;
  final bool busy;
  final String? label;

  @override
  Widget build(BuildContext context) {
    final color = onDark ? Colors.white70 : AppColors.muted;
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 2, 6, 2),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (label != null) ...[
            Text(label!, style: TextStyle(color: color, fontSize: 11.5, fontWeight: FontWeight.w600)),
            const SizedBox(width: 6),
          ],
          Text(_hm(at), style: TextStyle(color: color, fontSize: 11.5)),
          if (busy) ...[
            const SizedBox(width: 5),
            SizedBox(width: 11, height: 11, child: CircularProgressIndicator(strokeWidth: 1.6, color: color)),
          ] else if (icon != null) ...[
            const SizedBox(width: 4),
            Icon(icon, size: 14, color: color),
          ],
        ],
      ),
    );
  }
}

/// The card a reply or note is about: its photo and name, in a strip at the top of the bubble (like WhatsApp).
class _Quote extends StatelessWidget {
  const _Quote({required this.target, this.onDark = false, this.line});
  final Object target;
  final bool onDark;

  /// Instead of the card's name.
  final String? line;

  @override
  Widget build(BuildContext context) {
    final (String title, Widget? thumb) = switch (target) {
      Contact c => (c.title, c['Card'] == null ? null : _DrivePhoto(link: c['Card']!, width: 46, height: 46)),
      QueueItem i => (
          'Card photo · ${_hm(i.created)}',
          ClipRRect(borderRadius: BorderRadius.circular(6), child: Image.file(File(i.photoPath), width: 46, height: 46, fit: BoxFit.cover)),
        ),
      _ => ('Card', null),
    };
    final accent = onDark ? Colors.white : AppColors.primary;
    return Container(
      constraints: const BoxConstraints(minWidth: 180),
      decoration: BoxDecoration(
        color: onDark ? const Color(0x26FFFFFF) : AppColors.primarySoft,
        borderRadius: BorderRadius.circular(8),
        border: Border(left: BorderSide(color: accent, width: 4)),
      ),
      padding: const EdgeInsets.fromLTRB(8, 5, 5, 5),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.photo_camera_rounded, size: 13, color: accent),
                    const SizedBox(width: 4),
                    Text('Card photo', style: TextStyle(color: accent, fontSize: 12, fontWeight: FontWeight.w800)),
                  ],
                ),
                Text(
                  line ?? title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: onDark ? Colors.white : AppColors.text, fontSize: 13),
                ),
              ],
            ),
          ),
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
    // Front, and the back under it when both sides were taken (Front + back).
    final photos = t is QueueItem
        ? [local(t.photoPath), if (t.backPath != null) local(t.backPath!)]
        : [_DrivePhoto(link: (t as Contact)['Card']!), if (t['Card Back'] != null) _DrivePhoto(link: t['Card Back']!)];
    final Widget photo = photos.length == 1
        ? photos.first
        : Column(mainAxisSize: MainAxisSize.min, children: [photos[0], const SizedBox(height: 4), photos[1]]);
    final stamp = switch (t) {
      QueueItem(status: QueueStatus.queued) => _Stamp(at, onDark: true, icon: Icons.schedule_rounded, label: 'Queued'),
      QueueItem(status: QueueStatus.reading) => _Stamp(at, onDark: true, busy: true, label: 'Reading…'),
      QueueItem(status: QueueStatus.saving) => _Stamp(at, onDark: true, busy: true, label: 'Saving…'),
      QueueItem(status: QueueStatus.failed) => _Stamp(at, onDark: true, icon: Icons.error_outline_rounded),
      _ => _Stamp(at, onDark: true, icon: Icons.done_all_rounded),
    };
    final bubble = _Mine(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          photo,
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
    this.onNote,
    this.onEmail,
    this.emails = const [],
  });
  final Object target;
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
            GestureDetector(onTap: onShowPhoto, child: _Quote(target: t, line: 'Photo you sent at ${_hm(t.created)}')),
            const SizedBox(height: 8),
            Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.error_outline_rounded, size: 18, color: Color(0xFFDC2626)),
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
    return _Theirs(
      onTap: onShowPhoto,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (c['Card'] != null) ...[_Quote(target: c, line: 'Photo you sent'), const SizedBox(height: 8)],
          _ContactSummary(contact: c, canShowPhoto: onShowPhoto != null),
          if (emails.isNotEmpty) ...[const SizedBox(height: 8), _EmailStatus(emails: emails)],
          if (!deleting && (onSave != null || onNote != null || onEmail != null)) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (onSave != null)
                  OutlinedButton.icon(
                    onPressed: onSave,
                    style: _smallButton,
                    icon: const Icon(Icons.person_add_alt_1_rounded, size: 18),
                    label: const Text('Save contact'),
                  ),
                if (onNote != null)
                  OutlinedButton.icon(
                    onPressed: onNote,
                    style: _smallButton,
                    icon: const Icon(Icons.edit_note_rounded, size: 18),
                    label: const Text('Add note'),
                  ),
                if (onEmail != null)
                  OutlinedButton.icon(
                    onPressed: onEmail,
                    style: _smallButton,
                    icon: const Icon(Icons.mail_outline_rounded, size: 18),
                    label: const Text('Email'),
                  ),
              ],
            ),
          ],
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (deleting)
                const Text('Deleting…', style: TextStyle(color: Color(0xFFDC2626), fontWeight: FontWeight.w700, fontSize: 12))
              else if (!c.synced)
                const NotSyncedBadge(),
              _Stamp(at),
            ],
          ),
        ],
      ),
    );
  }
}

/// The reply's buttons: compact and side by side (the theme's outlined buttons are full width).
final _smallButton = OutlinedButton.styleFrom(
  minimumSize: const Size(0, 38),
  padding: const EdgeInsets.symmetric(horizontal: 12),
  visualDensity: VisualDensity.compact,
  textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
);

/// A note you sent, quoting the card it went to.
class _NoteBubble extends StatelessWidget {
  const _NoteBubble({required this.target, required this.at, required this.text, this.onShowPhoto});
  final Object target;
  final DateTime at;
  final String text;

  /// Tap the quoted card: scroll to its photo.
  final VoidCallback? onShowPhoto;

  @override
  Widget build(BuildContext context) {
    return _Mine(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          GestureDetector(onTap: onShowPhoto, child: _Quote(target: target, onDark: true)),
          Align(alignment: Alignment.centerLeft, child: _NoteText(text)),
          _Stamp(at, onDark: true),
        ],
      ),
    );
  }
}

/// "Today", "Yesterday" or "2 Dec" between days.
class _DayLine extends StatelessWidget {
  const _DayLine(this.day);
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
        margin: const EdgeInsets.symmetric(vertical: 10),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(99),
          border: Border.all(color: AppColors.border),
        ),
        child: Text(label, style: const TextStyle(color: AppColors.muted, fontSize: 12, fontWeight: FontWeight.w700)),
      ),
    );
  }
}

class _ContactSummary extends StatelessWidget {
  const _ContactSummary({required this.contact, this.canShowPhoto = false});
  final Contact contact;
  final bool canShowPhoto;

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
        if (c.event != null) line(Icons.event_outlined, c.event!),
        const SizedBox(height: 4),
        Text(
          canShowPhoto ? 'Saved · tap to see the card photo' : 'Saved',
          style: const TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w700),
        ),
      ],
    );
  }
}

/// What the chat's filter shows.
enum _Show {
  all('All'),
  saved('Saved', Icons.check_circle_outline_rounded),
  reading('Reading', Icons.hourglass_top_rounded),
  failed("Couldn't read", Icons.error_outline_rounded),
  hot('Hot leads', Icons.local_fire_department_rounded),
  emailed('Emailed', Icons.mark_email_read_outlined),
  notEmailed('Not emailed', Icons.unsubscribe_outlined),
  notes('With notes', Icons.sticky_note_2_outlined),
  duplicates('Duplicates', Icons.content_copy_rounded);

  const _Show(this.label, [this.icon]);
  final String label;
  final IconData? icon;

  Tone? get tone => switch (this) {
        _Show.saved || _Show.emailed => greenTone,
        _Show.failed || _Show.hot => redTone,
        _Show.reading => amberTone,
        _Show.notEmailed || _Show.notes => blueTone,
        _Show.duplicates => amberTone,
        _Show.all => null,
      };
}

/// Under the event bar: search, what to show and which event. Closed (header button) while filtering: a line saying
/// so, with Clear.
class _FilterBar extends StatelessWidget {
  const _FilterBar({
    required this.open,
    required this.search,
    required this.show,
    required this.event,
    required this.filtering,
    required this.count,
    required this.onShow,
    required this.onEvent,
    required this.onSearch,
    required this.onOpen,
    required this.onClear,
    required this.onSubmit,
    required this.ai,
  });
  final ValueChanged<String> onSubmit;

  /// "Search with AI" (or what it found), under the search box when something is typed.
  final Widget? ai;
  final bool open;
  final TextEditingController search;
  final _Show show;
  final String? event;
  final bool filtering;
  final int count;
  final ValueChanged<_Show> onShow;
  final VoidCallback onEvent;
  final VoidCallback onSearch;
  final VoidCallback onOpen;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final summary = Row(
      children: [
        Expanded(
          child: Text(
            '$count ${count == 1 ? 'card' : 'cards'} shown',
            style: const TextStyle(color: AppColors.muted, fontSize: 13, fontWeight: FontWeight.w600),
          ),
        ),
        TextButton(onPressed: onClear, child: const Text('Clear')),
      ],
    );
    if (!open) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 8, 0),
        child: InkWell(onTap: onOpen, child: summary),
      );
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: search,
            textInputAction: TextInputAction.search,
            onChanged: (_) => onSearch(),
            onSubmitted: onSubmit,
            decoration: InputDecoration(
              isDense: true,
              hintText: 'Search, or ask: "cards from Turkey"',
              prefixIcon: const Icon(Icons.search_rounded),
              suffixIcon: search.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () {
                        search.clear();
                        onSearch();
                      },
                    ),
            ),
          ),
          ?ai,
          const SizedBox(height: 8),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                FilterPill(
                  event == null ? 'All events' : (event!.isEmpty ? 'No event' : event!),
                  on: event != null,
                  tone: followUpTone,
                  icon: Icons.calendar_month_outlined,
                  onTap: onEvent,
                ),
                for (final v in _Show.values)
                  FilterPill(v.label, on: show == v, tone: v.tone, icon: v.icon, onTap: () => onShow(v)),
              ],
            ),
          ),
          if (filtering) summary,
        ],
      ),
    );
  }
}

/// The filter matches no card.
class _NoMatch extends StatelessWidget {
  const _NoMatch({required this.onClear});
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) => Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.filter_alt_off_outlined, size: 40, color: AppColors.muted),
            const SizedBox(height: 10),
            const Text('No cards match this filter.', style: TextStyle(color: AppColors.muted)),
            TextButton(onPressed: onClear, child: const Text('Show all cards')),
          ],
        ),
      );
}

/// "Saving to [event]" under the chat's title: tap to choose the event new cards are saved under.
class _EventBar extends StatelessWidget {
  const _EventBar({required this.event, required this.onTap});
  final String? event;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final on = event != null;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Material(
        color: on ? AppColors.primarySoft : AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(color: on ? AppColors.primary.withValues(alpha: 0.35) : AppColors.border),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            child: Row(
              children: [
                Icon(Icons.calendar_month_outlined, size: 19, color: on ? AppColors.primary : AppColors.muted),
                const SizedBox(width: 10),
                Expanded(
                  child: Text.rich(
                    TextSpan(children: [
                      TextSpan(
                        text: on ? 'Saving to  ' : 'No event',
                        style: TextStyle(color: AppColors.muted, fontSize: 13, fontWeight: on ? FontWeight.w500 : FontWeight.w600),
                      ),
                      TextSpan(
                        text: on ? event : '  ·  tap to choose one',
                        style: TextStyle(
                          color: on ? AppColors.primary : AppColors.muted,
                          fontWeight: on ? FontWeight.w800 : FontWeight.w400,
                          fontSize: 14,
                        ),
                      ),
                    ]),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                Icon(Icons.keyboard_arrow_down_rounded, color: on ? AppColors.primary : AppColors.muted),
              ],
            ),
          ),
        ),
      ),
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
  late final Future<Uint8List> _bytes = AppScope.read(context).photo(widget.link);

  /// Already downloaded (e.g. the same photo is in a bubble above): shown in the first frame.
  late final Uint8List? _ready = AppScope.read(context).cachedPhoto(widget.link);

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
                    const Icon(Icons.mail_outline_rounded, size: 14, color: AppColors.muted),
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
                    const Icon(Icons.chevron_right_rounded, size: 16, color: AppColors.muted),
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

/// "Email" on a reply: the user's templates to choose from, with which were already sent to this person.
/// Pops the chosen template; a template without an id means "open Email templates" (create one, connect Gmail).
class _EmailSheet extends StatelessWidget {
  const _EmailSheet({required this.contact, required this.setup, required this.sent});
  final Contact contact;
  final EmailSetup setup;
  final List<SentEmail> sent;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final c = contact;
    final manage = EmailTemplate();
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(0, 0, 0, 12),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
              child: Text('Email ${c.title}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text(
                setup.gmail == null ? 'To ${c.email}' : 'To ${c.email} · from ${setup.gmail}',
                style: theme.textTheme.bodySmall,
              ),
            ),
            if (setup.gmail == null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Panel(
                  color: AppColors.hotSoft,
                  padding: const EdgeInsets.all(12),
                  onTap: () => Navigator.pop(context, manage),
                  child: const Row(
                    children: [
                      Icon(Icons.mail_lock_outlined, color: AppColors.hot),
                      SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Gmail isn\'t connected: the email waits until it is. Tap to connect.',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            if (setup.templates.isEmpty)
              ListTile(
                leading: const Icon(Icons.add_circle_outline_rounded, color: AppColors.primary),
                title: const Text('Create a template'),
                subtitle: const Text('Write it once, send it to anyone you meet'),
                onTap: () => Navigator.pop(context, manage),
              )
            else ...[
              for (final t in setup.templates)
                Builder(builder: (context) {
                  final before = sent.where((e) => e.templateId == t.id && e.status != 'cancelled').toList();
                  final last = before.firstOrNull;
                  return ListTile(
                    leading: Icon(Icons.mail_outline_rounded, color: t.active ? AppColors.primary : AppColors.muted),
                    title: Text(t.title, overflow: TextOverflow.ellipsis),
                    subtitle: Text(
                      [
                        t.subject,
                        if (last != null) emailState(last).$1,
                        if (!t.active) 'Off (not sent automatically)',
                      ].join(' · '),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    trailing: last != null && last.status == 'sent'
                        ? const Icon(Icons.done_all_rounded, color: AppColors.good, size: 20)
                        : const Icon(Icons.send_rounded, size: 20),
                    onTap: () async {
                      if (last != null) {
                        final again = await confirm(
                          context,
                          title: 'Send "${t.title}" again?',
                          message: '${c.title} already has this email (${emailState(last).$1.toLowerCase()}).',
                          confirmLabel: 'Send again',
                        );
                        if (!again || !context.mounted) return;
                      }
                      Navigator.pop(context, t);
                    },
                  );
                }),
              ListTile(
                leading: const Icon(Icons.tune_rounded),
                title: const Text('Manage templates'),
                onTap: () => Navigator.pop(context, manage),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
