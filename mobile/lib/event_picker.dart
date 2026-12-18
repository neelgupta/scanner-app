/// "Saving to": the event (conference, expo…) new cards are saved under, chosen on the Scan screen or in the Chat.
/// The choice is shared: picking one in either place applies to both. Each card keeps the event it was sent with
/// (its Event column in the Sheet).
library;

import 'package:material_ui/material_ui.dart';

import 'app_state.dart';
import 'theme.dart';
import 'ui.dart';

/// Lets the user pick the event for new cards: a recent one, a new one, or none. With [dropdown], a menu opens just
/// under the widget [context] belongs to (the Chat's header button); otherwise a sheet from the bottom.
Future<void> chooseEvent(BuildContext context, {bool dropdown = false}) async {
  final s = AppScope.read(context);
  final picked = dropdown ? await _dropdown(context, s) : await showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (c) => SafeArea(
      child: ListView(
        shrinkWrap: true,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text('Save new cards to', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
          ),
          ListTile(
            leading: const Icon(Icons.add),
            title: const Text('New event…'),
            onTap: () => Navigator.pop(c, '\u0000new'),
          ),
          ListTile(
            leading: const Icon(Icons.block),
            title: const Text('No event'),
            selected: s.currentEvent == null,
            onTap: () => Navigator.pop(c, ''),
          ),
          for (final e in s.events)
            ListTile(
              leading: const Icon(Icons.event_outlined),
              title: Text(e),
              selected: e == s.currentEvent,
              onTap: () => Navigator.pop(c, e),
              trailing: _EditDelete(e),
            ),
        ],
      ),
    ),
  );
  if (picked == null || !context.mounted) return;
  if (picked.startsWith(_edit)) return _rename(context, s, picked.substring(_edit.length));
  if (picked.startsWith(_delete)) return _remove(context, s, picked.substring(_delete.length));
  if (picked == '\u0000new') {
    final name = (await askText(context, title: 'Event name', hint: 'e.g. Solar Expo 2026 · Dec 1–2'))?.trim();
    if (name == null || name.isEmpty) return;
    await s.setEvent(name);
    if (context.mounted) snack(context, 'Event "$name" added. New cards are saved to it.', kind: Toast.success);
  } else {
    if (picked == (s.currentEvent ?? '')) return; // the one already chosen: nothing changed
    await s.setEvent(picked);
    if (!context.mounted) return;
    picked.isEmpty
        ? snack(context, 'New cards will be saved with no event.', kind: Toast.info)
        : snack(context, 'New cards will be saved to "$picked".', kind: Toast.success);
  }
}

/// The event choices as a menu under the tapped widget, right-aligned with it.
Future<String?> _dropdown(BuildContext context, AppState s) {
  final box = context.findRenderObject()! as RenderBox;
  final overlay = Overlay.of(context).context.findRenderObject()! as RenderBox;
  final rect = Rect.fromPoints(
    box.localToGlobal(Offset.zero, ancestor: overlay),
    box.localToGlobal(box.size.bottomRight(Offset.zero), ancestor: overlay),
  );
  PopupMenuItem<String> item(String value, IconData icon, String label, {bool selected = false, bool event = false}) =>
      PopupMenuItem(
        value: value,
        padding: EdgeInsets.fromLTRB(16, 0, event ? 4 : 16, 0),
        child: Row(
          children: [
            Icon(icon, size: 20, color: selected ? AppColors.primary : AppColors.muted),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: selected ? AppColors.primary : null,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ),
            if (selected) ...[const SizedBox(width: 6), const Icon(Icons.check_rounded, size: 18, color: AppColors.primary)],
            if (event) _EditDelete(value),
          ],
        ),
      );
  return showMenu<String>(
    context: context,
    // Just under the button, its right edge lined up with the button's.
    position: RelativeRect.fromLTRB(rect.left, rect.bottom + 6, overlay.size.width - rect.right, 0),
    constraints: BoxConstraints(minWidth: 260, maxWidth: 320, maxHeight: MediaQuery.sizeOf(context).height * 0.6),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    items: [
      for (final e in s.events) item(e, Icons.event_outlined, e, selected: e == s.currentEvent, event: true),
      item('', Icons.block, 'No event', selected: s.currentEvent == null),
      const PopupMenuDivider(),
      item('\u0000new', Icons.add, 'New event…'),
    ],
  );
}

const _edit = '\u0000edit:';
const _delete = '\u0000delete:';

/// Pencil and bin beside an event in the list: close the list with what to do, and [chooseEvent] does it.
class _EditDelete extends StatelessWidget {
  const _EditDelete(this.event);
  final String event;

  @override
  Widget build(BuildContext context) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          IconButton(
            visualDensity: VisualDensity.compact,
            tooltip: 'Rename',
            icon: const Icon(Icons.edit_outlined, size: 20, color: AppColors.muted),
            onPressed: () => Navigator.pop(context, '$_edit$event'),
          ),
          IconButton(
            visualDensity: VisualDensity.compact,
            tooltip: 'Delete',
            icon: const Icon(Icons.delete_outline_rounded, size: 20, color: Color(0xFFDC2626)),
            onPressed: () => Navigator.pop(context, '$_delete$event'),
          ),
        ],
      );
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
      if (count > 0) 'The $count ${count == 1 ? 'card' : 'cards'} saved under it keep${count == 1 ? 's' : ''} it.',
      if (event == s.currentEvent) 'New cards will be saved with no event until you choose one.',
    ].join(' '),
    confirmLabel: 'Delete',
    danger: true,
    icon: Icons.delete_outline_rounded,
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
