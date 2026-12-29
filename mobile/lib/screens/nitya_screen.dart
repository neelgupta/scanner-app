import '../app_icons.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../main.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import 'chat_tab.dart';

/// Ask Nitya: a chat about one card. Questions are answered from the card and the web; the server keeps the chat.
class NityaScreen extends StatefulWidget {
  const NityaScreen({super.key, required this.contact});
  final Contact contact;

  @override
  State<NityaScreen> createState() => _NityaScreenState();
}

const _violet = AppColors.primary;

/// One message: the user's question, or Nitya's answer.
typedef _Turn = ({bool user, String text});

class _NityaScreenState extends State<NityaScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  final _turns = <_Turn>[];
  bool _loading = true;
  bool _thinking = false;

  Contact get _c => widget.contact;

  /// Which chat this is on the server: the card's id, or for a card not on the server, who it is.
  String get _key => _c.cardId ?? 'local:${_c.title}|${_c.business ?? ''}|${_c.phone ?? _c.email ?? ''}'.toLowerCase();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final saved = await Api.nityaChat(AppScope.read(context).session, _key);
      if (mounted) setState(() => _turns.insertAll(0, [for (final m in saved) (user: m.fromUser, text: m.reply.answer)]));
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException {
      // Offline: start empty; asking says what's wrong.
    } finally {
      if (mounted) {
        setState(() => _loading = false);
        _toEnd();
      }
    }
  }

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) {
          _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
        }
      });

  Future<void> _ask(String question) async {
    final q = question.trim();
    if (q.isEmpty || _thinking || _loading) return;
    final s = AppScope.read(context);
    final history = [
      for (final t in _turns.skip(_turns.length > 40 ? _turns.length - 40 : 0))
        {'role': t.user ? 'user' : 'nitya', 'text': t.text},
    ];
    setState(() {
      _turns.add((user: true, text: q));
      _thinking = true;
    });
    _input.clear();
    _toEnd();
    try {
      final reply = await Api.askNitya(s.session, cardKey: _key, card: _card, history: history, question: q);
      if (mounted) setState(() => _turns.add((user: false, text: reply.answer)));
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (!mounted) return;
      // Not answered: the question goes back into the box to send again.
      setState(() => _turns.removeLast());
      _input.text = q;
      await showError(context, "Nitya couldn't answer", e.message);
    } finally {
      if (mounted) {
        setState(() => _thinking = false);
        _toEnd();
      }
    }
  }

  Future<void> _clear() async {
    final ok = await confirm(
      context,
      icon: AppIcons.trash2,
      title: 'Clear this chat?',
      message: 'Your questions about ${_c.title} and the answers are deleted.',
      confirmLabel: 'Clear',
      danger: true,
    );
    if (!ok || !mounted) return;
    try {
      await Api.clearNityaChat(AppScope.read(context).session, _key);
      if (mounted) setState(_turns.clear);
    } catch (e) {
      if (mounted) await showError(context, "Couldn't clear the chat", e);
    }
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

  List<String> get _suggestions {
    final business = _c.business;
    final name = _c['Name'];
    return [
      business == null ? 'What do they do?' : 'What does $business do?',
      if (name != null) 'Who is $name?',
      if (business != null) 'Any recent news about $business?',
      'What products or services do they offer?',
      'How should I approach them for business?',
    ];
  }

  Widget _bubble(Widget child, {required bool user}) => Align(
        alignment: user ? Alignment.centerRight : Alignment.centerLeft,
        child: Container(
          margin: const EdgeInsets.only(top: 10),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.82),
          decoration: BoxDecoration(
            color: user ? const Color(0xFFE9FFC0) : AppColors.surface,
            borderRadius: BorderRadius.circular(12),
          ),
          child: child,
        ),
      );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final role = [_c.designation, _c.business].whereType<String>().join(' · ');
    final place = [_c['Website'], _c['City'], _c['Country']].whereType<String>().join(' · ');
    return Scaffold(
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        titleSpacing: 0,
        title: Row(
          children: [
            const CircleAvatar(radius: 18, backgroundColor: _violet, child: Icon(AppIcons.sparkles, color: Colors.white, size: 19)),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Nitya', style: theme.textTheme.titleMedium),
                  Text('About ${_c.title}', maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodySmall),
                ],
              ),
            ),
          ],
        ),
        actions: [
          if (_turns.isNotEmpty && !_thinking)
            IconButton(tooltip: 'Clear chat', onPressed: _clear, icon: const Icon(AppIcons.trash2)),
        ],
      ),
      body: CustomPaint(
        painter: const ChatWallpaper(),
        child: Column(
          children: [
            Expanded(
              child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                children: [
                  // The card being asked about.
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(14),
                      gradient: const LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [Color(0xFFF2FFD6), Colors.white],
                      ),
                    ),
                    child: Row(
                      children: [
                        Initials(_c.initials),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(_c.title, style: theme.textTheme.titleMedium?.copyWith(fontSize: 15)),
                              if (role.isNotEmpty) Text(role, style: theme.textTheme.bodySmall),
                              if (place.isNotEmpty) Text(place, style: theme.textTheme.bodySmall),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (_loading)
                    const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
                  else if (_turns.isEmpty) ...[
                    _bubble(
                      user: false,
                      const Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Ask me anything about them', style: TextStyle(fontWeight: FontWeight.w700)),
                          SizedBox(height: 4),
                          Text(
                            'I search the web for this person and their company: what they do, news, products, and '
                            'how to follow up. I only answer questions about this card.',
                            style: TextStyle(color: AppColors.muted, fontSize: 13, height: 1.4),
                          ),
                        ],
                      ),
                    ),
                    for (final q in _suggestions)
                      Padding(
                        padding: const EdgeInsets.only(top: 8),
                        child: Material(
                          elevation: cardElevation,
                          shadowColor: cardShadow,
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(12),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(12),
                            onTap: () => _ask(q),
                            child: Padding(
                              padding: const EdgeInsets.fromLTRB(12, 11, 8, 11),
                              child: Row(
                                children: [
                                  const Icon(AppIcons.sparkles, size: 16, color: _violet),
                                  const SizedBox(width: 10),
                                  Expanded(child: Text(q, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500))),
                                  const Icon(AppIcons.chevronRight, size: 18, color: AppColors.muted),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                  for (final (i, t) in _turns.indexed)
                    KeyedSubtree(
                      key: ValueKey('turn-$i'),
                      child: _bubble(
                        user: t.user,
                        t.user
                            ? Text(t.text, style: const TextStyle(height: 1.4))
                            : GestureDetector(
                                onLongPress: () {
                                  Clipboard.setData(ClipboardData(text: t.text));
                                  snack(context, 'Copied.', kind: Toast.info);
                                },
                                child: _LinkedText(t.text),
                              ),
                      ),
                    ),
                  if (_thinking)
                    _bubble(
                      user: false,
                      const Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                          SizedBox(width: 10),
                          Text('Thinking', style: TextStyle(color: AppColors.muted)),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(10, 6, 10, 8),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _input,
                        minLines: 1,
                        maxLines: 4,
                        maxLength: 500,
                        textCapitalization: TextCapitalization.sentences,
                        textInputAction: TextInputAction.send,
                        onSubmitted: _ask,
                        decoration: InputDecoration(
                          hintText: 'Ask about this card...',
                          counterText: '',
                          fillColor: AppColors.surface,
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.filled(
                      tooltip: 'Ask',
                      style: IconButton.styleFrom(
                        backgroundColor: AppColors.lime,
                        foregroundColor: AppColors.text,
                        fixedSize: const Size(48, 48),
                      ),
                      onPressed: _thinking || _loading ? null : () => _ask(_input.text),
                      icon: const Icon(AppIcons.send, size: 21),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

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
