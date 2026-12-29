import 'package:material_ui/material_ui.dart';

import '../ui.dart';
import '../app_icons.dart';
import '../app_state.dart';
import '../theme.dart';
import '../profile_photo.dart';
import 'complete_profile_screen.dart';
import 'edit_profile_screen.dart';
import 'home_tab.dart';

/// Profile (right of the bottom bar): who's logged in, and the account options.
class ProfileTab extends StatelessWidget {
  const ProfileTab({super.key});

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    return ListView(
      padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 14, 20, 24)),
      children: [
        Text('Profile', style: theme.textTheme.titleLarge?.copyWith(fontSize: 18)),
        const SizedBox(height: 16),
        Row(
          children: [
            // Tap the photo to change it.
            GestureDetector(
              onTap: () => changeMyPhoto(context),
              child: const MyAvatar(size: 64, light: true),
            ),
            const SizedBox(width: 14),
            // Tap the name or email to change the details.
            Expanded(
              child: InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () async {
                  final saved = await openPage<bool>(context, EditProfileScreen(session: s.session));
                  if (saved != true) return;
                  s.setPhoto(s.session.photoUrl); // shows the new details at once
                  if (context.mounted) snack(context, 'Profile updated.', kind: Toast.success);
                  await s.refreshAccount();
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(s.session.displayName, style: theme.textTheme.titleLarge?.copyWith(fontSize: 18)),
                            Text(s.googleEmail ?? s.session.email ?? 'Google Drive not connected', style: theme.textTheme.bodySmall),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      const Icon(AppIcons.pencil, size: 16, color: AppColors.muted),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        const CompleteProfileCard(),
        const AccountMenu(),
      ],
    );
  }
}
