import 'dart:math' as math;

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
    final toGo = s.weeklyGoal - week.length;

    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
        children: [
          Text('Insights', style: theme.textTheme.headlineMedium),
          const SizedBox(height: 4),
          Text('This week · ${shortDate(monday)} – ${shortDate(sunday)}', style: theme.textTheme.bodySmall?.copyWith(fontSize: 14)),
          const SizedBox(height: 16),
          if (!s.connected && !s.restoring)
            const ConnectGooglePanel()
          else ...[
            Panel(
              onTap: () async {
                final v = await askText(context, title: 'New contacts per week', initial: '${s.weeklyGoal}');
                final n = int.tryParse(v ?? '');
                if (n != null && n > 0) await s.setWeeklyGoal(n);
              },
              padding: const EdgeInsets.all(20),
              child: Row(
                children: [
                  _Ring(value: week.length, goal: s.weeklyGoal),
                  const SizedBox(width: 18),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('WEEKLY GOAL',
                            style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.w800, fontSize: 12, letterSpacing: 0.8)),
                        const SizedBox(height: 4),
                        Text(toGo > 0 ? '$toGo to go' : 'Goal reached', style: theme.textTheme.titleLarge),
                        const SizedBox(height: 4),
                        Text('New connections this week. Tap to change the goal.',
                            style: theme.textTheme.bodySmall?.copyWith(fontSize: 13)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                _Tile(value: hot, label: 'Hot leads', color: AppColors.hot, onTap: () => onGo(1, filter: 'hot')),
                const SizedBox(width: 10),
                _Tile(value: followedUp, label: 'Followed up', color: AppColors.good),
                const SizedBox(width: 10),
                _Tile(value: due.length, label: 'Waiting', onTap: () => onGo(2)),
              ],
            ),
            const SectionHeader('Next best actions', icon: Icons.auto_awesome_outlined),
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
                        color: i == 0 ? AppColors.primary : AppColors.navy,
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

class _Tile extends StatelessWidget {
  const _Tile({required this.value, required this.label, this.color = AppColors.text, this.onTap});
  final int value;
  final String label;
  final Color color;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Panel(
        onTap: onTap,
        padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('$value', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: color)),
            const SizedBox(height: 4),
            Text(label, style: Theme.of(context).textTheme.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
          ],
        ),
      ),
    );
  }
}

class _Ring extends StatelessWidget {
  const _Ring({required this.value, required this.goal});
  final int value;
  final int goal;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 84,
      height: 84,
      child: CustomPaint(
        painter: _RingPainter(goal == 0 ? 0 : math.min(1, value / goal)),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('$value', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
              Text('of $goal', style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
            ],
          ),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter(this.progress);
  final double progress;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 8.0;
    final rect = Rect.fromLTWH(stroke / 2, stroke / 2, size.width - stroke, size.height - stroke);
    final base = Paint()
      ..color = AppColors.primarySoft
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    final fg = Paint()
      ..color = AppColors.primary
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = stroke;
    canvas.drawArc(rect, 0, math.pi * 2, false, base);
    canvas.drawArc(rect, -math.pi / 2, math.pi * 2 * progress, false, fg);
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.progress != progress;
}
