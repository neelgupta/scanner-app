import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'home_tab.dart';

class ContactsTab extends StatefulWidget {
  const ContactsTab({super.key});

  @override
  State<ContactsTab> createState() => ContactsTabState();
}

class ContactsTabState extends State<ContactsTab> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode();

  /// 'all', 'hot', 'due', or `tag:NAME`.
  String _filter = 'all';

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
      return ok && c.matches(_search.text);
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
              Text('${s.contacts.length} total', style: theme.textTheme.bodySmall?.copyWith(fontSize: 13)),
            ],
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _search,
            focusNode: _searchFocus,
            textInputAction: TextInputAction.search,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: 'Search name, company, tag or note',
              prefixIcon: const Icon(Icons.auto_awesome_outlined, color: AppColors.primary),
              suffixIcon: _search.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () => setState(_search.clear),
                    ),
            ),
          ),
          const SizedBox(height: 12),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                _FilterChip('All', on: _filter == 'all', onTap: () => setState(() => _filter = 'all')),
                _FilterChip(
                  'Hot leads',
                  on: _filter == 'hot',
                  tone: redTone,
                  icon: Icons.local_fire_department_rounded,
                  onTap: () => setState(() => _filter = 'hot'),
                ),
                _FilterChip(
                  'Follow-up due',
                  on: _filter == 'due',
                  tone: amberTone,
                  icon: Icons.schedule_rounded,
                  onTap: () => setState(() => _filter = 'due'),
                ),
                _FilterChip(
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

class _FilterChip extends StatelessWidget {
  const _FilterChip(this.label, {required this.on, required this.onTap, this.tone, this.icon});
  final String label;
  final bool on;
  final VoidCallback onTap;

  /// The filter's colour (its icon, and the whole chip when selected). "All" stays dark.
  final Tone? tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Material(
        color: on ? (tone?.strong ?? AppColors.navy) : AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(color: on ? (tone?.strong ?? AppColors.navy) : AppColors.border),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 16, color: on ? Colors.white : (tone?.strong ?? AppColors.text)),
                  const SizedBox(width: 5),
                ],
                Text(label,
                    style: TextStyle(color: on ? Colors.white : AppColors.text, fontWeight: FontWeight.w600, fontSize: 14)),
              ],
            ),
          ),
        ),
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
                // Tags in their colours, then where and when they were met.
                Wrap(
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
              ],
            ),
          ),
        ],
      ),
    );
  }
}
