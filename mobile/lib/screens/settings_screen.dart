import 'package:material_ui/material_ui.dart';

import '../api.dart';

/// Development builds only: the server address. Release builds have it built in.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _url = TextEditingController();
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    ServerConfig.url().then((u) => _url.text = u);
  }

  @override
  void dispose() {
    _url.dispose();
    super.dispose();
  }

  Future<void> _saveAndTest() async {
    final messenger = ScaffoldMessenger.of(context);
    if (!RegExp(r'^https?://.+').hasMatch(_url.text.trim())) {
      messenger.showSnackBar(const SnackBar(content: Text('It should look like http://192.168.1.20:8000')));
      return;
    }
    setState(() => _busy = true);
    await ServerConfig.setUrl(_url.text);
    try {
      await Api.checkServer();
      messenger.showSnackBar(const SnackBar(content: Text('Connected to the server.')));
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Server settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            controller: _url,
            keyboardType: TextInputType.url,
            autocorrect: false,
            decoration: const InputDecoration(
              labelText: 'Server address',
              hintText: 'http://192.168.1.20:8000',
              helperText: 'Development builds only.',
            ),
          ),
          const SizedBox(height: 24),
          FilledButton(
            onPressed: _busy ? null : _saveAndTest,
            child: _busy
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                : const Text('Save & test'),
          ),
        ],
      ),
    );
  }
}
