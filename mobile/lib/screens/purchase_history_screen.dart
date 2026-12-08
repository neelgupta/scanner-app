import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../app_state.dart';
import '../main.dart';
import '../theme.dart';
import '../ui.dart';

/// The plans the user has paid for: when, what, and how much (price + GST), newest first, each with its
/// GST invoice (PDF, opened in the browser). Tapping a purchase copies its payment ID, for support.
class PurchaseHistoryScreen extends StatefulWidget {
  const PurchaseHistoryScreen({super.key});

  @override
  State<PurchaseHistoryScreen> createState() => _PurchaseHistoryScreenState();
}

class _PurchaseHistoryScreenState extends State<PurchaseHistoryScreen> {
  List<Purchase>? _purchases;
  String? _error;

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
    final list = _purchases;
    return Scaffold(
      appBar: AppBar(title: const Text('Purchase history')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 32)),
          children: [
            if (_error != null)
              Panel(child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)))
            else if (list == null)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else if (list.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 48),
                child: Column(
                  children: [
                    const Icon(Icons.receipt_long_outlined, size: 48, color: AppColors.muted),
                    const SizedBox(height: 12),
                    Text('No purchases yet', style: theme.textTheme.titleMedium),
                    const SizedBox(height: 4),
                    Text('Plans you buy will show up here.', style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted)),
                  ],
                ),
              )
            else ...[
              for (final p in list) ...[_PurchaseCard(purchase: p), const SizedBox(height: 12)],
              Text('Tap a purchase to copy its payment ID.', textAlign: TextAlign.center, style: theme.textTheme.bodySmall),
            ],
          ],
        ),
      ),
    );
  }
}

class _PurchaseCard extends StatelessWidget {
  const _PurchaseCard({required this.purchase});
  final Purchase purchase;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final p = purchase;
    final ref = p.paymentId ?? p.id;
    return Panel(
      onTap: () async {
        await Clipboard.setData(ClipboardData(text: ref));
        if (context.mounted) snack(context, 'Payment ID copied: $ref');
      },
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.verified_rounded, color: AppColors.good, size: 20),
              const SizedBox(width: 8),
              Expanded(child: Text('${p.planName} plan', style: theme.textTheme.titleMedium)),
              Text(rupees(p.total), style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
            ],
          ),
          const SizedBox(height: 6),
          Text('Paid on ${longDate(p.paidAt)}', style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted)),
          const SizedBox(height: 2),
          Text('${rupees(p.amount)} + ${rupees(p.gst)} GST', style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted)),
          const SizedBox(height: 8),
          Text('Payment ID: $ref', style: theme.textTheme.bodySmall?.copyWith(color: AppColors.muted)),
          if (p.invoiceNo != null)
            Text('Invoice: ${p.invoiceNo}', style: theme.textTheme.bodySmall?.copyWith(color: AppColors.muted)),
          const SizedBox(height: 4),
          if (p.invoiceUrl != null)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                style: TextButton.styleFrom(padding: EdgeInsets.zero, visualDensity: VisualDensity.compact),
                onPressed: () => _openInvoice(context, Uri.parse(p.invoiceUrl!)),
                icon: const Icon(Icons.download_rounded, size: 18),
                label: const Text('Download GST invoice'),
              ),
            )
          else
            Text('GST invoice coming soon', style: theme.textTheme.bodySmall?.copyWith(color: AppColors.muted)),
        ],
      ),
    );
  }
}

/// Opens the invoice PDF in the browser, which downloads it.
Future<void> _openInvoice(BuildContext context, Uri url) async {
  final ok = await launchUrl(url, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) snack(context, "Couldn't open the invoice. Try again.");
}
