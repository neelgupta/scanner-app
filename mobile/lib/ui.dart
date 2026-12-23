/// Small helpers shared by the screens.
library;

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'app_state.dart';
import 'theme.dart';
import 'activity.dart';

/// Opens a full screen that can still reach the AppState.
/// The keyboard is closed first, and stays closed on coming back: Flutter would otherwise put the focus back in the
/// text box that had it (the Chat's note box), which opens the keyboard again.
Future<T?> openPage<T>(BuildContext context, Widget page) async {
  final state = AppScope.read(context);
  FocusManager.instance.primaryFocus?.unfocus();
  Activity.screen(Activity.nameOf(page));
  final result = await Navigator.of(context).push<T>(MaterialPageRoute(builder: (_) => AppScope(state: state, child: page)));
  FocusManager.instance.primaryFocus?.unfocus();
  Activity.back();
  return result;
}

/// A page's scroll padding plus the phone's navigation bar (gesture bar or ◀ ● ■ buttons) at the bottom. A list with
/// its own padding doesn't add it by itself, so its last rows would end up behind the bar.
EdgeInsets withNavBar(BuildContext context, EdgeInsets padding) =>
    padding.copyWith(bottom: padding.bottom + MediaQuery.paddingOf(context).bottom);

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
  // For User activity: following up with a contact (WhatsApp to a number, or a call).
  if (ok && uri.host == 'wa.me' && uri.path.length > 1) Activity.action('whatsapp_opened');
  if (ok && uri.scheme == 'tel') Activity.action('called');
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

/// A web address as typed on a card ("www.x.com", "x.com/in/y") → https link; null if it isn't one.
Uri? webUri(String v) {
  final t = v.trim();
  if (t.contains('@') || t.contains(' ') || !t.contains('.')) return null;
  final uri = Uri.tryParse(RegExp(r'^https?://', caseSensitive: false).hasMatch(t) ? t : 'https://$t');
  return uri != null && uri.host.contains('.') ? uri : null;
}

/// An address on Google Maps.
Uri mapsUri(String where) => Uri.parse('https://www.google.com/maps/search/?api=1&query=${Uri.encodeQueryComponent(where)}');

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

/// A yes/no question with two equal buttons side by side: Cancel (outlined) and the action (filled; red when
/// it deletes something). Returns true when the action was chosen.
Future<bool> confirm(
  BuildContext context, {
  required String title,
  required String message,
  required String confirmLabel,
  String cancelLabel = 'Cancel',
  bool danger = false,
  IconData? icon,
}) async {
  const red = Color(0xFFDC2626);
  final ok = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      icon: icon == null ? null : Icon(icon, color: danger ? red : AppColors.primary),
      title: Text(title),
      content: Text(message),
      actionsPadding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
      // Two half-width buttons: little side padding, and the label shrinks rather than wrapping or being cut
      // ("Disconnect" didn't fit on narrow phones).
      actions: [
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48), padding: const EdgeInsets.symmetric(horizontal: 10)),
                onPressed: () => Navigator.pop(c, false),
                child: FittedBox(fit: BoxFit.scaleDown, child: Text(cancelLabel, maxLines: 1)),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: FilledButton(
                style: FilledButton.styleFrom(
                  minimumSize: const Size(0, 48),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  backgroundColor: danger ? red : null,
                ),
                onPressed: () => Navigator.pop(c, true),
                child: FittedBox(fit: BoxFit.scaleDown, child: Text(confirmLabel, maxLines: 1)),
              ),
            ),
          ],
        ),
      ],
    ),
  );
  return ok == true;
}

/// A "please wait" card over a dimmed screen (it can't be dismissed) while something finishes.
/// Returns the function that closes it.
VoidCallback showBusy(BuildContext context, String message) {
  final navigator = Navigator.of(context);
  var open = true;
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (c) => PopScope(
      canPop: false,
      child: Dialog(
        insetPadding: const EdgeInsets.symmetric(horizontal: 48),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 22, 22, 22),
          child: Row(
            children: [
              const SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 3)),
              const SizedBox(width: 18),
              Expanded(child: Text(message, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5))),
            ],
          ),
        ),
      ),
    ),
  ).whenComplete(() => open = false);
  return () {
    if (open) {
      open = false;
      navigator.pop();
    }
  };
}

/// A filter choice (Contacts, Chat): white, or filled with its colour when selected.
class FilterPill extends StatelessWidget {
  const FilterPill(this.label, {super.key, required this.on, required this.onTap, this.tone, this.icon});
  final String label;
  final bool on;
  final VoidCallback onTap;

  /// The filter's colour (its icon, and the whole chip when selected). "All" stays dark.
  final Tone? tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Material(
        color: on ? (tone?.strong ?? AppColors.navy) : AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(color: on ? (tone?.strong ?? AppColors.navy) : AppColors.border),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 16, color: on ? Colors.white : (tone?.strong ?? AppColors.text)),
                  const SizedBox(width: 5),
                ],
                Text(label,
                    style: TextStyle(color: on ? Colors.white : AppColors.text, fontWeight: FontWeight.w600, fontSize: 14)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Under the search box: "Search with AI" for the text typed, or what the AI search is showing (with ✕ to go back to
/// the plain search).
class AiSearchRow extends StatelessWidget {
  const AiSearchRow({
    super.key,
    required this.on,
    required this.busy,
    required this.label,
    required this.count,
    required this.query,
    required this.onAsk,
    required this.onOff,
  });
  final bool on;
  final bool busy;
  final String? label;
  final int count;
  final String query;
  final VoidCallback onAsk;
  final VoidCallback onOff;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Material(
        color: AppColors.primarySoft,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: on || busy ? null : onAsk,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
            child: Row(
              children: [
                busy
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.auto_awesome, size: 18, color: AppColors.primary),
                const SizedBox(width: 10),
                Expanded(
                  child: Text.rich(
                    on
                        ? TextSpan(children: [
                            TextSpan(text: label, style: const TextStyle(fontWeight: FontWeight.w800)),
                            TextSpan(
                              text: '  ·  $count found by AI',
                              style: const TextStyle(color: AppColors.muted, fontWeight: FontWeight.w500),
                            ),
                          ])
                        : TextSpan(children: [
                            TextSpan(
                              text: busy ? 'Searching with AI…' : 'Search with AI  ',
                              style: const TextStyle(fontWeight: FontWeight.w800),
                            ),
                            if (!busy)
                              TextSpan(
                                text: '"$query"',
                                style: const TextStyle(color: AppColors.muted, fontWeight: FontWeight.w500),
                              ),
                          ]),
                    style: const TextStyle(color: AppColors.primary, fontSize: 13.5),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (on)
                  IconButton(
                    tooltip: 'Back to the plain search',
                    visualDensity: VisualDensity.compact,
                    icon: const Icon(Icons.close, size: 18, color: AppColors.primary),
                    onPressed: onOff,
                  )
                else
                  const SizedBox(width: 8),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The clock picker. Use this, not showTimePicker: with the phone's font set smaller than normal, its keyboard entry
/// is sized under its own minimum height and shows an error screen, so text in it is never drawn below normal size.
Future<TimeOfDay?> pickTime(BuildContext context, TimeOfDay initialTime) => showTimePicker(
      context: context,
      initialTime: initialTime,
      builder: (context, child) => MediaQuery.withClampedTextScaling(minScaleFactor: 1, child: child!),
    );
