import 'nitya_screen.dart';
import '../brand_icon.dart';
import '../app_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../export.dart';
import '../app_state.dart';
import '../records.dart';
import '../search.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'duplicate_compare_screen.dart';
import 'filters_screen.dart';
import 'follow_up_screen.dart';
import 'home_tab.dart';

class ContactsTab extends StatefulWidget {
  const ContactsTab({super.key});

  @override
  State<ContactsTab> createState() => ContactsTabState();
}

class ContactsTabState extends State<ContactsTab> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode();

  ContactFilters _filters = const ContactFilters();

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
    // 'hot' and 'due' come from elsewhere in the app.
    final quick = {'hot': ContactFilters.hot, 'due': ContactFilters.due}[filter];
    if (quick != null) setState(() => _filters = ContactFilters(quick: {quick}));
    if (focusSearch) WidgetsBinding.instance.addPostFrameCallback((_) => _searchFocus.requestFocus());
  }

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  List<Contact> _visible(List<Contact> all) =>
      all.where((c) => _filters.matches(c) && (_aiOn ? _ai!.matches(c) : c.matches(_search.text))).toList();

  Future<void> _openFilters(AppState s) async {
    final picked = await openPage<ContactFilters>(context, FiltersScreen(filters: _filters, contacts: s.contacts));
    if (picked != null && mounted) setState(() => _filters = picked);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final list = _visible(s.contacts);
    // Duplicates: the matching cards (search and AI search still apply), in groups.
    final showDups = _filters.quick.contains(ContactFilters.duplicates);
    final dups = showDups ? duplicateGroups(list) : const <DuplicateGroup>[];

    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(24, 12, 24, 24)),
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
              // Exports what a search or filter shows. (All cards: Profile → Export cards.)
              if (list.length != s.contacts.length) IconButton(
                tooltip: 'Export cards',
                visualDensity: VisualDensity.compact,
                icon: const Icon(AppIcons.download),
                onPressed: () => exportCards(context, list),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SearchAndFilter(
            controller: _search,
            focusNode: _searchFocus,
            filterCount: _filters.count,
            onChanged: () => setState(() {}),
            // Enter: a sentence ("CEOs from Turkey") goes to the AI; a word or two is searched as you type.
            onSubmitted: (q) {
              if (q.trim().split(RegExp(r'\s+')).length >= 3 || _visible(s.contacts).isEmpty) _askAi(s);
            },
            onFilter: () => _openFilters(s),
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
          const SizedBox(height: 14),
          if (s.restoring || (s.loading && s.contacts.isEmpty))
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else if (!s.connected && s.contacts.isEmpty)
            const ConnectGooglePanel()
          else if (s.loadError != null && s.contacts.isEmpty)
            Panel(child: Text("Couldn't load your cards: ${s.loadError}"))
          else if (showDups)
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

/// The search pill with the filter button beside it (Contacts, Follow-ups).
class SearchAndFilter extends StatelessWidget {
  const SearchAndFilter({
    super.key,
    required this.controller,
    required this.filterCount,
    required this.onChanged,
    required this.onFilter,
    this.onSubmitted,
    this.focusNode,
  });
  final TextEditingController controller;
  final FocusNode? focusNode;
  final int filterCount;
  final VoidCallback onChanged;
  final VoidCallback onFilter;
  final ValueChanged<String>? onSubmitted;

  @override
  Widget build(BuildContext context) {
    OutlineInputBorder outline(Color color) =>
        OutlineInputBorder(borderRadius: BorderRadius.circular(99), borderSide: BorderSide(color: color));
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: controller,
            focusNode: focusNode,
            textInputAction: TextInputAction.search,
            onChanged: (_) => onChanged(),
            onSubmitted: onSubmitted,
            decoration: InputDecoration(
              hintText: 'Search with name, status, tag, etc...',
              fillColor: AppColors.surface,
              contentPadding: const EdgeInsets.symmetric(vertical: 12),
              border: outline(AppColors.border),
              enabledBorder: outline(AppColors.border),
              focusedBorder: outline(AppColors.primary),
              prefixIcon: const Icon(AppIcons.search, color: AppColors.text, size: 20),
              suffixIcon: controller.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(AppIcons.x, size: 18),
                      onPressed: () {
                        controller.clear();
                        onChanged();
                      },
                    ),
            ),
          ),
        ),
        const SizedBox(width: 8),
        Badge(
          isLabelVisible: filterCount > 0,
          label: Text('$filterCount'),
          backgroundColor: AppColors.primary,
          child: IconButton(
            tooltip: 'Filters',
            style: IconButton.styleFrom(
              backgroundColor: AppColors.surface,
              side: const BorderSide(color: AppColors.border),
              fixedSize: const Size(46, 46),
            ),
            onPressed: onFilter,
            icon: const Icon(AppIcons.listFilter, color: AppColors.text),
          ),
        ),
      ],
    );
  }
}

/// One contact in a list: initials, name, role and status; then where and when they were met, and the quick
/// ways to reach them. With [waiting], how long they've been waiting is shown instead (Follow-ups).
class ContactCard extends StatelessWidget {
  const ContactCard({super.key, required this.contact, this.waiting = false});
  final Contact contact;
  final bool waiting;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    final theme = Theme.of(context);
    final role = [if (c['Name'] != null) c.designation, c.business].whereType<String>().join(', ');
    final days = c.date == null ? null : DateTime.now().difference(c.date!).inDays;
    final footer = waiting
        ? (days == null ? '' : (days == 0 ? 'Met today' : 'Waiting $days ${days == 1 ? 'day' : 'days'}'))
        : [if (c.event != null) c.event, if (c.date != null) shortDate(c.date!)].join(' · ');
    final phone = c.phone;
    final email = c.email;
    Widget action(String tip, Widget icon, VoidCallback onTap, {Color color = AppColors.primarySoft}) => Padding(
          padding: const EdgeInsets.only(left: 6),
          child: IconButton(
            tooltip: tip,
            style: IconButton.styleFrom(
              backgroundColor: color,
              fixedSize: const Size(34, 34),
              minimumSize: const Size(34, 34),
              padding: EdgeInsets.zero,
              // Without this each button takes 48px, leaving a wide gap between the circles.
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            onPressed: onTap,
            icon: icon,
          ),
        );
    return Panel(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
      onTap: () => openPage(context, ContactScreen(contact: c)),
      child: Column(
        children: [
          Row(
            children: [
              Initials(c.initials),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(c.title, style: theme.textTheme.titleMedium?.copyWith(fontSize: 15), maxLines: 1, overflow: TextOverflow.ellipsis),
                    if (role.isNotEmpty || c.date != null)
                      Text(role.isNotEmpty ? role : 'Met ${shortDate(c.date!)}',
                          style: theme.textTheme.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              StatusBadge(c.status),
            ],
          ),
          const SizedBox(height: 8),
          const Divider(height: 1),
          const SizedBox(height: 4),
          Row(
            children: [
              // Always two lines (the badge, then the date or waiting time), however many buttons are beside them.
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [_SourceBadge(qr: c.fromQr), if (!c.synced) const NotSyncedBadge()],
                    ),
                    if (footer.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(footer,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: waiting ? AppColors.hot : AppColors.muted, fontSize: 12)),
                    ],
                  ],
                ),
              ),
              if (phone != null && !waiting)
                action('Call', const BrandIcon.call(), () => openLink(context, phoneUri(phone)), color: callTone.soft),
              if (phone != null)
                action('WhatsApp', const BrandIcon.whatsapp(), () => openLink(context, whatsappUri(phone)),
                    color: whatsappTone.soft),
              if (email != null)
                action('Email', const BrandIcon.gmail(size: 17), () => openLink(context, emailUri(email)), color: emailTone.soft),
              action('Ask Nitya', const BrandIcon.sparkles(), () => openPage(context, NityaScreen(contact: c)), color: aiTone.soft),
              if (waiting)
                action('Follow up', Icon(AppIcons.send, size: 17, color: sendTone.strong),
                    () => openPage(context, FollowUpScreen(contact: c)),
                    color: sendTone.soft),
            ],
          ),
        ],
      ),
    );
  }
}

/// One set of duplicates: how many cards, a Compare button (what they share and what differs is there), then the
/// cards (newest first). Nothing is merged or removed.
/// How the contact came in: "QR" (filled in by the visitor) or "Scan" (read from their card).
class _SourceBadge extends StatelessWidget {
  const _SourceBadge({required this.qr});
  final bool qr;

  @override
  Widget build(BuildContext context) {
    final color = qr ? AppColors.primary : AppColors.good;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(color: qr ? AppColors.primarySoft : AppColors.goodSoft, borderRadius: BorderRadius.circular(99)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(qr ? AppIcons.qrCode : AppIcons.camera, size: 11, color: color),
          const SizedBox(width: 3),
          Text(qr ? 'QR' : 'Scan', style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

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
                Icon(AppIcons.copy, size: 18, color: tone.strong),
                const SizedBox(width: 10),
                Expanded(
                  child: Text('${group.contacts.length} cards look like the same person',
                      style: TextStyle(color: tone.strong, fontWeight: FontWeight.w800, fontSize: 13.5)),
                ),
                TextButton.icon(
                  onPressed: () => openPage(context, DuplicateCompareScreen(group: group)),
                  icon: const Icon(AppIcons.arrowLeftRight, size: 18),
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
