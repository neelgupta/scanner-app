import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_icons.dart';
import '../app_state.dart';
import '../my_card.dart';
import '../theme.dart';
import '../ui.dart';
import '../validators.dart';
import 'auth_layout.dart';
import 'my_card_screen.dart' show PhotoField;

/// Profile > the name and email at the top: the photo, the username and the same details as My card. Name and mobile
/// are saved to the account and the card; job title, company, email and website are the card's. The login email
/// doesn't change.
class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key, required this.session});
  final Session session;

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  final _form = GlobalKey<FormState>();
  late final MyCardInfo? _card = AppScope.read(context).myCard;
  late final String _wasName = widget.session.name?.trim() ?? '';
  late final String _wasUsername = widget.session.loginName ?? (widget.session.needsUsername ? '' : widget.session.username);
  late final String _wasPhone = widget.session.phone ?? '';
  late final _name = TextEditingController(text: _wasName.isEmpty ? _card?.name : _wasName);
  late final _username = TextEditingController(text: _wasUsername);
  late final _phone = TextEditingController(text: _wasPhone.isEmpty ? _card?.phone : _wasPhone);
  late final _title = TextEditingController(text: _card?.title);
  late final _company = TextEditingController(text: _card?.company);
  late final _email = TextEditingController(text: _card?.email ?? widget.session.email);
  late final _website = TextEditingController(text: _card?.website);
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_name, _username, _phone, _title, _company, _email, _website]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    final s = AppScope.read(context);
    // Only what was changed is sent to the account.
    String? changed(TextEditingController c, String was) =>
        c.text.trim().isEmpty || c.text.trim() == was ? null : c.text.trim();
    final name = changed(_name, _wasName);
    final username = changed(_username, _wasUsername)?.toLowerCase();
    final phone = changed(_phone, _wasPhone);
    final typedPhone = _phone.text.trim();
    setState(() => (_busy = true, _error = null));
    try {
      // The account first: if the username is taken, nothing is saved.
      if (name != null || username != null || phone != null) {
        await Api.updateProfile(
          widget.session,
          name: name,
          loginName: username,
          phone: phone == null ? null : normalizePhone(phone),
        );
      }
      await s.setMyCard(MyCardInfo(
        name: _name.text.trim(),
        title: _title.text.trim(),
        company: _company.text.trim(),
        phone: typedPhone.isEmpty ? null : normalizePhone(typedPhone),
        email: _email.text.trim().toLowerCase(),
        website: _website.text.trim(),
      ));
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// A field that was empty may stay empty; one that had a value can't be cleared.
  static String? Function(String?) _check(String was, String? Function(String?) check) =>
      (v) => was.isEmpty && (v ?? '').trim().isEmpty ? null : check(v);

  Widget _field(
    TextEditingController c,
    String label,
    IconData icon, {
    String? Function(String?)? check,
    TextInputType type = TextInputType.text,
    List<TextInputFormatter>? formatters,
    int? max,
    String? helper,
  }) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: TextFormField(
          controller: c,
          keyboardType: type,
          textCapitalization: type == TextInputType.text ? TextCapitalization.words : TextCapitalization.none,
          autocorrect: type == TextInputType.text,
          textInputAction: TextInputAction.next,
          inputFormatters: formatters,
          maxLength: max,
          validator: check,
          decoration: pillField(label, icon: icon, helper: helper).copyWith(counterText: ''),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: const PageHeader('Edit profile'),
      body: SafeArea(
        child: Form(
          key: _form,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          // Not a lazy list: Save checks every field, also those scrolled out of sight.
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 12, 24, 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const PhotoField(),
                const SizedBox(height: 18),
                _field(_name, 'Full name', AppIcons.user, check: checkName, max: 60),
                // Its own type: no capitals or corrections.
                _field(_username, 'Username', AppIcons.user,
                    check: _check(_wasUsername, checkUsername),
                    type: TextInputType.visiblePassword,
                    formatters: [noSpaces],
                    max: 64,
                    helper: 'You log in with this (or your email).'),
                _field(_title, 'Job title', AppIcons.briefcase, max: 60),
                _field(_company, 'Company', AppIcons.building2, max: 80),
                _field(_phone, 'Mobile number', AppIcons.phone,
                    check: _check(_wasPhone, checkPhone), type: TextInputType.phone, formatters: phoneInput),
                _field(_email, 'Email', AppIcons.mail,
                    check: _check('', checkEmail),
                    type: TextInputType.emailAddress,
                    formatters: [noSpaces],
                    max: 100,
                    helper: 'Shown on your card. Your login email stays the same.'),
                _field(_website, 'Website', AppIcons.globe,
                    check: checkWebsite, type: TextInputType.url, formatters: [noSpaces], max: 100),
                if (_error != null) AuthError(_error!),
                const SizedBox(height: 10),
                FilledButton(
                  onPressed: _busy ? null : _save,
                  child: _busy
                      ? const SizedBox(
                          width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: AppColors.text))
                      : const Text('Save changes'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
