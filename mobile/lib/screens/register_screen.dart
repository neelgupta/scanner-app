import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../legal_links.dart';
import '../profile_photo.dart';
import '../theme.dart';
import '../validators.dart';
import 'auth_layout.dart';
import 'google_login.dart';
import 'shell_screen.dart';

/// Sign-up: profile photo (optional), username, full name, email, mobile and password — the same details as
/// Add user in the admin panel. New accounts get free scans.
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _form = GlobalKey<FormState>();
  final _username = TextEditingController();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  /// The address a code was emailed to; the code is asked for while the email field still holds it.
  String? _codeSentTo;
  Uint8List? _photo;
  bool _busy = false;
  bool _google = false;

  Future<void> _withGoogle() async {
    setState(() => (_google = true, _error = null));
    final problem = await continueWithGoogle(context);
    if (mounted) setState(() => (_google = false, _error = problem));
  }

  bool _showPassword = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_username, _name, _email, _phone, _password, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickPhoto() async {
    final choice = await pickProfilePhoto(context, canRemove: _photo != null);
    if (!mounted || choice == null) return;
    setState(() => _photo = choice is PhotoPicked ? Uint8List.fromList(choice.jpeg) : null);
  }

  bool get _awaitingCode => _codeSentTo != null && _codeSentTo == _email.text.trim().toLowerCase();

  Future<void> _register({bool resend = false}) async {
    if (!(_form.currentState?.validate() ?? false)) {
      setState(() => _error = null);
      return;
    }
    if (_awaitingCode && !resend && _code.text.trim().length < 6) {
      setState(() => _error = 'Enter the 6-digit code we emailed you.');
      return;
    }
    setState(() => (_busy = true, _error = null));
    try {
      // First press: email a code and wait for it.
      if (!_awaitingCode || resend) {
        _code.clear();
        if (await Api.requestSignupCode(_username.text, _email.text)) {
          if (mounted) setState(() => _codeSentTo = _email.text.trim().toLowerCase());
          return;
        }
      }
      final session = await Api.register(
        username: _username.text,
        name: _name.text,
        email: _email.text,
        phone: normalizePhone(_phone.text) ?? _phone.text,
        password: _password.text,
        photo: _photo,
        code: _awaitingCode ? _code.text.trim() : null,
      );
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => ShellScreen(session: session)), (_) => false);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _gap() => const SizedBox(height: 14);

  @override
  Widget build(BuildContext context) {
    return AuthLayout(
      title: 'Create your account',
      subtitle: 'It takes a minute. No payment needed to start.',
      pills: const [HeaderPill(Icons.card_giftcard_rounded, '10 free scans', color: Color(0xFF16A34A))],
      topLeft: HeaderButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.pop(context)),
      children: [
        // Quickest: name, email and photo come from Google; only the mobile number is asked after.
        GoogleButton(onPressed: _busy ? null : _withGoogle, busy: _google),
        const SizedBox(height: 16),
        const OrDivider('or sign up with your details'),
        const SizedBox(height: 20),
        // Profile photo (optional)
        Center(
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: _busy ? null : _pickPhoto,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                CircleAvatar(
                  radius: 44,
                  backgroundColor: AppColors.primarySoft,
                  backgroundImage: _photo == null ? null : MemoryImage(_photo!),
                  child: _photo == null ? const Icon(Icons.person_rounded, size: 46, color: AppColors.primary) : null,
                ),
                Positioned(
                  right: -2,
                  bottom: -2,
                  child: Container(
                    padding: const EdgeInsets.all(7),
                    decoration: BoxDecoration(
                      color: AppColors.primary,
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white, width: 2.5),
                    ),
                    child: const Icon(Icons.photo_camera, size: 16, color: Colors.white),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 6),
        Center(
          child: Text(_photo == null ? 'Add a profile photo (optional)' : 'Tap to change',
              style: Theme.of(context).textTheme.bodySmall),
        ),
        const SizedBox(height: 18),
        Form(
          key: _form,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          child: AutofillGroup(
            child: Column(
              children: [
                TextFormField(
                  controller: _username,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.newUsername],
                  inputFormatters: [noSpaces],
                  maxLength: 64,
                  validator: checkUsername,
                  decoration: const InputDecoration(
                    labelText: 'Username',
                    helperText: 'You log in with this (or your email).',
                    prefixIcon: Icon(Icons.alternate_email),
                    counterText: '',
                    errorMaxLines: 2,
                  ),
                ),
                _gap(),
                TextFormField(
                  controller: _name,
                  textCapitalization: TextCapitalization.words,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.name],
                  maxLength: 100,
                  validator: checkName,
                  decoration: const InputDecoration(labelText: 'Full name', prefixIcon: Icon(Icons.person_outline), counterText: ''),
                ),
                _gap(),
                TextFormField(
                  controller: _email,
                  onChanged: (_) => setState(() {}),
                  keyboardType: TextInputType.emailAddress,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.email],
                  inputFormatters: [noSpaces],
                  maxLength: 100,
                  validator: checkEmail,
                  decoration: const InputDecoration(
                    labelText: 'Email',
                    hintText: 'name@company.com',
                    prefixIcon: Icon(Icons.mail_outline),
                    counterText: '',
                  ),
                ),
                _gap(),
                TextFormField(
                  controller: _phone,
                  keyboardType: TextInputType.phone,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.telephoneNumber],
                  inputFormatters: phoneInput,
                  validator: checkPhone,
                  decoration: const InputDecoration(
                    labelText: 'Mobile number',
                    hintText: '98765 43210',
                    prefixIcon: Icon(Icons.phone_outlined),
                    errorMaxLines: 2,
                  ),
                ),
                _gap(),
                TextFormField(
                  controller: _password,
                  obscureText: !_showPassword,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.done,
                  autofillHints: const [AutofillHints.newPassword],
                  maxLength: 200,
                  validator: checkPassword,
                  onFieldSubmitted: (_) => _busy ? null : _register(),
                  decoration: InputDecoration(
                    labelText: 'Password',
                    helperText: 'At least 8 characters',
                    prefixIcon: const Icon(Icons.lock_outline),
                    counterText: '',
                    suffixIcon: IconButton(
                      tooltip: _showPassword ? 'Hide password' : 'Show password',
                      icon: Icon(_showPassword ? Icons.visibility_off : Icons.visibility),
                      onPressed: () => setState(() => _showPassword = !_showPassword),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        if (_awaitingCode) ...[
          _gap(),
          TextField(
            controller: _code,
            keyboardType: TextInputType.number,
            maxLength: 6,
            autofocus: true,
            autofillHints: const [AutofillHints.oneTimeCode],
            onSubmitted: (_) => _busy ? null : _register(),
            decoration: InputDecoration(
              labelText: '6-digit code',
              helperText: 'Sent to $_codeSentTo. Check spam too.',
              prefixIcon: const Icon(Icons.pin_outlined),
              counterText: '',
              helperMaxLines: 2,
            ),
          ),
          TextButton(onPressed: _busy ? null : () => _register(resend: true), child: const Text('Send a new code')),
        ],
        if (_error != null) AuthError(_error!),
        const SizedBox(height: 18),
        const LegalLinks(lead: 'By creating an account, you agree to our'),
        const SizedBox(height: 14),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
          onPressed: _busy || _google ? null : () => _register(),
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : Text(_awaitingCode ? 'Verify and create account' : 'Create account'),
        ),
        const SizedBox(height: 16),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text('Already have an account?', style: Theme.of(context).textTheme.bodyMedium),
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Log in')),
          ],
        ),
      ],
    );
  }
}
