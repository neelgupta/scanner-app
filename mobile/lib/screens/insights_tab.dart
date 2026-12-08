import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import 'follow_up_screen.dart';
import 'home_tab.dart';

/// This week's numbers and simple suggestions, worked out from the user's sheet on the phone.
class InsightsTab extends StatelessWidget {
  const InsightsTab({super.key, required this.onGo});
  final GoToTab onGo;

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final now = DateTime.now();
    final monday = DateTime(now.year, now.month, now.day).subtract(Duration(days: now.weekday - 1));
    final sunday = monday.add(const Duration(days: 6));
    final week = s.contacts.where((c) => c.date != null && !c.date!.isBefore(monday)).toList();
    final hot = s.contacts.where((c) => c.isHot && c.isFollowUpDue).length;
    final followedUp = s.contacts.where((c) => c.status == 'Followed up' || c.status == 'Quoted').length;
    final due = s.dueFollowUps;

    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
        children: [
          Text('Insights', style: theme.textTheme.headlineMedium),
          const SizedBox(height: 4),
          Text('This week · ${shortDate(monday)} – ${shortDate(sunday)}', style: theme.textTheme.bodySmall?.copyWith(fontSize: 14)),
          const SizedBox(height: 16),
          if (!s.connected && !s.restoring && s.contacts.isEmpty)
            const ConnectGooglePanel()
          else ...[
            Row(
              children: [
                _Tile(
                  value: hot,
                  label: 'Hot leads',
                  icon: Icons.local_fire_department_rounded,
                  tone: redTone,
                  onTap: () => onGo(1, filter: 'hot'),
                ),
                const SizedBox(width: 10),
                _Tile(value: followedUp, label: 'Followed up', icon: Icons.check_circle_rounded, tone: greenTone),
                const SizedBox(width: 10),
                _Tile(value: due.length, label: 'Waiting', icon: Icons.hourglass_top_rounded, tone: amberTone, onTap: () => onGo(2)),
              ],
            ),
            SectionHeader('Next best actions', icon: Icons.auto_awesome_outlined, iconColor: aiTone.strong),
            _Actions(actions: _nextActions(s, week, due, onGo, context)),
          ],
        ],
      ),
    );
  }
}

typedef _Action = (String, VoidCallback?);

List<_Action> _nextActions(AppState s, List<Contact> week, List<Contact> due, GoToTab onGo, BuildContext context) {
  final out = <_Action>[];
  final hotDue = due.where((c) => c.isHot).toList();
  if (hotDue.isNotEmpty) {
    final c = hotDue.first;
    out.add((
      'Message ${c.title} today${c.note == null ? ' — hot lead.' : ': "${c.note}"'}',
      () => openPage(context, FollowUpScreen(contact: c)),
    ));
  }
  final old = due.where((c) => c.date != null && DateTime.now().difference(c.date!).inDays >= 3).length;
  if (old > 0) out.add(('$old ${old == 1 ? 'person has' : 'people have'} waited 3+ days for a follow-up.', () => onGo(2)));

  // The most common tag this week, if it covers two or more people.
  final counts = <String, int>{};
  for (final c in week) {
    for (final t in c.tags.where((t) => t != 'Hot lead' && t != 'Cold')) {
      counts[t] = (counts[t] ?? 0) + 1;
    }
  }
  final top = counts.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
  if (top.isNotEmpty && top.first.value >= 2) {
    out.add(('${top.first.value} "${top.first.key}" contacts met this week — send them one message each.',
        () => onGo(1, filter: 'tag:${top.first.key}')));
  }
  final untagged = s.contacts.where((c) => c.tags.isEmpty).length;
  if (untagged > 0) {
    out.add(('$untagged ${untagged == 1 ? 'contact has' : 'contacts have'} no tags — tag them so filters work.', () => onGo(1)));
  }
  if (out.isEmpty) out.add(('Scan the cards you collect today — they show up here with suggestions.', null));
  return out.take(4).toList();
}

class _Actions extends StatelessWidget {
  const _Actions({required this.actions});
  final List<_Action> actions;

  @override
  Widget build(BuildContext context) {
    return Panel(
      padding: EdgeInsets.zero,
      child: Column(
        children: [
          for (final (i, (text, onTap)) in actions.indexed) ...[
            if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16),
            InkWell(
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      width: 24,
                      height: 24,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: _actionTones[i % _actionTones.length].strong,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text('${i + 1}',
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12.5)),
                    ),
                    const SizedBox(width: 12),
                    Expanded(child: Text(text, style: const TextStyle(fontSize: 14.5, height: 1.4))),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

const _actionTones = [followUpTone, blueTone, greenTone, amberTone];

class _Tile extends StatelessWidget {
  const _Tile({required this.value, required this.label, required this.icon, required this.tone, this.onTap});
  final int value;
  final String label;
  final IconData icon;
  final Tone tone;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Panel(
        onTap: onTap,
        color: tone.soft,
        padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 20, color: tone.strong),
            const SizedBox(height: 6),
            Text('$value', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: tone.strong)),
            const SizedBox(height: 4),
            Text(label, style: Theme.of(context).textTheme.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
          ],
        ),
      ),
    );
  }
}
