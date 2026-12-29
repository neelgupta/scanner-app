import '../app_icons.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../export.dart';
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
import 'chat_tab.dart';
import 'contact_screen.dart';
import 'delete_account_screen.dart';
import 'email_templates_screen.dart';
import 'exhibitor_events_screen.dart';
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
    final recent = s.contacts.take(10).toList();
    final plan = s.plan;
    // Only what needs attention gets a strip; free scans left are in the header's pill.
    final warn = plan != null &&
        !s.unlimited &&
        (!plan.canScan || (plan.expiresAt != null && plan.expiresAt!.difference(DateTime.now()).inDays < 15));
    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(24, 14, 24, 28)),
        children: [
          Row(
            children: [
              const MyAvatar(size: 46), // the account options are in the Profile tab
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '👋 Hi, ${s.session.displayName}',
                      style: theme.textTheme.titleMedium,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(greeting(), style: theme.textTheme.bodySmall),
                  ],
                ),
              ),
              if (plan != null && !s.unlimited) _PlanPill(plan: plan),
            ],
          ),
          const SizedBox(height: 18),
          _SearchBar(onTap: () => onGo(1, focusSearch: true)),
          const SizedBox(height: 14),
          Row(
            children: [
              _QuickAction(
                icon: AppIcons.idCard,
                label: 'Share\nmy card',
                onTap: () => openPage(context, const MyCardScreen()),
              ),
              const SizedBox(width: 8),
              _QuickAction(
                icon: 'assets/icons/network.svg',
                label: 'My\nnetwork',
                onTap: () => openPage(context, const NetworkScreen()),
              ),
              const SizedBox(width: 8),
              _QuickAction(
                icon: 'assets/icons/email-template.svg',
                label: 'Email\ntemplate',
                onTap: () => openPage(context, const EmailTemplatesScreen()),
              ),
              const SizedBox(width: 8),
              _QuickAction(icon: AppIcons.fileSpreadsheet, label: 'Google\nSheet', onTap: () => openMySheet(context)),
            ],
          ),
          const SizedBox(height: 14),
          _SavingBanner(onGo: onGo),
          if (warn) _PlanStrip(plan: plan),
          if (s.restoring)
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else ...[
            if (!s.connected)
              const Padding(padding: EdgeInsets.only(top: 16), child: ConnectGooglePanel())
            else if (s.toSync > 0)
              const Padding(padding: EdgeInsets.only(top: 16), child: SyncBanner()),
            SectionHeader('Follow up today', action: due.isEmpty ? null : 'View All', onAction: () => onGo(2)),
            if (s.loading && s.contacts.isEmpty)
              const _LoadingRow('Loading your cards…')
            else if (s.loadError != null && s.contacts.isEmpty)
              Panel(child: Text("Couldn't load your cards: ${s.loadError}"))
            else if (due.isEmpty)
              _NothingDue(noCards: s.contacts.isEmpty)
            else
              for (final c in due.take(3))
                Padding(padding: const EdgeInsets.only(bottom: 8), child: _PriorityRow(contact: c)),
            if (recent.isNotEmpty) ...[
              SectionHeader('Recently added', action: 'View All', onAction: () => onGo(1)),
              SizedBox(
                height: 128,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  clipBehavior: Clip.none,
                  itemCount: recent.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 8),
                  itemBuilder: (context, i) => _RecentCard(contact: recent[i]),
                ),
              ),
            ],
          ],
        ],
      ),
    );
  }
}

/// Top right: "Pro" on a plan, otherwise the free scans left. Tap for the plans.
class _PlanPill extends StatelessWidget {
  const _PlanPill({required this.plan});
  final PlanStatus plan;

  @override
  Widget build(BuildContext context) {
    final left = plan.scansLeft ?? 0;
    final label = plan.onPlan && plan.canScan ? 'Pro' : '$left ${left == 1 ? 'scan' : 'scans'} left';
    return Material(
      color: AppColors.primarySoft,
      shape: const StadiumBorder(side: BorderSide(color: Color(0x337C5CFF))),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: () => openPage<void>(context, const PlansScreen()),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          child: Row(
            children: [
              if (plan.onPlan && plan.canScan) ...[
                const Icon(AppIcons.crown, size: 16, color: AppColors.primary),
                const SizedBox(width: 4),
              ],
              Text(label, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
            ],
          ),
        ),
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
      elevation: cardElevation,
      shadowColor: cardShadow,
      color: AppColors.surface,
      shape: const StadiumBorder(side: BorderSide(color: AppColors.border)),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: const Padding(
          padding: EdgeInsets.symmetric(horizontal: 16, vertical: 13),
          child: Row(
            children: [
              Icon(AppIcons.search, color: AppColors.text, size: 20),
              SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Search with name, status, tag, etc...',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: AppColors.muted, fontSize: 13.5),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// One of the four shortcuts under the search box.
class _QuickAction extends StatelessWidget {
  const _QuickAction({required this.icon, required this.label, required this.onTap});
  /// A font icon, or one of the design's own images (an SVG asset path).
  final Object icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(14),
      side: const BorderSide(color: AppColors.border),
    );
    return Expanded(
      child: Material(
        elevation: cardElevation,
        shadowColor: cardShadow,
        color: AppColors.surface,
        shape: shape,
        child: InkWell(
          customBorder: shape,
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
            child: Column(
              children: [
                Stack(
                  clipBehavior: Clip.none,
                  children: [
                    const Positioned(right: -3, bottom: -2, child: CircleAvatar(radius: 6, backgroundColor: AppColors.lime)),
                    icon is IconData
                        ? Icon(icon as IconData, size: 24, color: AppColors.primary)
                        : SvgPicture.asset(icon as String,
                            width: 24, height: 24, colorFilter: const ColorFilter.mode(AppColors.primary, BlendMode.srcIn)),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  label,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500, height: 1.2),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The purple strip: the event new cards are saved to (tap to change it) and the Scan button.
class _SavingBanner extends StatelessWidget {
  const _SavingBanner({required this.onGo});
  final GoToTab onGo;

  /// The same camera as the Chat's: the photo is sent there and read in the background.
  Future<void> _scan(BuildContext context) async {
    final s = AppScope.read(context);
    if (!await ensureCanScan(context) || !context.mounted) return;
    final photo = await takeCardPhoto();
    if (photo == null) return;
    await s.queue.add([photo.path]);
    if (!context.mounted) return;
    onGo(4);
    snack(context, 'Card sent. It is read in the background.', kind: Toast.info);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(color: AppColors.banner, borderRadius: BorderRadius.circular(14)),
      child: Row(
        children: [
          Expanded(
            child: Builder(
              builder: (chip) => InkWell(
                onTap: () => chooseEvent(chip),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Saving cards in', style: TextStyle(color: Colors.white, fontSize: 13)),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(
                          child: Text(
                            s.currentEvent ?? 'No event',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w600),
                          ),
                        ),
                        const Icon(AppIcons.chevronDown, color: Colors.white, size: 20),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size(0, 42), padding: const EdgeInsets.symmetric(horizontal: 16)),
            onPressed: () => _scan(context),
            icon: const Icon(AppIcons.scanLine, size: 18),
            label: const Text('Scan'),
          ),
        ],
      ),
    );
  }
}

/// Nobody is waiting: two clipped sheets of paper and a line of text.
class _NothingDue extends StatelessWidget {
  const _NothingDue({required this.noCards});
  final bool noCards;

  static Widget _sheet(double angle) => Transform.rotate(
        angle: angle,
        child: SizedBox(
          width: 74,
          height: 100,
          child: Stack(
            alignment: Alignment.topCenter,
            children: [
              Container(
                margin: const EdgeInsets.only(top: 7),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0x66000000)),
                ),
              ),
              Container(
                width: 36,
                height: 14,
                decoration: BoxDecoration(color: AppColors.primary, borderRadius: BorderRadius.circular(4)),
              ),
            ],
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 16),
      child: Column(
        children: [
          SizedBox(
            width: 130,
            height: 120,
            child: Stack(
              children: [
                Positioned(left: 8, top: 0, child: _sheet(-0.25)),
                Positioned(right: 8, top: 16, child: _sheet(0)),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Text(noCards ? 'No cards yet.' : 'No follow-ups today.', style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(
            noCards ? 'Scan a card to add your first contact.' : 'Add a contact to stay in touch.',
            style: const TextStyle(color: AppColors.muted, fontSize: 13),
          ),
        ],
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
        elevation: cardElevation,
        shadowColor: cardShadow,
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
                        child: Icon(AppIcons.flame, color: Color(0xFFDC2626), size: 18),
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

/// Under the banner: no scans left, or the plan ending soon.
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
              warn ? AppIcons.circleAlert : AppIcons.zap,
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
            Icon(AppIcons.chevronRight, color: warn ? AppColors.hot : AppColors.primary),
          ],
        ),
      ),
    );
  }
}

/// One person to follow up today, with the send button.
class _PriorityRow extends StatelessWidget {
  const _PriorityRow({required this.contact});
  final Contact contact;

  @override
  Widget build(BuildContext context) {
    final c = contact;
    final sub = c.roleLine.isNotEmpty ? c.roleLine : (c.note ?? '');
    return Panel(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      onTap: () => openPage(context, ContactScreen(contact: c)),
      child: Row(
        children: [
          Initials(c.initials),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  c.title,
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(fontSize: 15),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (sub.isNotEmpty)
                  Text(sub, style: Theme.of(context).textTheme.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          const SizedBox(width: 8),
          IconButton.filled(
            tooltip: 'Follow up',
            style: IconButton.styleFrom(backgroundColor: AppColors.limeSoft, fixedSize: const Size(44, 44)),
            onPressed: () => openPage(context, FollowUpScreen(contact: c)),
            icon: const Icon(AppIcons.send, color: AppColors.text, size: 20),
          ),
        ],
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
        const Icon(AppIcons.hardDriveUpload, color: AppColors.primary),
        const SizedBox(width: 8),
        const Expanded(
          child: Text('Connect Google Drive', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
        ),
        if (widget.collapsible)
          AnimatedRotation(
            turns: _open ? 0.5 : 0,
            duration: const Duration(milliseconds: 200),
            child: const Icon(AppIcons.chevronDown, color: AppColors.primary),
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
      : '$names${n > 3 ? ' and ${n - 3} more' : ''} ${n == 1 ? "isn't" : "aren't"} up to date in your Google Sheet. ';
  final removed = deleted == 0
      ? ''
      : '${deleted == 1 ? '1 card was' : '$deleted cards were'} deleted then; ${deleted == 1 ? 'it' : 'they'}'
          ' will be removed from the Sheet. ';
  final ok = await confirm(
    context,
    icon: AppIcons.cloudUpload,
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
          Icon(AppIcons.cloudOff, color: amberTone.strong),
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
        Icon(AppIcons.cloudOff, size: 13, color: amberTone.strong),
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
    Widget group(List<Widget> rows) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Panel(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(children: rows)),
        );
    return Column(
      children: [
        group([
        if (!s.unlimited) ...[
          _MenuRow(
            leading: const Icon(AppIcons.crown),
            title: const Text('My plan'),
            subtitle: s.plan == null ? null : Text(_planLine(s.plan!)),
            onTap: () {
              openPage<void>(context, const PlansScreen());
            },
          ),
          _MenuRow(
            leading: const Icon(AppIcons.receiptText),
            title: const Text('Purchase history'),
            onTap: () {
              openPage<void>(context, const PurchaseHistoryScreen());
            },
          ),
        ],
        _MenuRow(
          leading: const Icon(AppIcons.qrCode),
          title: const Text('My card'),
          onTap: () {
            openPage(context, const MyCardScreen());
          },
        ),
        _MenuRow(
          leading: const Icon(AppIcons.globe),
          title: const Text('My network'),
          subtitle: const Text('NoKard users near you, on a map'),
          onTap: () {
            openPage(context, const NetworkScreen());
          },
        ),
        ]),
        // For those with a stall at an event: visitors scan its QR code and send their details.
        const Align(
          alignment: Alignment.centerLeft,
          child: Padding(
            padding: EdgeInsets.fromLTRB(4, 2, 4, 6),
            child: Text('Exhibitor', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.muted)),
          ),
        ),
        group([
        _MenuRow(
          leading: const Icon(AppIcons.qrCode),
          title: const Text('QR code'),
          subtitle: const Text("Your events' QR codes"),
          onTap: () => openPage<void>(context, const ExhibitorEventsScreen()),
        ),
        _MenuRow(
          leading: const Icon(AppIcons.receiptText),
          title: const Text('Responses'),
          subtitle: const Text('What visitors sent'),
          onTap: () => openPage<void>(context, const ExhibitorEventsScreen(responses: true)),
        ),
        ]),
        group([
        _MenuRow(
          leading: const Icon(AppIcons.mailCheck),
          title: const Text('Email templates'),
          onTap: () {
            openPage(context, const EmailTemplatesScreen());
          },
        ),
        if (s.connected)
          _MenuRow(
            leading: const Icon(AppIcons.fileSpreadsheet),
            title: const Text('Open my Google Sheet'),
            onTap: () {
                openMySheet(context);
            },
          ),
        if (s.connected)
          _MenuRow(
            leading: const Icon(AppIcons.unlink),
            title: const Text('Disconnect Google'),
            onTap: () async {
                final ok = await confirm(
                context,
                icon: AppIcons.unlink,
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
          _MenuRow(
            leading: const Icon(AppIcons.share2),
            title: const Text('Share app'),
            subtitle: const Text('Send the link on WhatsApp'),
            onTap: () {
                shareAppOnWhatsApp(context, s.session.appLink!);
            },
          ),
        _MenuRow(
          leading: const Icon(AppIcons.logOut, color: AppColors.danger),
          title: const Text('Log out', style: TextStyle(color: AppColors.danger)),
          onTap: () async {
            final ok = await confirm(
              context,
              icon: AppIcons.logOut,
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
        ]),
        group([
        _MenuRow(
          leading: const Icon(AppIcons.download),
          title: const Text('Export cards'),
          subtitle: const Text('Excel, CSV or a contacts file'),
          onTap: () => exportCards(context, s.contacts),
        ),
        _MenuRow(
          leading: const Icon(AppIcons.gavel),
          title: const Text('Terms & Conditions'),
          onTap: () => openLegalPage(context, LegalPage.terms),
        ),
        _MenuRow(
          leading: const Icon(AppIcons.shieldCheck),
          title: const Text('Privacy Policy'),
          onTap: () => openLegalPage(context, LegalPage.privacy),
        ),
        _MenuRow(
          leading: const Icon(AppIcons.trash, color: Color(0xFFDC2626)),
          title: const Text('Delete account', style: TextStyle(color: Color(0xFFDC2626))),
          subtitle: const Text('Erase your account and its data'),
          onTap: () => openPage<void>(context, const DeleteAccountScreen()),
        ),
        ]),
      ],
    );
  }
}

/// One account option: a purple icon in a lilac circle, the label and a chevron.
class _MenuRow extends StatelessWidget {
  const _MenuRow({required this.leading, required this.title, required this.onTap, this.subtitle});
  final Icon leading;
  final Widget title;
  final Widget? subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = leading.color ?? AppColors.primary;
    // Every row is the same height, with a line under its name or without (taller only for large system text).
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 44),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
          child: Row(
            children: [
              CircleAvatar(
                radius: 16,
                backgroundColor: color.withValues(alpha: 0.1),
                child: Icon(leading.icon, size: 17, color: color),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    DefaultTextStyle.merge(style: const TextStyle(fontSize: 13.5, height: 1.25), child: title),
                    if (subtitle != null)
                      DefaultTextStyle.merge(
                        style: const TextStyle(fontSize: 11, height: 1.25, color: AppColors.muted),
                        child: subtitle!,
                      ),
                  ],
                ),
              ),
              const Icon(AppIcons.chevronRight, size: 16, color: AppColors.muted),
            ],
          ),
        ),
      ),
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
