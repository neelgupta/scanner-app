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

void snack(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message), duration: const Duration(seconds: 5)));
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
  const SectionHeader(this.title, {super.key, this.action, this.onAction, this.icon});
  final String title;
  final String? action;
  final VoidCallback? onAction;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 22, bottom: 10),
      child: Row(
        children: [
          if (icon != null) ...[Icon(icon, size: 18, color: AppColors.navy), const SizedBox(width: 6)],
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
  const PillChip(this.label, {super.key, required this.selected, required this.onTap, this.hot = false, this.icon});
  final String label;
  final bool selected;
  final VoidCallback onTap;
  final bool hot;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final (bg, fg, border) = selected
        ? (hot ? (AppColors.hotSoft, AppColors.hot, const Color(0xFFF2C14E)) : (AppColors.primary, Colors.white, AppColors.primary))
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
