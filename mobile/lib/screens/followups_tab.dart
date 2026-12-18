import 'package:font_awesome_flutter/font_awesome_flutter.dart';
import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../records.dart';
import '../scheduler.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'follow_up_screen.dart';
import 'home_tab.dart';

/// Everyone still waiting for a message (status New, Hot or Warm), hot leads first.
class FollowUpsTab extends StatelessWidget {
  const FollowUpsTab({super.key});

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final due = s.dueFollowUps;
    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
        children: [
          Text('Follow-ups', style: theme.textTheme.headlineMedium),
          const SizedBox(height: 4),
          Text(
            due.isEmpty ? 'Nobody is waiting on you.' : '${due.length} ${due.length == 1 ? 'person' : 'people'} to follow up',
            style: theme.textTheme.bodySmall?.copyWith(fontSize: 14),
          ),
          if (s.scheduled.isNotEmpty) ...[
            SectionHeader('Scheduled', icon: Icons.schedule, iconColor: followUpTone.strong),
            for (final f in s.scheduled) ...[_ScheduledRow(item: f), const SizedBox(height: 10)],
            const SectionHeader('To follow up'),
          ] else
            const SizedBox(height: 16),
          if (s.restoring || (s.loading && s.contacts.isEmpty))
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else if (!s.connected && s.contacts.isEmpty)
            const ConnectGooglePanel()
          else if (due.isEmpty)
            Panel(
              child: Text('When you scan a card, the person shows up here until you follow up.',
                  style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted)),
            )
          else
            for (final c in due) ...[_DueRow(contact: c), const SizedBox(height: 10)],
        ],
      ),
    );
  }
}

class _DueRow extends StatelessWidget {
  const _DueRow({required this.contact});
  final Contact contact;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    final theme = Theme.of(context);
    final waiting = c.date == null ? null : DateTime.now().difference(c.date!).inDays;
    return Panel(
      onTap: () => openPage(context, ContactScreen(contact: c)),
      child: Row(
        children: [
          Initials(c.initials),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(c.title, style: theme.textTheme.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                    const SizedBox(width: 8),
                    StatusBadge(c.status),
                  ],
                ),
                Text(
                  c.note ?? (c.roleLine.isEmpty ? 'Met ${c.date == null ? '' : shortDate(c.date!)}' : c.roleLine),
                  style: theme.textTheme.bodySmall?.copyWith(fontSize: 13),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (waiting != null)
                  Text(
                    waiting == 0 ? 'Met today' : 'Waiting $waiting ${waiting == 1 ? 'day' : 'days'}',
                    // Fresh: green; a few days: amber; a week or more: red.
                    style: TextStyle(
                      color: waiting >= 7 ? redTone.strong : (waiting >= 3 ? amberTone.strong : greenTone.strong),
                      fontWeight: FontWeight.w600,
                      fontSize: 12.5,
                    ),
                  ),
              ],
            ),
          ),
          IconButton.filled(
            tooltip: 'Follow up',
            style: IconButton.styleFrom(
              backgroundColor: followUpTone.strong,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            onPressed: () => openPage(context, FollowUpScreen(contact: c)),
            icon: const Icon(Icons.schedule_send_rounded, color: Colors.white, size: 20),
          ),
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
                        ? Icon(Icons.mail_rounded, size: 14, color: channel.strong)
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
            icon: const Icon(Icons.send_rounded, color: Colors.white, size: 20),
          ),
        ],
      ),
    );
  }
}
