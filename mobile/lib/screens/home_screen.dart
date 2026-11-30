import 'package:google_sign_in/google_sign_in.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../google_account.dart';
import '../main.dart';
import '../records.dart';
import '../user_sheet.dart';
import 'history_screen.dart';
import 'review_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.session});
  final Session session;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _picker = ImagePicker();
  final _google = GoogleAccount.instance;
  String? _googleEmail;
  bool _restoring = true;
  bool _connecting = false;
  bool _busy = false;
  List<SavedRecord> _recent = [];

  String get _user => widget.session.username;

  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    final email = await _google.restore(_user);
    if (!mounted) return;
    setState(() => (_googleEmail = email, _restoring = false));
    _loadRecent();
  }

  Future<void> _loadRecent() async {
    if (_googleEmail == null) return;
    try {
      final records = await _google.sheetFor(_user).list();
      if (mounted) setState(() => _recent = records.take(5).toList());
    } catch (_) {
      // Recent list is a convenience; errors show up when the user saves or opens Saved cards.
    }
  }

  void _snack(String message) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: SingleChildScrollView(child: SelectableText(message)), duration: const Duration(seconds: 6)));

  Future<void> _connectGoogle() async {
    setState(() => _connecting = true);
    try {
      final email = await _google.connect(_user);
      if (!mounted) return;
      setState(() => _googleEmail = email);
      // Create (or find) the user's sheet straight away so it's ready.
      await _google.sheetFor(_user).sheetId();
      _snack('Connected $email. Your cards will be saved to "$sheetName" in your Google Drive.');
      _loadRecent();
    } on GoogleSignInException catch (e) {
      if (e.code != GoogleSignInExceptionCode.canceled) _snack("Couldn't connect Google: ${e.description ?? e.code.name}");
    } on GoogleNotConnected catch (e) {
      _snack(e.message);
    } on GoogleApiException catch (e) {
      _showError("Couldn't create your Google Sheet", e.message);
    } finally {
      if (mounted) setState(() => _connecting = false);
    }
  }

  Future<void> _disconnectGoogle() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Disconnect Google?'),
        content: Text('Your sheet and photos stay in ${_googleEmail ?? 'your'} Google Drive. '
            'You can connect again later.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Disconnect')),
        ],
      ),
    );
    if (ok != true) return;
    await _google.disconnect(_user);
    if (mounted) setState(() => (_googleEmail = null, _recent = []));
  }

  Future<void> _logout() async {
    _google.forget(); // keeps the Google connection saved for next login
    if (mounted) await goToLogin(context);
  }

  Future<void> _openSheet() async {
    try {
      final url = Uri.parse(await _google.sheetFor(_user).sheetUrl());
      if (!await launchUrl(url, mode: LaunchMode.externalApplication)) _snack("Couldn't open the sheet.");
    } catch (e) {
      _snack('$e');
    }
  }

  Future<void> _scan(ImageSource source) async {
    // The picker resizes to 1600px and recompresses, so uploads stay ~300-600 KB.
    final photo = await _picker.pickImage(source: source, maxWidth: 1600, maxHeight: 1600, imageQuality: 85);
    if (photo == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final result = await Api.scanCard(widget.session, photo.path);
      if (!mounted) return;
      final message = await Navigator.push<String>(
        context,
        MaterialPageRoute(
          builder: (_) => ReviewScreen(fields: result.fields, imagePath: photo.path, sheet: _google.sheetFor(_user)),
        ),
      );
      if (message != null && mounted) _snack(message);
      _loadRecent();
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (mounted) _showError("Couldn't read the card", e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _showError(String title, String message) {
    showDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: SingleChildScrollView(child: SelectableText(message)),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final connected = _googleEmail != null;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Card Scanner'),
        actions: [
          PopupMenuButton<String>(
            onSelected: (v) => switch (v) {
              'sheet' => _openSheet(),
              'disconnect' => _disconnectGoogle(),
              'logout' => _logout(),
              _ => null,
            },
            itemBuilder: (_) => [
              if (connected) const PopupMenuItem(value: 'sheet', child: Text('Open my Google Sheet')),
              if (connected) const PopupMenuItem(value: 'disconnect', child: Text('Disconnect Google')),
              const PopupMenuItem(value: 'logout', child: Text('Log out')),
            ],
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadRecent,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('Hi, ${widget.session.displayName}', style: theme.textTheme.titleLarge),
            const SizedBox(height: 12),
            Card(
              color: connected ? null : const Color(0xFFFFF4E5),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: _restoring
                    ? const LinearProgressIndicator()
                    : connected
                        ? ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.check_circle, color: Colors.green),
                            title: const Text('Google Drive connected'),
                            subtitle: Text('$_googleEmail\nCards go to "$sheetName" in your Drive.'),
                            isThreeLine: true,
                          )
                        : Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Text(
                                'Connect your Google account. Your cards are saved to your own Google Sheet, '
                                'and card photos to your own Drive.',
                              ),
                              const SizedBox(height: 12),
                              FilledButton.icon(
                                onPressed: _connecting ? null : _connectGoogle,
                                icon: _connecting
                                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                                    : const Icon(Icons.add_to_drive),
                                label: const Text('Connect Google Drive'),
                              ),
                            ],
                          ),
              ),
            ),
            const SizedBox(height: 16),
            if (_busy)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Column(children: [CircularProgressIndicator(), SizedBox(height: 12), Text('Reading card…')]),
              )
            else ...[
              FilledButton.icon(
                onPressed: connected ? () => _scan(ImageSource.camera) : null,
                icon: const Icon(Icons.photo_camera),
                label: const Text('Scan a card'),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: connected ? () => _scan(ImageSource.gallery) : null,
                icon: const Icon(Icons.photo_library_outlined),
                label: const Text('Choose a photo'),
              ),
            ],
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: connected
                  ? () async {
                      await Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => HistoryScreen(sheet: _google.sheetFor(_user))),
                      );
                      _loadRecent();
                    }
                  : null,
              child: const Text('Saved cards'),
            ),
            if (_recent.isNotEmpty) ...[
              const SizedBox(height: 24),
              Text('RECENTLY SAVED', style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.bold)),
              const SizedBox(height: 8),
              for (final r in _recent)
                Card(child: ListTile(title: Text(recordTitle(r)), subtitle: Text(recordSubtitle(r)))),
            ],
          ],
        ),
      ),
    );
  }
}
