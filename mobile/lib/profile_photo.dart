/// The user's profile photo: shown as a round avatar, picked from the camera or gallery,
/// and changed from the account menu.
library;

import 'app_icons.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'app_state.dart';
import 'main.dart';
import 'theme.dart';
import 'ui.dart';

/// What the photo picker sheet returned.
sealed class PhotoChoice {}

class PhotoPicked extends PhotoChoice {
  PhotoPicked(this.jpeg);
  final List<int> jpeg;
}

class PhotoRemoved extends PhotoChoice {}

/// Asks: take a photo, choose one from the gallery, or (when there is one) remove it.
/// The photo comes back as a JPEG at most 600 px across (the server crops it to a square).
Future<PhotoChoice?> pickProfilePhoto(BuildContext context, {bool canRemove = false}) async {
  final source = await showModalBottomSheet<Object>(
    context: context,
    showDragHandle: true,
    builder: (c) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            leading: const Icon(AppIcons.camera),
            title: const Text('Take a photo'),
            onTap: () => Navigator.pop(c, ImageSource.camera),
          ),
          ListTile(
            leading: const Icon(AppIcons.images),
            title: const Text('Choose from gallery'),
            onTap: () => Navigator.pop(c, ImageSource.gallery),
          ),
          if (canRemove)
            ListTile(
              leading: const Icon(AppIcons.trash2, color: Color(0xFFDC2626)),
              title: const Text('Remove photo', style: TextStyle(color: Color(0xFFDC2626))),
              onTap: () => Navigator.pop(c, 'remove'),
            ),
          const SizedBox(height: 8),
        ],
      ),
    ),
  );
  if (source == 'remove') return PhotoRemoved();
  if (source is! ImageSource) return null;
  final file = await ImagePicker().pickImage(
    source: source,
    preferredCameraDevice: CameraDevice.front,
    maxWidth: 600,
    maxHeight: 600,
    imageQuality: 85,
  );
  if (file == null) return null;
  return PhotoPicked(await file.readAsBytes());
}

/// Changes the logged-in user's photo (from the account menu or by tapping it).
Future<void> changeMyPhoto(BuildContext context) async {
  final s = AppScope.read(context);
  final choice = await pickProfilePhoto(context, canRemove: s.session.photoUrl != null);
  if (choice == null || !context.mounted) return;
  snack(context, choice is PhotoRemoved ? 'Removing your photo…' : 'Uploading your photo…', kind: Toast.info);
  try {
    final url = await Api.setMyPhoto(s.session, choice is PhotoPicked ? choice.jpeg : null);
    s.setPhoto(url);
    if (context.mounted) snack(context, url == null ? 'Photo removed.' : 'Profile photo saved.', kind: Toast.success);
  } on SessionExpired catch (e) {
    if (context.mounted) await goToLogin(context, message: e.message);
  } on ApiException catch (e) {
    if (context.mounted) snack(context, "Couldn't save the photo: ${e.message}", kind: Toast.error);
  }
}

/// The logged-in user's photo, or their initials. Rebuilds when it changes.
class MyAvatar extends StatelessWidget {
  const MyAvatar({super.key, this.size = 46, this.showEditBadge = false, this.light = false});
  final double size;

  /// Initials in purple on lilac rather than on ink.
  final bool light;

  /// A small camera badge, for places where tapping changes the photo.
  final bool showEditBadge;

  @override
  Widget build(BuildContext context) {
    final session = AppScope.of(context).session;
    final words = session.displayName.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    final initials = words.isEmpty ? '?' : (words.first[0] + (words.length > 1 ? words[1][0] : '')).toUpperCase();
    final url = session.photoUrl;
    final avatar = url == null
        ? Initials(initials, dark: !light, size: size)
        : ClipOval(
            child: Image.network(
              url,
              width: size,
              height: size,
              fit: BoxFit.cover,
              // Offline or the link expired: fall back to the initials.
              errorBuilder: (_, _, _) => Initials(initials, dark: !light, size: size),
            ),
          );
    if (!showEditBadge) return avatar;
    return Stack(
      clipBehavior: Clip.none,
      children: [
        avatar,
        Positioned(
          right: -2,
          bottom: -2,
          child: Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: AppColors.primary,
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white, width: 2),
            ),
            child: const Icon(AppIcons.camera, size: 12, color: Colors.white),
          ),
        ),
      ],
    );
  }
}
