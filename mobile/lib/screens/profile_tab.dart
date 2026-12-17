import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../profile_photo.dart';
import '../theme.dart';
import 'home_tab.dart';

/// Profile (right of the bottom bar): who's logged in, and the account options.
class ProfileTab extends StatelessWidget {
  const ProfileTab({super.key});

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
      children: [
        Text('Profile', style: theme.textTheme.headlineMedium),
        const SizedBox(height: 16),
        Panel(
          child: Row(
            children: [
              // Tap the photo to change it.
              GestureDetector(
                onTap: () => changeMyPhoto(context),
                child: const MyAvatar(size: 56, showEditBadge: true),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(s.session.displayName, style: theme.textTheme.titleLarge),
                    const SizedBox(height: 2),
                    Text(
                      s.googleEmail == null ? 'Google Drive not connected' : 'Google: ${s.googleEmail}',
                      style: theme.textTheme.bodySmall?.copyWith(color: AppColors.muted),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        const Panel(padding: EdgeInsets.symmetric(vertical: 6), child: AccountMenu()),
      ],
    );
  }
}
