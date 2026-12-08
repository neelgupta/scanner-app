/// "Saving to": the event (conference, expo…) new cards are saved under, chosen on the Scan screen or in the Chat.
/// The choice is shared: picking one in either place applies to both. Each card keeps the event it was sent with
/// (its Event column in the Sheet).
library;

import 'package:material_ui/material_ui.dart';

import 'app_state.dart';
import 'ui.dart';

/// Lets the user pick the event for new cards: a recent one, a new one, or none.
Future<void> chooseEvent(BuildContext context) async {
  final s = AppScope.read(context);
  final picked = await showModalBottomSheet<String>(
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
            ),
        ],
      ),
    ),
  );
  if (picked == null || !context.mounted) return;
  if (picked == '\u0000new') {
    final name = await askText(context, title: 'Event name', hint: 'e.g. Solar Expo 2026 · Dec 1–2');
    if (name != null && name.isNotEmpty) await s.setEvent(name);
  } else {
    await s.setEvent(picked);
  }
}
