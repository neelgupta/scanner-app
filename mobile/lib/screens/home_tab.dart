import 'package:google_sign_in/google_sign_in.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../activity.dart';
import '../api.dart';
import '../app_state.dart';
import '../event_picker.dart';
import '../google_account.dart';
import '../legal_links.dart';
import '../main.dart';
import '../records.dart';
import '../theme.dart';
import 'auth_layout.dart';
import '../ui.dart';
import '../user_sheet.dart';
import 'contact_screen.dart';
import 'delete_account_screen.dart';
import 'email_templates_screen.dart';
import 'follow_up_screen.dart';
import 'my_card_screen.dart';
import 'network_screen.dart';
import '../profile_photo.dart';
import 'plans_screen.dart';
import 'purchase_history_screen.dart';

typedef GoToTab = void Function(int tab, {String? filter, bool focusSearch});

class HomeTab extends StatelessWidget {
  const HomeTab({super.key, required this.onGo});
  final GoToTab onGo;

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final due = s.dueFollowUps;
    final hot = s.contacts.where((c) => c.isHot).length;
    final recent = s.contacts.take(10).toList();
    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
        children: [
          // Hello, and the bell (follow-ups due).
          Row(
            children: [
              const MyAvatar(size: 46), // the account options are in the Profile tab
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(greeting(), style: theme.textTheme.bodySmall?.copyWith(fontSize: 13)),
                    Text(
                      s.session.displayName,
                      style: theme.textTheme.titleLarge,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              _RoundButton(
                icon: Icons.notifications_none_rounded,
                dot: due.isNotEmpty,
                tooltip: 'Follow-ups due',
                onTap: () => onGo(2),
              ),
            ],
          ),
          const SizedBox(height: 16),
          _SearchBar(onTap: () => onGo(1, focusSearch: true)),
          const SizedBox(height: 16),
          _EventHero(onQr: () => openPage(context, const MyCardScreen())),
          if (s.plan != null && !s.unlimited) _PlanStrip(plan: s.plan!),
          if (s.restoring)
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else ...[
            if (!s.connected)
              const Padding(padding: EdgeInsets.only(top: 16), child: ConnectGooglePanel())
            else if (s.toSync > 0)
              const Padding(padding: EdgeInsets.only(top: 16), child: SyncBanner()),
            const SizedBox(height: 16),
            // The numbers, each opening its list.
            Row(
              children: [
                _Stat(
                  value: s.contacts.length,
                  label: 'Contacts',
                  icon: Icons.people_alt_rounded,
                  tone: blueTone,
                  onTap: () => onGo(1),
                ),
                const SizedBox(width: 10),
                _Stat(
                  value: hot,
                  label: 'Hot leads',
                  icon: Icons.local_fire_department_rounded,
                  tone: redTone,
                  onTap: () => onGo(1, filter: 'hot'),
                ),
                const SizedBox(width: 10),
                _Stat(
                  value: due.length,
                  label: 'To follow up',
                  icon: Icons.schedule_send_rounded,
                  tone: followUpTone,
                  onTap: () => onGo(2),
                ),
              ],
            ),
            SectionHeader('Follow up today', action: due.isEmpty ? null : 'See all', onAction: () => onGo(2)),
            if (s.loading && s.contacts.isEmpty)
              const _LoadingRow('Loading your cards…')
            else if (s.loadError != null && s.contacts.isEmpty)
              Panel(child: Text("Couldn't load your cards: ${s.loadError}"))
            else if (due.isEmpty)
              _EmptyNote(
                icon: s.contacts.isEmpty ? Icons.style_outlined : Icons.celebration_outlined,
                text: s.contacts.isEmpty
                    ? 'No cards yet. Open Chat and send a card photo to add your first contact.'
                    : 'All caught up. Nobody is waiting on you.',
              )
            else
              Panel(
                padding: EdgeInsets.zero,
                child: Column(
                  children: [
                    for (final (i, c) in due.take(4).indexed) ...[
                      if (i > 0) const Divider(height: 1, indent: 72, endIndent: 16),
                      _PriorityRow(contact: c),
                    ],
                  ],
                ),
              ),
            if (recent.isNotEmpty) ...[
              SectionHeader('Recently added', action: 'See all', onAction: () => onGo(1)),
              SizedBox(
                height: 128,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  clipBehavior: Clip.none,
                  itemCount: recent.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 10),
                  itemBuilder: (context, i) => _RecentCard(contact: recent[i]),
                ),
              ),
            ],
            const SectionHeader('Quick actions'),
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 2.3,
              children: [
                _QuickAction(
                  icon: Icons.qr_code_2_rounded,
                  label: 'My card',
                  tone: blueTone,
                  onTap: () => openPage(context, const MyCardScreen()),
                ),
                _QuickAction(
                  icon: Icons.travel_explore_rounded,
                  label: 'My network',
                  tone: greenTone,
                  onTap: () => openPage(context, const NetworkScreen()),
                ),
                _QuickAction(
                  icon: Icons.mark_email_read_outlined,
                  label: 'Email templates',
                  tone: emailTone,
                  onTap: () => openPage(context, const EmailTemplatesScreen()),
                ),
                s.connected || s.unlimited
                    ? _QuickAction(
                        icon: Icons.table_chart_outlined,
                        label: 'Google Sheet',
                        tone: amberTone,
                        onTap: () => openMySheet(context),
                      )
                    : _QuickAction(
                        icon: Icons.workspace_premium_outlined,
                        label: 'My plan',
                        tone: amberTone,
                        onTap: () => openPage<void>(context, const PlansScreen()),
                      ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// The search box at the top: opens Contacts with its search ready.
class _SearchBar extends StatelessWidget {
  const _SearchBar({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      shape: StadiumBorder(side: BorderSide(color: AppColors.border)),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
          child: Row(
            children: [
              const Icon(Icons.search_rounded, color: AppColors.muted, size: 22),
              const SizedBox(width: 10),
              const Expanded(
                child: Text(
                  'Search contacts, companies, notes…',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: AppColors.muted, fontSize: 15),
                ),
              ),
              Icon(Icons.auto_awesome, color: aiTone.strong, size: 18),
            ],
          ),
        ),
      ),
    );
  }
}

/// The dark card at the top: the event new cards are saved to (tap to change it) and how many cards you have from
/// it, today and this week; and Share my QR.
class _EventHero extends StatelessWidget {
  const _EventHero({required this.onQr});
  final VoidCallback onQr;

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final event = s.currentEvent;
    final atEvent = event == null ? 0 : s.contacts.where((c) => c.event?.trim() == event).length;
    final big = event == null ? s.savedToday : atEvent;
    final bigLabel = event == null
        ? (big == 1 ? 'card today' : 'cards today')
        : (big == 1 ? 'card from this event' : 'cards from this event');
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(22),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [AppColors.navy, Color(0xFF22306A)],
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          Positioned(
            right: -46,
            top: -46,
            child: Container(
              width: 160,
              height: 160,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(color: const Color(0x1AFFFFFF), width: 20),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'SAVING NEW CARDS TO',
                  style: TextStyle(color: Color(0xFF93A8F5), fontWeight: FontWeight.w800, fontSize: 11.5, letterSpacing: 1.1),
                ),
                const SizedBox(height: 8),
                // The event: tap to pick another (the same menu as in the Chat).
                Builder(
                  builder: (chipContext) => Material(
                    color: const Color(0x1FFFFFFF),
                    shape: const StadiumBorder(),
                    child: InkWell(
                      customBorder: const StadiumBorder(),
                      onTap: () => chooseEvent(chipContext, dropdown: true),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(12, 7, 8, 7),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.calendar_month_outlined, color: Colors.white, size: 18),
                            const SizedBox(width: 8),
                            Flexible(
                              child: Text(
                                event ?? 'No event',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15),
                              ),
                            ),
                            const Icon(Icons.keyboard_arrow_down_rounded, color: Colors.white, size: 20),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 18),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      '$big',
                      style: const TextStyle(color: Colors.white, fontSize: 40, fontWeight: FontWeight.w800, height: 1),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text(bigLabel, style: const TextStyle(color: Color(0xFFC5CDE0), fontSize: 14.5)),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  '${s.savedToday} today  ·  ${s.savedThisWeek} this week',
                  style: const TextStyle(color: Color(0xFF93A8F5), fontSize: 13, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: onQr,
                    style: FilledButton.styleFrom(
                      backgroundColor: Colors.white,
                      foregroundColor: AppColors.navy,
                      minimumSize: const Size(0, 48),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    icon: const Icon(Icons.qr_code_2_rounded, size: 20),
                    label: const Text('Share my QR', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A number in a coloured tile (Contacts, Hot leads, To follow up); tap for the list.
class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label, required this.icon, required this.tone, this.onTap});
  final int value;
  final String label;
  final IconData icon;
  final Tone tone;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Material(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 34,
                  height: 34,
                  decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(10)),
                  child: Icon(icon, size: 19, color: tone.strong),
                ),
                const SizedBox(height: 10),
                Text('$value', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: AppColors.text)),
                const SizedBox(height: 2),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: AppColors.muted, fontSize: 12.5, fontWeight: FontWeight.w600),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A card saved lately, in the "Recently added" row: tap for its contact page.
class _RecentCard extends StatelessWidget {
  const _RecentCard({required this.contact});
  final Contact contact;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    final sub = c.business != null && c['Name'] != null ? c.business! : (c.designation ?? c.event ?? '');
    return SizedBox(
      width: 120,
      child: Material(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: () => openPage(context, ContactScreen(contact: c)),
          child: Container(
            padding: const EdgeInsets.fromLTRB(10, 14, 10, 10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              children: [
                Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Initials(c.initials, size: 48),
                    if (c.isHot)
                      const Positioned(
                        right: -4,
                        bottom: -2,
                        child: Icon(Icons.local_fire_department_rounded, color: Color(0xFFDC2626), size: 18),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  c.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
                ),
                if (sub.isNotEmpty)
                  Text(
                    sub,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: AppColors.muted, fontSize: 12),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A shortcut tile under Quick actions.
class _QuickAction extends StatelessWidget {
  const _QuickAction({required this.icon, required this.label, required this.tone, required this.onTap});
  final IconData icon;
  final String label;
  final Tone tone;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(12)),
                child: Icon(icon, size: 20, color: tone.strong),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  label,
                  maxLines: 2,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5, height: 1.2),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A quiet line when a section has nothing in it.
class _EmptyNote extends StatelessWidget {
  const _EmptyNote({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Panel(
      child: Row(
        children: [
          Icon(icon, color: AppColors.muted),
          const SizedBox(width: 12),
          Expanded(child: Text(text, style: const TextStyle(color: AppColors.muted, fontSize: 14))),
        ],
      ),
    );
  }
}

/// Under the hero: free scans left, or no scans left, or the plan ending soon.
/// Nothing while a plan is running (its scan limit is soft, so it never runs low).
class _PlanStrip extends StatelessWidget {
  const _PlanStrip({required this.plan});
  final PlanStatus plan;

  @override
  Widget build(BuildContext context) {
    final left = plan.scansLeft;
    final endsSoon = plan.expiresAt != null && plan.expiresAt!.difference(DateTime.now()).inDays < 15;
    final String text;
    var warn = false;
    if (!plan.canScan) {
      text = plan.blockedMessage;
      warn = true;
    } else if (plan.onFree) {
      text = '$left of ${plan.freeScans} free scans left';
      warn = (left ?? 0) <= 3;
    } else if (endsSoon) {
      text = 'Your plan ends on ${longDate(plan.expiresAt!)}';
      warn = true;
    } else {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Panel(
        color: warn ? AppColors.hotSoft : AppColors.primarySoft,
        padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
        onTap: () => openPage<void>(context, const PlansScreen()),
        child: Row(
          children: [
            Icon(
              warn ? Icons.error_outline_rounded : Icons.bolt_rounded,
              color: warn ? AppColors.hot : AppColors.primary,
              size: 20,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(text, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
            ),
            Text(
              plan.canScan && plan.onPlan
                  ? 'Renew'
                  : plan.canScan
                  ? 'See plans'
                  : 'Buy a plan',
              style: TextStyle(
                color: warn ? AppColors.hot : AppColors.primary,
                fontWeight: FontWeight.w800,
                fontSize: 13.5,
              ),
            ),
            Icon(Icons.chevron_right_rounded, color: warn ? AppColors.hot : AppColors.primary),
          ],
        ),
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({required this.icon, required this.onTap, this.dot = false, this.tooltip});
  final IconData icon;
  final VoidCallback onTap;
  final bool dot;
  final String? tooltip;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip ?? '',
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onTap,
        child: Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(
            color: AppColors.surface,
            shape: BoxShape.circle,
            border: Border.all(color: AppColors.border),
          ),
          child: Stack(
            alignment: Alignment.center,
            children: [
              Icon(icon, color: AppColors.navy),
              if (dot)
                Positioned(
                  top: 10,
                  right: 11,
                  child: Container(
                    width: 9,
                    height: 9,
                    decoration: BoxDecoration(
                      color: const Color(0xFFF59E0B),
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white, width: 1.5),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PriorityRow extends StatelessWidget {
  const _PriorityRow({required this.contact});
  final Contact contact;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    final sub = c.note ?? c.roleLine;
    return InkWell(
      onTap: () => openPage(context, ContactScreen(contact: c)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 12, 14),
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
                        child: Text(
                          c.title,
                          style: Theme.of(context).textTheme.titleMedium,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (c.isHot) ...[const SizedBox(width: 8), const StatusBadge('Hot')],
                    ],
                  ),
                  if (sub.isNotEmpty)
                    Text(
                      sub,
                      style: Theme.of(context).textTheme.bodySmall,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                ],
              ),
            ),
            const SizedBox(width: 8),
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
      ),
    );
  }
}

/// Shown until the user connects their Google account (where cards are saved).
class ConnectGooglePanel extends StatefulWidget {
  const ConnectGooglePanel({super.key, this.collapsible = false});

  /// Chat: only the title and the button; the explanation opens when the title is tapped.
  final bool collapsible;

  @override
  State<ConnectGooglePanel> createState() => _ConnectGooglePanelState();
}

class _ConnectGooglePanelState extends State<ConnectGooglePanel> {
  bool _busy = false;
  bool _open = false;

  Future<void> _connect() async {
    final s = AppScope.read(context);
    setState(() => _busy = true);
    try {
      final waiting = s.unsynced.length;
      final email = await s.connectGoogle();
      if (mounted) {
        snack(
          context,
          waiting > 0
              ? 'Connected $email.'
              : 'Connected $email. Cards are saved to "$sheetName" in your Google Drive.',
        );
      }
    } on GoogleSignInException catch (e) {
      if (e.code != GoogleSignInExceptionCode.canceled && mounted) {
        showError(context, "Couldn't connect Google", e.description ?? e.code.name);
      }
    } on GoogleNotConnected catch (e) {
      if (mounted) showError(context, "Couldn't connect Google", e.message);
    } on GoogleApiException catch (e) {
      if (mounted) showError(context, "Couldn't create your Google Sheet", e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final collapsed = widget.collapsible && !_open;
    final title = Row(
      children: [
        const Icon(Icons.add_to_drive_outlined, color: AppColors.primary),
        const SizedBox(width: 8),
        const Expanded(
          child: Text('Connect Google Drive', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
        ),
        if (widget.collapsible)
          AnimatedRotation(
            turns: _open ? 0.5 : 0,
            duration: const Duration(milliseconds: 200),
            child: const Icon(Icons.keyboard_arrow_down_rounded, color: AppColors.primary),
          ),
      ],
    );
    return Panel(
      color: AppColors.primarySoft,
      padding: widget.collapsible ? const EdgeInsets.fromLTRB(16, 12, 16, 14) : const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Collapsible (Chat): tap the title to show or hide the explanation.
          widget.collapsible
              ? InkWell(
                  borderRadius: BorderRadius.circular(8),
                  onTap: () => setState(() => _open = !_open),
                  child: Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: title),
                )
              : title,
          // Why Drive was disconnected: always shown.
          if (s.driveNotice != null) ...[
            const SizedBox(height: 8),
            Text(s.driveNotice!, style: TextStyle(color: redTone.strong, fontWeight: FontWeight.w600)),
          ],
          AnimatedSize(
            duration: const Duration(milliseconds: 200),
            alignment: Alignment.topCenter,
            child: collapsed
                ? const SizedBox(width: double.infinity)
                : Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      s.unsynced.isEmpty
                          ? 'Your cards are saved to a "$sheetName" sheet in your own Google Drive. '
                              'NoKard can only see the files it creates.'
                          : '${s.unsynced.length} saved ${s.unsynced.length == 1 ? 'card isn\'t' : 'cards aren\'t'} '
                              'in your Google Sheet yet. Connect Google Drive and you can choose to sync them. '
                              'NoKard can only see the files it creates.',
                    ),
                  ),
          ),
          SizedBox(height: collapsed ? 10 : 14),
          GoogleButton(label: 'Connect Google Drive', onPressed: _connect, busy: _busy),
        ],
      ),
    );
  }
}

/// Puts the cards not in the Sheet yet into it, with a message when done or when it fails.
Future<void> syncCards(BuildContext context, AppState s) async {
  try {
    final n = await s.syncToDrive();
    if (context.mounted && n > 0) snack(context, 'Synced ${n == 1 ? '1 card' : '$n cards'} to your Google Sheet.');
  } on GoogleNotConnected catch (e) {
    if (context.mounted) showError(context, "Couldn't sync", e.message);
  } on GoogleApiException catch (e) {
    if (context.mounted) showError(context, "Couldn't sync", e.message);
  } on ApiException catch (e) {
    if (context.mounted) showError(context, "Couldn't sync", e.message);
  }
}

/// Google Drive connected and cards saved before it aren't in the Sheet: asks whether to sync them. Not now: they
/// stay in NoKard only (not asked again; "Sync now" on Home or in the Chat still syncs them).
Future<void> askToSync(BuildContext context, AppState s) async {
  final n = s.unsynced.length;
  final deleted = s.sheetDeletes;
  if (n + deleted == 0) return;
  final names = s.unsynced.take(3).map((c) => c.title).join(', ');
  final cards = n == 0
      ? ''
      : '$names${n > 3 ? ' and ${n - 3} more' : ''} ${n == 1 ? 'was' : 'were'} saved or changed while Google Drive '
          "wasn't connected. ";
  final removed = deleted == 0
      ? ''
      : '${deleted == 1 ? '1 card was' : '$deleted cards were'} deleted then; ${deleted == 1 ? 'it' : 'they'}'
          ' will be removed from the Sheet. ';
  final ok = await confirm(
    context,
    icon: Icons.cloud_upload_outlined,
    title: 'Sync ${n + deleted == 1 ? 'this card' : '${n + deleted} cards'} to Google Drive?',
    message: '$cards$removed'
        'Update "$sheetName" in your Google Drive now?\n\n'
        'Not now: your Sheet stays as it is. You can sync any time with "Sync now".',
    confirmLabel: 'Sync',
    cancelLabel: 'Not now',
  );
  if (!context.mounted) return;
  if (!ok) {
    await s.declineSync();
    return;
  }
  await syncCards(context, s);
}

/// "3 cards not synced to Google Drive" with Sync now (Drive connected, but some cards aren't in the Sheet yet).
class SyncBanner extends StatelessWidget {
  const SyncBanner({super.key});

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final n = s.toSync;
    return Panel(
      color: amberTone.soft,
      child: Row(
        children: [
          Icon(Icons.cloud_off_rounded, color: amberTone.strong),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              s.syncing
                  ? 'Syncing $n ${n == 1 ? 'card' : 'cards'} to Google Drive…'
                  : '$n ${n == 1 ? 'card' : 'cards'} not synced to Google Drive',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
          const SizedBox(width: 8),
          FilledButton(
            // The app's buttons are full width by default: in a row it must size to its label.
            style: FilledButton.styleFrom(minimumSize: const Size(0, 44), padding: const EdgeInsets.symmetric(horizontal: 16)),
            onPressed: s.syncing ? null : () => syncCards(context, s),
            child: s.syncing
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.5))
                : const Text('Sync now'),
          ),
        ],
      ),
    );
  }
}

/// A small spinner with what's happening, in place of an empty area.
class _LoadingRow extends StatelessWidget {
  const _LoadingRow(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Panel(
      child: Row(
        children: [
          const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.5)),
          const SizedBox(width: 12),
          Expanded(child: Text(text, style: const TextStyle(color: AppColors.muted))),
        ],
      ),
    );
  }
}

/// Small "Not synced" label for a card that's only on our server so far.
class NotSyncedBadge extends StatelessWidget {
  const NotSyncedBadge({super.key});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.cloud_off_rounded, size: 13, color: amberTone.strong),
        const SizedBox(width: 4),
        Text('Not synced', style: TextStyle(color: amberTone.strong, fontWeight: FontWeight.w700, fontSize: 12.5)),
      ],
    );
  }
}

Future<void> openMySheet(BuildContext context) async {
  final s = AppScope.read(context);
  if (!s.connected) {
    snack(context, 'Connect Google Drive first.');
    return;
  }
  try {
    final url = Uri.parse(await s.sheet.sheetUrl());
    if (context.mounted) await openLink(context, url);
  } catch (e) {
    if (context.mounted) showError(context, "Couldn't open your sheet", e);
  }
}

String _planLine(PlanStatus p) {
  if (!p.canScan) return 'No scans left';
  if (p.onFree) return 'Free · ${p.scansLeft} of ${p.freeScans} scans left';
  return [
    p.planName ?? 'Plan',
    'Unlimited scans',
    if (p.expiresAt != null) 'till ${longDate(p.expiresAt!)}',
  ].join(' · ');
}

/// The Profile tab's options: plan, purchases, card, network, email templates, sheet, Google connection, share the
/// app (staff), log out, delete account.
class AccountMenu extends StatelessWidget {
  const AccountMenu({super.key});

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (!s.unlimited) ...[
          ListTile(
            leading: const Icon(Icons.workspace_premium_outlined),
            title: const Text('My plan'),
            subtitle: s.plan == null ? null : Text(_planLine(s.plan!)),
            onTap: () {
              openPage<void>(context, const PlansScreen());
            },
          ),
          ListTile(
            leading: const Icon(Icons.receipt_long_outlined),
            title: const Text('Purchase history'),
            onTap: () {
              openPage<void>(context, const PurchaseHistoryScreen());
            },
          ),
        ],
        ListTile(
          leading: const Icon(Icons.qr_code_2),
          title: const Text('My card'),
          onTap: () {
            openPage(context, const MyCardScreen());
          },
        ),
        ListTile(
          leading: const Icon(Icons.travel_explore_rounded),
          title: const Text('My network'),
          subtitle: const Text('NoKard users near you, on a map'),
          onTap: () {
            openPage(context, const NetworkScreen());
          },
        ),
        ListTile(
          leading: const Icon(Icons.mark_email_read_outlined),
          title: const Text('Email templates'),
          subtitle: const Text('Emails sent to the people you meet'),
          onTap: () {
            openPage(context, const EmailTemplatesScreen());
          },
        ),
        if (s.connected)
          ListTile(
            leading: const Icon(Icons.table_chart_outlined),
            title: const Text('Open my Google Sheet'),
            onTap: () {
                openMySheet(context);
            },
          ),
        if (s.connected)
          ListTile(
            leading: const Icon(Icons.link_off),
            title: const Text('Disconnect Google'),
            onTap: () async {
                final ok = await confirm(
                context,
                icon: Icons.link_off_rounded,
                title: 'Disconnect Google?',
                message: 'NoKard will stop saving cards to your Google Sheet and sending template emails from '
                    'this Gmail. Your sheet and photos stay in ${s.googleEmail}, and you can connect again any time.',
                confirmLabel: 'Disconnect',
                danger: true,
              );
              if (!ok) return;
              await s.disconnectGoogle();
              if (context.mounted) snack(context, 'Google disconnected.', kind: Toast.success);
            },
          ),
        // Staff (made in the admin panel) can send people the link to the latest app.
        if (s.session.appLink != null)
          ListTile(
            leading: const Icon(Icons.share_outlined),
            title: const Text('Share app'),
            subtitle: const Text('Send the download link on WhatsApp'),
            onTap: () {
                shareAppOnWhatsApp(context, s.session.appLink!);
            },
          ),
        ListTile(
          leading: const Icon(Icons.gavel_outlined),
          title: const Text('Terms & Conditions'),
          onTap: () => openLegalPage(context, LegalPage.terms),
        ),
        ListTile(
          leading: const Icon(Icons.privacy_tip_outlined),
          title: const Text('Privacy Policy'),
          onTap: () => openLegalPage(context, LegalPage.privacy),
        ),
        ListTile(
          leading: const Icon(Icons.logout),
          title: const Text('Log out'),
          onTap: () async {
            final ok = await confirm(
              context,
              icon: Icons.logout_rounded,
              title: 'Log out?',
              message: 'Your cards stay saved. Log in again any time to see them.',
              confirmLabel: 'Log out',
              danger: true,
            );
            if (!ok || !context.mounted) return;
            s.forgetGoogle();
            Activity.action('logged_out');
            goToLogin(context); // sends it before the login is cleared
          },
        ),
        // TEMPORARY: remove after checking crash reports in Firebase and the admin panel.
        ListTile(
          leading: const Icon(Icons.bug_report_outlined),
          title: const Text('Test crash (temporary)'),
          subtitle: const Text('Sends a test crash report'),
          onTap: () => Future<void>(() => throw StateError('Test crash from the Profile tab')),
        ),
        ListTile(
          leading: const Icon(Icons.delete_forever_outlined, color: Color(0xFFDC2626)),
          title: const Text('Delete account', style: TextStyle(color: Color(0xFFDC2626))),
          subtitle: const Text('Erase your account and its data'),
          onTap: () => openPage<void>(context, const DeleteAccountScreen()),
        ),
      ],
    );
  }
}

/// Opens WhatsApp with a message holding the link to the latest app; the user picks who to send it to.
Future<void> shareAppOnWhatsApp(BuildContext context, String link) async {
  final text = 'Download the NoKard app (Android) to scan business cards and save them as contacts:\n$link\n\n'
      'If you have an older NoKard, install this one over it. If the phone says it can\'t install, uninstall the old '
      'NoKard first, then open the link again.';
  final message = Uri.encodeComponent(text);
  // The WhatsApp app if it's installed; otherwise wa.me, which opens WhatsApp (or WhatsApp Web) in the browser.
  final app = Uri.parse('whatsapp://send?text=$message');
  if (await canLaunchUrl(app) && await launchUrl(app, mode: LaunchMode.externalApplication)) return;
  if (context.mounted) await openLink(context, Uri.parse('https://wa.me/?text=$message'));
}
