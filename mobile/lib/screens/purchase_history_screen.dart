import '../app_icons.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../app_state.dart';
import '../filter_sheet.dart';
import '../main.dart';
import '../theme.dart';
import '../ui.dart';

/// The user's plan payments (paid, failed, refunded), newest first. Tapping one shows its GST, payment ID (for
/// support) and GST invoice (PDF, opened in the browser).
class PurchaseHistoryScreen extends StatefulWidget {
  const PurchaseHistoryScreen({super.key});

  @override
  State<PurchaseHistoryScreen> createState() => _PurchaseHistoryScreenState();
}

class _PurchaseHistoryScreenState extends State<PurchaseHistoryScreen> {
  List<Purchase>? _purchases;
  String? _error;

  /// "Payment status", "Payment method" and "Year"; empty for all.
  _Chosen _filters = (statuses: {}, methods: {}, years: {});

  int get _filterCount => _filters.statuses.length + _filters.methods.length + _filters.years.length;

  bool _shown(Purchase p) {
    final (:statuses, :methods, :years) = _filters;
    if (statuses.isNotEmpty && !statuses.contains(_statusLabel(p))) return false;
    if (methods.isNotEmpty && !methods.contains(_methodLabel(p))) return false;
    return years.isEmpty || years.contains('${p.paidAt.year}');
  }

  Future<void> _openFilters() async {
    final years = {for (final p in _purchases!) '${p.paidAt.year}', ..._filters.years}.toList()..sort((a, b) => b.compareTo(a));
    final picked = await openPage<_Chosen>(context, _PurchaseFilters(_filters, years));
    if (picked != null && mounted) setState(() => _filters = picked);
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await Api.purchases(AppScope.read(context).session);
      if (mounted) setState(() => (_purchases = list, _error = null));
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (e) {
      // Anything unexpected: say so instead of loading forever.
      if (mounted) setState(() => _error = "Couldn't load your purchases. Pull down to try again.");
      debugPrint('Purchase history: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final all = _purchases;
    final list = all?.where(_shown).toList();
    return Scaffold(
      appBar: PageHeader(
        'Purchase history',
        actions: [
          if (all != null && all.isNotEmpty) FilterButton(count: _filterCount, onPressed: _openFilters),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 32)),
          children: [
            if (_error != null)
              Panel(child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)))
            else if (list == null)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else if (list.isEmpty && (_filterCount > 0))
              const Panel(child: Text('No purchases match.'))
            else if (list.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 48),
                child: Column(
                  children: [
                    const Icon(AppIcons.receiptText, size: 48, color: AppColors.muted),
                    const SizedBox(height: 12),
                    Text('No purchases yet', style: theme.textTheme.titleMedium),
                    const SizedBox(height: 4),
                    Text('Plans you buy will show up here.', style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted)),
                  ],
                ),
              )
            else ...[
              const _CurrentPlan(),
              for (final (i, p) in list.indexed) ...[
                // A heading where the year changes (newest first).
                if (i == 0 || list[i - 1].paidAt.year != p.paidAt.year)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(2, 8, 2, 8),
                    child: Text('${p.paidAt.year}', style: theme.textTheme.labelSmall),
                  ),
                _PurchaseCard(purchase: p),
                const SizedBox(height: 8),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

const _methods = {'upi': 'UPI', 'card': 'Card', 'netbanking': 'Net banking'};

/// How it was paid, when known. A card payment in instalments is still a card payment.
String? _methodLabel(Purchase p) => _methods[p.method == 'emi' ? 'card' : p.method];

String _statusLabel(Purchase p) => switch (p.status) { 'refunded' => 'Refunded', 'failed' => 'Failed', _ => 'Paid' };

typedef _Chosen = ({Set<String> statuses, Set<String> methods, Set<String> years});

class _PurchaseFilters extends StatefulWidget {
  const _PurchaseFilters(this.chosen, this.years);
  final _Chosen chosen;
  final List<String> years;

  @override
  State<_PurchaseFilters> createState() => _PurchaseFiltersState();
}

class _PurchaseFiltersState extends State<_PurchaseFilters> {
  late final _statuses = {...widget.chosen.statuses};
  late final _picked = {...widget.chosen.methods};
  late final _years = {...widget.chosen.years};

  void _changed() => setState(() {});

  @override
  Widget build(BuildContext context) => FilterPage(
        count: _statuses.length + _picked.length + _years.length,
        onClear: () => setState(() {
          _statuses.clear();
          _picked.clear();
          _years.clear();
        }),
        onApply: () => Navigator.pop<_Chosen>(context, (statuses: _statuses, methods: _picked, years: _years)),
        sections: [
          FilterSection('Payment status', chosen: _statuses.length, children: [
            ...filterOptions(['Paid', 'Failed', 'Refunded'], _statuses, _changed),
          ]),
          FilterSection('Payment method', chosen: _picked.length, children: [
            ...filterOptions(_methods.values, _picked, _changed),
          ]),
          FilterSection('Year', chosen: _years.length, children: [
            ...filterOptions(widget.years, _years, _changed),
          ]),
        ],
      );
}

/// The plan running now, on purple. Nothing on the free scans.
class _CurrentPlan extends StatelessWidget {
  const _CurrentPlan();

  @override
  Widget build(BuildContext context) {
    final plan = AppScope.of(context).plan;
    if (plan == null || !plan.onPlan) return const SizedBox.shrink();
    const soft = TextStyle(color: Color(0xFFEDE9FF), fontSize: 12);
    return Container(
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: AppColors.primary, borderRadius: BorderRadius.circular(12), boxShadow: cardBoxShadow),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Current plan', style: soft),
                Text(plan.planName ?? 'Plan',
                    style: const TextStyle(fontFamily: headingFont, color: Colors.white, fontSize: 19, fontWeight: FontWeight.w700)),
                if (plan.expiresAt != null) Text('Valid till ${longDate(plan.expiresAt!)}', style: soft),
              ],
            ),
          ),
          if (plan.canScan)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(color: AppColors.lime, borderRadius: BorderRadius.circular(99)),
              child: const Text('ACTIVE', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800)),
            ),
        ],
      ),
    );
  }
}

/// One payment: the plan, when and how it was paid, how much, and what became of it.
class _PurchaseCard extends StatelessWidget {
  const _PurchaseCard({required this.purchase});
  final Purchase purchase;

  @override
  Widget build(BuildContext context) {
    final p = purchase;
    final method = _methodLabel(p);
    return Material(
      elevation: cardElevation,
      shadowColor: cardShadow,
      color: AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: const BorderSide(color: AppColors.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => showModalBottomSheet<void>(
          context: context,
          showDragHandle: true,
          isScrollControlled: true,
          builder: (_) => _PurchaseDetails(p),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
          child: Row(
            children: [
              const CircleAvatar(
                radius: 18,
                backgroundColor: AppColors.primarySoft,
                child: Icon(AppIcons.receiptText, size: 18, color: AppColors.primary),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${p.planName} plan', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w500)),
                    const SizedBox(height: 2),
                    Text(
                      [longDate(p.paidAt), ?method].join(' · '),
                      style: const TextStyle(fontSize: 12.5, color: AppColors.muted),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(rupees(p.total), style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  _StatusPill(p),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// "Paid" in green, "Failed" in red, "Refunded" in purple.
class _StatusPill extends StatelessWidget {
  const _StatusPill(this.purchase);
  final Purchase purchase;

  @override
  Widget build(BuildContext context) {
    final (color, soft) = switch (purchase.status) {
      'failed' => (AppColors.danger, AppColors.danger.withValues(alpha: 0.12)),
      'refunded' => (AppColors.primary, AppColors.primarySoft),
      _ => (AppColors.good, AppColors.goodSoft),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: soft, borderRadius: BorderRadius.circular(99)),
      child: Text(_statusLabel(purchase), style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w700)),
    );
  }
}

/// A tapped payment: price and GST, invoice number, payment ID (copy) and the GST invoice.
class _PurchaseDetails extends StatelessWidget {
  const _PurchaseDetails(this.purchase);
  final Purchase purchase;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final p = purchase;
    final ref = p.paymentId ?? p.id;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(child: Text('${p.planName} plan', style: theme.textTheme.titleMedium)),
                _StatusPill(p),
              ],
            ),
            const SizedBox(height: 4),
            Text([longDate(p.paidAt), ?_methodLabel(p)].join(' · '), style: theme.textTheme.bodySmall),
            const SizedBox(height: 12),
            Text('${rupees(p.amount)} + ${rupees(p.gst)} GST = ${rupees(p.total)}'),
            if (p.invoiceNo != null) Text('Invoice ${p.invoiceNo}', style: theme.textTheme.bodySmall),
            Row(
              children: [
                Expanded(child: Text('Payment ID: $ref', style: theme.textTheme.bodySmall)),
                TextButton(
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: ref));
                    if (context.mounted) {
                      Navigator.pop(context);
                      snack(context, 'Payment ID copied: $ref');
                    }
                  },
                  child: const Text('Copy'),
                ),
              ],
            ),
            if (p.invoiceUrl != null) ...[
              const SizedBox(height: 8),
              FilledButton.icon(
                onPressed: () => _openInvoice(context, Uri.parse(p.invoiceUrl!)),
                icon: const Icon(AppIcons.download, size: 18),
                label: const Text('Download GST invoice'),
              ),
            ] else if (p.status != 'failed')
              Text('GST invoice coming soon', style: theme.textTheme.bodySmall),
          ],
        ),
      ),
    );
  }
}

/// Opens the invoice PDF in the browser, which downloads it.
Future<void> _openInvoice(BuildContext context, Uri url) async {
  final ok = await launchUrl(url, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) snack(context, "Couldn't open the invoice. Try again.");
}
