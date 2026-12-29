import '../app_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../theme.dart';
import '../validators.dart';
import 'auth_layout.dart';

/// Forgot password: a code to the account's email, then a new password. Pops true once it's changed.
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key, this.login = ''});
  final String login;

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  late final _login = TextEditingController(text: widget.login);
  final _code = TextEditingController();
  final _password = TextEditingController();
  bool _sent = false;
  bool _busy = false;
  bool _showPassword = false;
  String? _error;

  @override
  void dispose() {
    _login.dispose();
    _code.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() => (_busy = true, _error = null));
    try {
      await action();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendCode() async {
    if (_login.text.trim().isEmpty) {
      setState(() => _error = 'Enter your username or email.');
      return;
    }
    await _run(() async {
      await Api.forgotPassword(_login.text);
      if (mounted) setState(() => _sent = true);
    });
  }

  Future<void> _reset() async {
    final problem = _code.text.trim().length < 6 ? 'Enter the 6-digit code from the email.' : checkPassword(_password.text);
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    await _run(() async {
      await Api.resetPassword(login: _login.text, code: _code.text, password: _password.text);
      if (mounted) Navigator.pop(context, true);
    });
  }

  @override
  Widget build(BuildContext context) {
    return AuthLayout(
      title: 'Forgot password',
      subtitle: _sent ? 'If that account exists, a code is on its way to its email.' : "We'll email you a code.",
      topLeft: HeaderButton(icon: AppIcons.arrowLeft, tooltip: 'Back', onTap: () => Navigator.pop(context)),
      children: [
        TextField(
          controller: _login,
          enabled: !_sent,
          autocorrect: false,
          enableSuggestions: false,
          keyboardType: TextInputType.emailAddress,
          autofillHints: const [AutofillHints.username, AutofillHints.email],
          onSubmitted: (_) => _busy || _sent ? null : _sendCode(),
          decoration: const InputDecoration(labelText: 'Username or email', prefixIcon: Icon(AppIcons.atSign)),
        ),
        if (_sent) ...[
          const SizedBox(height: 14),
          TextField(
            controller: _code,
            keyboardType: TextInputType.number,
            maxLength: 6,
            autofillHints: const [AutofillHints.oneTimeCode],
            decoration: const InputDecoration(labelText: '6-digit code', prefixIcon: Icon(AppIcons.keyRound), counterText: ''),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _password,
            obscureText: !_showPassword,
            autocorrect: false,
            enableSuggestions: false,
            autofillHints: const [AutofillHints.newPassword],
            onSubmitted: (_) => _busy ? null : _reset(),
            decoration: InputDecoration(
              labelText: 'New password',
              helperText: 'At least 8 characters',
              prefixIcon: const Icon(AppIcons.lock),
              suffixIcon: IconButton(
                tooltip: _showPassword ? 'Hide password' : 'Show password',
                icon: Icon(_showPassword ? AppIcons.eyeOff : AppIcons.eye),
                onPressed: () => setState(() => _showPassword = !_showPassword),
              ),
            ),
          ),
        ],
        if (_error != null) AuthError(_error!),
        const SizedBox(height: 22),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
          onPressed: _busy ? null : (_sent ? _reset : _sendCode),
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: AppColors.text))
              : Text(_sent ? 'Set new password' : 'Email me a code'),
        ),
        if (_sent)
          TextButton(
            onPressed: _busy ? null : () => setState(() {
                      _sent = false;
                      _error = null;
                      _code.clear();
                    }),
            child: const Text("Didn't get it? Send again"),
          ),
      ],
    );
  }
}
