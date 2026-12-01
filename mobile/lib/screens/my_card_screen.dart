import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../api.dart';
import '../app_state.dart';
import '../my_card.dart';
import '../theme.dart';
import '../ui.dart';

/// "My card": your details as a QR code and link. Scanning it opens a contact page with Save contact.
class MyCardScreen extends StatefulWidget {
  const MyCardScreen({super.key});

  @override
  State<MyCardScreen> createState() => _MyCardScreenState();
}

class _MyCardScreenState extends State<MyCardScreen> {
  String? _server;

  @override
  void initState() {
    super.initState();
    ServerConfig.url().then((u) {
      if (mounted) setState(() => _server = u);
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (AppScope.read(context).myCard == null) _edit();
    });
  }

  Future<void> _edit() async {
    final s = AppScope.read(context);
    final card = await showModalBottomSheet<MyCardInfo>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _EditMyCard(initial: s.myCard ?? MyCardInfo(name: s.session.displayName)),
    );
    if (card != null) await s.setMyCard(card);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final card = s.myCard;
    final link = card == null || (_server ?? '').isEmpty ? null : card.link(_server!);

    return Scaffold(
      appBar: AppBar(
        actions: [
          if (card != null) TextButton.icon(onPressed: _edit, icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Edit')),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        children: [
          Text('My card', style: theme.textTheme.headlineMedium),
          const SizedBox(height: 4),
          Text('No paper. They scan your QR, your details land on their phone.',
              style: theme.textTheme.bodySmall?.copyWith(fontSize: 14)),
          const SizedBox(height: 16),
          if (card == null)
            Panel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Add your details to create your card.'),
                  const SizedBox(height: 12),
                  FilledButton(onPressed: _edit, child: const Text('Set up my card')),
                ],
              ),
            )
          else ...[
            Container(
              decoration: BoxDecoration(color: AppColors.navy, borderRadius: BorderRadius.circular(22)),
              clipBehavior: Clip.antiAlias,
              child: Stack(
                children: [
                  Positioned(
                    left: -50,
                    bottom: -50,
                    child: Container(
                      width: 150,
                      height: 150,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(color: const Color(0xFF223154), width: 18),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 52,
                              height: 52,
                              alignment: Alignment.center,
                              decoration: const BoxDecoration(color: AppColors.primary, shape: BoxShape.circle),
                              child: Text(
                                card.name.split(RegExp(r'\s+')).take(2).map((w) => w.isEmpty ? '' : w[0].toUpperCase()).join(),
                                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 19),
                              ),
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(card.name,
                                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 19)),
                                  if (card.roleLine.isNotEmpty)
                                    Text(card.roleLine, style: const TextStyle(color: Color(0xFFC5CDE0), fontSize: 13.5)),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 20),
                        if (link != null)
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
                            child: QrImageView(
                              data: link,
                              size: 210,
                              padding: EdgeInsets.zero,
                              backgroundColor: Colors.white,
                              eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: AppColors.navy),
                              dataModuleStyle: const QrDataModuleStyle(
                                dataModuleShape: QrDataModuleShape.square,
                                color: AppColors.navy,
                              ),
                            ),
                          )
                        else
                          const Padding(
                            padding: EdgeInsets.all(24),
                            child: Text('Set the server address first.', style: TextStyle(color: Colors.white)),
                          ),
                        const SizedBox(height: 14),
                        const Text(
                          'Scanning opens your contact page with a Save contact button',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Color(0xFFC5CDE0), fontSize: 13),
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
                    onPressed: link == null
                        ? null
                        : () => openLink(context, Uri.parse('https://wa.me/?text=${Uri.encodeComponent('My contact card: $link')}')),
                    icon: const Icon(Icons.chat_outlined, size: 20),
                    label: const Text('Send on WhatsApp'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: link == null
                        ? null
                        : () async {
                            await Clipboard.setData(ClipboardData(text: link));
                            if (context.mounted) snack(context, 'Link copied.');
                          },
                    icon: const Icon(Icons.link, size: 20),
                    label: const Text('Copy link'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Panel(
              child: Row(
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(color: AppColors.primarySoft, borderRadius: BorderRadius.circular(12)),
                    child: const Icon(Icons.swap_horiz, color: AppColors.primary),
                  ),
                  const SizedBox(width: 12),
                  const Expanded(
                    child: Text.rich(
                      TextSpan(children: [
                        TextSpan(text: 'Tip: ', style: TextStyle(fontWeight: FontWeight.w700)),
                        TextSpan(text: 'when they share their card back, scan it to add them to your contacts too.'),
                      ]),
                      style: TextStyle(fontSize: 14, height: 1.35),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _EditMyCard extends StatefulWidget {
  const _EditMyCard({required this.initial});
  final MyCardInfo initial;

  @override
  State<_EditMyCard> createState() => _EditMyCardState();
}

class _EditMyCardState extends State<_EditMyCard> {
  late final _name = TextEditingController(text: widget.initial.name);
  late final _title = TextEditingController(text: widget.initial.title);
  late final _company = TextEditingController(text: widget.initial.company);
  late final _phone = TextEditingController(text: widget.initial.phone);
  late final _email = TextEditingController(text: widget.initial.email);
  late final _website = TextEditingController(text: widget.initial.website);

  @override
  void dispose() {
    for (final c in [_name, _title, _company, _phone, _email, _website]) {
      c.dispose();
    }
    super.dispose();
  }

  Widget _field(TextEditingController c, String label, [TextInputType type = TextInputType.text]) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextField(
          controller: c,
          keyboardType: type,
          textCapitalization: type == TextInputType.text ? TextCapitalization.words : TextCapitalization.none,
          decoration: InputDecoration(labelText: label),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('My card', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
            const SizedBox(height: 4),
            const Text('This is what people see when they scan your QR.', style: TextStyle(color: AppColors.muted)),
            const SizedBox(height: 16),
            _field(_name, 'Full name'),
            _field(_title, 'Job title'),
            _field(_company, 'Company'),
            _field(_phone, 'Mobile (with country code, e.g. +91…)', TextInputType.phone),
            _field(_email, 'Email', TextInputType.emailAddress),
            _field(_website, 'Website', TextInputType.url),
            FilledButton(
              onPressed: () {
                if (_name.text.trim().isEmpty) return;
                Navigator.pop(
                  context,
                  MyCardInfo(
                    name: _name.text.trim(),
                    title: _title.text,
                    company: _company.text,
                    phone: _phone.text,
                    email: _email.text,
                    website: _website.text,
                  ),
                );
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
  }
}
