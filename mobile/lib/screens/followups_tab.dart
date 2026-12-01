import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../records.dart';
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
          const SizedBox(height: 16),
          if (s.restoring || (s.loading && s.contacts.isEmpty))
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else if (!s.connected)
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
                    style: TextStyle(
                      color: waiting >= 3 ? AppColors.hot : AppColors.primary,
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
              backgroundColor: AppColors.primary,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            onPressed: () => openPage(context, FollowUpScreen(contact: c)),
            icon: const Icon(Icons.send_rounded, color: Colors.white, size: 20),
          ),
        ],
      ),
    );
  }
}
