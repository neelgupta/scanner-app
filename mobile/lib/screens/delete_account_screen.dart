import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../legal_links.dart';
import '../main.dart';
import '../theme.dart';
import '../ui.dart';

/// Profile → Delete account: says what is erased and what is kept, and deletes the account once the user types
/// DELETE. There's no undo.
class DeleteAccountScreen extends StatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  State<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends State<DeleteAccountScreen> {
  static const _red = Color(0xFFDC2626);
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _confirm.dispose();
    super.dispose();
  }

  bool get _typed => _confirm.text.trim().toUpperCase() == 'DELETE';

  Future<void> _delete() async {
    final s = AppScope.read(context);
    setState(() => (_busy = true, _error = null));
    try {
      await s.deleteAccount();
      if (!mounted) return;
      await goToLogin(context, message: 'Your account has been deleted. Thank you for using NoKard.');
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (mounted) setState(() => (_busy = false, _error = e.message));
    } catch (_) {
      if (mounted) setState(() => (_busy = false, _error = "Couldn't delete the account. Check the connection and try again."));
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final s = AppScope.of(context);
    Widget point(IconData icon, String text, {Color color = AppColors.muted}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(icon, size: 20, color: color),
              const SizedBox(width: 10),
              Expanded(child: Text(text, style: theme.textTheme.bodyMedium)),
            ],
          ),
        );

    return Scaffold(
      appBar: AppBar(title: const Text('Delete account')),
      body: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 32)),
        children: [
          Panel(
            color: const Color(0xFFFDECEC),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.warning_amber_rounded, color: _red),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    'This permanently deletes the NoKard account ${s.session.username}. It can\'t be undone, '
                    'and the username can\'t be used again.',
                    style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text('WHAT IS DELETED', style: theme.textTheme.labelSmall),
          const SizedBox(height: 4),
          point(Icons.contacts_outlined, 'All your scanned cards, their photos, notes and events', color: _red),
          point(Icons.mark_email_unread_outlined, 'Your email templates and files, emails waiting to send, and the Gmail connection',
              color: _red),
          point(Icons.auto_awesome_outlined, 'Your Ask Nitya chats and research', color: _red),
          point(Icons.person_off_outlined, 'Your name, email, mobile number, password, profile photo and location', color: _red),
          point(Icons.schedule_outlined, 'Scheduled follow-ups and everything NoKard saved on this phone', color: _red),
          const SizedBox(height: 14),
          Text('WHAT STAYS', style: theme.textTheme.labelSmall),
          const SizedBox(height: 4),
          if (!s.unlimited)
            point(Icons.receipt_long_outlined, 'Records of payments and their GST invoices, which the law requires us to keep'),
          if (s.connected)
            point(Icons.table_chart_outlined,
                'Your Google Sheet and card photos in ${s.googleEmail ?? 'your Google account'}. They\'re yours: delete them in Google Drive if you want'),
          if (!s.unlimited) point(Icons.workspace_premium_outlined, 'Any time left on your plan is lost and isn\'t refunded'),
          const SizedBox(height: 20),
          TextField(
            controller: _confirm,
            enabled: !_busy,
            autocorrect: false,
            enableSuggestions: false,
            textCapitalization: TextCapitalization.characters,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(labelText: 'Type DELETE to confirm', prefixIcon: Icon(Icons.keyboard_outlined)),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
          ],
          const SizedBox(height: 18),
          FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: _red),
            onPressed: _typed && !_busy ? _delete : null,
            icon: _busy
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                : const Icon(Icons.delete_forever_outlined),
            label: Text(_busy ? 'Deleting…' : 'Delete my account'),
          ),
          const SizedBox(height: 8),
          TextButton(onPressed: _busy ? null : () => Navigator.pop(context), child: const Text('Keep my account')),
          const SizedBox(height: 12),
          const LegalLinks(lead: 'See our'),
        ],
      ),
    );
  }
}
