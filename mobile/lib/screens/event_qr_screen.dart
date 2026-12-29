import '../app_icons.dart';
import 'package:flutter/services.dart';
import 'package:font_awesome_flutter/font_awesome_flutter.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../api.dart';
import '../app_state.dart';
import '../theme.dart';
import '../ui.dart';
import 'event_form_screen.dart';
import 'event_responses_screen.dart';

/// The event's QR code: visitors scan it and fill in the form on their own phone.
class EventQrScreen extends StatefulWidget {
  const EventQrScreen({super.key, required this.event});
  final String event;

  @override
  State<EventQrScreen> createState() => _EventQrScreenState();
}

class _EventQrScreenState extends State<EventQrScreen> {
  String? _server;

  @override
  void initState() {
    super.initState();
    ServerConfig.url().then((u) {
      if (mounted) setState(() => _server = u);
    });
  }

  Future<void> _share(String link) async {
    final text = 'Share your details for ${widget.event}: $link';
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const FaIcon(FontAwesomeIcons.whatsapp),
              title: const Text('Send on WhatsApp'),
              onTap: () {
                Navigator.pop(c);
                openLink(context, Uri.parse('https://wa.me/?text=${Uri.encodeComponent(text)}'));
              },
            ),
            ListTile(
              leading: const Icon(AppIcons.link),
              title: const Text('Copy link'),
              subtitle: Text(link, maxLines: 1, overflow: TextOverflow.ellipsis),
              onTap: () async {
                Navigator.pop(c);
                await Clipboard.setData(ClipboardData(text: link));
                if (mounted) snack(context, 'Link copied.');
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final form = s.formFor(widget.event);
    final link = form == null || (_server ?? '').isEmpty ? null : '$_server/e/${form.formId}';
    final initials = widget.event.length < 2 ? widget.event : widget.event.substring(0, 2);

    return Scaffold(
      appBar: PageHeader(
        'Event QR',
        actions: [
          CircleButton(
            icon: AppIcons.pencil,
            tooltip: 'Edit fields',
            color: AppColors.primary,
            onPressed: () => openPage<void>(context, EventFormScreen(event: widget.event)),
          ),
        ],
      ),
      body: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 24)),
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(22),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  color: AppColors.primary,
                  padding: const EdgeInsets.fromLTRB(20, 22, 20, 18),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(widget.event,
                                style: const TextStyle(
                                    fontFamily: headingFont, color: Colors.white, fontWeight: FontWeight.w700, fontSize: 23)),
                            Text('Share your details with ${s.session.displayName}',
                                style: const TextStyle(color: Color(0xFFEDE9FF), fontSize: 13)),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      CircleAvatar(
                        radius: 27,
                        backgroundColor: AppColors.lime,
                        child: Text(initials.toUpperCase(),
                            style: const TextStyle(color: AppColors.navy, fontWeight: FontWeight.w700)),
                      ),
                    ],
                  ),
                ),
                Container(
                  color: AppColors.navy,
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    children: [
                      if (link != null)
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                          child: QrImageView(
                            data: link,
                            size: 210,
                            padding: EdgeInsets.zero,
                            backgroundColor: Colors.white,
                            eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: AppColors.navy),
                            dataModuleStyle: const QrDataModuleStyle(
                                dataModuleShape: QrDataModuleShape.square, color: AppColors.navy),
                          ),
                        )
                      else
                        const Padding(
                          padding: EdgeInsets.all(24),
                          child: Text("This event has no form yet.", style: TextStyle(color: Colors.white)),
                        ),
                      const SizedBox(height: 14),
                      const Text('Scan to fill your details',
                          style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 15)),
                      const SizedBox(height: 2),
                      const Text('Opens a short form in your browser',
                          style: TextStyle(color: Color(0xFFAEADB6), fontSize: 12)),
                      const SizedBox(height: 14),
                      Container(
                        width: double.infinity,
                        alignment: Alignment.center,
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        decoration: BoxDecoration(color: AppColors.lime, borderRadius: BorderRadius.circular(99)),
                        child: const Text('SCAN · SAVE · CONNECT · FOLLOW UP',
                            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700)),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: form == null ? null : () => openPage<void>(context, EventResponsesScreen(event: widget.event)),
                  icon: const Icon(AppIcons.messagesSquare, size: 19),
                  label: const Text('Responses'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: link == null ? null : () => _share(link),
                  icon: const Icon(AppIcons.share2, size: 19),
                  label: const Text('Share QR'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          const Panel(
            child: Row(
              children: [
                CircleAvatar(
                  radius: 18,
                  backgroundColor: AppColors.primarySoft,
                  child: Icon(AppIcons.share2, size: 18, color: AppColors.primary),
                ),
                SizedBox(width: 12),
                Expanded(child: Text('Every form they send appears in Responses.', style: TextStyle(fontSize: 13))),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
