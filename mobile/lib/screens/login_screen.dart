import '../app_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../legal_links.dart';
import '../theme.dart';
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
      subtitle: "Let's grow your network effortless",
      topRight: ServerConfig.isBuiltIn
          ? null
          : HeaderButton(
              icon: AppIcons.settings,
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
                decoration: const InputDecoration(hintText: 'Username or email', prefixIcon: Icon(AppIcons.user)),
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
                  hintText: 'Password',
                  prefixIcon: const Icon(AppIcons.lock),
                  suffixIcon: IconButton(
                    tooltip: _showPassword ? 'Hide password' : 'Show password',
                    icon: Icon(_showPassword ? AppIcons.eyeOff : AppIcons.eye),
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
          onPressed: _busy || _google ? null : _login,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: AppColors.text))
              : const Text('Login'),
        ),
        const SizedBox(height: 14),
        GoogleButton(onPressed: _busy ? null : _withGoogle, busy: _google),
        const SizedBox(height: 14),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Flexible(child: Text("I don't have an account.")),
            TextButton(
              onPressed: _busy ? null : () => Navigator.push(context, MaterialPageRoute(builder: (_) => const RegisterScreen())),
              child: const Text('Sign up'),
            ),
          ],
        ),
        const SizedBox(height: 18),
        const LegalLinks(),
      ],
    );
  }
}
