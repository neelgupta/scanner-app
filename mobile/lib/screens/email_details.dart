import '../app_icons.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../email_api.dart';
import '../theme.dart';
import '../ui.dart';

/// Shared by the chat, Sent emails and the contact page: how a template email's state reads, and its full details.

String _clock(DateTime d) {
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  return '$h:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'AM' : 'PM'}';
}

/// The time today, "tomorrow 6:00 PM", or the date and time.
String emailWhen(DateTime d) {
  final now = DateTime.now();
  bool sameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;
  if (sameDay(d, now)) return _clock(d);
  if (sameDay(d, DateTime(now.year, now.month, now.day + 1))) return 'tomorrow ${_clock(d)}';
  if (sameDay(d, DateTime(now.year, now.month, now.day - 1))) return 'yesterday ${_clock(d)}';
  return '${shortDate(d)}, ${_clock(d)}';
}

/// What an email's state reads as ("Sent 4:41 PM", "Scheduled tomorrow 6:00 PM"…), with an icon and colour.
(String, IconData, Color) emailState(SentEmail e) => switch (e.status) {
      'sent' => ('Sent ${emailWhen(e.sentAt ?? e.sendAt)}', AppIcons.checkCheck, AppColors.good),
      'pending' when e.sendAt.isAfter(DateTime.now()) => ('Scheduled ${emailWhen(e.sendAt)}', AppIcons.clock, AppColors.primary),
      'pending' || 'sending' => ('Sending…', AppIcons.send, AppColors.primary),
      'waiting_gmail' => ('Waiting for Gmail', AppIcons.hourglass, AppColors.hot),
      'failed' => ('Not sent', AppIcons.circleAlert, const Color(0xFFDC2626)),
      _ => ('Cancelled', AppIcons.ban, AppColors.muted),
    };

/// The whole email as it was (or will be) sent: to, from, subject, message, files, template and what happened.
/// [onSend] and [onCancel] (Sent emails) add buttons for an email that hasn't gone yet.
Future<void> showEmailDetails(BuildContext context, SentEmail e, {VoidCallback? onSend, VoidCallback? onCancel}) =>
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (c) => _EmailDetails(email: e, onSend: onSend, onCancel: onCancel),
    );

class _EmailDetails extends StatelessWidget {
  const _EmailDetails({required this.email, this.onSend, this.onCancel});
  final SentEmail email;
  final VoidCallback? onSend;
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final e = email;
    final (state, icon, color) = emailState(e);
    Widget row(String label, String value, {bool bold = false}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(width: 86, child: Text(label, style: theme.textTheme.bodySmall?.copyWith(fontSize: 13))),
              Expanded(
                child: SelectableText(
                  value,
                  style: TextStyle(fontSize: 14, fontWeight: bold ? FontWeight.w700 : FontWeight.w400),
                ),
              ),
            ],
          ),
        );
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.88),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          children: [
            // What happened
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(color: color.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(12)),
              child: Row(
                children: [
                  Icon(icon, color: color, size: 20),
                  const SizedBox(width: 10),
                  Expanded(child: Text(state, style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 15))),
                ],
              ),
            ),
            if (e.error != null && e.status != 'cancelled') ...[
              const SizedBox(height: 6),
              Text(e.error!, style: theme.textTheme.bodySmall),
            ],
            const SizedBox(height: 10),
            row('To', e.toName == null ? e.toEmail : '${e.toName} <${e.toEmail}>'),
            if (e.fromEmail != null) row('From', e.fromEmail!),
            row('Subject', e.subject, bold: true),
            row('Template', e.templateTitle ?? 'Deleted template'),
            row('Created', '${longDate(e.created)}, ${_clock(e.created)}'),
            if (e.status == 'sent' && e.sentAt != null) row('Sent', '${longDate(e.sentAt!)}, ${_clock(e.sentAt!)}'),
            if (e.status == 'pending' && e.sendAt.isAfter(DateTime.now()))
              row('Goes out', '${longDate(e.sendAt)}, ${_clock(e.sendAt)}'),
            if (e.attachments.isNotEmpty) row('Files', e.attachments.join('\n')),
            if (e.buttons.isNotEmpty)
              row(
                'Buttons',
                [
                  for (final b in e.buttons)
                    '${b.label}: ${b.clicks == 0 ? 'not clicked' : b.clicks == 1 ? 'clicked once' : 'clicked ${b.clicks} times'}',
                ].join('\n'),
              ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(child: Text('Message', style: theme.textTheme.titleSmall)),
                TextButton.icon(
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: '${e.subject}\n\n${e.bodyWithButtons}'));
                    if (context.mounted) snack(context, 'Email copied.');
                  },
                  icon: const Icon(AppIcons.copy, size: 18),
                  label: const Text('Copy'),
                ),
              ],
            ),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.surface,
                border: Border.all(color: AppColors.border),
                borderRadius: BorderRadius.circular(12),
              ),
              child: SelectableText(e.body, style: const TextStyle(fontSize: 14, height: 1.45)),
            ),
            if (onSend != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: FilledButton(
                  onPressed: () {
                    Navigator.pop(context);
                    onSend!();
                  },
                  child: const Text('Send from mail app'),
                ),
              ),
            if (onCancel != null)
              TextButton(
                style: TextButton.styleFrom(foregroundColor: AppColors.danger),
                onPressed: () {
                  Navigator.pop(context);
                  onCancel!();
                },
                child: const Text("Don't send"),
              ),
          ],
        ),
      ),
    );
  }
}

/// A list of emails (contact page): each as a tappable row with its template, subject and state.
class EmailList extends StatelessWidget {
  const EmailList({super.key, required this.emails});
  final List<SentEmail> emails;

  @override
  Widget build(BuildContext context) {
    return Panel(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        children: [
          for (final e in emails)
            Builder(builder: (context) {
              final (state, icon, color) = emailState(e);
              return ListTile(
                dense: true,
                leading: Icon(icon, color: color),
                title: Text(e.templateTitle ?? e.subject, overflow: TextOverflow.ellipsis),
                subtitle: Text('$state · ${e.subject}', maxLines: 1, overflow: TextOverflow.ellipsis),
                trailing: const Icon(AppIcons.chevronRight),
                onTap: () => showEmailDetails(context, e),
              );
            }),
        ],
      ),
    );
  }
}
