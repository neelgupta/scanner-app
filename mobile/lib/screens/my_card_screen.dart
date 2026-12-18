import 'package:flutter/services.dart';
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
    final theme = Theme.of(context);
    final card = s.myCard;
    final link = card == null || (_server ?? '').isEmpty ? null : card.link(_server!, username: s.session.username);

    return Scaffold(
      appBar: AppBar(
        actions: [
          if (card != null) TextButton.icon(onPressed: _edit, icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Edit')),
        ],
      ),
      body: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 0, 20, 24)),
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
                  Row(
                    children: [
                      _PhotoButton(size: 56),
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
                            const _PhotoButton(size: 56),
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
    String? hint,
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
            labelText: label,
            hintText: hint,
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
              const Text('My card', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
              const SizedBox(height: 4),
              const Text('This is what people see when they scan your QR.', style: TextStyle(color: AppColors.muted)),
              const SizedBox(height: 16),
              const _PhotoField(),
              const SizedBox(height: 14),
              _field(_name, 'Full name *', max: 60, check: _checkName, icon: Icons.person_outline),
              _field(_title, 'Job title', max: 60, icon: Icons.work_outline),
              _field(_company, 'Company', max: 80, icon: Icons.business_outlined),
              _field(
                _phone,
                'Mobile',
                type: TextInputType.phone,
                max: 20, // with spaces; the digits are limited by _phoneInput
                check: _checkPhone,
                only: [FilteringTextInputFormatter.allow(RegExp(r'[0-9+ ]')), _phoneInput],
                hint: '98765 43210 or +91 98765 43210',
                icon: Icons.phone_outlined,
              ),
              _field(
                _email,
                'Email',
                type: TextInputType.emailAddress,
                max: 100,
                check: _checkEmail,
                only: [_noSpaces],
                hint: 'name@company.com',
                icon: Icons.mail_outline,
              ),
              _field(
                _website,
                'Website',
                type: TextInputType.url,
                max: 100,
                check: _checkWebsite,
                only: [_noSpaces],
                hint: 'company.com',
                icon: Icons.language,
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
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: () => changeMyPhoto(context),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          border: Border.all(color: AppColors.border),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Row(
          children: [
            const MyAvatar(size: 56, showEditBadge: true),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Photo', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                  const SizedBox(height: 2),
                  Text(
                    has ? 'Tap to change or remove it' : 'Tap to take or choose a photo',
                    style: const TextStyle(color: AppColors.muted, fontSize: 13),
                  ),
                ],
              ),
            ),
            Icon(has ? Icons.edit_outlined : Icons.add_a_photo_outlined, color: AppColors.primary),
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
