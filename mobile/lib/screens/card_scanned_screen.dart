import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../main.dart';
import '../models.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import '../voice_note.dart';
import 'follow_up_screen.dart';
import 'scan_screen.dart';

/// After a scan: what was read, quick tags and a conversation note, then save.
/// Pops with 'next' (scan another) or 'done'.
class CardScannedScreen extends StatefulWidget {
  const CardScannedScreen({super.key, required this.fields, required this.frontPath, this.backPath, this.scanId});
  final Map<String, dynamic> fields;

  /// The server's stored copy of this scan (saving marks it saved).
  final String? scanId;
  final String frontPath;
  final String? backPath;

  @override
  State<CardScannedScreen> createState() => _CardScannedScreenState();
}

class _CardScannedScreenState extends State<CardScannedScreen> {
  late Map<String, dynamic> _fields = Map.of(widget.fields);
  late String? _backPath = widget.backPath;
  late String? _scanId = widget.scanId;
  final _tags = <String>{};
  final _note = TextEditingController();
  bool _saving = false;
  _Then? _savingAs;
  bool _readingBack = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  String? _f(String key) {
    final v = _fields[key];
    if (v is List) return v.isEmpty ? null : v.first.toString();
    final s = v?.toString().trim() ?? '';
    return s.isEmpty ? null : s;
  }

  int get _captured => formFields.where((d) {
        final v = _fields[d.key];
        return v is List ? v.isNotEmpty : (v?.toString().trim().isNotEmpty ?? false);
      }).length;

  Future<void> _scanBack() async {
    final path = await openPage<String>(context, const ScanScreen(backOnly: true));
    if (path == null || !mounted) return;
    final s = AppScope.read(context);
    setState(() => _readingBack = true);
    try {
      final result = await Api.scanCard(s.session, widget.frontPath, backPath: path);
      s.setPlan(result.plan);
      if (mounted) setState(() => (_fields = result.fields, _backPath = path, _scanId = result.cardId ?? _scanId));
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on PaymentRequired catch (e) {
      // Keep the back photo; reading it needs a scan, and there are none left.
      if (mounted) {
        setState(() => _backPath = path);
        snack(context, "Back photo added. ${e.message}");
      }
    } on ApiException catch (e) {
      // Keep the back photo even if reading it failed; the front details stay.
      if (mounted) {
        setState(() => _backPath = path);
        snack(context, "Back photo added, but it couldn't be read: ${e.message}");
      }
    } finally {
      if (mounted) setState(() => _readingBack = false);
    }
  }

  /// Saves the card, then: back to the app, scan another, or write a follow-up.
  Future<void> _save(_Then then) async {
    final s = AppScope.read(context);
    setState(() => (_saving = true, _savingAs = then));
    try {
      final note = _note.text.trim();
      final result = await s.saveCard(
        _fields,
        frontPath: widget.frontPath,
        backPath: _backPath,
        tags: _tags.toList(),
        note: note.isEmpty ? null : note,
        scanId: _scanId,
      );
      if (!mounted) return;
      final message = result.warning ?? 'Saved ${recordTitleOf(result.record)} to your Google Sheet.';
      if (then == _Then.followUp) {
        snack(context, message);
        final contact = Contact(result.record, 0);
        // Replace the scan screens with the follow-up screen; Back then returns to the app.
        Navigator.of(context).pushAndRemoveUntil(
          MaterialPageRoute(builder: (_) => AppScope(state: s, child: FollowUpScreen(contact: contact))),
          (route) => route.isFirst,
        );
      } else {
        snack(context, message);
        Navigator.pop(context, then == _Then.next ? 'next' : 'done');
      }
    } on ApiException catch (e) {
      if (mounted) await showError(context, "Couldn't save", e.message);
    } catch (e) {
      if (mounted) await showError(context, "Couldn't save", 'Something went wrong: $e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<bool> _confirmDiscard() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Discard this card?'),
        content: const Text("It hasn't been saved."),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Keep')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Discard')),
        ],
      ),
    );
    return ok == true;
  }

  Future<void> _editDetails() async {
    final updated = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      // SafeArea: its buttons stay above the phone's navigation bar.
      builder: (_) => SafeArea(child: _EditDetailsSheet(fields: _fields)),
    );
    if (updated != null) setState(() => _fields = updated);
  }

  Future<void> _addTag() async {
    final s = AppScope.read(context);
    final t = await askText(context, title: 'New tag', hint: 'e.g. Interested in solar');
    if (t == null || t.isEmpty) return;
    await s.addTag(t);
    setState(() => _tags.add(t));
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final busy = _saving || _readingBack;
    final name = _f('name') ?? _f('business') ?? 'Unnamed card';
    final role = [_f('designation'), if (_f('name') != null) _f('business')].whereType<String>().join(' · ');
    // Everything the scan found (name, title and business are in the heading).
    String? all(String key) {
      final v = _fields[key];
      if (v is List) return v.isEmpty ? null : v.join('\n');
      return _f(key);
    }

    final address = [_f('address'), _f('city'), _f('state'), _f('zip_code'), _f('country')].whereType<String>().join(', ');
    final details = <(String, String)>[
      if (all('phones') != null) ('PHONE', all('phones')!),
      if (all('emails') != null) ('EMAIL', all('emails')!),
      if (_f('website') != null) ('WEBSITE', _f('website')!),
      if (address.isNotEmpty) ('ADDRESS', address),
      if (_f('category') != null) ('CATEGORY', _f('category')!),
      if (all('social_media') != null) ('SOCIAL', all('social_media')!),
      if (_f('notes') != null) ('NOTES', _f('notes')!),
    ];

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop || _saving) return;
        if (await _confirmDiscard() && context.mounted) Navigator.pop(context);
      },
      child: Scaffold(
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
                      onPressed: () async {
                        if (await _confirmDiscard() && context.mounted) Navigator.pop(context);
                      },
                      icon: const Icon(Icons.chevron_left),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Card scanned', style: theme.textTheme.titleLarge),
                          Text('$_captured fields captured · tag and save', style: theme.textTheme.bodySmall?.copyWith(fontSize: 13)),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(color: AppColors.goodSoft, borderRadius: BorderRadius.circular(8)),
                      child: const Row(
                        children: [
                          Icon(Icons.check, size: 15, color: AppColors.good),
                          SizedBox(width: 4),
                          Text('OCR', style: TextStyle(color: AppColors.good, fontWeight: FontWeight.w800, fontSize: 12.5)),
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
                    Panel(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(name, style: theme.textTheme.titleLarge),
                          if (role.isNotEmpty) Text(role, style: theme.textTheme.bodySmall?.copyWith(fontSize: 13.5)),
                          const SizedBox(height: 14),
                          _Photos(
                            photos: [
                              (widget.frontPath, 'Front'),
                              if (_backPath != null) (_backPath!, 'Back'),
                            ],
                          ),
                          if (_backPath == null) ...[
                            const SizedBox(height: 10),
                            _readingBack
                                ? const _SideChip(label: 'Reading back…', done: false, busy: true)
                                : _SideChip(label: 'Scan back side', done: false, onTap: _scanBack),
                          ],
                          const Divider(height: 28),
                          if (details.isEmpty)
                            Text('No phone, email or address found.', style: theme.textTheme.bodySmall)
                          else
                            for (final (label, value) in details)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 12),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(label, style: theme.textTheme.labelSmall),
                                    const SizedBox(height: 2),
                                    Text(value, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
                                  ],
                                ),
                              ),
                          Align(
                            alignment: Alignment.centerRight,
                            child: TextButton.icon(
                              onPressed: _editDetails,
                              icon: const Icon(Icons.edit_outlined, size: 18),
                              label: const Text('Edit details'),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    Row(
                      children: [
                        Expanded(child: Text('Quick tags', style: theme.textTheme.titleMedium?.copyWith(fontSize: 17))),
                        Text('Tap to apply', style: theme.textTheme.bodySmall),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final t in s.allTags)
                          PillChip(
                            t,
                            selected: _tags.contains(t),
                            tone: tagTone(t),
                            onTap: () => setState(() => _tags.contains(t) ? _tags.remove(t) : _tags.add(t)),
                          ),
                        PillChip('Add', selected: false, icon: Icons.add, onTap: _addTag),
                      ],
                    ),
                    const SizedBox(height: 20),
                    Text('Conversation note', style: theme.textTheme.titleMedium?.copyWith(fontSize: 17)),
                    const SizedBox(height: 10),
                    VoiceNoteField(controller: _note, hint: 'e.g. "Needs a quote for a 50 kW system next week."'),
                    if (s.currentEvent != null) ...[
                      const SizedBox(height: 12),
                      Text('Saving to ${s.currentEvent}', style: theme.textTheme.bodySmall?.copyWith(fontSize: 13)),
                    ],
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                child: Column(
                  children: [
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: busy ? null : () => _save(_Then.done),
                        child: _spinnerOr(_Then.done, 'Save', Colors.white),
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed: busy ? null : () => _save(_Then.next),
                            child: _spinnerOr(_Then.next, 'Save & scan next', null),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton(
                            onPressed: busy ? null : () => _save(_Then.followUp),
                            child: _spinnerOr(_Then.followUp, 'Save & follow up', null),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// The pressed button shows a spinner while saving.
  Widget _spinnerOr(_Then which, String label, Color? color) => _saving && _savingAs == which
      ? SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: color))
      : Text(label);
}

/// After saving: back to the app, scan another card, or write a follow-up.
enum _Then { done, next, followUp }

String recordTitleOf(SavedRecord r) => Contact(r, 0).title;

const _photoAspect = 1.6;

/// A card photo with its side ("Front" / "Back"); tap to see it full screen.
class _Photo extends StatelessWidget {
  const _Photo({required this.path, required this.label, required this.onOpen});
  final String path;
  final String label;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    return AspectRatio(
      aspectRatio: _photoAspect,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: Material(
          color: AppColors.navy,
          child: InkWell(
            onTap: onOpen,
            child: Stack(
              fit: StackFit.expand,
              children: [
                Image.file(
                  File(path),
                  fit: BoxFit.cover,
                  errorBuilder: (_, _, _) => const Icon(Icons.badge_outlined, color: Colors.white54),
                ),
                Positioned(
                  left: 8,
                  bottom: 8,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.6), borderRadius: BorderRadius.circular(8)),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.check, size: 14, color: Colors.white),
                        const SizedBox(width: 4),
                        Text(label, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12.5)),
                      ],
                    ),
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

/// The photos taken (front, and back once scanned): swipe between them; tap one for full screen.
class _Photos extends StatefulWidget {
  const _Photos({required this.photos});

  /// (file path, "Front" / "Back")
  final List<(String, String)> photos;

  @override
  State<_Photos> createState() => _PhotosState();
}

class _PhotosState extends State<_Photos> {
  final _pages = PageController();
  int _index = 0;

  @override
  void didUpdateWidget(_Photos old) {
    super.didUpdateWidget(old);
    // The back was just added: show it.
    if (widget.photos.length > old.photos.length && _pages.hasClients) {
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => _pages.animateToPage(widget.photos.length - 1, duration: const Duration(milliseconds: 300), curve: Curves.easeOut),
      );
    }
  }

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  void _open(int index) => Navigator.of(
    context,
  ).push(MaterialPageRoute<void>(builder: (_) => _PhotoViewer(photos: widget.photos, initial: index)));

  @override
  Widget build(BuildContext context) {
    final photos = widget.photos;
    final index = _index.clamp(0, photos.length - 1);
    return Column(
      children: [
        AspectRatio(
          aspectRatio: _photoAspect,
          child: PageView.builder(
            controller: _pages,
            itemCount: photos.length,
            onPageChanged: (i) => setState(() => _index = i),
            itemBuilder: (context, i) => Padding(
              padding: const EdgeInsets.symmetric(horizontal: 2),
              child: _Photo(path: photos[i].$1, label: photos[i].$2, onOpen: () => _open(i)),
            ),
          ),
        ),
        if (photos.length > 1) ...[
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              for (var i = 0; i < photos.length; i++)
                GestureDetector(
                  onTap: () => _pages.animateToPage(i, duration: const Duration(milliseconds: 250), curve: Curves.easeOut),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 200),
                    margin: const EdgeInsets.symmetric(horizontal: 4),
                    width: i == index ? 22 : 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: i == index ? AppColors.primary : AppColors.border,
                      borderRadius: BorderRadius.circular(4),
                    ),
                  ),
                ),
              const SizedBox(width: 8),
              Text(
                '${photos[index].$2} · swipe for ${photos[(index + 1) % photos.length].$2.toLowerCase()}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
        ],
      ],
    );
  }
}

/// Full screen: swipe between the photos, pinch to zoom.
class _PhotoViewer extends StatefulWidget {
  const _PhotoViewer({required this.photos, required this.initial});
  final List<(String, String)> photos;
  final int initial;

  @override
  State<_PhotoViewer> createState() => _PhotoViewerState();
}

class _PhotoViewerState extends State<_PhotoViewer> {
  late final _pages = PageController(initialPage: widget.initial);
  late int _index = widget.initial;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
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
        itemBuilder: (context, i) => InteractiveViewer(
          maxScale: 5,
          child: Center(child: Image.file(File(widget.photos[i].$1), fit: BoxFit.contain)),
        ),
      ),
    );
  }
}

class _SideChip extends StatelessWidget {
  const _SideChip({required this.label, required this.done, this.onTap, this.busy = false});
  final String label;
  final bool done;
  final bool busy;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final fg = done ? AppColors.good : AppColors.primary;
    return Material(
      color: done ? AppColors.goodSoft : AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: done ? BorderSide.none : const BorderSide(color: AppColors.primary, width: 1.2),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              if (busy)
                const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
              else
                Icon(done ? Icons.check : Icons.add, size: 17, color: fg),
              const SizedBox(width: 6),
              Text(label, style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 14)),
            ],
          ),
        ),
      ),
    );
  }
}

/// All extracted fields, editable (phones/emails/social separated by ";").
class _EditDetailsSheet extends StatefulWidget {
  const _EditDetailsSheet({required this.fields});
  final Map<String, dynamic> fields;

  @override
  State<_EditDetailsSheet> createState() => _EditDetailsSheetState();
}

class _EditDetailsSheetState extends State<_EditDetailsSheet> {
  late final _c = {
    for (final d in formFields)
      d.key: TextEditingController(
        text: switch (widget.fields[d.key]) {
          final List l => l.join('; '),
          final v => v?.toString() ?? '',
        },
      ),
  };

  @override
  void dispose() {
    for (final c in _c.values) {
      c.dispose();
    }
    super.dispose();
  }

  Map<String, dynamic> _collect() => {
        for (final e in _c.entries)
          e.key: listFields.contains(e.key)
              ? e.value.text.split(RegExp(r'[;\n]')).map((x) => x.trim()).where((x) => x.isNotEmpty).toList()
              : (e.value.text.trim().isEmpty ? null : e.value.text.trim()),
      };

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.85,
        child: Column(
          children: [
            const Text('Edit details', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
            Expanded(
              child: ListView(
                padding: withNavBar(context, const EdgeInsets.all(20)),
                children: [
                  for (final d in formFields) ...[
                    TextField(
                      controller: _c[d.key],
                      maxLines: d.kind == FieldKind.multiline ? 3 : 1,
                      keyboardType: listFields.contains(d.key) ? TextInputType.text : switch (d.kind) {
                        FieldKind.phone => TextInputType.phone,
                        FieldKind.email => TextInputType.emailAddress,
                        FieldKind.url => TextInputType.url,
                        _ => TextInputType.text,
                      },
                      decoration: InputDecoration(labelText: d.label),
                    ),
                    const SizedBox(height: 12),
                  ],
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              child: FilledButton(onPressed: () => Navigator.pop(context, _collect()), child: const Text('Done')),
            ),
          ],
        ),
      ),
    );
  }
}
