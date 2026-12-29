import '../app_icons.dart';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../profile_photo.dart';
import '../theme.dart';
import '../ui.dart';
import '../validators.dart';
import 'auth_layout.dart';

/// What's still missing after signing up with just an email and password: username, full name and mobile.
int profileStepsLeft(Session s) => [
      s.needsUsername,
      s.name?.trim().isEmpty ?? true,
      s.phone?.isEmpty ?? true,
    ].where((missing) => missing).length;

/// "Complete your profile": asked right after sign-up and from the Profile tab, and can be left for later. Only what's
/// missing is asked for. Pops true when saved.
class CompleteProfileScreen extends StatefulWidget {
  const CompleteProfileScreen({super.key, required this.session});
  final Session session;

  @override
  State<CompleteProfileScreen> createState() => _CompleteProfileScreenState();
}

class _CompleteProfileScreenState extends State<CompleteProfileScreen> {
  final _form = GlobalKey<FormState>();
  final _username = TextEditingController();
  final _name = TextEditingController();
  final _phone = TextEditingController();
  Uint8List? _photo;
  bool _busy = false;
  String? _error;

  late final bool _askUsername = widget.session.needsUsername;
  late final bool _askName = widget.session.name?.trim().isEmpty ?? true;
  late final bool _askPhone = widget.session.phone?.isEmpty ?? true;

  @override
  void dispose() {
    for (final c in [_username, _name, _phone]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickPhoto() async {
    final choice = await pickProfilePhoto(context, canRemove: _photo != null);
    if (!mounted || choice == null) return;
    setState(() => _photo = choice is PhotoPicked ? Uint8List.fromList(choice.jpeg) : null);
  }

  Future<void> _save() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    setState(() => (_busy = true, _error = null));
    String? typed(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    try {
      await Api.updateProfile(
        widget.session,
        loginName: typed(_username)?.toLowerCase(),
        name: typed(_name),
        phone: typed(_phone) == null ? null : normalizePhone(_phone.text),
      );
      if (_photo != null) {
        widget.session.photoUrl = await Api.setMyPhoto(widget.session, _photo!);
        await widget.session.save();
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Blank is fine (it can be added later); anything typed must be right.
  static String? Function(String?) _ifTyped(String? Function(String?) check) =>
      (v) => (v ?? '').trim().isEmpty ? null : check(v);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final left = profileStepsLeft(widget.session);
    return Scaffold(
      appBar: const PageHeader('Complete your profile'),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: Form(
                key: _form,
                autovalidateMode: AutovalidateMode.onUserInteraction,
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
                  children: [
                    ProfileProgress(left: left),
                    const SizedBox(height: 8),
                    Text(
                      'Email and password done. $left quick ${left == 1 ? 'thing' : 'things'} left.',
                      style: theme.textTheme.bodySmall,
                    ),
                    const SizedBox(height: 20),
                    Center(
                      child: InkWell(
                        customBorder: const CircleBorder(),
                        onTap: _busy ? null : _pickPhoto,
                        // The photo, with a lime camera on its corner.
                        child: Stack(
                          children: [
                            CircleAvatar(
                              radius: 44,
                              backgroundColor: AppColors.primarySoft,
                              backgroundImage: _photo == null ? null : MemoryImage(_photo!),
                              child: _photo == null ? const Icon(AppIcons.user, size: 36, color: AppColors.primary) : null,
                            ),
                            Positioned(
                              right: 0,
                              bottom: 0,
                              child: Container(
                                padding: const EdgeInsets.all(6),
                                decoration: BoxDecoration(
                                  color: AppColors.lime,
                                  shape: BoxShape.circle,
                                  border: Border.all(color: Colors.white, width: 2),
                                ),
                                child: const Icon(AppIcons.camera, size: 14, color: AppColors.text),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Center(child: Text('Add a profile photo (optional)', style: theme.textTheme.bodySmall)),
                    const SizedBox(height: 20),
                    if (_askUsername) ...[
                      TextFormField(
                        controller: _username,
                        autocorrect: false,
                        enableSuggestions: false,
                        textInputAction: TextInputAction.next,
                        inputFormatters: [noSpaces],
                        maxLength: 64,
                        validator: _ifTyped(checkUsername),
                        decoration: pillField('Username', icon: AppIcons.user, helper: 'You log in with this (or your email).'),
                      ),
                      const SizedBox(height: 14),
                    ],
                    if (_askName) ...[
                      TextFormField(
                        controller: _name,
                        textCapitalization: TextCapitalization.words,
                        textInputAction: TextInputAction.next,
                        maxLength: 100,
                        validator: _ifTyped(checkName),
                        decoration: pillField('Full name', icon: AppIcons.user),
                      ),
                      const SizedBox(height: 14),
                    ],
                    if (_askPhone)
                      TextFormField(
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                        inputFormatters: phoneInput,
                        validator: _ifTyped(checkPhone),
                        decoration: pillField('Mobile number', icon: AppIcons.phone),
                      ),
                    if (_error != null) AuthError(_error!),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  FilledButton(
                    onPressed: _busy ? null : _save,
                    child: _busy
                        ? const SizedBox(
                            width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: AppColors.text))
                        : const Text('Save profile'),
                  ),
                  TextButton(
                    onPressed: _busy ? null : () => Navigator.pop(context),
                    child: const Text('Do this later', style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.w700)),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// How far along the profile is: email and password, then username, name and mobile.
class ProfileProgress extends StatelessWidget {
  const ProfileProgress({super.key, required this.left, this.color = AppColors.primary, this.track = AppColors.border});
  final int left;
  final Color color;
  final Color track;

  @override
  Widget build(BuildContext context) => LinearProgressIndicator(
        value: (5 - left) / 5,
        minHeight: 6,
        borderRadius: BorderRadius.circular(99),
        color: color,
        backgroundColor: track,
      );
}

/// The Profile tab's purple card while something is missing.
class CompleteProfileCard extends StatelessWidget {
  const CompleteProfileCard({super.key});

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final left = profileStepsLeft(s.session);
    if (left == 0) return const SizedBox.shrink();
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: AppColors.primary, borderRadius: BorderRadius.circular(18), boxShadow: cardBoxShadow),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Complete your profile',
              style: TextStyle(fontFamily: headingFont, color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
          const SizedBox(height: 2),
          const Text('Add username, name, mobile and photo.', style: TextStyle(color: Color(0xFFEDE9FF), fontSize: 13)),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ProfileProgress(left: left, color: AppColors.lime, track: Colors.white24),
                    const SizedBox(height: 4),
                    Text('${(5 - left) * 20}% done', style: const TextStyle(color: Colors.white, fontSize: 12)),
                  ],
                ),
              ),
              const SizedBox(width: 14),
              FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size(0, 40)),
                onPressed: () async {
                  final saved = await openPage<bool>(context, CompleteProfileScreen(session: s.session));
                  if (saved != true) return;
                  s.setPhoto(s.session.photoUrl);
                  await s.refreshAccount();
                },
                child: const Text('Finish'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
