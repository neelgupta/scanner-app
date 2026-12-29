import '../app_icons.dart';
import 'package:font_awesome_flutter/font_awesome_flutter.dart';
import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../records.dart';
import '../scheduler.dart';
import '../theme.dart';
import '../ui.dart';
import 'contacts_tab.dart';
import 'filters_screen.dart';
import 'home_tab.dart';

/// Everyone still waiting for a message (status New, Hot or Warm), hot leads first.
class FollowUpsTab extends StatefulWidget {
  const FollowUpsTab({super.key});

  @override
  State<FollowUpsTab> createState() => _FollowUpsTabState();
}

class _FollowUpsTabState extends State<FollowUpsTab> {
  final _search = TextEditingController();
  ContactFilters _filters = const ContactFilters();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final due = s.dueFollowUps;
    final shown = due.where((c) => _filters.matches(c) && c.matches(_search.text)).toList();
    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(24, 12, 24, 24)),
        children: [
          Row(
            children: [
              Expanded(child: Text('Follow-ups', style: theme.textTheme.headlineMedium)),
              Text('${due.length} to follow up', style: theme.textTheme.bodySmall),
            ],
          ),
          const SizedBox(height: 14),
          SearchAndFilter(
            controller: _search,
            filterCount: _filters.count,
            onChanged: () => setState(() {}),
            onFilter: () async {
              final picked = await openPage<ContactFilters>(
                context,
                FiltersScreen(filters: _filters, contacts: due, duplicates: false),
              );
              if (picked != null && mounted) setState(() => _filters = picked);
            },
          ),
          if (s.scheduled.isNotEmpty) ...[
            SectionHeader('Scheduled', icon: AppIcons.clock, iconColor: followUpTone.strong),
            for (final f in s.scheduled) ...[_ScheduledRow(item: f), const SizedBox(height: 10)],
            const SectionHeader('To follow up'),
          ] else
            const SizedBox(height: 14),
          if (s.restoring || (s.loading && s.contacts.isEmpty))
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else if (!s.connected && s.contacts.isEmpty)
            const ConnectGooglePanel()
          else if (shown.isEmpty)
            Panel(
              child: Text(
                due.isEmpty ? 'When you scan a card, the person shows up here until you follow up.' : 'No follow-ups match.',
                style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
              ),
            )
          else
            for (final c in shown) ...[ContactCard(contact: c, waiting: true), const SizedBox(height: 10)],
        ],
      ),
    );
  }
}

class _ScheduledRow extends StatelessWidget {
  const _ScheduledRow({required this.item});
  final ScheduledFollowUp item;

  Future<void> _send(BuildContext context) async {
    final s = AppScope.read(context);
    final uri = item.channel == 'whatsapp' ? whatsappUri(item.to, item.message) : emailUri(item.to, subject: item.subject, body: item.message);
    if (!await openLink(context, uri) || !context.mounted) return;
    final sent = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Did you send it?'),
        content: Text('Mark ${item.title} as followed up.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Not yet')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Yes, sent')),
        ],
      ),
    );
    if (sent != true) return;
    try {
      await s.scheduledSent(item);
    } catch (e) {
      if (context.mounted) showError(context, "Couldn't update the status", e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final due = item.isDue;
    final channel = item.channel == 'email' ? emailTone : whatsappTone;
    return Panel(
      color: due ? amberTone.soft : null,
      child: Row(
        children: [
          Initials(Contact({'Name': item.title}, 0).initials),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item.title, style: theme.textTheme.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                Text(item.message, style: theme.textTheme.bodySmall?.copyWith(fontSize: 13), maxLines: 1, overflow: TextOverflow.ellipsis),
                Row(
                  children: [
                    item.channel == 'email'
                        ? Icon(AppIcons.mail, size: 14, color: channel.strong)
                        : FaIcon(FontAwesomeIcons.whatsapp, size: 14, color: channel.strong),
                    const SizedBox(width: 4),
                    Flexible(
                      child: Text(
                        '${item.channel == 'email' ? 'Email' : 'WhatsApp'} · ${due ? 'Ready to send' : timeLabel(item.at)}',
                        style: TextStyle(color: due ? amberTone.strong : channel.strong, fontWeight: FontWeight.w600, fontSize: 12.5),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          PopupMenuButton<String>(
            tooltip: 'More',
            onSelected: (v) async {
              if (v != 'cancel') return;
              await AppScope.read(context).cancelScheduled(item);
              if (context.mounted) snack(context, 'Schedule cancelled.', kind: Toast.success);
            },
            itemBuilder: (_) => const [PopupMenuItem(value: 'cancel', child: Text('Cancel schedule'))],
          ),
          IconButton.filled(
            tooltip: 'Send now',
            style: IconButton.styleFrom(
              backgroundColor: channel.strong,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            onPressed: () => _send(context),
            icon: const Icon(AppIcons.send, color: Colors.white, size: 20),
          ),
        ],
      ),
    );
  }
}
