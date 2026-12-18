import 'dart:async';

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

/// Ask Nitya: opening it researches the card on the web by itself (no questions, no chat): the business in full
/// (what they do, products and brands, size, people, hours, ratings, social pages, news) and the person on the card
/// (role, background, LinkedIn). The result is kept on the server, so opening it again shows it at once; "Research
/// again" looks again.
class NityaScreen extends StatefulWidget {
  const NityaScreen({super.key, required this.contact});
  final Contact contact;

  @override
  State<NityaScreen> createState() => _NityaScreenState();
}

/// Which research a card has on the server: its id, or for a card not on the server, who it is.
String _researchKey(Contact c) =>
    c.cardId ?? 'local:${c.title}|${c.business ?? ''}|${c.phone ?? c.email ?? ''}'.toLowerCase();

/// Research done while the app is open (shown at once on coming back).
final _done = <String, NityaResearch>{};

/// Research still running, by card: leaving the screen and opening it again follows the same one (never a second).
final _running = <String, _Job>{};

/// One research as it streams in: the parts that are ready, then the whole (or an error).
class _Job extends ChangeNotifier {
  NityaReply? business;
  NityaReply? person;
  NityaResearch? result;
  Object? error;
  bool get finished => result != null || error != null;

  void run(Stream<NityaStep> steps) {
    steps.listen(
      (s) {
        if (s.done != null) {
          result = s.done;
        } else if (s.part == 'business') {
          business = s.reply;
        } else if (s.part == 'person') {
          person = s.reply;
        }
        notifyListeners();
      },
      onError: (Object e) {
        error = e;
        notifyListeners();
      },
      onDone: () {
        if (!finished) error = ApiException('The connection was lost. Try again.');
        notifyListeners();
      },
      cancelOnError: true,
    );
  }
}

const _violet = Color(0xFF7C3AED);

class _NityaScreenState extends State<NityaScreen> {
  late final String _key = _researchKey(widget.contact);
  NityaResearch? _research;
  bool _checking = true;
  String? _error;

  /// The research streaming in now (null: none).
  _Job? _job;

  /// Parts that arrived while this screen was open and haven't been typed out yet. A part is typed once: taken off
  /// when its typing starts, so scrolling it away and back (the list rebuilds it) shows it whole, not typed again.
  final _live = <String>{};

  /// The parts in the order they arrived ("person" may come before "business"): they stay in that order on screen,
  /// so one arriving never pushes the other down. Empty: business, then person.
  final _order = <String>[];

  /// The report is long: past a screen or so down, a button brings you back to the top.
  final _scroll = ScrollController();
  bool _showTop = false;

  void _onScroll() {
    final show = _scroll.offset > 400;
    if (show != _showTop) setState(() => _showTop = show);
  }

  Contact get _c => widget.contact;
  bool get _working => _job != null && !_job!.finished;

  @override
  void initState() {
    super.initState();
    _research = _done[_key];
    _scroll.addListener(_onScroll);
    WidgetsBinding.instance.addPostFrameCallback((_) => _open());
  }

  @override
  void dispose() {
    _job?.removeListener(_onJob);
    _scroll.dispose();
    super.dispose();
  }

  /// Shows what she found before; if she hasn't looked yet (or is looking now), the research.
  Future<void> _open() async {
    final running = _running[_key];
    if (running != null) {
      setState(() => _checking = false);
      return _follow(running);
    }
    if (_research == null) {
      try {
        final saved = await Api.nityaResearch(AppScope.read(context).session, _key);
        if (!mounted) return;
        if (saved != null) {
          _done[_key] = saved;
          setState(() => (_research = saved, _checking = false));
          return;
        }
      } on SessionExpired catch (e) {
        if (mounted) await goToLogin(context, message: e.message);
        return;
      } catch (_) {
        // Offline or an older server: try researching (it says what's wrong if that fails too).
      }
    }
    if (!mounted) return;
    setState(() => _checking = false);
    if (_research == null) _start();
  }

  void _start() {
    if (_working) return;
    final job = _Job();
    _running[_key] = job;
    void tidy() {
      if (!job.finished) return;
      if (job.result != null) _done[_key] = job.result!;
      if (identical(_running[_key], job)) _running.remove(_key);
      job.removeListener(tidy);
    }

    job.addListener(tidy);
    job.run(Api.researchCardStream(AppScope.read(context).session, cardKey: _key, card: _card));
    _live.clear();
    _order.clear();
    setState(() => _error = null);
    _follow(job);
  }

  void _follow(_Job job) {
    _job?.removeListener(_onJob);
    _job = job;
    job.addListener(_onJob);
    _onJob(initial: true);
  }

  void _onJob({bool initial = false}) {
    final job = _job;
    if (job == null || !mounted) return;
    for (final (part, reply) in [('business', job.business), ('person', job.person)]) {
      if (reply == null || _order.contains(part)) continue;
      _order.add(part);
      if (!initial) _live.add(part);
    }
    final e = job.error;
    if (e is SessionExpired) {
      goToLogin(context, message: e.message);
      return;
    }
    setState(() {
      if (job.result != null) _research = job.result;
      if (e != null) _error = e is ApiException ? e.message : '$e';
    });
  }

  Future<void> _again() async {
    final ok = await confirm(
      context,
      icon: Icons.travel_explore_rounded,
      title: 'Research again?',
      message: 'Nitya looks into ${_c.title} again and replaces this report. It takes about a minute.',
      confirmLabel: 'Research again',
    );
    if (ok && mounted) _start();
  }

  static NityaReply? _reply(String part, NityaReply? business, NityaReply? person) =>
      part == 'business' ? business : person;

  /// A part of the report in its card, keyed so it keeps its place (and its typing) as the list changes.
  Widget _part(String part, NityaReply reply) {
    final business = part == 'business';
    return Padding(
      key: ValueKey('part-$part'),
      padding: const EdgeInsets.only(bottom: 12),
      child: _Section(
        icon: business ? Icons.business_rounded : Icons.person_rounded,
        title: business ? (_c.business ?? 'The business') : 'About ${_c['Name'] ?? 'them'}',
        child: _Typed(reply.answer, animate: _live.contains(part), onStart: () => _live.remove(part)),
      ),
    );
  }

  void _copy() {
    final r = _research;
    if (r == null) return;
    final text = [
      _c.title,
      r.business.answer,
      if (r.person != null) 'About ${_c['Name']}:\n${r.person!.answer}',
    ].join('\n\n');
    Clipboard.setData(ClipboardData(text: text));
    snack(context, 'Copied.', kind: Toast.info);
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

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final r = _research;
    final person = _c['Name'];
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
                    'Research on ${_c.title}',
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
          if (r != null && !_working) ...[
            IconButton(tooltip: 'Copy', onPressed: _copy, icon: const Icon(Icons.copy_rounded)),
            IconButton(tooltip: 'Research again', onPressed: _again, icon: const Icon(Icons.refresh_rounded)),
          ],
        ],
      ),
      floatingActionButton: AnimatedScale(
        scale: _showTop ? 1 : 0,
        duration: const Duration(milliseconds: 180),
        child: FloatingActionButton.small(
          heroTag: null,
          tooltip: 'Back to top',
          onPressed: () => _scroll.animateTo(0, duration: const Duration(milliseconds: 350), curve: Curves.easeOutCubic),
          child: const Icon(Icons.arrow_upward_rounded),
        ),
      ),
      body: ListView(
        controller: _scroll,
        padding: EdgeInsets.fromLTRB(16, 4, 16, 24 + MediaQuery.paddingOf(context).bottom),
        children: [
          _CardHeader(contact: _c),
          const SizedBox(height: 14),
          if (_working) ...[
            // Streaming in: each part as soon as it's ready (typed out), in the order they came; the progress card
            // until the first one is in, then a small "still working" line for the other.
            if (_job!.business == null && _job!.person == null)
              _Researching(contact: _c, again: r != null)
            else ...[
              for (final part in _order)
                if (_reply(part, _job!.business, _job!.person) case final reply?) _part(part, reply),
              if (_job!.business == null || (person != null && _job!.person == null))
                const _StillWorking(key: ValueKey('still')),
            ],
          ] else if (_checking && r == null)
            const Padding(
              padding: EdgeInsets.only(top: 40),
              child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))),
            )
          else if (_error != null && r == null)
            _Failed(message: _error!, onRetry: _start),
          if (r != null && !_working) ...[
            if (_error != null) ...[_Failed(message: _error!, onRetry: _start), const SizedBox(height: 12)],
            for (final part in [..._order, ...['business', 'person'].where((x) => !_order.contains(x))])
              if (_reply(part, r.business, r.person) case final reply?) _part(part, reply),
            const SizedBox(height: 2),
            Text(
              'Updated ${timeAgo(r.at)}. Check anything important before you rely on it.',
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.muted, fontSize: 12.5),
            ),
            Center(
              child: TextButton.icon(
                onPressed: _again,
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Research again'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// "3 min ago", "today at 14:05", "2 Dec".
String timeAgo(DateTime t) {
  final d = DateTime.now().difference(t);
  if (d.inMinutes < 1) return 'just now';
  if (d.inMinutes < 60) return '${d.inMinutes} min ago';
  if (d.inHours < 24) return '${d.inHours} h ago';
  if (d.inDays < 7) return '${d.inDays} ${d.inDays == 1 ? 'day' : 'days'} ago';
  return 'on ${shortDate(t)}';
}

/// One part of the research (the business, or the person), in a white card with a heading.
class _Section extends StatelessWidget {
  const _Section({required this.icon, required this.title, required this.child});
  final IconData icon;
  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(color: aiTone.soft, borderRadius: BorderRadius.circular(10)),
                child: Icon(icon, size: 18, color: _violet),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16.5),
                ),
              ),
            ],
          ),
          const Divider(height: 22),
          child,
        ],
      ),
    );
  }
}

/// A part of the report typed out as it arrives (when [animate]), a few seconds whatever its length; else all at once.
class _Typed extends StatefulWidget {
  const _Typed(this.text, {this.animate = false, this.onStart});
  final String text;
  final bool animate;

  /// Typing started: it's never typed again (see _NityaScreenState._live).
  final VoidCallback? onStart;

  @override
  State<_Typed> createState() => _TypedState();
}

class _TypedState extends State<_Typed> with SingleTickerProviderStateMixin {
  late final AnimationController _a = AnimationController(
    vsync: this,
    duration: Duration(milliseconds: (widget.text.length * 6).clamp(900, 3500)),
  )..addListener(() => setState(() {}));

  @override
  void initState() {
    super.initState();
    if (widget.animate) {
      widget.onStart?.call();
      _a.forward();
    } else {
      _a.value = 1;
    }
  }

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.text;
    if (_a.value >= 1) return _LinkedText(t);
    // Up to the end of a word, so links and words never show half-typed.
    var n = (t.length * Curves.easeOut.transform(_a.value)).round();
    final space = t.indexOf(RegExp(r'\s'), n);
    n = space < 0 ? t.length : space;
    return _LinkedText(t.substring(0, n));
  }
}

/// Under a part that's in: the other is still coming.
class _StillWorking extends StatelessWidget {
  const _StillWorking({super.key});

  @override
  Widget build(BuildContext context) => const Panel(
        child: Row(
          children: [
            SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.2, color: _violet)),
            SizedBox(width: 12),
            Text('Still working on the rest…', style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600)),
          ],
        ),
      );
}

/// While Nitya researches: what she's doing, step by step (it takes a minute or so).
class _Researching extends StatefulWidget {
  const _Researching({required this.contact, this.again = false});
  final Contact contact;
  final bool again;

  @override
  State<_Researching> createState() => _ResearchingState();
}

class _ResearchingState extends State<_Researching> {
  late final List<String> _steps = [
    'Getting to know ${widget.contact.business ?? widget.contact.title}',
    if (widget.contact['Name'] != null) 'Learning about ${widget.contact['Name']}',
    'Collecting products, services and brands',
    'Checking ratings and reviews',
    'Looking for recent news',
    'Making sure it is the right business',
    'Putting it all together',
  ];
  int _step = 0;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 7), (_) {
      if (_step < _steps.length - 1) setState(() => _step++);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Panel(
      padding: const EdgeInsets.fromLTRB(18, 18, 18, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: _violet)),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  widget.again ? 'Updating the report…' : 'Nitya is preparing the report…',
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          for (final (i, s) in _steps.indexed)
            if (i <= _step)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Row(
                  children: [
                    Icon(
                      i < _step ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                      size: 18,
                      color: i < _step ? AppColors.good : _violet,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        s,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: i < _step ? AppColors.muted : AppColors.text,
                          fontWeight: i < _step ? FontWeight.w500 : FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
          const SizedBox(height: 4),
          const Text(
            'This takes about a minute. You can leave this page: the research keeps going and shows here when you come back.',
            style: TextStyle(color: AppColors.muted, fontSize: 12.5, height: 1.4),
          ),
        ],
      ),
    );
  }
}

/// The research didn't work: why, and Try again.
class _Failed extends StatelessWidget {
  const _Failed({required this.message, required this.onRetry});
  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Panel(
      color: const Color(0xFFFDE8E8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.error_outline_rounded, size: 18, color: Color(0xFFDC2626)),
              SizedBox(width: 8),
              Text("Couldn't research this card", style: TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF991B1B))),
            ],
          ),
          const SizedBox(height: 6),
          Text(message, style: const TextStyle(color: Color(0xFF991B1B))),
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
