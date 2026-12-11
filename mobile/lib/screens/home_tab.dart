import 'package:google_sign_in/google_sign_in.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../app_state.dart';
import '../google_account.dart';
import '../main.dart';
import '../records.dart';
import '../theme.dart';
import 'auth_layout.dart';
import '../ui.dart';
import '../user_sheet.dart';
import 'contact_screen.dart';
import 'email_templates_screen.dart';
import 'follow_up_screen.dart';
import 'my_card_screen.dart';
import 'network_screen.dart';
import '../profile_photo.dart';
import 'plans_screen.dart';
import 'purchase_history_screen.dart';

typedef GoToTab = void Function(int tab, {String? filter, bool focusSearch});

class HomeTab extends StatelessWidget {
  const HomeTab({super.key, required this.onGo, required this.onScan});
  final GoToTab onGo;

  /// "Scan a card": opens the Chat with the camera.
  final VoidCallback onScan;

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
          Row(
            children: [
              GestureDetector(onTap: () => showAccountSheet(context), child: const MyAvatar(size: 46)),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(greeting(), style: theme.textTheme.bodySmall?.copyWith(fontSize: 13)),
                    Text(s.session.displayName, style: theme.textTheme.titleLarge),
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
          Panel(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            onTap: () => onGo(1, focusSearch: true),
            child: Row(
              children: [
                Icon(Icons.auto_awesome_outlined, color: aiTone.strong, size: 20),
                const SizedBox(width: 10),
                Text(
                  'Search contacts, companies, notes…',
                  style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          _Hero(
            onScan: onScan,
            onQr: () => openPage(context, const MyCardScreen()),
          ),
          if (s.plan != null) _PlanStrip(plan: s.plan!),
          if (s.restoring)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator()),
            )
          else ...[
            if (!s.connected)
              const Padding(padding: EdgeInsets.only(top: 16), child: ConnectGooglePanel())
            else if (s.toSync > 0)
              const Padding(padding: EdgeInsets.only(top: 16), child: SyncBanner()),
            const SizedBox(height: 16),
            Row(
              children: [
                _Stat(
                  value: '${s.contacts.length}',
                  label: 'Connections',
                  icon: Icons.people_alt_rounded,
                  tone: blueTone,
                  onTap: () => onGo(1),
                ),
                const SizedBox(width: 10),
                _Stat(
                  value: '${due.length}',
                  label: 'Follow-ups due',
                  icon: Icons.schedule_rounded,
                  tone: amberTone,
                  onTap: () => onGo(2),
                ),
                const SizedBox(width: 10),
                _Stat(
                  value: '${s.savedThisWeek}',
                  label: 'This week',
                  icon: Icons.trending_up_rounded,
                  tone: greenTone,
                  // onTap: () => onGo(3), // opened Insights, which is hidden for now
                ),
              ],
            ),
            SectionHeader('Priority today', action: due.isEmpty ? null : 'See all', onAction: () => onGo(2)),
            if (s.loading && s.contacts.isEmpty)
              const _LoadingRow('Loading your cards from Google Drive…')
            else if (s.loadError != null && s.contacts.isEmpty)
              Panel(child: Text("Couldn't load your cards: ${s.loadError}"))
            else if (due.isEmpty)
              Panel(
                child: Text(
                  s.contacts.isEmpty
                      ? 'No cards yet. Tap Scan a card to add your first contact.'
                      : 'All caught up. No follow-ups due.',
                  style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
                ),
              )
            else
              Panel(
                padding: EdgeInsets.zero,
                child: Column(
                  children: [
                    for (final (i, c) in due.take(3).indexed) ...[
                      if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16),
                      _PriorityRow(contact: c),
                    ],
                  ],
                ),
              ),
          ],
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

class _Hero extends StatelessWidget {
  const _Hero({required this.onScan, required this.onQr});
  final VoidCallback onScan;
  final VoidCallback onQr;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(color: AppColors.navy, borderRadius: BorderRadius.circular(22)),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          Positioned(
            right: -40,
            top: -40,
            child: Container(
              width: 150,
              height: 150,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(color: const Color(0xFF2A3A5E), width: 18),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'NOKARD',
                  style: TextStyle(
                    color: Color(0xFF93A8F5),
                    fontWeight: FontWeight.w800,
                    fontSize: 12,
                    letterSpacing: 1.2,
                  ),
                ),
                const SizedBox(height: 10),
                const Text(
                  'Turn every handshake into a lead.',
                  style: TextStyle(color: Colors.white, fontSize: 27, fontWeight: FontWeight.w800, height: 1.2),
                ),
                const SizedBox(height: 10),
                const Text(
                  'Scan a card. NoKard saves it to your Google Sheet, tags it and drafts the follow-up.',
                  style: TextStyle(color: Color(0xFFC5CDE0), fontSize: 14, height: 1.4),
                ),
                const SizedBox(height: 18),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: onScan,
                        icon: const Icon(Icons.crop_free_rounded, size: 20),
                        label: const Text('Scan a card'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: onQr,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.white,
                          side: const BorderSide(color: Color(0xFF4A5675)),
                        ),
                        icon: const Icon(Icons.qr_code_2, size: 20),
                        label: const Text('Share my QR'),
                      ),
                    ),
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

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label, required this.icon, required this.tone, this.onTap});
  final String value;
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
            Text(
              value,
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: tone.strong),
            ),
            const SizedBox(height: 4),
            Text(label, style: Theme.of(context).textTheme.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
          ],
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

/// Opens the NoKard web portal in the browser: logged in already for a Google account, or with the username filled in
/// (and the password to type) for an account with a password.
Future<void> openOnWeb(BuildContext context) async {
  final s = AppScope.read(context);
  try {
    final link = await Api.webLink(s.session);
    if (!context.mounted) return;
    if (link.mode == 'password') snack(context, 'Enter your NoKard password on the website to continue.');
    await openLink(context, link.url);
  } on SessionExpired catch (e) {
    if (context.mounted) await goToLogin(context, message: e.message);
  } on ApiException catch (e) {
    if (context.mounted) snack(context, e.message);
  }
}

/// Account menu: plan, purchases, card, email templates, open on the web, sheet, Google connection, share the app
/// (staff), log out.
Future<void> showAccountSheet(BuildContext context) {
  final s = AppScope.read(context);
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    // Tall enough for every option; scrolls on small screens instead of overflowing.
    isScrollControlled: true,
    // The sheet is its own layer: give it the app state, which the photo (MyAvatar) reads.
    builder: (sheetContext) => AppScope(
      state: s,
      child: SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                leading: const MyAvatar(size: 44),
                title: Text(s.session.displayName, style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text(s.googleEmail == null ? 'Google Drive not connected' : 'Google: ${s.googleEmail}'),
              ),
              const Divider(),
              ListTile(
                leading: const Icon(Icons.workspace_premium_outlined),
                title: const Text('My plan'),
                subtitle: s.plan == null ? null : Text(_planLine(s.plan!)),
                onTap: () {
                  Navigator.pop(sheetContext);
                  openPage<void>(context, const PlansScreen());
                },
              ),
              ListTile(
                leading: const Icon(Icons.receipt_long_outlined),
                title: const Text('Purchase history'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  openPage<void>(context, const PurchaseHistoryScreen());
                },
              ),
              ListTile(
                leading: const Icon(Icons.qr_code_2),
                title: const Text('My card'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  openPage(context, const MyCardScreen());
                },
              ),
              ListTile(
                leading: const Icon(Icons.travel_explore_rounded),
                title: const Text('My network'),
                subtitle: const Text('NoKard users near you, on a map'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  openPage(context, const NetworkScreen());
                },
              ),
              ListTile(
                leading: const Icon(Icons.mark_email_read_outlined),
                title: const Text('Email templates'),
                subtitle: const Text('Emails sent to the people you meet'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  openPage(context, const EmailTemplatesScreen());
                },
              ),
              ListTile(
                leading: const Icon(Icons.open_in_browser_rounded),
                title: const Text('Open on the web'),
                subtitle: const Text('Templates, sent emails and clicks in your browser'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  openOnWeb(context);
                },
              ),
              if (s.connected)
                ListTile(
                  leading: const Icon(Icons.table_chart_outlined),
                  title: const Text('Open my Google Sheet'),
                  onTap: () {
                    Navigator.pop(sheetContext);
                    openMySheet(context);
                  },
                ),
              if (s.connected)
                ListTile(
                  leading: const Icon(Icons.link_off),
                  title: const Text('Disconnect Google'),
                  onTap: () async {
                    Navigator.pop(sheetContext);
                    final ok = await confirm(
                      context,
                      icon: Icons.link_off_rounded,
                      title: 'Disconnect Google?',
                      message: 'NoKard will stop saving cards to your Google Sheet and sending template emails from '
                          'this Gmail. Your sheet and photos stay in ${s.googleEmail}, and you can connect again any time.',
                      confirmLabel: 'Disconnect',
                      danger: true,
                    );
                    if (ok) await s.disconnectGoogle();
                  },
                ),
              // Staff (made in the admin panel) can send people the link to the latest app.
              if (s.session.appLink != null)
                ListTile(
                  leading: const Icon(Icons.share_outlined),
                  title: const Text('Share app'),
                  subtitle: const Text('Send the download link on WhatsApp'),
                  onTap: () {
                    Navigator.pop(sheetContext);
                    shareAppOnWhatsApp(context, s.session.appLink!);
                  },
                ),
              ListTile(
                leading: const Icon(Icons.logout),
                title: const Text('Log out'),
                onTap: () async {
                  Navigator.pop(sheetContext);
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
                  goToLogin(context);
                },
              ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    ),
  );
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
