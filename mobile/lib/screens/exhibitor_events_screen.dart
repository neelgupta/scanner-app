import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_icons.dart';
import '../app_state.dart';
import '../theme.dart';
import '../ui.dart';
import 'event_form_screen.dart';
import 'event_qr_screen.dart';
import 'event_responses_screen.dart';

/// Profile > Exhibitor: the user's events. Tapping one shows its QR code, or with [responses] what visitors sent
/// through it. An event with no QR form yet has its fields chosen first.
class ExhibitorEventsScreen extends StatefulWidget {
  const ExhibitorEventsScreen({super.key, this.responses = false});
  final bool responses;

  @override
  State<ExhibitorEventsScreen> createState() => _ExhibitorEventsScreenState();
}

class _ExhibitorEventsScreenState extends State<ExhibitorEventsScreen> {
  @override
  void initState() {
    super.initState();
    // For new events and response counts.
    AppScope.read(context).syncEvents();
  }

  void _open(String event, EventForm? form) => openPage<void>(
        context,
        form == null
            ? EventFormScreen(event: event)
            : widget.responses
                ? EventResponsesScreen(event: event)
                : EventQrScreen(event: event),
      );

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    Widget event(String name) {
      final form = s.formFor(name);
      return Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Panel(
          padding: EdgeInsets.zero,
          child: Material(
            type: MaterialType.transparency,
            child: ListTile(
              onTap: () => _open(name, form),
              leading: CircleAvatar(
                radius: 18,
                backgroundColor: AppColors.primary.withValues(alpha: 0.1),
                child: Icon(widget.responses ? AppIcons.receiptText : AppIcons.qrCode, size: 18, color: AppColors.primary),
              ),
              title: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14)),
              subtitle: Text(
                form == null
                    ? 'No QR form yet. Tap to set it up.'
                    : '${form.responses} ${form.responses == 1 ? 'response' : 'responses'} from QR',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              trailing: const Icon(AppIcons.chevronRight, size: 16, color: AppColors.muted),
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: PageHeader(widget.responses ? 'Responses' : 'QR code', subtitle: 'Choose an event'),
      body: RefreshIndicator(
        onRefresh: s.syncEvents,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 24)),
          children: [
            if (s.events.isEmpty)
              const Padding(
                padding: EdgeInsets.all(40),
                child: Text('No events yet. Create one to get its QR code.',
                    textAlign: TextAlign.center, style: TextStyle(color: AppColors.muted)),
              )
            else
              for (final e in s.events) event(e),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: AppColors.primarySoft, foregroundColor: AppColors.primary),
              onPressed: () => openPage<void>(context, const EventFormScreen()),
              icon: const Icon(AppIcons.plus),
              label: const Text('New event'),
            ),
          ],
        ),
      ),
    );
  }
}
