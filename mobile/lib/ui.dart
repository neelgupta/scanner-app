/// Small helpers shared by the screens.
library;

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'app_state.dart';
import 'theme.dart';

/// Opens a full screen that can still reach the AppState.
Future<T?> openPage<T>(BuildContext context, Widget page) {
  final state = AppScope.read(context);
  return Navigator.of(context).push<T>(MaterialPageRoute(builder: (_) => AppScope(state: state, child: page)));
}

enum Toast { success, error, info }

/// Worked out from the wording when not given: "Couldn't …" is an error; saved / deleted / copied / … is a success.
Toast _toastKind(String message) {
  final m = message.toLowerCase();
  if (m.contains("couldn't") || m.contains('could not') || m.contains('failed')) return Toast.error;
  if (RegExp(r'\b(saved|deleted|copied|connected|marked|scheduled|added|sent)\b').hasMatch(m)) return Toast.success;
  return Toast.info;
}

/// A short message as a floating card at the bottom: a coloured icon (green ✓, red !, blue i) and the text.
void snack(BuildContext context, String message, {Toast? kind}) {
  final k = kind ?? _toastKind(message);
  final (Color soft, Color strong, IconData icon) = switch (k) {
    Toast.success => (AppColors.goodSoft, AppColors.good, Icons.check_rounded),
    Toast.error => (const Color(0xFFFDE8E8), const Color(0xFFDC2626), Icons.priority_high_rounded),
    Toast.info => (AppColors.primarySoft, AppColors.primary, Icons.info_outline_rounded),
  };
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        backgroundColor: AppColors.surface,
        elevation: 8,
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        padding: const EdgeInsets.fromLTRB(12, 12, 16, 12),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: strong.withValues(alpha: 0.25)),
        ),
        duration: Duration(seconds: k == Toast.success ? 3 : 5),
        content: Row(
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(color: soft, shape: BoxShape.circle),
              child: Icon(icon, color: strong, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                message,
                style: const TextStyle(color: AppColors.text, fontSize: 14.5, fontWeight: FontWeight.w600, height: 1.3),
              ),
            ),
          ],
        ),
      ),
    );
}

Future<void> showError(BuildContext context, String title, Object error) {
  return showDialog<void>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(title),
      content: SingleChildScrollView(child: SelectableText('$error')),
      actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
    ),
  );
}

String greeting([DateTime? now]) {
  final h = (now ?? DateTime.now()).hour;
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String shortDate(DateTime d) => '${_months[d.month - 1]} ${d.day}';

/// "2 Dec 2027"
String longDate(DateTime d) => '${d.day} ${_months[d.month - 1]} ${d.year}';

/// Digits for wa.me links: "+91 98765 43210" → "919876543210".
String whatsappNumber(String phone) => phone.replaceAll(RegExp(r'[^0-9]'), '');

Future<bool> openLink(BuildContext context, Uri uri) async {
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) snack(context, "Couldn't open ${uri.scheme == 'https' ? 'the link' : uri.scheme}.");
  return ok;
}

Uri whatsappUri(String phone, [String? text]) =>
    Uri.parse('https://wa.me/${whatsappNumber(phone)}${text == null ? '' : '?text=${Uri.encodeComponent(text)}'}');

Uri emailUri(String to, {String? subject, String? body}) => Uri(
      scheme: 'mailto',
      path: to,
      query: [
        if (subject != null) 'subject=${Uri.encodeComponent(subject)}',
        if (body != null) 'body=${Uri.encodeComponent(body)}',
      ].join('&'),
    );

Uri phoneUri(String phone) => Uri(scheme: 'tel', path: phone.replaceAll(RegExp(r'[^0-9+]'), ''));

/// Section heading with an optional action on the right ("See all").
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.title, {super.key, this.action, this.onAction, this.icon, this.iconColor});
  final String title;
  final String? action;
  final VoidCallback? onAction;
  final IconData? icon;
  final Color? iconColor;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 22, bottom: 10),
      child: Row(
        children: [
          if (icon != null) ...[Icon(icon, size: 18, color: iconColor ?? AppColors.navy), const SizedBox(width: 6)],
          Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontSize: 17))),
          if (action != null)
            GestureDetector(
              onTap: onAction,
              child: Text(action!,
                  style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w700, fontSize: 13.5)),
            ),
        ],
      ),
    );
  }
}

/// Selectable rounded chip used for quick tags and filters.
class PillChip extends StatelessWidget {
  const PillChip(this.label, {super.key, required this.selected, required this.onTap, this.tone, this.icon});
  final String label;
  final bool selected;
  final VoidCallback onTap;

  /// The status's or tag's colour: a dot when not selected, filled in that colour when selected.
  final Tone? tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final t = tone;
    final (bg, fg, border) = selected
        ? (t != null ? (t.soft, t.strong, t.strong) : (AppColors.primary, Colors.white, AppColors.primary))
        : (AppColors.surface, AppColors.text, AppColors.border);
    return Material(
      color: bg,
      shape: StadiumBorder(side: BorderSide(color: border)),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 10),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[Icon(icon, size: 16, color: fg), const SizedBox(width: 4)],
              if (icon == null && t != null) ...[
                Icon(selected ? Icons.check_rounded : Icons.circle, size: selected ? 16 : 9, color: t.strong),
                const SizedBox(width: 6),
              ],
              Text(label, style: TextStyle(color: fg, fontWeight: FontWeight.w600, fontSize: 14)),
            ],
          ),
        ),
      ),
    );
  }
}

/// Asks for a short piece of text (new event, new tag…).
Future<String?> askText(BuildContext context, {required String title, String? hint, String? initial}) {
  final c = TextEditingController(text: initial);
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: TextField(
        controller: c,
        autofocus: true,
        textCapitalization: TextCapitalization.sentences,
        decoration: InputDecoration(hintText: hint),
        onSubmitted: (v) => Navigator.pop(ctx, v.trim()),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        TextButton(onPressed: () => Navigator.pop(ctx, c.text.trim()), child: const Text('OK')),
      ],
    ),
  );
}
