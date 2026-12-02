import 'package:material_ui/material_ui.dart';

import '../api.dart';
import 'auth_layout.dart';
import 'shell_screen.dart';

/// Sign-up: username (used to log in), full name and password, like adding a user in the admin panel.
/// New accounts get free scans.
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _username = TextEditingController();
  final _name = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  bool _showPassword = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_username, _name, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _check() {
    if (!RegExp(r'^[a-z0-9][a-z0-9._@+-]{1,63}$').hasMatch(_username.text.trim().toLowerCase())) {
      return 'Choose a username of 2–64 characters: letters, numbers, . _ @ -';
    }
    if (_name.text.trim().length < 2) return 'Enter your full name.';
    if (_password.text.length < 8) return 'Choose a password of at least 8 characters.';
    return null;
  }

  Future<void> _register() async {
    final problem = _check();
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() => (_busy = true, _error = null));
    try {
      final session = await Api.register(username: _username.text, name: _name.text, password: _password.text);
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => ShellScreen(session: session)), (_) => false);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthLayout(
      title: 'Create your account',
      subtitle: 'It takes a minute. No payment needed to start.',
      pills: const [HeaderPill(Icons.card_giftcard_rounded, '10 free scans', color: Color(0xFF16A34A))],
      topLeft: HeaderButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.pop(context)),
      children: [
        AutofillGroup(
          child: Column(
            children: [
              TextField(
                controller: _username,
                autocorrect: false,
                enableSuggestions: false,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.newUsername],
                decoration: const InputDecoration(
                  labelText: 'Username',
                  helperText: 'You log in with this. Letters, numbers, . _ @ -',
                  prefixIcon: Icon(Icons.alternate_email),
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _name,
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.name],
                decoration: const InputDecoration(labelText: 'Full name', prefixIcon: Icon(Icons.person_outline)),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _password,
                obscureText: !_showPassword,
                autocorrect: false,
                enableSuggestions: false,
                textInputAction: TextInputAction.done,
                autofillHints: const [AutofillHints.newPassword],
                onSubmitted: (_) => _busy ? null : _register(),
                decoration: InputDecoration(
                  labelText: 'Password',
                  helperText: 'At least 8 characters',
                  prefixIcon: const Icon(Icons.lock_outline),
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
        if (_error != null) AuthError(_error!),
        const SizedBox(height: 22),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
          onPressed: _busy ? null : _register,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : const Text('Create account'),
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
