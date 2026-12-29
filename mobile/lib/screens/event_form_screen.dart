import '../app_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../theme.dart';
import '../ui.dart';
import 'event_qr_screen.dart';

/// "New event": its name and, if visitors are to fill in their own details, the fields of the form behind its QR code.
/// With [event], edits that event's form (the name is renamed from the event list).
class EventFormScreen extends StatefulWidget {
  const EventFormScreen({super.key, this.event});
  final String? event;

  @override
  State<EventFormScreen> createState() => _EventFormScreenState();
}

class _EventFormScreenState extends State<EventFormScreen> {
  late final _name = TextEditingController(text: widget.event);
  late final List<FormFieldSpec> _fields = [...?AppScope.read(context).formFor(widget.event)?.fields];
  bool _formats = false;
  bool _busy = false;

  static const _maxFields = 20;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _addField() async {
    final field = await showModalBottomSheet<FormFieldSpec>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const SafeArea(child: _AddField()),
    );
    if (field != null && mounted) setState(() => _fields.add(field));
  }

  Future<void> _save({required bool showQr}) async {
    final name = _name.text.trim();
    if (name.isEmpty) return snack(context, "Enter the event's name.", kind: Toast.error);
    if (_fields.isEmpty && (showQr || widget.event != null)) {
      return snack(context, 'Add at least one field for visitors to fill in.', kind: Toast.info);
    }
    final s = AppScope.read(context);
    setState(() => _busy = true);
    try {
      // Without fields it's just an event, which also works offline.
      _fields.isEmpty ? await s.setEvent(name) : await s.saveEventForm(name, _fields);
      if (!mounted) return;
      final navigator = Navigator.of(context);
      if (showQr) {
        navigator.pushReplacement(MaterialPageRoute(builder: (_) => AppScope(state: s, child: EventQrScreen(event: name))));
      } else {
        snack(context, 'New cards are saved to "$name".', kind: Toast.success);
        navigator.pop();
      }
    } on ApiException catch (e) {
      if (mounted) await showError(context, "Couldn't save the event", e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    // The field lists of other events' forms, each once.
    final formats = <String, List<FormFieldSpec>>{
      for (final f in AppScope.of(context).eventForms)
        if (f.name != widget.event) f.fields.map((x) => '${x.label}|${x.type}|${x.required}').join('\n'): f.fields,
    }.values.toList();

    return Scaffold(
      appBar: PageHeader(widget.event == null ? 'New event' : 'Visitor form'),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
                children: [
                  TextField(
                    controller: _name,
                    readOnly: widget.event != null,
                    autofocus: widget.event == null,
                    maxLength: 200,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: pillField('Enter event name'),
                  ),
                  const SizedBox(height: 6),
                  Text('Cards you scan next are saved in this event.', style: theme.textTheme.bodySmall),
                  const SizedBox(height: 18),
                  Text('Visitor form fields', style: theme.textTheme.titleSmall),
                  const SizedBox(height: 10),
                  if (_fields.isNotEmpty)
                    ReorderableListView(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      buildDefaultDragHandles: false,
                      onReorderItem: (from, to) => setState(() => _fields.insert(to, _fields.removeAt(from))),
                      children: [
                        for (final (i, f) in _fields.indexed)
                          Padding(
                            key: ObjectKey(f),
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Panel(
                              padding: const EdgeInsets.fromLTRB(10, 8, 4, 8),
                              child: Row(
                                children: [
                                  ReorderableDragStartListener(
                                    index: i,
                                    child: const Icon(AppIcons.gripVertical, color: AppColors.muted),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(f.label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                                        Text('${fieldTypes[f.type]}${f.required ? ' · Required' : ''}',
                                            style: theme.textTheme.bodySmall),
                                      ],
                                    ),
                                  ),
                                  IconButton(
                                    tooltip: 'Remove',
                                    icon: const Icon(AppIcons.trash2, color: AppColors.danger),
                                    onPressed: () => setState(() => _fields.removeAt(i)),
                                  ),
                                ],
                              ),
                            ),
                          ),
                      ],
                    ),
                  if (_fields.length < _maxFields)
                    FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: AppColors.primarySoft, foregroundColor: AppColors.primary),
                      onPressed: _addField,
                      icon: const Icon(AppIcons.plus),
                      label: const Text('Add field'),
                    ),
                  if (formats.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Panel(
                      padding: EdgeInsets.zero,
                      child: Column(
                        children: [
                          ListTile(
                            title: const Text('Use fields from a past format', style: TextStyle(fontSize: 14)),
                            trailing: Icon(_formats ? AppIcons.chevronUp : AppIcons.chevronDown),
                            onTap: () => setState(() => _formats = !_formats),
                          ),
                          if (_formats)
                            for (final (i, fields) in formats.indexed)
                              ListTile(
                                dense: true,
                                title: Text('Format ${i + 1}', style: const TextStyle(fontWeight: FontWeight.w600)),
                                subtitle: Text(fields.map((f) => f.label).join(', ')),
                                onTap: () => setState(() {
                                  _fields
                                    ..clear()
                                    ..addAll(fields);
                                  _formats = false;
                                }),
                              ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
              child: Row(
                children: [
                  Expanded(
                    child: FilledButton(
                      onPressed: _busy ? null : () => _save(showQr: false),
                      child: Text(widget.event == null ? 'Create event' : 'Save form'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
                      onPressed: _busy ? null : () => _save(showQr: true),
                      child: const Text('Generate QR'),
                    ),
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

/// The "Add field" sheet: the question, the kind of answer, and whether it must be filled in.
class _AddField extends StatefulWidget {
  const _AddField();

  @override
  State<_AddField> createState() => _AddFieldState();
}

class _AddFieldState extends State<_AddField> {
  final _label = TextEditingController();
  String _type = 'short';
  bool _required = false;

  @override
  void dispose() {
    _label.dispose();
    super.dispose();
  }

  void _add() {
    final label = _label.text.trim();
    if (label.isNotEmpty) Navigator.pop(context, FormFieldSpec(label, _type, _required));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Add field', style: theme.textTheme.titleMedium),
          const SizedBox(height: 2),
          Text('Visitors see this name on the form.', style: theme.textTheme.bodySmall),
          const SizedBox(height: 14),
          TextField(
            controller: _label,
            autofocus: true,
            maxLength: 80,
            textCapitalization: TextCapitalization.sentences,
            onSubmitted: (_) => _add(),
            decoration: pillField('Enter field name'),
          ),
          const SizedBox(height: 12),
          Text('Answer type', style: theme.textTheme.bodySmall),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final MapEntry(:key, :value) in fieldTypes.entries)
                PillChip(value, selected: _type == key, onTap: () => setState(() => _type = key)),
            ],
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Required field', style: TextStyle(fontSize: 14)),
            value: _required,
            onChanged: (v) => setState(() => _required = v),
          ),
          FilledButton.icon(onPressed: _add, icon: const Icon(AppIcons.plus), label: const Text('Add field')),
        ],
      ),
    );
  }
}
