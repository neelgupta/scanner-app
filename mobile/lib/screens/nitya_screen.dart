import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../main.dart';
import '../models.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';

/// Ask Nitya: a chat about one card. Nitya answers from the card and from the web (the person, their company, news,
/// how to approach them); questions about anything else get an "only about this card" reply.
/// Each card's chat is kept on the server (and in memory while the app is open, so it shows straight away).
class NityaScreen extends StatefulWidget {
  const NityaScreen({super.key, required this.contact});
  final Contact contact;

  @override
  State<NityaScreen> createState() => _NityaScreenState();
}

/// One message. `failed`: the question couldn't be answered (shown with Try again).
class _Msg {
  _Msg.user(this.text) : fromUser = true, offTopic = false, failed = false;
  _Msg.nitya(NityaReply r) : fromUser = false, text = r.answer, offTopic = r.offTopic, failed = false;
  _Msg.saved(NityaMessage m) : this._reply(m.fromUser, m.reply);
  _Msg._reply(this.fromUser, NityaReply r) : text = r.answer, offTopic = r.offTopic, failed = false;
  _Msg.error(this.text) : fromUser = false, offTopic = false, failed = true;
  final bool fromUser;
  final String text;
  final bool offTopic;
  final bool failed;
}

/// Chats by card, while the app is open (the server has them all; these show at once while it's asked).
final _chats = <String, List<_Msg>>{};

/// Which chat a card has on the server: its id, or for a card not on the server, who it is.
String _chatKey(Contact c) =>
    c.cardId ?? 'local:${c.title}|${c.business ?? ''}|${c.phone ?? c.email ?? ''}'.toLowerCase();

const _violet = Color(0xFF7C3AED);

class _NityaScreenState extends State<NityaScreen> {
  late final String _key = _chatKey(widget.contact);
  late final List<_Msg> _msgs = _chats.putIfAbsent(_key, () => []);
  final _input = TextEditingController();
  final _scroll = ScrollController();
  bool _waiting = false;

  /// Loading the saved chat (shown only when there's nothing to show yet).
  bool _loading = true;

  Contact get _c => widget.contact;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    if (_msgs.isNotEmpty) _toBottom();
  }

  /// The saved chat from the server, plus anything asked here while it loaded.
  Future<void> _load() async {
    final before = _msgs.length;
    try {
      final saved = await Api.nityaChat(AppScope.read(context).session, _key);
      if (!mounted) return;
      final asked = _msgs.sublist(before);
      setState(() => _msgs
        ..clear()
        ..addAll(saved.map(_Msg.saved))
        ..addAll(asked));
      _toBottom();
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } catch (_) {
      // Offline or server down: what's in memory still shows, and asking still works.
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Map<String, Object?> get _card => {
        'name': _c['Name'],
        'designation': _c.designation,
        'business': _c.business,
        'category': _c['Category'],
        'website': _c['Website'],
        'emails': [for (final k in ['Email1', 'Email2']) if (_c[k] != null) _c[k]],
        'phones': [for (final k in ['Contact1', 'Contact2', 'Contact3']) if (_c[k] != null) _c[k]],
        'social': _c['Social Media'],
        'address': _c['Address'],
        'city': _c['City'],
        'state': _c['State'],
        'zip': _c['Zip Code'],
        'country': _c['Country'],
        'notes': _c['Notes'],
        'event': _c.event,
        'conversationNote': _c.note,
      };

  /// The chat so far for the server: answered questions only (not off-topic ones or failures).
  List<Map<String, String>> get _history {
    final out = <Map<String, String>>[];
    for (var i = 0; i + 1 < _msgs.length; i++) {
      final q = _msgs[i], a = _msgs[i + 1];
      if (q.fromUser && !a.fromUser && !a.failed && !a.offTopic) {
        out
          ..add({'role': 'user', 'text': q.text})
          ..add({'role': 'nitya', 'text': a.text});
      }
    }
    return out;
  }

  void _toBottom() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) {
          _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
        }
      });

  Future<void> _ask([String? text]) async {
    final question = (text ?? _input.text).trim();
    if (question.isEmpty || _waiting) return;
    final history = _history;
    _input.clear();
    setState(() {
      _msgs.add(_Msg.user(question));
      _waiting = true;
    });
    _toBottom();
    final s = AppScope.read(context);
    try {
      final r = await Api.askNitya(s.session, cardKey: _key, card: _card, history: history, question: question);
      if (!mounted) return;
      setState(() => _msgs.add(_Msg.nitya(r)));
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
      return;
    } on ApiException catch (e) {
      if (mounted) setState(() => _msgs.add(_Msg.error(e.message)));
    } finally {
      if (mounted) setState(() => _waiting = false);
    }
    _toBottom();
  }

  /// Try again: asks the failed question once more.
  void _retry(int errorIndex) {
    final q = _msgs[errorIndex - 1].text;
    setState(() => _msgs.removeRange(errorIndex - 1, errorIndex + 1));
    _ask(q);
  }

  Future<void> _clear() async {
    final ok = await confirm(
      context,
      icon: Icons.delete_sweep_outlined,
      title: 'Clear this chat?',
      message: 'Your questions and Nitya\'s answers about ${_c.title} are deleted, on every phone.',
      confirmLabel: 'Clear',
    );
    if (!ok || !mounted) return;
    try {
      await Api.clearNityaChat(AppScope.read(context).session, _key);
      if (mounted) setState(_msgs.clear);
    } catch (e) {
      if (mounted) showError(context, "Couldn't clear the chat", e);
    }
  }

  List<String> get _suggestions {
    final company = _c.business;
    final person = _c['Name'];
    return [
      if (company != null) 'What does $company do?' else 'What does this company do?',
      if (person != null) 'Who is $person?',
      if (company != null) 'Any recent news about $company?' else 'Any recent news about them?',
      'What products or services do they offer?',
      'How should I approach them for business?',
    ];
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: Row(
          children: [
            const _NityaAvatar(size: 36),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Nitya', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
                  Text(
                    'About ${_c.title}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(color: AppColors.muted),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          if (_msgs.isNotEmpty)
            IconButton(tooltip: 'Clear chat', onPressed: _waiting ? null : _clear, icon: const Icon(Icons.delete_sweep_outlined)),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: ListView(
              controller: _scroll,
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
              children: [
                _CardHeader(contact: _c),
                if (_msgs.isEmpty && _loading)
                  const Padding(
                    padding: EdgeInsets.only(top: 40),
                    child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))),
                  )
                else if (_msgs.isEmpty) ...[
                  const SizedBox(height: 20),
                  Text('Ask me anything about them', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  const Text(
                    'I search the web for this person and their company: what they do, news, products, '
                    'and how to follow up. I only answer questions about this card.',
                    style: TextStyle(color: AppColors.muted, height: 1.4),
                  ),
                  const SizedBox(height: 14),
                  for (final q in _suggestions) _Suggestion(q, onTap: () => _ask(q)),
                ],
                for (var i = 0; i < _msgs.length; i++)
                  _msgs[i].fromUser
                      ? _UserBubble(_msgs[i].text)
                      : _NityaBubble(_msgs[i], onRetry: _msgs[i].failed && !_waiting ? () => _retry(i) : null),
                if (_waiting) const _Thinking(),
              ],
            ),
          ),
          _Composer(controller: _input, busy: _waiting, onSend: () => _ask()),
        ],
      ),
    );
  }
}

/// A small "✨ Ask Nitya" button, for the contact cards in lists.
class AskNityaPill extends StatelessWidget {
  const AskNityaPill({super.key, required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(99),
          gradient: const LinearGradient(colors: [AppColors.primary, _violet]),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            borderRadius: BorderRadius.circular(99),
            onTap: onTap,
            child: const Padding(
              padding: EdgeInsets.fromLTRB(9, 6, 11, 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.auto_awesome, color: Colors.white, size: 14),
                  SizedBox(width: 4),
                  Text('Ask Nitya', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12)),
                ],
              ),
            ),
          ),
        ),
      );
}

class _NityaAvatar extends StatelessWidget {
  const _NityaAvatar({this.size = 28});
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(colors: [AppColors.primary, _violet], begin: Alignment.topLeft, end: Alignment.bottomRight),
        ),
        child: Icon(Icons.auto_awesome, color: Colors.white, size: size * 0.52),
      );
}

/// The card being asked about, at the top of the chat.
class _CardHeader extends StatelessWidget {
  const _CardHeader({required this.contact});
  final Contact contact;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    final where = [c['City'], c['Country']].whereType<String>().join(', ');
    return Panel(
      padding: const EdgeInsets.all(14),
      child: Row(
        children: [
          Initials(c.initials, size: 46),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(c.title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                if (c.roleLine.isNotEmpty) Text(c.roleLine, style: const TextStyle(color: AppColors.muted, fontSize: 13)),
                if (c['Website'] != null || where.isNotEmpty)
                  Text(
                    [c['Website'], where].whereType<String>().where((s) => s.isNotEmpty).join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: AppColors.muted, fontSize: 12.5),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Suggestion extends StatelessWidget {
  const _Suggestion(this.text, {required this.onTap});
  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Material(
          color: AppColors.surface,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: AppColors.border)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
              child: Row(
                children: [
                  const Icon(Icons.auto_awesome, size: 16, color: _violet),
                  const SizedBox(width: 10),
                  Expanded(child: Text(text, style: const TextStyle(fontWeight: FontWeight.w600))),
                  const Icon(Icons.arrow_forward_rounded, size: 18, color: AppColors.muted),
                ],
              ),
            ),
          ),
        ),
      );
}

class _UserBubble extends StatelessWidget {
  const _UserBubble(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Align(
        alignment: Alignment.centerRight,
        child: Container(
          margin: const EdgeInsets.only(top: 12, left: 56),
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
          decoration: const BoxDecoration(
            color: AppColors.primary,
            borderRadius: BorderRadius.only(
              topLeft: Radius.circular(16),
              topRight: Radius.circular(16),
              bottomLeft: Radius.circular(16),
              bottomRight: Radius.circular(4),
            ),
          ),
          child: Text(text, style: const TextStyle(color: Colors.white, height: 1.35)),
        ),
      );
}

/// Nitya's answer (long-press to copy), with the web pages it used; or an off-topic note; or an error with Try again.
class _NityaBubble extends StatelessWidget {
  const _NityaBubble(this.m, {this.onRetry});
  final _Msg m;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final (Color bg, Color border) = m.failed
        ? (const Color(0xFFFDE8E8), const Color(0xFFF8C9C9))
        : m.offTopic
            ? (AppColors.hotSoft, const Color(0xFFF3DDAE))
            : (AppColors.surface, AppColors.border);
    return Padding(
      padding: const EdgeInsets.only(top: 12, right: 32),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _NityaAvatar(),
          const SizedBox(width: 8),
          Flexible(
            child: Material(
              color: bg,
              shape: RoundedRectangleBorder(
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(4),
                  topRight: Radius.circular(16),
                  bottomLeft: Radius.circular(16),
                  bottomRight: Radius.circular(16),
                ),
                side: BorderSide(color: border),
              ),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onLongPress: m.failed
                    ? null
                    : () {
                        Clipboard.setData(ClipboardData(text: m.text));
                        snack(context, 'Answer copied.');
                      },
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (m.offTopic || m.failed)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: Row(
                            children: [
                              Icon(m.failed ? Icons.error_outline_rounded : Icons.block_rounded,
                                  size: 16, color: m.failed ? const Color(0xFFDC2626) : AppColors.hot),
                              const SizedBox(width: 6),
                              Text(m.failed ? "Couldn't answer" : 'Not about this card',
                                  style: TextStyle(
                                      fontWeight: FontWeight.w700,
                                      fontSize: 13,
                                      color: m.failed ? const Color(0xFF991B1B) : AppColors.hot)),
                            ],
                          ),
                        ),
                      _LinkedText(m.text),
                      if (onRetry != null)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton.icon(
                            style: TextButton.styleFrom(foregroundColor: const Color(0xFFDC2626), padding: EdgeInsets.zero),
                            onPressed: onRetry,
                            icon: const Icon(Icons.refresh_rounded, size: 18),
                            label: const Text('Try again'),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// An answer's text laid out as a briefing (headings, bullets), with its websites, emails and phone numbers tappable.
class _LinkedText extends StatefulWidget {
  const _LinkedText(this.text);
  final String text;

  @override
  State<_LinkedText> createState() => _LinkedTextState();
}

class _LinkedTextState extends State<_LinkedText> {
  // Emails first, so an email's domain isn't taken for a website. Bare domains only with common endings, so
  // ordinary words with a dot ("Nashik.India") stay text.
  static final _links = RegExp(
    r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+'
    r'|(?:https?://|www\.)[^\s<>()]+'
    r'|\b(?:[a-z0-9-]+\.)+(?:com|co|in|net|org|io|biz|info|ai|app|dev|me|us|uk|ae|tech|store|shop|online|site|xyz)\b(?:/[^\s<>()]*)?'
    r'|\+?\d[\d -]{8,16}\d',
    caseSensitive: false,
  );
  static final _trailing = RegExp(r'[.,;:!?]+$');

  /// What the server writes after a website that no longer works (OFFLINE_NOTE in web/lib/askCard.ts).
  static const _offlineNote = ' (website no longer online)';

  final _recognizers = <TapGestureRecognizer>[];
  late List<InlineSpan> _spans;

  @override
  void initState() {
    super.initState();
    _spans = _build();
  }

  @override
  void didUpdateWidget(_LinkedText old) {
    super.didUpdateWidget(old);
    if (old.text != widget.text) _spans = _build();
  }

  @override
  void dispose() {
    _clear();
    super.dispose();
  }

  void _clear() {
    for (final r in _recognizers) {
      r.dispose();
    }
    _recognizers.clear();
  }

  /// What a match opens, or null when it isn't a link after all (a year range, a short number).
  Uri? _target(String s) {
    if (s.contains('@')) return Uri(scheme: 'mailto', path: s);
    if (RegExp(r'^\+?\d').hasMatch(s)) {
      final digits = s.replaceAll(RegExp(r'\D'), '').length;
      return digits >= 10 && digits <= 13 ? phoneUri(s) : null;
    }
    return Uri.tryParse(RegExp(r'^https?://', caseSensitive: false).hasMatch(s) ? s : 'https://$s');
  }

  /// The answer laid out as the server writes it: a "Contact:" line is a section heading, "- Hours: …" a bullet with
  /// its label in bold; websites, emails and phone numbers are links.
  List<InlineSpan> _build() {
    _clear();
    final spans = <InlineSpan>[];
    final lines = widget.text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      final line = lines[i];
      final t = line.trim();
      if (_heading.hasMatch(t)) {
        spans.add(TextSpan(text: t.substring(0, t.length - 1), style: _headingStyle));
      } else if (t.startsWith('- ') || t.startsWith('• ')) {
        final item = t.substring(2).trim();
        final label = _label.firstMatch(item);
        spans.add(const TextSpan(text: '•  ', style: TextStyle(color: _violet, fontWeight: FontWeight.w700)));
        if (label != null) spans.add(TextSpan(text: label[0], style: const TextStyle(fontWeight: FontWeight.w700)));
        _linked(label == null ? item : item.substring(label.end), spans);
      } else {
        _linked(line, spans);
      }
      if (i < lines.length - 1) spans.add(const TextSpan(text: '\n'));
    }
    return spans;
  }

  /// A section heading: a short line ending with ":" ("Services & products:").
  static final _heading = RegExp(r'^[^\-•\s][^.!?:]{0,40}:$');

  /// A bullet's label: "Hours: " in "Hours: Mon-Fri 10 AM-7 PM".
  static final _label = RegExp(r'^[^:@]{1,40}:\s');
  static const _headingStyle = TextStyle(fontWeight: FontWeight.w800, fontSize: 15, height: 2.0);

  /// `text`, with its websites, emails and phone numbers as links.
  void _linked(String text, List<InlineSpan> spans) {
    var at = 0;
    for (final m in _links.allMatches(text)) {
      final link = m[0]!.replaceFirst(_trailing, '');
      final uri = _target(link);
      if (uri == null) continue;
      // The server checked this website and it's gone: show it, but not as a link.
      if (uri.scheme.startsWith('http') && text.startsWith(_offlineNote, m.start + link.length)) continue;
      if (m.start > at) spans.add(TextSpan(text: text.substring(at, m.start)));
      final tap = TapGestureRecognizer()..onTap = () => openLink(context, uri);
      _recognizers.add(tap);
      spans.add(TextSpan(
        text: link,
        recognizer: tap,
        style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w600, decoration: TextDecoration.underline),
      ));
      at = m.start + link.length;
    }
    if (at < text.length) spans.add(TextSpan(text: text.substring(at)));
  }

  @override
  Widget build(BuildContext context) => SelectableText.rich(
        TextSpan(style: const TextStyle(height: 1.45, color: AppColors.text), children: _spans),
      );
}

/// While Nitya works.
class _Thinking extends StatelessWidget {
  const _Thinking();

  @override
  Widget build(BuildContext context) => const Padding(
        padding: EdgeInsets.only(top: 12),
        child: Row(
          children: [
            _NityaAvatar(),
            SizedBox(width: 8),
            SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: _violet)),
            SizedBox(width: 10),
            Text('Thinking…', style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600)),
          ],
        ),
      );
}

class _Composer extends StatelessWidget {
  const _Composer({required this.controller, required this.busy, required this.onSend});
  final TextEditingController controller;
  final bool busy;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.fromLTRB(12, 8, 8, 8 + MediaQuery.paddingOf(context).bottom),
      decoration: const BoxDecoration(color: AppColors.surface, border: Border(top: BorderSide(color: AppColors.border))),
      child: ListenableBuilder(
        listenable: controller,
        builder: (context, _) => Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: TextField(
                controller: controller,
                minLines: 1,
                maxLines: 4,
                maxLength: 500,
                textCapitalization: TextCapitalization.sentences,
                textInputAction: TextInputAction.send,
                onSubmitted: (_) => onSend(),
                decoration: InputDecoration(
                  hintText: 'Ask about this card…',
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
            IconButton.filled(
              tooltip: 'Ask',
              onPressed: busy || controller.text.trim().isEmpty ? null : onSend,
              style: IconButton.styleFrom(backgroundColor: AppColors.primary, disabledBackgroundColor: AppColors.border),
              icon: const Icon(Icons.send_rounded, color: Colors.white),
            ),
          ],
        ),
      ),
    );
  }
}
