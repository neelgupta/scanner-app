import 'package:material_ui/material_ui.dart';

import 'package:flutter/services.dart';

import '../app_state.dart';
import '../phone_contact.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import '../voice_note.dart';
import 'follow_up_screen.dart';

/// One saved contact: quick actions, status, tags, note and everything read from the card.
class ContactScreen extends StatefulWidget {
  const ContactScreen({super.key, required this.contact});
  final Contact contact;

  @override
  State<ContactScreen> createState() => _ContactScreenState();
}

class _ContactScreenState extends State<ContactScreen> {
  late Contact _c = widget.contact;
  late final _note = TextEditingController(text: _c.note ?? '');
  bool _saving = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _update(Map<String, String?> changes, {String? done}) async {
    setState(() => _saving = true);
    try {
      final updated = await AppScope.read(context).updateContact(_c, changes);
      if (!mounted) return;
      setState(() => _c = updated);
      if (done != null) snack(context, done);
    } catch (e) {
      if (mounted) showError(context, "Couldn't update your sheet", e);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        icon: const Icon(Icons.delete_outline, color: Color(0xFFDC2626)),
        title: Text('Delete ${_c.title}?'),
        content: const Text(
          'This removes the card from your Google Sheet and moves its photos to the Google Drive trash '
          '(you can restore them there for 30 days). Contacts saved on your phone are not affected.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFDC2626), minimumSize: const Size(0, 44)),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _saving = true);
    try {
      await AppScope.read(context).deleteContact(_c);
      if (!mounted) return;
      snack(context, '${_c.title} deleted.');
      Navigator.pop(context);
    } catch (e) {
      if (mounted) {
        setState(() => _saving = false);
        showError(context, "Couldn't delete the card", e);
      }
    }
  }

  Future<void> _saveToPhone() async {
    try {
      if (await saveToPhoneContacts(_c) && mounted) snack(context, '${_c.title} saved to your phone contacts.');
    } on PlatformException catch (e) {
      if (mounted) showError(context, "Couldn't open Contacts", e.message ?? e.code);
    }
  }

  void _toggleTag(String t) {
    final tags = _c.tags;
    tags.contains(t) ? tags.remove(t) : tags.add(t);
    _update({'Tags': tags.isEmpty ? null : joinTags(tags)});
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final theme = Theme.of(context);
    final tagChoices = {...s.allTags, ..._c.tags}.toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Contact'),
        actions: [
          IconButton(
            tooltip: 'Delete card',
            icon: const Icon(Icons.delete_outline),
            onPressed: _saving ? null : _delete,
          ),
          if (_saving)
            const Padding(
              padding: EdgeInsets.only(right: 16),
              child: Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))),
            ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
        children: [
          Panel(
            child: Column(
              children: [
                Row(
                  children: [
                    Initials(_c.initials, size: 56),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(_c.title, style: theme.textTheme.titleLarge),
                          if (_c.roleLine.isNotEmpty) Text(_c.roleLine, style: theme.textTheme.bodySmall?.copyWith(fontSize: 13.5)),
                          const SizedBox(height: 6),
                          StatusBadge(_c.status),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    _Action(Icons.call_outlined, 'Call', _c.phone == null ? null : () => openLink(context, phoneUri(_c.phone!))),
                    _Action(Icons.chat_outlined, 'WhatsApp',
                        _c.phone == null ? null : () => openLink(context, whatsappUri(_c.phone!))),
                    _Action(Icons.email_outlined, 'Email', _c.email == null ? null : () => openLink(context, emailUri(_c.email!))),
                    _Action(Icons.send_rounded, 'Follow up', () async {
                      await openPage(context, FollowUpScreen(contact: _c));
                      // Pick up a status change made there.
                      if (!context.mounted) return;
                      final fresh = AppScope.read(context).contacts.where((x) => x.row == _c.row && _c.row > 0);
                      if (fresh.isNotEmpty) setState(() => _c = fresh.first);
                    }),
                  ],
                ),
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  onPressed: _saveToPhone,
                  icon: const Icon(Icons.person_add_alt_1_outlined),
                  label: const Text('Save to phone contacts'),
                ),
              ],
            ),
          ),
          const SectionHeader('Status'),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final st in statuses)
                PillChip(
                  st,
                  selected: _c.status == st,
                  hot: st == 'Hot',
                  onTap: () => _c.status == st || _saving ? null : _update({'Status': st}),
                ),
            ],
          ),
          const SectionHeader('Tags'),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final t in tagChoices)
                PillChip(t, selected: _c.tags.contains(t), hot: t == 'Hot lead', onTap: () => _saving ? null : _toggleTag(t)),
            ],
          ),
          const SectionHeader('Conversation note'),
          VoiceNoteField(controller: _note),
          ValueListenableBuilder(
            valueListenable: _note,
            builder: (context, _, _) {
              final changed = _note.text.trim() != (_c.note ?? '');
              if (!changed) return const SizedBox.shrink();
              return Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: _saving
                      ? null
                      : () => _update({'Conversation Note': _note.text.trim().isEmpty ? null : _note.text.trim()}, done: 'Note saved.'),
                  child: const Text('Save note'),
                ),
              );
            },
          ),
          const SectionHeader('Details'),
          Panel(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                for (final col in detailColumns)
                  if (_c[col] != null) _DetailRow(label: col, value: _c[col]!),
                for (final entry in linkColumns.entries)
                  if (_c[entry.key] != null)
                    ListTile(
                      leading: const Icon(Icons.image_outlined),
                      title: Text(entry.value),
                      trailing: const Icon(Icons.open_in_new, size: 18),
                      onTap: () => openLink(context, Uri.parse(_c[entry.key]!)),
                    ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Action extends StatelessWidget {
  const _Action(this.icon, this.label, this.onTap);
  final IconData icon;
  final String label;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final enabled = onTap != null;
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Column(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: enabled ? AppColors.primarySoft : const Color(0xFFF0F1F4),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(icon, color: enabled ? AppColors.primary : AppColors.muted),
              ),
              const SizedBox(height: 6),
              Text(label, style: TextStyle(fontSize: 12.5, color: enabled ? AppColors.text : AppColors.muted)),
            ],
          ),
        ),
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 110, child: Text(label, style: Theme.of(context).textTheme.bodySmall?.copyWith(fontSize: 13))),
          Expanded(child: SelectableText(value, style: const TextStyle(fontSize: 14.5))),
        ],
      ),
    );
  }
}
