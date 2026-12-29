import '../brand_icon.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../theme.dart';
import '../ui.dart';

/// What visitors sent through an event's QR form, newest first. Pull down to check for new ones.
class EventResponsesScreen extends StatefulWidget {
  const EventResponsesScreen({super.key, required this.event});
  final String event;

  @override
  State<EventResponsesScreen> createState() => _EventResponsesScreenState();
}

class _EventResponsesScreenState extends State<EventResponsesScreen> {
  List<FormResponse>? _responses;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await Api.eventResponses(AppScope.read(context).session, widget.event);
      if (mounted) setState(() => (_responses = r, _error = null));
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final responses = _responses;
    return Scaffold(
      appBar: PageHeader('Responses', subtitle: widget.event),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 24)),
          children: [
            if (_error != null)
              Panel(child: Text(_error!))
            else if (responses == null)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else if (responses.isEmpty)
              const Padding(
                padding: EdgeInsets.all(40),
                child: Text('No responses yet. Show your event QR to visitors.',
                    textAlign: TextAlign.center, style: TextStyle(color: AppColors.muted)),
              )
            else
              for (final r in responses) Padding(padding: const EdgeInsets.only(bottom: 10), child: _Response(r)),
          ],
        ),
      ),
    );
  }
}

class _Response extends StatelessWidget {
  const _Response(this.response);
  final FormResponse response;

  Widget _action(String tip, Widget icon, Color color, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(left: 8),
        child: IconButton(
          tooltip: tip,
          style: IconButton.styleFrom(backgroundColor: color, fixedSize: const Size(38, 38)),
          onPressed: onTap,
          icon: icon,
        ),
      );

  String? _first(String type) => response.answers.where((a) => a.type == type).firstOrNull?.value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final phone = _first('phone');
    final email = _first('email');
    final at = response.created;
    return Panel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('${longDate(at)}, ${TimeOfDay.fromDateTime(at).format(context)}', style: theme.textTheme.bodySmall),
          for (final a in response.answers) ...[
            const SizedBox(height: 8),
            Text(a.label, style: theme.textTheme.bodySmall),
            SelectableText(a.value, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
          ],
          if (phone != null || email != null) ...[
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                if (phone != null) ...[
                  _action('Call', const BrandIcon.call(), callTone.soft, () => openLink(context, phoneUri(phone))),
                  _action(
                    'WhatsApp',
                    const BrandIcon.whatsapp(),
                    whatsappTone.soft,
                    // Ten digits is an Indian number typed without the country code.
                    () => openLink(
                        context, whatsappUri(whatsappNumber(phone).length == 10 ? '91${whatsappNumber(phone)}' : phone)),
                  ),
                ],
                if (email != null)
                  _action('Email', const BrandIcon.gmail(size: 17), emailTone.soft, () => openLink(context, emailUri(email))),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
