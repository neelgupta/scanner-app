import 'package:material_ui/material_ui.dart';

import '../export.dart';
import '../app_state.dart';
import '../records.dart';
import '../search.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'duplicate_compare_screen.dart';
import 'home_tab.dart';
import 'nitya_screen.dart';

class ContactsTab extends StatefulWidget {
  const ContactsTab({super.key});

  @override
  State<ContactsTab> createState() => ContactsTabState();
}

class ContactsTabState extends State<ContactsTab> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode();

  /// 'all', 'hot', 'due', 'dup' (duplicates), or `tag:NAME`.
  String _filter = 'all';

  /// "Search with AI": what the AI made of the search box's text ([_aiFor]). Dropped when the text changes.
  SearchPlan? _ai;
  String? _aiFor;
  bool _aiBusy = false;

  bool get _aiOn => _ai != null && _aiFor == _search.text.trim();

  Future<void> _askAi(AppState s) async {
    final q = _search.text.trim();
    if (q.isEmpty || _aiBusy) return;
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

  /// Called when another tab sends the user here (e.g. Home's search bar).
  void show({String? filter, bool focusSearch = false}) {
    if (filter != null) setState(() => _filter = filter);
    if (focusSearch) WidgetsBinding.instance.addPostFrameCallback((_) => _searchFocus.requestFocus());
  }

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  List<Contact> _visible(List<Contact> all) {
    return all.where((c) {
      final ok = switch (_filter) {
        'hot' => c.isHot,
        'due' => c.isFollowUpDue,
        final f when f.startsWith('tag:') => c.tags.contains(f.substring(4)),
        _ => true,
      };
      return ok && (_aiOn ? _ai!.matches(c) : c.matches(_search.text));
    }).toList();
  }

  Future<void> _pickTag(AppState s) async {
    final used = {for (final c in s.contacts) ...c.tags, ...s.allTags}.toList()..sort();
    final tag = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text('Show contacts tagged', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            ),
            for (final t in used)
              ListTile(
                title: Text(t),
                trailing: Text('${s.contacts.where((x) => x.tags.contains(t)).length}'),
                onTap: () => Navigator.pop(c, t),
              ),
          ],
        ),
      ),
    );
    if (tag != null) setState(() => _filter = 'tag:$tag');
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final list = _visible(s.contacts);
    // Duplicates: the matching cards (search and AI search still apply), in groups.
    final dups = _filter == 'dup' ? duplicateGroups(list) : const <DuplicateGroup>[];
    final dupCount = duplicateGroups(s.contacts).fold(0, (n, g) => n + g.contacts.length);
    final tagFilter = _filter.startsWith('tag:') ? _filter.substring(4) : null;

    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(child: Text('Contacts', style: theme.textTheme.headlineMedium)),
              // Searching or filtering: how many of them are shown.
              Text(
                list.length == s.contacts.length ? '${s.contacts.length} total' : '${list.length} of ${s.contacts.length}',
                style: theme.textTheme.bodySmall?.copyWith(fontSize: 13),
              ),
              // Exports what's shown, so a search or filter narrows the file.
              IconButton(
                tooltip: 'Export cards',
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.file_download_outlined),
                onPressed: () => exportCards(context, list),
              ),
            ],
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _search,
            focusNode: _searchFocus,
            textInputAction: TextInputAction.search,
            onChanged: (_) => setState(() {}),
            // Enter: a sentence ("CEOs from Turkey") goes to the AI; a word or two is searched as you type.
            onSubmitted: (q) {
              if (q.trim().split(RegExp(r'\s+')).length >= 3 || _visible(s.contacts).isEmpty) _askAi(s);
            },
            decoration: InputDecoration(
              hintText: 'Search, or ask: "cards from Turkey"',
              prefixIcon: const Icon(Icons.auto_awesome_outlined, color: AppColors.primary),
              suffixIcon: _search.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () => setState(_search.clear),
                    ),
            ),
          ),
          if (_search.text.trim().isNotEmpty)
            AiSearchRow(
              on: _aiOn,
              busy: _aiBusy,
              label: _aiOn ? _ai!.label : null,
              count: list.length,
              query: _search.text.trim(),
              onAsk: () => _askAi(s),
              onOff: () => setState(() => _ai = null),
            ),
          const SizedBox(height: 12),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                FilterPill('All', on: _filter == 'all', onTap: () => setState(() => _filter = 'all')),
                FilterPill(
                  'Hot leads',
                  on: _filter == 'hot',
                  tone: redTone,
                  icon: Icons.local_fire_department_rounded,
                  onTap: () => setState(() => _filter = 'hot'),
                ),
                FilterPill(
                  'Follow-up due',
                  on: _filter == 'due',
                  tone: amberTone,
                  icon: Icons.schedule_rounded,
                  onTap: () => setState(() => _filter = 'due'),
                ),
                FilterPill(
                  dupCount == 0 ? 'Duplicates' : 'Duplicates ($dupCount)',
                  on: _filter == 'dup',
                  tone: amberTone,
                  icon: Icons.content_copy_rounded,
                  onTap: () => setState(() => _filter = 'dup'),
                ),
                FilterPill(
                  tagFilter ?? 'Tags',
                  on: tagFilter != null,
                  tone: tagFilter == null ? followUpTone : tagTone(tagFilter),
                  icon: Icons.sell_outlined,
                  onTap: () => _pickTag(s),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          if (s.restoring || (s.loading && s.contacts.isEmpty))
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else if (!s.connected && s.contacts.isEmpty)
            const ConnectGooglePanel()
          else if (s.loadError != null && s.contacts.isEmpty)
            Panel(child: Text("Couldn't load your cards: ${s.loadError}"))
          else if (_filter == 'dup')
            if (dups.isEmpty)
              Panel(
                child: Text(
                  'No duplicates: no two cards share an email address or phone number.',
                  style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
                ),
              )
            else
              for (final g in dups) _DuplicateGroupView(group: g)
          else if (list.isEmpty)
            Panel(
              child: Text(
                s.contacts.isEmpty ? 'No contacts yet. Scan a card to add one.' : 'No contacts match.',
                style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
              ),
            )
          else
            for (final c in list) ...[ContactCard(contact: c), const SizedBox(height: 10)],
        ],
      ),
    );
  }
}


/// One contact in a list: initials, name, status, role, note and when/where they were met.
class ContactCard extends StatelessWidget {
  const ContactCard({super.key, required this.contact});
  final Contact contact;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    final theme = Theme.of(context);
    final footer = [
      if (c.event != null) c.event,
      if (c.date != null) shortDate(c.date!),
    ].join(' · ');
    return Panel(
      onTap: () => openPage(context, ContactScreen(contact: c)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Initials(c.initials),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(c.title, style: theme.textTheme.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                    StatusBadge(c.status),
                  ],
                ),
                if (c.roleLine.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    [c.business, if (c['Name'] != null) c.designation].whereType<String>().join(' · '),
                    style: theme.textTheme.bodySmall?.copyWith(fontSize: 13),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
                if (c.note != null) ...[
                  const SizedBox(height: 6),
                  Text('"${c.note}"', style: theme.textTheme.bodyMedium, maxLines: 2, overflow: TextOverflow.ellipsis),
                ],
                const SizedBox(height: 6),
                // Tags in their colours, then where and when they were met; Ask Nitya on the right.
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: Wrap(
                        spacing: 10,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          for (final t in c.tags.take(3))
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.circle, size: 8, color: tagTone(t).strong),
                                const SizedBox(width: 4),
                                Text(t, style: TextStyle(color: tagTone(t).strong, fontWeight: FontWeight.w600, fontSize: 12.5)),
                              ],
                            ),
                          if (footer.isNotEmpty)
                            Text(footer, style: const TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600, fontSize: 12.5)),
                          if (!c.synced) const NotSyncedBadge(),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    AskNityaPill(onTap: () => openPage(context, NityaScreen(contact: c))),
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

/// One set of duplicates: how many cards, a Compare button (what they share and what differs is there), then the
/// cards (newest first). Nothing is merged or removed.
class _DuplicateGroupView extends StatelessWidget {
  const _DuplicateGroupView({required this.group});
  final DuplicateGroup group;

  @override
  Widget build(BuildContext context) {
    final tone = amberTone;
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: double.infinity,
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
            decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(14)),
            child: Row(
              children: [
                Icon(Icons.content_copy_rounded, size: 18, color: tone.strong),
                const SizedBox(width: 10),
                Expanded(
                  child: Text('${group.contacts.length} cards look like the same person',
                      style: TextStyle(color: tone.strong, fontWeight: FontWeight.w800, fontSize: 13.5)),
                ),
                TextButton.icon(
                  onPressed: () => openPage(context, DuplicateCompareScreen(group: group)),
                  icon: const Icon(Icons.compare_arrows_rounded, size: 18),
                  label: const Text('Compare'),
                ),
              ],
            ),
          ),
          for (final c in group.contacts) ...[ContactCard(contact: c), const SizedBox(height: 8)],
        ],
      ),
    );
  }
}
