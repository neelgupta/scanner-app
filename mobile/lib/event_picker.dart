/// "Saving to": the event (conference, expo…) new cards are saved under, chosen on the Scan screen or in the Chat.
/// The choice is shared: picking one in either place applies to both. Each card keeps the event it was sent with
/// (its Event column in the Sheet).
library;

import 'app_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'app_state.dart';
import 'screens/event_form_screen.dart';
import 'screens/event_qr_screen.dart';
import 'screens/event_responses_screen.dart';
import 'theme.dart';
import 'ui.dart';

/// Lets the user pick the event for new cards: a recent one, a new one, or none. With [dropdown], a menu opens just
/// under the widget [context] belongs to (the Chat's header button); otherwise a sheet from the bottom.
Future<void> chooseEvent(BuildContext context) async {
  final s = AppScope.read(context);
  final picked = await showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (c) {
      // One choice: its name and a tick when chosen. Every event has its QR code, and one with a visitor form its
      // responses. Holding an event renames or deletes it.
      Widget choice(String value, IconData? icon, String label, bool on) {
        final form = value.isEmpty ? null : s.formFor(value);
        // White pills inside the card: "Show QR", "Responses ›".
        Widget pill(String text, String result, {IconData? before, IconData? after}) => Expanded(
              child: OutlinedButton(
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size(0, 34),
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 12.5, fontWeight: FontWeight.w600),
                ),
                onPressed: () => Navigator.pop(c, result),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    if (before != null) ...[Icon(before, size: 16), const SizedBox(width: 6)],
                    Flexible(child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis)),
                    if (after != null) ...[const SizedBox(width: 4), Icon(after, size: 16)],
                  ],
                ),
              ),
            );
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Material(
            elevation: cardElevation,
            shadowColor: cardShadow,
            color: on ? Color.alphaBlend(AppColors.primarySoft.withValues(alpha: 0.6), AppColors.surface) : AppColors.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
              side: BorderSide(color: on ? AppColors.primary : AppColors.border),
            ),
            clipBehavior: Clip.antiAlias,
            child: Builder(
              builder: (card) => InkWell(
                onTap: () => Navigator.pop(c, value),
                onLongPress: value.isEmpty ? null : () => _eventMenu(c, card, value),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          if (icon != null) ...[Icon(icon, color: AppColors.primary, size: 18), const SizedBox(width: 8)],
                          // Takes all the width left, so the circle is at the card's right edge.
                          Expanded(
                            child: Row(
                              children: [
                                Flexible(
                                    child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14))),
                                if (form != null) ...[
                                  const SizedBox(width: 8),
                                  Text('${form.responses} ${form.responses == 1 ? 'response' : 'responses'} from QR',
                                      style: Theme.of(c).textTheme.bodySmall?.copyWith(fontSize: 11.5)),
                                ],
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          Icon(on ? Icons.check_circle_rounded : Icons.circle_outlined,
                              color: on ? AppColors.primary : AppColors.border, size: 20),
                        ],
                      ),
                      if (value.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            pill('Show QR', '$_qr$value', before: AppIcons.qrCode),
                            if (form != null) ...[
                              const SizedBox(width: 10),
                              pill('Responses', '$_responses$value', after: AppIcons.chevronRight),
                            ],
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      }

      return SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.75),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
            children: [
              Text('Save new cards to', style: Theme.of(c).textTheme.titleMedium),
              const SizedBox(height: 2),
              Text('Cards you scan next go into this event.', style: Theme.of(c).textTheme.bodySmall),
              const SizedBox(height: 12),
              for (final e in s.events) choice(e, null, e, e == s.currentEvent),
              choice('', AppIcons.calendar, 'No event', s.currentEvent == null),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: AppColors.primarySoft, foregroundColor: AppColors.primary),
                onPressed: () => Navigator.pop(c, '\u0000new'),
                icon: const Icon(AppIcons.plus),
                label: const Text('New event'),
              ),
            ],
          ),
        ),
      );
    },
  );
  if (picked == null || !context.mounted) return;
  if (picked.startsWith(_edit)) return _rename(context, s, picked.substring(_edit.length));
  if (picked.startsWith(_delete)) return _remove(context, s, picked.substring(_delete.length));
  if (picked.startsWith(_qr)) {
    final event = picked.substring(_qr.length);
    // No form yet: its fields are chosen first.
    return openPage<void>(context, s.formFor(event) == null ? EventFormScreen(event: event) : EventQrScreen(event: event));
  }
  if (picked.startsWith(_responses)) {
    return openPage<void>(context, EventResponsesScreen(event: picked.substring(_responses.length)));
  }
  if (picked == '\u0000new') {
    return openPage<void>(context, const EventFormScreen());
  } else {
    if (picked == (s.currentEvent ?? '')) return; // the one already chosen: nothing changed
    await s.setEvent(picked);
    if (!context.mounted) return;
    picked.isEmpty
        ? snack(context, 'New cards will be saved with no event.', kind: Toast.info)
        : snack(context, 'New cards will be saved to "$picked".', kind: Toast.success);
  }
}

const _qr = '\u0000qr:';
const _responses = '\u0000responses:';
const _edit = '\u0000edit:';
const _delete = '\u0000delete:';

/// Holding an event in the list: "Rename" or "Delete", by its card. Closes the list with what to do, and
/// [chooseEvent] does it.
Future<void> _eventMenu(BuildContext sheet, BuildContext card, String event) async {
  final box = card.findRenderObject()! as RenderBox;
  final overlay = Navigator.of(sheet).overlay!.context.findRenderObject()! as RenderBox;
  PopupMenuItem<String> item(IconData icon, String label, String value, [Color color = AppColors.text]) => PopupMenuItem(
        value: value,
        child: Row(
          children: [
            Icon(icon, color: color, size: 20),
            const SizedBox(width: 10),
            Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w600)),
          ],
        ),
      );
  final picked = await showMenu<String>(
    context: sheet,
    position: RelativeRect.fromRect(box.localToGlobal(box.size.center(Offset.zero), ancestor: overlay) & Size.zero, Offset.zero & overlay.size),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    items: [
      item(AppIcons.pencil, 'Rename', '$_edit$event'),
      item(AppIcons.trash2, 'Delete', '$_delete$event', const Color(0xFFDC2626)),
    ],
  );
  if (picked != null && sheet.mounted) Navigator.pop(sheet, picked);
}

Future<void> _rename(BuildContext context, AppState s, String event) async {
  final name = (await askText(context, title: 'Rename event', initial: event))?.trim();
  if (name == null || name.isEmpty || name == event || !context.mounted) return;
  final count = s.contacts.where((c) => c.event?.trim() == event).length;
  // The cards saved under it are renamed too, one by one (Sheet and server): shown while it runs.
  final done = _busy(context, count == 0 ? 'Renaming…' : 'Renaming the event on $count ${count == 1 ? 'card' : 'cards'}…');
  try {
    final n = await s.renameEvent(event, name);
    done();
    if (context.mounted) {
      snack(
        context,
        'Event renamed to "$name"${n > 0 ? ' on $n ${n == 1 ? 'card' : 'cards'}' : ''}.',
        kind: Toast.success,
      );
    }
  } catch (e) {
    done();
    if (context.mounted) await showError(context, "Couldn't rename the event", e);
  }
}

Future<void> _remove(BuildContext context, AppState s, String event) async {
  final count = s.contacts.where((c) => c.event?.trim() == event).length;
  final ok = await confirm(
    context,
    title: 'Delete "$event"?',
    message: [
      'It comes off your list of events.',
      if (s.formFor(event) != null) 'Its QR form stops working and its responses are deleted.',
      if (count > 0) 'The $count ${count == 1 ? 'card' : 'cards'} saved under it keep${count == 1 ? 's' : ''} it.',
      if (event == s.currentEvent) 'New cards will be saved with no event until you choose one.',
    ].join(' '),
    confirmLabel: 'Delete',
    danger: true,
    icon: AppIcons.trash2,
  );
  if (!ok || !context.mounted) return;
  try {
    await s.deleteEvent(event);
    if (context.mounted) snack(context, 'Event "$event" deleted.', kind: Toast.success);
  } catch (e) {
    if (context.mounted) await showError(context, "Couldn't delete the event", e);
  }
}

/// A dialog with a spinner and [text] that can't be closed; the returned function closes it.
VoidCallback _busy(BuildContext context, String text) {
  final nav = Navigator.of(context, rootNavigator: true);
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    useRootNavigator: true,
    builder: (_) => PopScope(
      canPop: false,
      child: AlertDialog(
        content: Row(
          children: [
            const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)),
            const SizedBox(width: 16),
            Expanded(child: Text(text)),
          ],
        ),
      ),
    ),
  );
  return nav.pop;
}
