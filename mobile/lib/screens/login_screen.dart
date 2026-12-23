import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../legal_links.dart';
import 'auth_layout.dart';
import 'forgot_password_screen.dart';
import 'google_login.dart';
import 'register_screen.dart';
import 'shell_screen.dart';
import 'settings_screen.dart';

/// Log in with a username (from signing up, or given by the admin), or create an account.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, this.message});
  final String? message;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _username = TextEditingController();
  final _password = TextEditingController();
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
  void initState() {
    super.initState();
    _error = widget.message;
  }

  @override
  void dispose() {
    _username.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    if (_username.text.trim().isEmpty || _password.text.isEmpty) {
      setState(() => _error = 'Enter your username (or email) and password.');
      return;
    }
    setState(() => (_busy = true, _error = null));
    try {
      final session = await Api.login(_username.text, _password.text);
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => ShellScreen(session: session)));
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _forgot() async {
    final changed = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => ForgotPasswordScreen(login: _username.text.trim())),
    );
    if (changed != true || !mounted) return;
    _password.clear();
    setState(() => _error = null);
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Password changed. Log in with the new one.')));
  }

  @override
  Widget build(BuildContext context) {
    return AuthLayout(
      title: 'Welcome back',
      subtitle: 'Log in with your username or email.',
      pills: const [
        HeaderPill(Icons.document_scanner_outlined, 'Scan cards'),
        HeaderPill(Icons.auto_awesome_outlined, 'AI follow-ups'),
        HeaderPill(Icons.table_chart_outlined, 'Google Sheets'),
      ],
      topRight: ServerConfig.isBuiltIn
          ? null
          : HeaderButton(
              icon: Icons.settings_outlined,
              tooltip: 'Server settings',
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SettingsScreen())),
            ),
      children: [
        AutofillGroup(
          child: Column(
            children: [
              TextField(
                controller: _username,
                autocorrect: false,
                enableSuggestions: false,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.username, AutofillHints.email],
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'Username or email', prefixIcon: Icon(Icons.alternate_email)),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _password,
                obscureText: !_showPassword,
                autocorrect: false,
                enableSuggestions: false,
                textInputAction: TextInputAction.done,
                autofillHints: const [AutofillHints.password],
                onSubmitted: (_) => _busy ? null : _login(),
                decoration: InputDecoration(
                  labelText: 'Password',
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
        Align(
          alignment: Alignment.centerRight,
          child: TextButton(onPressed: _busy ? null : _forgot, child: const Text('Forgot password?')),
        ),
        if (_error != null) AuthError(_error!),
        const SizedBox(height: 10),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
          onPressed: _busy || _google ? null : _login,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : const Text('Log in'),
        ),
        const SizedBox(height: 16),
        const OrDivider('or'),
        const SizedBox(height: 16),
        GoogleButton(onPressed: _busy ? null : _withGoogle, busy: _google),
        const SizedBox(height: 22),
        Row(
          children: [
            const Expanded(child: Divider()),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text('New to NoKard?', style: Theme.of(context).textTheme.bodySmall),
            ),
            const Expanded(child: Divider()),
          ],
        ),
        const SizedBox(height: 14),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52)),
          onPressed: _busy ? null : () => Navigator.push(context, MaterialPageRoute(builder: (_) => const RegisterScreen())),
          icon: const Icon(Icons.person_add_alt_1_outlined),
          label: const Text('Create a free account'),
        ),
        const SizedBox(height: 18),
        const LegalLinks(),
      ],
    );
  }
}
