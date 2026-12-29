
import '../app_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../legal_links.dart';
import '../theme.dart';
import '../validators.dart';
import 'auth_layout.dart';
import 'google_login.dart';
import 'complete_profile_screen.dart';
import 'shell_screen.dart';

/// Sign-up: email and password. The rest is asked next (Complete your profile), and can wait. New accounts get free
/// scans.
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _again = TextEditingController();
  final _code = TextEditingController();

  /// The address a code was emailed to; the code is asked for while the email field still holds it.
  String? _codeSentTo;
  bool _busy = false;
  bool _google = false;
  bool _showPassword = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_email, _password, _again, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _withGoogle() async {
    setState(() => (_google = true, _error = null));
    final problem = await continueWithGoogle(context);
    if (mounted) setState(() => (_google = false, _error = problem));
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
        if (await Api.requestSignupCode(_email.text)) {
          if (mounted) setState(() => _codeSentTo = _email.text.trim().toLowerCase());
          return;
        }
      }
      final session = await Api.register(
        email: _email.text,
        password: _password.text,
        code: _awaitingCode ? _code.text.trim() : null,
      );
      if (!mounted) return;
      // The app, with Complete your profile on top of it.
      final navigator = Navigator.of(context);
      navigator.pushAndRemoveUntil(MaterialPageRoute(builder: (_) => ShellScreen(session: session)), (_) => false);
      navigator.push(MaterialPageRoute(builder: (_) => CompleteProfileScreen(session: session)));
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _passwordField(TextEditingController c, String hint, String? Function(String?) check, {bool last = false}) =>
      TextFormField(
        controller: c,
        obscureText: !_showPassword,
        autocorrect: false,
        enableSuggestions: false,
        textInputAction: last ? TextInputAction.done : TextInputAction.next,
        autofillHints: const [AutofillHints.newPassword],
        maxLength: 200,
        validator: check,
        onFieldSubmitted: last ? (_) => _busy ? null : _register() : null,
        decoration: InputDecoration(
          hintText: hint,
          prefixIcon: const Icon(AppIcons.lock),
          counterText: '',
          suffixIcon: IconButton(
            tooltip: _showPassword ? 'Hide password' : 'Show password',
            icon: Icon(_showPassword ? AppIcons.eyeOff : AppIcons.eye),
            onPressed: () => setState(() => _showPassword = !_showPassword),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return AuthLayout(
      title: 'Welcome to nokard',
      subtitle: "Let's grow your network effortless",
      topLeft: HeaderButton(icon: AppIcons.arrowLeft, tooltip: 'Back', onTap: () => Navigator.pop(context)),
      children: [
        Form(
          key: _form,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          child: AutofillGroup(
            child: Column(
              children: [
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
                  decoration: const InputDecoration(hintText: 'Email', prefixIcon: Icon(AppIcons.mail), counterText: ''),
                ),
                const SizedBox(height: 14),
                _passwordField(_password, 'Password', checkPassword),
                const SizedBox(height: 14),
                _passwordField(_again, 'Confirm password', (v) => v == _password.text ? null : "The passwords don't match.",
                    last: true),
              ],
            ),
          ),
        ),
        if (_awaitingCode) ...[
          const SizedBox(height: 14),
          TextField(
            controller: _code,
            keyboardType: TextInputType.number,
            maxLength: 6,
            autofocus: true,
            autofillHints: const [AutofillHints.oneTimeCode],
            onSubmitted: (_) => _busy ? null : _register(),
            decoration: InputDecoration(
              hintText: '6-digit code',
              helperText: 'Sent to $_codeSentTo. Check spam too.',
              prefixIcon: const Icon(AppIcons.keyRound),
              counterText: '',
              helperMaxLines: 2,
            ),
          ),
          TextButton(onPressed: _busy ? null : () => _register(resend: true), child: const Text('Send a new code')),
        ],
        if (_error != null) AuthError(_error!),
        const SizedBox(height: 18),
        FilledButton(
          onPressed: _busy || _google ? null : () => _register(),
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: AppColors.text))
              : Text(_awaitingCode ? 'Verify and create account' : 'Sign up'),
        ),
        const SizedBox(height: 14),
        GoogleButton(onPressed: _busy ? null : _withGoogle, busy: _google),
        const SizedBox(height: 14),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Flexible(child: Text('I already have an account.')),
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Login')),
          ],
        ),
        const SizedBox(height: 18),
        const LegalLinks(lead: 'By creating an account, you agree to our'),
      ],
    );
  }
}
