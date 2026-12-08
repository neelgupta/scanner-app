import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../ui.dart';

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
    if (!RegExp(r'^https?://.+').hasMatch(_url.text.trim())) {
      snack(context, 'It should look like http://192.168.1.20:8000', kind: Toast.error);
      return;
    }
    setState(() => _busy = true);
    await ServerConfig.setUrl(_url.text);
    try {
      await Api.checkServer();
      if (mounted) snack(context, 'Connected to the server.');
    } on ApiException catch (e) {
      if (mounted) snack(context, e.message, kind: Toast.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Server settings')),
      body: ListView(
        padding: withNavBar(context, const EdgeInsets.all(16)),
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
