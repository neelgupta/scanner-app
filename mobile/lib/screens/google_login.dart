import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../email_api.dart';
import '../google_account.dart';
import '../validators.dart';
import 'auth_layout.dart';
import 'shell_screen.dart';

/// "Continue with Google" from the Log in or Create account screen: pick a Google account, log in (or sign up) on
/// the server, then either open the app or, for an account without a mobile number, ask for it first.
/// Returns an error message to show, or null (done, or the user closed the Google picker).
Future<String?> continueWithGoogle(BuildContext context) async {
  try {
    final token = await GoogleAccount.instance.loginToken();
    if (token == null || !context.mounted) return null;
    final r = await Api.googleLogin(token);
    // Same Google account → connect Drive too, so cards can be saved straight away, and its Gmail for template
    // emails (one Google screen for both). Skipped if they decline.
    try {
      await GoogleAccount.instance.connectAfterLogin(r.session.username, withGmail: await gmailWithDrive(r.session));
    } catch (_) {}
    if (!context.mounted) return null;
    final next = r.needsPhone ? AddPhoneScreen(session: r.session, isNew: r.created) : ShellScreen(session: r.session);
    Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => next), (_) => false);
    return null;
  } on GoogleNotConnected catch (e) {
    return e.message;
  } on ApiException catch (e) {
    return e.message;
  }
}

/// After signing in with Google: Google doesn't share the mobile number, so it's asked here (once).
class AddPhoneScreen extends StatefulWidget {
  const AddPhoneScreen({super.key, required this.session, this.isNew = false});
  final Session session;

  /// Just signed up (rather than an older account that never had a number).
  final bool isNew;

  @override
  State<AddPhoneScreen> createState() => _AddPhoneScreenState();
}

class _AddPhoneScreenState extends State<AddPhoneScreen> {
  final _form = GlobalKey<FormState>();
  final _phone = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _phone.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    setState(() => (_busy = true, _error = null));
    try {
      await Api.setMyPhone(widget.session, normalizePhone(_phone.text)!);
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => ShellScreen(session: widget.session)), (_) => false);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.session;
    return AuthLayout(
      title: widget.isNew ? 'Welcome, ${s.displayName.split(' ').first}!' : 'One more thing',
      subtitle: 'Add your mobile number to finish setting up your account.',
      pills: [
        if (widget.isNew) const HeaderPill(Icons.card_giftcard_rounded, '10 free scans', color: Color(0xFF16A34A)),
        HeaderPill(Icons.verified_user_outlined, s.email ?? s.username),
      ],
      children: [
        Form(
          key: _form,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          child: TextFormField(
            controller: _phone,
            autofocus: true,
            keyboardType: TextInputType.phone,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.telephoneNumber],
            inputFormatters: phoneInput,
            validator: checkPhone,
            onFieldSubmitted: (_) => _busy ? null : _save(),
            decoration: const InputDecoration(
              labelText: 'Mobile number',
              hintText: '98765 43210',
              prefixIcon: Icon(Icons.phone_outlined),
              errorMaxLines: 2,
            ),
          ),
        ),
        if (_error != null) AuthError(_error!),
        const SizedBox(height: 22),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
          onPressed: _busy ? null : _save,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : const Text('Continue'),
        ),
      ],
    );
  }
}
