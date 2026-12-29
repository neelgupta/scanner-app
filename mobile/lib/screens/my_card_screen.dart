import '../app_icons.dart';
import 'package:flutter/services.dart';
import 'package:font_awesome_flutter/font_awesome_flutter.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../api.dart';
import '../app_state.dart';
import '../my_card.dart';
import '../profile_photo.dart';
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

  /// The saved card, with anything it's missing filled in from the account (name, mobile, email).
  MyCardInfo _withAccount(AppState s) {
    final c = s.myCard;
    String? pick(String? saved, String? fromAccount) => (saved?.trim().isNotEmpty ?? false) ? saved : fromAccount;
    return MyCardInfo(
      name: pick(c?.name, s.session.displayName)!,
      title: c?.title,
      company: c?.company,
      phone: pick(c?.phone, s.session.phone),
      email: pick(c?.email, s.session.email),
      website: c?.website,
    );
  }

  Future<void> _edit() async {
    final s = AppScope.read(context);
    final card = await showModalBottomSheet<MyCardInfo>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      // SafeArea: Save stays above the phone's navigation bar.
      // The sheet is its own layer: give it the app state, which the photo (MyAvatar) reads.
      builder: (_) => AppScope(state: s, child: SafeArea(child: _EditMyCard(initial: _withAccount(s)))),
    );
    if (card == null) return;
    await s.setMyCard(card);
    if (mounted) snack(context, 'My card saved.', kind: Toast.success);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final card = s.myCard;
    final link = card == null || (_server ?? '').isEmpty ? null : card.link(_server!, username: s.session.username);

    final event = s.currentEvent;
    return Scaffold(
      appBar: PageHeader(
        'My card',
        actions: [if (card != null) CircleButton(icon: AppIcons.pencil, tooltip: 'Edit', color: AppColors.primary, onPressed: _edit)],
      ),
      body: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 24)),
        children: [
          if (card == null)
            Panel(
              child: Column(
                children: [
                  Row(
                    children: [
                      const _PhotoButton(size: 56),
                      const SizedBox(width: 14),
                      const Expanded(child: Text('Add your photo and details to create your card.')),
                    ],
                  ),
                  const SizedBox(height: 12),
                  FilledButton(onPressed: _edit, child: const Text('Set up my card')),
                ],
              ),
            )
          else ...[
            // The pass: who you are on purple, a tear line, then the QR on ink.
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
                              if (event != null)
                                Text(
                                  '${event.toUpperCase()} PASS',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(color: AppColors.lime, fontSize: 11, fontWeight: FontWeight.w700),
                                ),
                              Text(card.name,
                                  style: const TextStyle(
                                      fontFamily: headingFont, color: Colors.white, fontWeight: FontWeight.w700, fontSize: 23)),
                              Text(card.roleLine.isEmpty ? "Let's connect, no paper needed" : card.roleLine,
                                  style: const TextStyle(color: Color(0xFFEDE9FF), fontSize: 13)),
                            ],
                          ),
                        ),
                        const SizedBox(width: 12),
                        const _PhotoButton(size: 54),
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
                              size: 200,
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
                        const Text('Scan to save my contact',
                            style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 15)),
                        const SizedBox(height: 2),
                        const Text(
                          'Opens your contact page with a Save contact button',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Color(0xFFAEADB6), fontSize: 12),
                        ),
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
                    onPressed: link == null
                        ? null
                        : () => openLink(context, Uri.parse('https://wa.me/?text=${Uri.encodeComponent('My contact card: $link')}')),
                    icon: const FaIcon(FontAwesomeIcons.whatsapp, size: 18),
                    label: const Text('WhatsApp'),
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
                    icon: const Icon(AppIcons.link, size: 20),
                    label: const Text('Copy link'),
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
                  Expanded(
                    child: Text(
                      'When they share their card back, scan it to add them to your contacts.',
                      style: TextStyle(fontSize: 13, height: 1.35),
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
  final _form = GlobalKey<FormState>();
  late final _name = TextEditingController(text: widget.initial.name);
  late final _title = TextEditingController(text: widget.initial.title);
  late final _company = TextEditingController(text: widget.initial.company);
  late final _phone = TextEditingController(text: widget.initial.phone);
  late final _email = TextEditingController(text: widget.initial.email);
  late final _website = TextEditingController(text: widget.initial.website);
  bool _valid = true;

  @override
  void initState() {
    super.initState();
    // Check the saved values once, so Save is right from the start.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) setState(() => _valid = _allValid());
    });
  }

  @override
  void dispose() {
    for (final c in [_name, _title, _company, _phone, _email, _website]) {
      c.dispose();
    }
    super.dispose();
  }

  // ---------- Rules ----------

  static final _email$ = RegExp(r'^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$');
  static final _website$ = RegExp(r'^(https?://)?([A-Za-z0-9-]+\.)+[A-Za-z]{2,}(:\d+)?(/\S*)?$', caseSensitive: false);

  /// "98765 43210" → "+919876543210"; "+44 20 7946 0958" → "+442079460958"; null if it isn't a valid number.
  static String? normalizePhone(String raw) {
    final v = raw.replaceAll(' ', '');
    if (RegExp(r'^[6-9]\d{9}$').hasMatch(v)) return '+91$v';
    if (RegExp(r'^0[6-9]\d{9}$').hasMatch(v)) return '+91${v.substring(1)}';
    if (v.startsWith('+91')) return RegExp(r'^\+91[6-9]\d{9}$').hasMatch(v) ? v : null;
    if (RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(v)) return v;
    return null;
  }

  /// Most digits a phone number can have: 10 for an Indian mobile (11 with a leading 0), +91 and 10,
  /// or 15 with another country code (the international maximum). Spaces don't count.
  static int _maxDigits(String text) {
    final t = text.replaceAll(' ', '');
    if (t.startsWith('+91')) return 12;
    if (t.startsWith('+')) return 15;
    if (t.startsWith('0')) return 11;
    return 10;
  }

  /// Stops typing once the number has as many digits as it can have; "+" only at the start.
  static final _phoneInput = TextInputFormatter.withFunction((old, next) {
    final t = next.text;
    if (t.indexOf('+') > 0 || '+'.allMatches(t).length > 1) return old;
    final digits = t.replaceAll(RegExp(r'[^0-9]'), '').length;
    return digits > _maxDigits(t) ? old : next;
  });

  String? _checkName(String? v) {
    final t = v?.trim() ?? '';
    if (t.isEmpty) return 'Enter your full name.';
    if (t.length < 2) return 'Name is too short.';
    return null;
  }

  String? _checkPhone(String? v) {
    final t = v?.trim() ?? '';
    if (t.isEmpty) return null;
    if (normalizePhone(t) != null) return null;
    if (t.replaceAll(' ', '').startsWith('+91')) return 'After +91, enter the 10-digit mobile number (starts with 6–9).';
    return t.startsWith('+')
        ? 'Country code + number: 8 to 15 digits, e.g. +44 20 7946 0958.'
        : 'Enter a 10-digit mobile number starting with 6–9, or add the country code (+…).';
  }

  String? _checkEmail(String? v) {
    final t = v?.trim() ?? '';
    if (t.isEmpty) return null;
    return _email$.hasMatch(t) ? null : 'Enter a valid email, e.g. name@company.com.';
  }

  String? _checkWebsite(String? v) {
    final t = v?.trim() ?? '';
    if (t.isEmpty) return null;
    return _website$.hasMatch(t) ? null : 'Enter a valid website, e.g. company.com.';
  }

  bool _allValid() =>
      _checkName(_name.text) == null &&
      _checkPhone(_phone.text) == null &&
      _checkEmail(_email.text) == null &&
      _checkWebsite(_website.text) == null;

  void _save() {
    if (!(_form.currentState?.validate() ?? false)) return;
    final phone = _phone.text.trim();
    Navigator.pop(
      context,
      MyCardInfo(
        name: _name.text.trim(),
        title: _title.text.trim(),
        company: _company.text.trim(),
        phone: phone.isEmpty ? null : normalizePhone(phone),
        email: _email.text.trim().toLowerCase(),
        website: _website.text.trim(),
      ),
    );
  }

  static final _noSpaces = FilteringTextInputFormatter.deny(RegExp(r'\s'));

  Widget _field(
    TextEditingController c,
    String label, {
    TextInputType type = TextInputType.text,
    required int max,
    String? Function(String?)? check,
    List<TextInputFormatter> only = const [],
    IconData? icon,
  }) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextFormField(
          controller: c,
          keyboardType: type,
          textCapitalization: type == TextInputType.text ? TextCapitalization.words : TextCapitalization.none,
          autocorrect: type == TextInputType.text,
          inputFormatters: [...only, LengthLimitingTextInputFormatter(max)],
          validator: check,
          onChanged: (_) {
            final ok = _allValid();
            if (ok != _valid) setState(() => _valid = ok);
          },
          decoration: InputDecoration(
            hintText: label,
            prefixIcon: icon == null ? null : Icon(icon),
            errorMaxLines: 2,
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Form(
          key: _form,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const _PhotoField(),
              const SizedBox(height: 16),
              _field(_name, 'Full name *', max: 60, check: _checkName, icon: AppIcons.user),
              _field(_title, 'Job title', max: 60, icon: AppIcons.briefcase),
              _field(_company, 'Company', max: 80, icon: AppIcons.building2),
              _field(
                _phone,
                'Mobile',
                type: TextInputType.phone,
                max: 20, // with spaces; the digits are limited by _phoneInput
                check: _checkPhone,
                only: [FilteringTextInputFormatter.allow(RegExp(r'[0-9+ ]')), _phoneInput],
                icon: AppIcons.phone,
              ),
              _field(
                _email,
                'Email',
                type: TextInputType.emailAddress,
                max: 100,
                check: _checkEmail,
                only: [_noSpaces],
                icon: AppIcons.mail,
              ),
              _field(
                _website,
                'Website',
                type: TextInputType.url,
                max: 100,
                check: _checkWebsite,
                only: [_noSpaces],
                icon: AppIcons.globe,
              ),
              const SizedBox(height: 4),
              FilledButton(onPressed: _valid ? _save : null, child: const Text('Save')),
            ],
          ),
        ),
      ),
    );
  }
}

/// The photo on your card, first in the form: tap to take one, pick one from the gallery, or remove it. It's saved
/// straight away (it's your profile photo, shown in the app too), not with the form's Save.
class _PhotoField extends StatelessWidget {
  const _PhotoField();

  @override
  Widget build(BuildContext context) {
    final has = AppScope.of(context).session.photoUrl != null;
    return Center(
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => changeMyPhoto(context),
        child: Column(
          children: [
            const MyAvatar(size: 72, showEditBadge: true),
            const SizedBox(height: 8),
            Text(has ? 'Change your photo' : 'Add your photo', style: const TextStyle(color: AppColors.muted, fontSize: 13)),
          ],
        ),
      ),
    );
  }
}

/// Your profile photo on the card: tap to take a new one, choose one from the gallery, or remove it.
class _PhotoButton extends StatelessWidget {
  const _PhotoButton({required this.size});
  final double size;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Change profile photo',
      child: GestureDetector(onTap: () => changeMyPhoto(context), child: MyAvatar(size: size, showEditBadge: true)),
    );
  }
}
