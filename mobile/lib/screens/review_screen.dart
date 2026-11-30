import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../google_account.dart';
import '../models.dart';
import '../user_sheet.dart';

/// Shows what the AI extracted so the user can fix it before it goes into the Google Sheet.
class ReviewScreen extends StatefulWidget {
  const ReviewScreen({super.key, required this.fields, required this.imagePath, required this.sheet});
  final Map<String, dynamic> fields;
  final String imagePath;

  /// The user's own Google Sheet + photo folder.
  final UserSheet sheet;

  @override
  State<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends State<ReviewScreen> {
  final Map<String, TextEditingController> _controllers = {};
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final f = widget.fields;
    for (final def in formFields) {
      final key = def.key;
      final v = f[key];
      final text = v is List ? v.join('; ') : (v as String? ?? '');
      _controllers[key] = TextEditingController(text: text);
    }
  }

  @override
  void dispose() {
    for (final c in _controllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  Map<String, dynamic> _collect() {
    final out = <String, dynamic>{};
    _controllers.forEach((key, c) {
      final v = c.text.trim();
      if (listFields.contains(key)) {
        out[key] = v.split(RegExp(r'[;\n]')).map((s) => s.trim()).where((s) => s.isNotEmpty).toList();
      } else {
        out[key] = v.isEmpty ? null : v;
      }
    });
    return out;
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final fields = _collect();
      final name = [fields['name'], fields['business']].whereType<String>().join(' - ').replaceAll(RegExp(r'[\\/:*?"<>|]'), '');
      final date = DateTime.now().toIso8601String().substring(0, 10);
      final result = await widget.sheet.save(
        fields,
        photo: await File(widget.imagePath).readAsBytes(),
        photoName: '$date ${name.isEmpty ? 'card' : name}.jpg',
      );
      if (mounted) Navigator.pop(context, result.warning ?? 'Saved to your Google Sheet.');
    } on Exception catch (e) {
      if (!mounted) return;
      showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text("Couldn't save"),
          content: SelectableText(e is GoogleNotConnected || e is GoogleApiException ? '$e' : 'Something went wrong: $e'),
          actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
        ),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  TextInputType _keyboard(FieldKind k) => switch (k) {
        FieldKind.multiline => TextInputType.multiline,
        FieldKind.phone => TextInputType.phone,
        FieldKind.email => TextInputType.emailAddress,
        FieldKind.url => TextInputType.url,
        FieldKind.text => TextInputType.text,
      };

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Check details')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Container(
              color: const Color(0xFFE4E7EB),
              height: 200,
              child: Image.file(File(widget.imagePath), fit: BoxFit.contain),
            ),
          ),
          for (final f in formFields) ...[
            const SizedBox(height: 14),
            TextField(
              controller: _controllers[f.key],
              keyboardType: _keyboard(f.kind),
              minLines: f.kind == FieldKind.multiline ? 3 : 1,
              maxLines: f.kind == FieldKind.multiline ? 8 : 1,
              decoration: InputDecoration(labelText: f.label, hintText: 'Not found on card'),
            ),
          ],
          const SizedBox(height: 24),
          FilledButton(
            onPressed: _saving ? null : _save,
            child: _saving
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                : const Text('Save to Google Sheet'),
          ),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: _saving ? null : () => Navigator.pop(context),
            style: OutlinedButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
            child: const Text('Discard'),
          ),
        ],
      ),
    );
  }
}
