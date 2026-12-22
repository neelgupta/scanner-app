import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../app_state.dart';
import '../legal_links.dart';
import '../main.dart';
import '../theme.dart';
import '../ui.dart';
import 'purchase_history_screen.dart';
import 'scan_screen.dart';

/// With no scans left, shows the plans first. True when the user can scan (now).
Future<bool> ensureCanScan(BuildContext context) async {
  final s = AppScope.read(context);
  if (s.plan?.canScan == false) {
    await openPage<void>(context, PlansScreen(message: s.plan!.blockedMessage));
    if (!context.mounted || s.plan?.canScan == false) return false;
  }
  return true;
}

/// Opens the scanner, or the plans first when there are no scans left. Returns what ScanScreen returns.
Future<String?> openScanner(BuildContext context) async {
  if (!await ensureCanScan(context) || !context.mounted) return null;
  return openPage<String>(context, const ScanScreen());
}

/// The user's free scans / plan, and the plans they can buy. Buying opens Razorpay in the browser;
/// when they come back to the app, it checks the payment and the plan starts.
class PlansScreen extends StatefulWidget {
  const PlansScreen({super.key, this.message});

  /// Why this screen was opened (e.g. "You've used your 10 free scans…").
  final String? message;

  @override
  State<PlansScreen> createState() => _PlansScreenState();
}

class _PlansScreenState extends State<PlansScreen> with WidgetsBindingObserver {
  BillingInfo? _info;
  String? _error;
  bool _loading = true;
  String? _buying; // plan id while the payment link is being made
  bool _awaitingPayment = false;
  DateTime? _expiresBefore;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Back from the payment page: check whether it went through.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _awaitingPayment) _load();
  }

  Future<void> _load() async {
    final s = AppScope.read(context);
    if (!_loading) setState(() => _loading = true);
    try {
      final info = await Api.billing(s.session);
      if (!mounted) return;
      s.setPlan(info.plan);
      final activated = _awaitingPayment && info.plan?.onPlan == true && info.plan?.expiresAt != _expiresBefore;
      setState(() => (_info = info, _error = null));
      if (activated) {
        _awaitingPayment = false;
        await _celebrate(info.plan!);
      }
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _buy(PlanOffer plan) async {
    final s = AppScope.read(context);
    setState(() => _buying = plan.id);
    try {
      final url = await Api.checkout(s.session, plan.id);
      _expiresBefore = s.plan?.expiresAt;
      final ok = await launchUrl(url, mode: LaunchMode.externalApplication);
      if (!mounted) return;
      if (!ok) {
        snack(context, "Couldn't open the payment page.");
      } else {
        setState(() => _awaitingPayment = true);
      }
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (mounted) await showError(context, "Couldn't start the payment", e.message);
    } finally {
      if (mounted) setState(() => _buying = null);
    }
  }

  Future<void> _celebrate(PlanStatus plan) async {
    final parts = [
      'unlimited scans',
      if (plan.expiresAt != null) 'valid till ${longDate(plan.expiresAt!)}',
    ];
    await showDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        icon: const Icon(Icons.verified_rounded, color: AppColors.good, size: 40),
        title: Text('${plan.planName ?? 'Your plan'} is active'),
        content: Text('Payment received. You have ${parts.join(', ')}.'),
        actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Start scanning'))],
      ),
    );
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final info = _info;
    final status = info?.plan ?? s.plan;
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Plans')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 32)),
          children: [
            if (status != null) _StatusCard(status: status, message: status.canScan ? null : (widget.message ?? status.blockedMessage)),
            if (_awaitingPayment) ...[
              const SizedBox(height: 12),
              Panel(
                color: AppColors.primarySoft,
                child: Row(
                  children: [
                    const Icon(Icons.hourglass_top_rounded, color: AppColors.primary),
                    const SizedBox(width: 12),
                    const Expanded(child: Text("Finished paying? Tap Check if your plan hasn't started yet.")),
                    TextButton(onPressed: _loading ? null : _load, child: const Text('Check')),
                  ],
                ),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 12),
              Panel(child: Text(_error!, style: TextStyle(color: theme.colorScheme.error))),
            ],
            if (info == null && _loading)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else if (info != null) ...[
              if (info.plans.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 16),
                  child: Panel(
                    child: Text('No plans are on sale right now. Contact support.',
                        style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted)),
                  ),
                ),
              for (final p in info.plans) ...[
                const SizedBox(height: 16),
                _PlanCard(
                  plan: p,
                  current: status?.onPlan == true && status?.planName == p.name,
                  enabled: info.paymentsEnabled && _buying == null,
                  busy: _buying == p.id,
                  onBuy: () => _buy(p),
                ),
              ],
              if (!info.paymentsEnabled && info.plans.isNotEmpty) ...[
                const SizedBox(height: 12),
                Text("Online payment isn't available yet. Contact support to buy a plan.",
                    textAlign: TextAlign.center, style: theme.textTheme.bodySmall),
              ] else if (info.plans.isNotEmpty) ...[
                const SizedBox(height: 14),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.lock_outline, size: 14, color: AppColors.muted),
                    const SizedBox(width: 6),
                    // Flexible: wraps on narrow phones instead of running off the edge.
                    Flexible(
                      child: Text('Secure payment by Razorpay: UPI, cards, net banking',
                          textAlign: TextAlign.center, style: theme.textTheme.bodySmall),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 8),
              Center(
                child: TextButton.icon(
                  onPressed: () => openPage<void>(context, const PurchaseHistoryScreen()),
                  icon: const Icon(Icons.receipt_long_outlined, size: 18),
                  label: const Text('Purchase history'),
                ),
              ),
            ],
            const SizedBox(height: 12),
            LegalLinks(lead: _info?.plans.isNotEmpty == true ? 'By buying a plan, you agree to our' : 'See our'),
          ],
        ),
      ),
    );
  }
}

String _count(int n) => indianNumber(n);

String _validity(int days) => days % 365 == 0
    ? (days == 365 ? '1 year' : '${days ~/ 365} years')
    : days % 30 == 0
        ? (days == 30 ? '1 month' : '${days ~/ 30} months')
        : '$days days';

/// What a plan gives: how long it lasts and its scans (unless the admin's features already say), then the features.
List<String> _included(PlanOffer plan) {
  final mentionsScans = plan.features.any((f) => f.toLowerCase().contains('scan'));
  return [
    'Valid for ${_validity(plan.durationDays)}',
    if (!mentionsScans)
      plan.scanLimit == null ? 'Unlimited scans' : 'Unlimited scans (${_count(plan.scanLimit!)} fair use)',
    ...plan.features,
  ];
}

class _StatusCard extends StatelessWidget {
  const _StatusCard({required this.status, this.message});
  final PlanStatus status;
  final String? message;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (!status.canScan) {
      return Panel(
        color: AppColors.hotSoft,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.block_rounded, color: AppColors.hot),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('No scans left', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.hot, fontSize: 16)),
                  const SizedBox(height: 4),
                  Text(message ?? status.blockedMessage, style: theme.textTheme.bodyMedium),
                ],
              ),
            ),
          ],
        ),
      );
    }
    final left = status.scansLeft;
    final limit = status.scanLimit;
    final title = status.onPlan ? '${status.planName ?? 'Your'} plan' : 'Free scans';
    final sub = status.onPlan
        ? [
            'Unlimited scans · ${_count(status.scansUsed)} used',
            if (status.expiresAt != null) 'valid till ${longDate(status.expiresAt!)}',
          ].join(' · ')
        : '$left of ${status.freeScans} free scans left';
    return Panel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(status.onPlan ? Icons.verified_rounded : Icons.bolt_rounded, color: status.onPlan ? AppColors.good : AppColors.primary),
              const SizedBox(width: 10),
              Expanded(child: Text(title, style: theme.textTheme.titleMedium)),
            ],
          ),
          const SizedBox(height: 6),
          Text(sub, style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted)),
          // Only the free scans run out; a plan's limit is soft, so no meter for it.
          if (!status.onPlan && left != null && limit != null && limit > 0) ...[
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(99),
              child: LinearProgressIndicator(
                value: left / limit,
                minHeight: 6,
                backgroundColor: AppColors.background,
                color: left / limit <= 0.1 ? AppColors.hot : AppColors.primary,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _PlanCard extends StatelessWidget {
  const _PlanCard({required this.plan, required this.current, required this.enabled, required this.busy, required this.onBuy});
  final PlanOffer plan;
  final bool current;
  final bool enabled;
  final bool busy;
  final VoidCallback onBuy;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final gst = plan.gstPercent == plan.gstPercent.roundToDouble() ? plan.gstPercent.toInt().toString() : plan.gstPercent.toString();
    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.primary, width: 1.5),
      ),
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text(plan.name, style: theme.textTheme.titleLarge)),
              if (current)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(color: AppColors.goodSoft, borderRadius: BorderRadius.circular(99)),
                  child: const Text('YOUR PLAN', style: TextStyle(color: AppColors.good, fontWeight: FontWeight.w800, fontSize: 11)),
                ),
            ],
          ),
          if (plan.description != null) ...[
            const SizedBox(height: 2),
            Text(plan.description!, style: theme.textTheme.bodySmall?.copyWith(fontSize: 13.5)),
          ],
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(rupees(plan.price), style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w800, color: AppColors.text)),
              const SizedBox(width: 6),
              Text('+ $gst% GST', style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted, fontWeight: FontWeight.w600)),
            ],
          ),
          Text('${rupees(plan.total)} in total · ${_validity(plan.durationDays)}',
              style: theme.textTheme.bodySmall?.copyWith(fontSize: 13)),
          const SizedBox(height: 14),
          const Divider(height: 1),
          const SizedBox(height: 10),
          Text("WHAT'S INCLUDED", style: theme.textTheme.labelSmall),
          const SizedBox(height: 6),
          for (final f in _included(plan))
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.check_circle_rounded, size: 20, color: AppColors.good),
                    const SizedBox(width: 10),
                    Expanded(child: Text(f, style: theme.textTheme.bodyLarge)),
                  ],
                ),
              ),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              onPressed: enabled ? onBuy : null,
              child: busy
                  ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                  : Text(current ? 'Buy again (adds ${_validity(plan.durationDays)})' : 'Buy for ${rupees(plan.total)}'),
            ),
          ),
        ],
      ),
    );
  }
}
