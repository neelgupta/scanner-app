import 'package:file_picker/file_picker.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../email_api.dart';
import '../google_account.dart';
import '../main.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import 'auth_layout.dart';
import 'email_details.dart';
import 'email_report_screen.dart';

/// Profile → Email templates: up to 5 emails that go to the people whose cards you save, from your own Gmail.
/// Each has a title, an on/off status, the event it's for (or all events), when it goes (right after the card is
/// saved, at a time of day, or only when you send it yourself), the subject and text with {{variables}}, buttons
/// (clicks are counted: Clicks report) and files to attach.
class EmailTemplatesScreen extends StatefulWidget {
  const EmailTemplatesScreen({super.key});

  @override
  State<EmailTemplatesScreen> createState() => _EmailTemplatesScreenState();
}

class _EmailTemplatesScreenState extends State<EmailTemplatesScreen> {
  EmailSetup? _setup;
  String? _error;
  bool _connecting = false;

  /// Clicks per template (Clicks report), shown on each card. Empty if it couldn't be loaded.
  Map<String, ClickReport> _clicks = {};

  /// All template emails together (top of the list).
  OverallReport? _overall;

  EmailApi get _api => EmailApi(AppScope.read(context).session);

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final s = await _api.setup();
      if (mounted) setState(() => (_setup = s, _error = null));
      // The click counts are extra: the templates show without them (e.g. a server from before buttons).
      final tz = (await FlutterTimezone.getLocalTimezone()).identifier;
      final report = await _api.report(tz: tz).catchError((_) => (overall: null, templates: <ClickReport>[]));
      if (mounted) {
        setState(() {
          _clicks = {for (final r in report.templates) r.templateId: r};
          _overall = report.overall;
        });
      }
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (e) {
      if (mounted) setState(() => _error = "Couldn't load your templates. Pull down to try again.");
    }
  }

  /// The account Gmail connects with by default: the one connected for Drive, or else the one the user logged in
  /// with (their account email).
  String? get _defaultAccount => GoogleAccount.instance.email ?? AppScope.read(context).session.email;

  /// [pick]: choose another Google account (to send from a different address).
  Future<void> _connectGmail({bool pick = false}) async {
    setState(() => _connecting = true);
    try {
      final code = await GoogleAccount.instance.gmailServerCode(pickAccount: pick, preferEmail: _defaultAccount);
      if (code == null) return;
      final email = await _api.connectGmail(code);
      if (mounted) snack(context, 'Emails will be sent from $email.', kind: Toast.success);
      await _load();
    } catch (e) {
      if (mounted) await showError(context, "Couldn't connect Gmail", e);
    } finally {
      if (mounted) setState(() => _connecting = false);
    }
  }

  Future<void> _disconnectGmail() async {
    final ok = await confirm(
      context,
      icon: Icons.link_off_rounded,
      title: 'Disconnect Gmail?',
      message: "Template emails stop going out. Ones not sent yet wait, and go once you connect Gmail again.",
      confirmLabel: 'Disconnect',
      danger: true,
    );
    if (!ok || !mounted) return;
    try {
      await _api.disconnectGmail();
      await _load();
      if (mounted) snack(context, 'Gmail disconnected.', kind: Toast.success);
    } catch (e) {
      if (mounted) await showError(context, "Couldn't disconnect Gmail", e);
    }
  }

  Future<void> _open([EmailTemplate? t]) async {
    final setup = _setup!;
    final changed = await openPage<bool>(context, TemplateEditorScreen(template: t, setup: setup));
    if (changed == true) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final setup = _setup;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Email templates'),
        actions: [
          IconButton(
            tooltip: 'Clicks report',
            icon: const Icon(Icons.insights_rounded),
            onPressed: () => openPage(context, const EmailReportScreen()),
          ),
          IconButton(
            tooltip: 'Sent emails',
            icon: const Icon(Icons.outbox_outlined),
            onPressed: () => openPage(context, const SentEmailsScreen()),
          ),
        ],
      ),
      floatingActionButton: setup == null || setup.templates.length >= setup.maxTemplates
          ? null
          : FloatingActionButton.extended(
              onPressed: () => _open(),
              icon: const Icon(Icons.add),
              label: const Text('New template'),
            ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 100)),
          children: [
            if (_error != null)
              Panel(child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)))
            else if (setup == null)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else ...[
              _GmailPanel(
                setup: setup,
                busy: _connecting,
                defaultAccount: _defaultAccount,
                onConnect: () => _connectGmail(),
                onPickAccount: () => _connectGmail(pick: true),
                onDisconnect: _disconnectGmail,
              ),
              if (_overall case final o?) ...[
                const SizedBox(height: 14),
                OverallStrip(overall: o, onTap: () => openPage(context, const EmailReportScreen())),
              ],
              const SizedBox(height: 20),
              Row(
                children: [
                  Expanded(child: Text('Templates', style: theme.textTheme.titleMedium)),
                  Text('${setup.templates.length} of ${setup.maxTemplates}', style: theme.textTheme.bodySmall),
                ],
              ),
              const SizedBox(height: 10),
              if (setup.templates.isEmpty)
                Panel(
                  child: Column(
                    children: [
                      const Icon(Icons.mark_email_read_outlined, size: 40, color: AppColors.muted),
                      const SizedBox(height: 8),
                      Text('No templates yet', style: theme.textTheme.titleSmall),
                      const SizedBox(height: 4),
                      Text(
                        'Write a thank-you email once: everyone whose card you save gets it, with their name filled in.',
                        textAlign: TextAlign.center,
                        style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
                      ),
                    ],
                  ),
                )
              else
                for (final t in setup.templates) ...[
                  _TemplateCard(
                    template: t,
                    clicks: _clicks[t.id],
                    onTap: () => _open(t),
                    onClicks: () => openPage(context, EmailReportScreen(templateId: t.id)),
                  ),
                  const SizedBox(height: 10),
                ],
              if (setup.templates.length >= setup.maxTemplates)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    'You have ${setup.maxTemplates} templates, the most you can keep. Delete one to add another.',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodySmall,
                  ),
                ),
              const SizedBox(height: 12),
              Text(
                'When you save a card that has an email address, the active template for its event is sent (one for '
                'the event wins over one for all events). Cards without an email address get nothing.',
                style: theme.textTheme.bodySmall,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _GmailPanel extends StatelessWidget {
  const _GmailPanel({
    required this.setup,
    required this.busy,
    required this.defaultAccount,
    required this.onConnect,
    required this.onPickAccount,
    required this.onDisconnect,
  });
  final EmailSetup setup;
  final bool busy;

  /// Shown on the connect button: the account it connects unless another is picked.
  final String? defaultAccount;
  final VoidCallback onConnect;

  /// Choose a different Google account to send from.
  final VoidCallback onPickAccount;
  final VoidCallback onDisconnect;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (setup.gmail != null) {
      return Panel(
        color: AppColors.goodSoft,
        child: Row(
          children: [
            const Icon(Icons.verified_rounded, color: AppColors.good),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Sending from your Gmail', style: theme.textTheme.titleSmall),
                  Text(setup.gmail!, style: theme.textTheme.bodyMedium),
                ],
              ),
            ),
            Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                TextButton(onPressed: busy ? null : onPickAccount, child: const Text('Change')),
                TextButton(
                  onPressed: busy ? null : onDisconnect,
                  style: TextButton.styleFrom(foregroundColor: const Color(0xFFDC2626)),
                  child: const Text('Disconnect'),
                ),
              ],
            ),
          ],
        ),
      );
    }
    return Panel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.mail_lock_outlined, color: AppColors.primary),
              const SizedBox(width: 10),
              Expanded(child: Text('Connect Gmail to send automatically', style: theme.textTheme.titleSmall)),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            setup.gmailAvailable
                ? 'Template emails are sent from your own Gmail, so replies come to you. Until it\'s connected, emails '
                    'wait in Sent emails and you can send each one from your phone\'s mail app with one tap.'
                : 'Automatic sending from Gmail is coming soon. Until then, your emails wait in Sent emails (top '
                    'right), and you can send each one from your phone\'s mail app with one tap.',
            style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
          ),
          if (setup.waitingForGmail > 0) ...[
            const SizedBox(height: 8),
            Text(
              setup.gmailAvailable
                  ? '${setup.waitingForGmail} ${setup.waitingForGmail == 1 ? 'email is' : 'emails are'} waiting. They go '
                      'out when you connect Gmail.'
                  : '${setup.waitingForGmail} ${setup.waitingForGmail == 1 ? 'email is' : 'emails are'} waiting to be sent.',
              style: const TextStyle(color: AppColors.hot, fontWeight: FontWeight.w700),
            ),
          ],
          const SizedBox(height: 12),
          if (setup.gmailAvailable)
            ...[
              GoogleButton(
                label: defaultAccount == null ? 'Connect Gmail' : 'Send from $defaultAccount',
                busy: busy,
                onPressed: busy ? null : onConnect,
              ),
              Center(
                child: TextButton(
                  onPressed: busy ? null : onPickAccount,
                  child: const Text('Use a different Google account'),
                ),
              ),
            ]
          else
            OutlinedButton.icon(
              onPressed: () => openPage(context, const SentEmailsScreen()),
              icon: const Icon(Icons.outbox_outlined),
              label: const Text('Open Sent emails'),
            ),
        ],
      ),
    );
  }
}

String _timeLabel(String hhmm) {
  final [h, m] = hhmm.split(':').map(int.parse).toList();
  final hour = h % 12 == 0 ? 12 : h % 12;
  return '$hour:${m.toString().padLeft(2, '0')} ${h < 12 ? 'AM' : 'PM'}';
}

class _TemplateCard extends StatelessWidget {
  const _TemplateCard({required this.template, required this.onTap, this.clicks, required this.onClicks});
  final EmailTemplate template;
  final VoidCallback onTap;

  /// Its emails sent and button clicks; null while loading or when unavailable.
  final ClickReport? clicks;

  /// Opens the Clicks report for this template.
  final VoidCallback onClicks;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final t = template;
    Widget fact(IconData icon, String text) => Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Row(
            children: [
              Icon(icon, size: 15, color: AppColors.muted),
              const SizedBox(width: 6),
              Expanded(child: Text(text, style: theme.textTheme.bodySmall?.copyWith(fontSize: 13), overflow: TextOverflow.ellipsis)),
            ],
          ),
        );
    return Panel(
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text(t.title, style: theme.textTheme.titleMedium, overflow: TextOverflow.ellipsis)),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: t.active ? AppColors.goodSoft : AppColors.background,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  t.active ? 'ACTIVE' : 'OFF',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: t.active ? AppColors.good : AppColors.muted,
                  ),
                ),
              ),
            ],
          ),
          fact(Icons.subject_rounded, t.subject),
          fact(Icons.event_outlined, t.event ?? 'All events'),
          fact(
            t.manual ? Icons.touch_app_outlined : t.auto ? Icons.bolt_rounded : Icons.schedule_rounded,
            t.manual
                ? 'Sent only when you send it (Email in the chat or on a contact)'
                : t.auto
                    ? 'Sent right after you save the card'
                    : 'Sent at ${_timeLabel(t.sendTime ?? '18:00')}',
          ),
          if (t.buttons.isNotEmpty)
            fact(Icons.smart_button_outlined, t.buttons.map((b) => b.label).join(' · ')),
          if (t.attachments.isNotEmpty)
            fact(Icons.attach_file_rounded, '${t.attachments.length} ${t.attachments.length == 1 ? 'file' : 'files'} attached'),
          if (clicks case final c?) ...[
            const SizedBox(height: 10),
            // Sent and clicks at a glance; tap for who clicked what.
            Material(
              color: AppColors.primarySoft,
              borderRadius: BorderRadius.circular(12),
              child: InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: onClicks,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                  child: Row(
                    children: [
                      const Icon(Icons.insights_rounded, size: 18, color: AppColors.primary),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          [
                            '${c.sent} sent',
                            if (t.buttons.isNotEmpty || c.buttons.any((b) => b.clicks > 0)) ...[
                              '${c.buttons.fold(0, (n, b) => n + b.clicks)} clicks',
                              '${c.clickedBy} ${c.clickedBy == 1 ? 'person' : 'people'} clicked',
                            ],
                          ].join(' · '),
                          style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w700, fontSize: 13),
                        ),
                      ),
                      const Text('View', style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.w700, fontSize: 13)),
                      const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.primary),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

// ---------- Editor ----------

/// The {{variables}} a template can use, with what they're filled in with.
const _variables = [
  ('first_name', 'First name'),
  ('name', 'Full name'),
  ('company', 'Company'),
  ('designation', 'Designation'),
  ('event', 'Event'),
  ('my_name', 'My name'),
  ('my_email', 'My email'),
  ('my_phone', 'My phone'),
];

const _starterBody = 'Hi {{first_name}},\n\n'
    'It was great meeting you. As promised, here are my details. Let me know a good time to talk.\n\n'
    'Best regards,\n{{my_name}}\n{{my_phone}}';

class TemplateEditorScreen extends StatefulWidget {
  const TemplateEditorScreen({super.key, this.template, required this.setup});
  final EmailTemplate? template;
  final EmailSetup setup;

  @override
  State<TemplateEditorScreen> createState() => _TemplateEditorScreenState();
}

class _TemplateEditorScreenState extends State<TemplateEditorScreen> {
  late final EmailTemplate _t = widget.template == null
      ? EmailTemplate(body: _starterBody, sendTime: '18:00')
      : EmailTemplate.fromJson({
          'id': widget.template!.id,
          'title': widget.template!.title,
          'subject': widget.template!.subject,
          'body': widget.template!.body,
          'active': widget.template!.active,
          'event': widget.template!.event,
          'mode': widget.template!.mode,
          'sendTime': widget.template!.sendTime ?? '18:00',
          'attachments': [
            for (final a in widget.template!.attachments) {'id': a.id, 'filename': a.filename, 'size': a.size},
          ],
          'buttons': [
            for (final b in widget.template!.buttons) {'label': b.label, 'url': b.url},
          ],
        });
  late final _title = TextEditingController(text: _t.title);
  late final _subject = TextEditingController(text: widget.template?.subject ?? 'Great meeting you, {{first_name}}');
  late final _body = TextEditingController(text: _t.body);
  /// The buttons being edited: what each says and the link it opens.
  late final _buttons = [
    for (final b in _t.buttons) (label: TextEditingController(text: b.label), url: TextEditingController(text: b.url)),
  ];
  final _subjectFocus = FocusNode();
  final _bodyFocus = FocusNode();

  /// The field variables go into: the last one typed in (the text, to start).
  TextEditingController? _lastField;

  /// Files picked here, uploaded when the template is saved.
  final _newFiles = <({PlatformFile file, int size})>[];

  /// Saved files removed here, deleted when the template is saved.
  final _removed = <String>{};
  bool _saving = false;

  bool get _isNew => widget.template == null;

  @override
  void initState() {
    super.initState();
    _subjectFocus.addListener(() => _subjectFocus.hasFocus ? _lastField = _subject : null);
    _bodyFocus.addListener(() => _bodyFocus.hasFocus ? _lastField = _body : null);
  }

  @override
  void dispose() {
    _title.dispose();
    _subject.dispose();
    _body.dispose();
    for (final b in _buttons) {
      b.label.dispose();
      b.url.dispose();
    }
    _subjectFocus.dispose();
    _bodyFocus.dispose();
    super.dispose();
  }

  /// Puts {{key}} where the cursor is in the subject or text (at the end if there's no cursor).
  void _insert(String key) {
    final field = _lastField ?? _body;
    final token = '{{$key}}';
    final sel = field.selection;
    final text = field.text;
    final start = sel.isValid ? sel.start : text.length;
    final end = sel.isValid ? sel.end : text.length;
    field.value = TextEditingValue(
      text: text.replaceRange(start, end, token),
      selection: TextSelection.collapsed(offset: start + token.length),
    );
    (field == _subject ? _subjectFocus : _bodyFocus).requestFocus();
  }

  Future<void> _pickTime() async {
    final [h, m] = (_t.sendTime ?? '18:00').split(':').map(int.parse).toList();
    final picked = await showTimePicker(context: context, initialTime: TimeOfDay(hour: h, minute: m));
    if (picked != null) {
      setState(() => _t.sendTime = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}');
    }
  }

  int get _fileCount => _t.attachments.where((a) => !_removed.contains(a.id)).length + _newFiles.length;

  Future<void> _pickFiles() async {
    final setup = widget.setup;
    final room = setup.maxAttachments - _fileCount;
    if (room <= 0) return snack(context, 'Up to ${setup.maxAttachments} files per template.');
    final List<PlatformFile> picked;
    try {
      picked = await FilePicker.pickFiles();
    } catch (e) {
      // e.g. an app build from before the file picker was added: say so instead of doing nothing.
      if (mounted) await showError(context, "Couldn't open your files", e);
      return;
    }
    if (picked.isEmpty || !mounted) return;
    final files = [for (final f in picked) (file: f, size: await f.length() ?? 0)];
    if (!mounted) return;
    final tooBig = files.where((f) => f.size > setup.maxAttachmentBytes).map((f) => f.file.name).toList();
    final ok = files.where((f) => f.size > 0 && f.size <= setup.maxAttachmentBytes).take(room).toList();
    setState(() => _newFiles.addAll(ok));
    if (tooBig.isNotEmpty) {
      snack(context, '${tooBig.join(', ')}: over ${setup.maxAttachmentBytes ~/ (1024 * 1024)} MB, not added.', kind: Toast.error);
    } else if (files.length > ok.length) {
      snack(context, 'Only ${setup.maxAttachments} files fit in a template.');
    }
  }

  Future<void> _save() async {
    final title = _title.text.trim();
    final subject = _subject.text.trim();
    final body = _body.text.trim();
    final buttons = [
      for (final b in _buttons)
        if (b.label.text.trim().isNotEmpty || b.url.text.trim().isNotEmpty) TemplateButton(b.label.text.trim(), b.url.text.trim()),
    ];
    final problem = title.isEmpty
        ? 'Give the template a title.'
        : subject.isEmpty
            ? "Write the email's subject."
            : body.isEmpty
                ? 'Write the email.'
                : buttons.any((b) => b.label.isEmpty)
                    ? 'Write what each button says.'
                    : buttons.any((b) => b.url.isEmpty)
                        ? 'Add the link each button opens.'
                        : null;
    if (problem != null) return snack(context, problem, kind: Toast.error);
    setState(() => _saving = true);
    final api = EmailApi(AppScope.read(context).session);
    try {
      _t
        ..title = title
        ..subject = subject
        ..body = body
        ..buttons = buttons;
      final tz = (await FlutterTimezone.getLocalTimezone()).identifier;
      final saved = await api.save(_t, tz);
      _t.id = saved.id;
      for (final id in _removed) {
        await api.removeAttachment(saved.id!, id);
      }
      _removed.clear();
      while (_newFiles.isNotEmpty) {
        final f = _newFiles.first.file;
        await api.attach(saved.id!, f.name, _mime(f.name), await f.readAsBytes());
        _newFiles.removeAt(0);
      }
      if (!mounted) return;
      final noGmail = widget.setup.gmail == null && _t.active;
      snack(
        context,
        noGmail ? 'Template saved. Connect Gmail so it can be sent.' : 'Template saved.',
        kind: Toast.success,
      );
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) await showError(context, "Couldn't save the template", e);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    final ok = await confirm(
      context,
      icon: Icons.delete_outline_rounded,
      title: 'Delete this template?',
      message: "Its emails that haven't gone out yet won't be sent.",
      confirmLabel: 'Delete',
      danger: true,
    );
    if (!ok || !mounted) return;
    try {
      await EmailApi(AppScope.read(context).session).delete(_t.id!);
      if (!mounted) return;
      snack(context, 'Template deleted.', kind: Toast.success);
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) await showError(context, "Couldn't delete the template", e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final s = AppScope.of(context);
    // The event list: All events, the user's events, and this template's own one if it's no longer in the list.
    final events = [...s.events, if (_t.event != null && !s.events.contains(_t.event)) _t.event!];
    Widget label(String text) => Padding(
          padding: const EdgeInsets.only(top: 18, bottom: 8),
          child: Text(text, style: theme.textTheme.titleSmall),
        );
    return Scaffold(
      appBar: AppBar(
        title: Text(_isNew ? 'New template' : 'Edit template'),
        actions: [
          if (!_isNew) IconButton(tooltip: 'Delete', icon: const Icon(Icons.delete_outline_rounded), onPressed: _delete),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: FilledButton(
            onPressed: _saving ? null : _save,
            child: _saving
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                : const Text('Submit'),
          ),
        ),
      ),
      body: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 24)),
        children: [
          TextField(
            controller: _title,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Title', hintText: 'e.g. Thank you after the expo'),
          ),
          const SizedBox(height: 8),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Active'),
            subtitle: Text(
              !_t.active
                  ? 'Off: nothing is sent'
                  : _t.manual
                      ? 'Ready to send from the chat or a contact'
                      : 'Sent to the cards you save',
            ),
            value: _t.active,
            onChanged: (v) => setState(() => _t.active = v),
          ),

          label('Event'),
          DropdownButtonFormField<String?>(
            initialValue: _t.event,
            isExpanded: true,
            decoration: const InputDecoration(prefixIcon: Icon(Icons.event_outlined)),
            items: [
              const DropdownMenuItem(value: null, child: Text('All events')),
              for (final e in events) DropdownMenuItem(value: e, child: Text(e, overflow: TextOverflow.ellipsis)),
            ],
            onChanged: (v) => setState(() => _t.event = v),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              _t.event == null
                  ? "Used for every card, unless another template is for the card's event."
                  : 'Used only for cards saved under ${_t.event}.',
              style: theme.textTheme.bodySmall,
            ),
          ),

          label('When to send'),
          Row(
            children: [
              for (final (i, (mode, icon, text)) in const [
                ('auto', Icons.bolt_rounded, 'Instantly'),
                ('scheduled', Icons.schedule_rounded, 'At a time'),
                ('manual', Icons.touch_app_outlined, 'Manually'),
              ].indexed) ...[
                if (i > 0) const SizedBox(width: 8),
                Expanded(
                  child: _ModeTile(
                    icon: icon,
                    label: text,
                    selected: _t.mode == mode,
                    onTap: () => setState(() => _t.mode = mode),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 8),
          if (_t.auto)
            Text('Sent right after you save the card.', style: theme.textTheme.bodySmall)
          else if (_t.manual)
            Text(
              'Never sent on its own. Send it yourself with Email in the chat or on a contact\'s page.',
              style: theme.textTheme.bodySmall,
            )
          else ...[
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.access_time_rounded),
              title: Text('Send at ${_timeLabel(_t.sendTime ?? '18:00')}'),
              subtitle: const Text('Cards saved after this time are sent the next day.'),
              trailing: const Icon(Icons.edit_outlined),
              onTap: _pickTime,
            ),
          ],

          label('Email'),
          TextField(
            controller: _subject,
            focusNode: _subjectFocus,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Subject'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _body,
            focusNode: _bodyFocus,
            minLines: 8,
            maxLines: 20,
            keyboardType: TextInputType.multiline,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Content', alignLabelWithHint: true),
          ),
          const SizedBox(height: 10),
          Text('Tap to add a detail where the cursor is:', style: theme.textTheme.bodySmall),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final (key, name) in _variables)
                ActionChip(
                  label: Text(name),
                  avatar: const Icon(Icons.data_object_rounded, size: 16),
                  visualDensity: VisualDensity.compact,
                  onPressed: () => _insert(key),
                ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              'A missing name becomes "there" (Hi there,). Other missing details are left empty.',
              style: theme.textTheme.bodySmall,
            ),
          ),

          label('Buttons'),
          for (final (i, b) in _buttons.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Panel(
                padding: const EdgeInsets.fromLTRB(12, 4, 4, 10),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text('Button ${i + 1}', style: theme.textTheme.labelLarge)),
                        IconButton(
                          tooltip: 'Remove',
                          icon: const Icon(Icons.close_rounded),
                          onPressed: () => setState(() {
                            _buttons.removeAt(i);
                            b.label.dispose();
                            b.url.dispose();
                          }),
                        ),
                      ],
                    ),
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: Column(
                        children: [
                          TextField(
                            controller: b.label,
                            textCapitalization: TextCapitalization.sentences,
                            maxLength: 40,
                            decoration: const InputDecoration(
                              labelText: 'Button text',
                              hintText: 'e.g. Book a call',
                              counterText: '',
                            ),
                          ),
                          const SizedBox(height: 8),
                          TextField(
                            controller: b.url,
                            keyboardType: TextInputType.url,
                            autocorrect: false,
                            decoration: const InputDecoration(
                              labelText: 'Link',
                              hintText: 'https://… (website, form, WhatsApp, calendar)',
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          if (_buttons.length < widget.setup.maxButtons)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () => setState(() => _buttons.add((label: TextEditingController(), url: TextEditingController()))),
                icon: const Icon(Icons.add_rounded),
                label: Text(_buttons.isEmpty ? 'Add a button (website, brochure, book a call…)' : 'Add another button'),
              ),
            ),
          Text(
            'Up to ${widget.setup.maxButtons}, shown under the text. Every click is counted: see who clicked in '
            'Clicks report (top of Email templates).',
            style: theme.textTheme.bodySmall,
          ),

          label('Attachments'),
          for (final a in _t.attachments.where((a) => !_removed.contains(a.id)))
            _FileRow(name: a.filename, size: a.size, onRemove: () => setState(() => _removed.add(a.id))),
          for (final f in _newFiles)
            _FileRow(name: f.file.name, size: f.size, onRemove: () => setState(() => _newFiles.remove(f))),
          if (_fileCount < widget.setup.maxAttachments)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: _pickFiles,
                icon: const Icon(Icons.attach_file_rounded),
                label: Text(_fileCount == 0 ? 'Add a file (brochure, price list…)' : 'Add another file'),
              ),
            ),
          Text(
            'Up to ${widget.setup.maxAttachments} files, ${widget.setup.maxAttachmentBytes ~/ (1024 * 1024)} MB each. '
            'They go with every email of this template.',
            style: theme.textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}

/// One "When to send" choice: icon above its name, highlighted when chosen.
class _ModeTile extends StatelessWidget {
  const _ModeTile({required this.icon, required this.label, required this.selected, required this.onTap});
  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? AppColors.primary : AppColors.muted;
    return Material(
      color: selected ? AppColors.primarySoft : AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: selected ? AppColors.primary : AppColors.border, width: selected ? 1.5 : 1),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
          child: Column(
            children: [
              Icon(icon, color: color, size: 22),
              const SizedBox(height: 6),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  label,
                  maxLines: 1,
                  style: TextStyle(
                    color: selected ? AppColors.primary : AppColors.text,
                    fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                    fontSize: 14,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _mime(String name) {
  final ext = name.split('.').last.toLowerCase();
  return const {
        'pdf': 'application/pdf',
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'png': 'image/png',
        'webp': 'image/webp',
        'doc': 'application/msword',
        'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'xls': 'application/vnd.ms-excel',
        'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'ppt': 'application/vnd.ms-powerpoint',
        'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'txt': 'text/plain',
        'csv': 'text/csv',
        'zip': 'application/zip',
      }[ext] ??
      'application/octet-stream';
}

String _size(int bytes) =>
    bytes < 1024 * 1024 ? '${(bytes / 1024).ceil()} KB' : '${(bytes / 1024 / 1024).toStringAsFixed(1)} MB';

class _FileRow extends StatelessWidget {
  const _FileRow({required this.name, required this.size, required this.onRemove});
  final String name;
  final int size;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) => ListTile(
        contentPadding: EdgeInsets.zero,
        dense: true,
        leading: const Icon(Icons.insert_drive_file_outlined),
        title: Text(name, overflow: TextOverflow.ellipsis),
        subtitle: Text(_size(size)),
        trailing: IconButton(tooltip: 'Remove', icon: const Icon(Icons.close_rounded), onPressed: onRemove),
      );
}

// ---------- Sent emails ----------

/// The latest template emails: waiting for Gmail, scheduled, sent and failed. One not sent yet can be cancelled, or
/// sent by hand from the phone's mail app (without the attachments).
class SentEmailsScreen extends StatefulWidget {
  const SentEmailsScreen({super.key});

  @override
  State<SentEmailsScreen> createState() => _SentEmailsScreenState();
}

class _SentEmailsScreenState extends State<SentEmailsScreen> {
  List<SentEmail>? _emails;
  String? _error;

  EmailApi get _api => EmailApi(AppScope.read(context).session);

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await _api.outbox();
      if (mounted) setState(() => (_emails = list, _error = null));
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } catch (e) {
      if (mounted) setState(() => _error = e is ApiException ? e.message : "Couldn't load your emails.");
    }
  }

  Future<void> _sendByHand(SentEmail e) async {
    final opened = await openLink(context, emailUri(e.toEmail, subject: e.subject, body: e.bodyWithButtons));
    if (!opened || !mounted) return;
    final sent = await confirm(
      context,
      title: 'Did you send it?',
      message: 'Mark the email to ${e.toName ?? e.toEmail} as sent, so it isn\'t sent again from Gmail later.',
      confirmLabel: 'Yes, sent',
      cancelLabel: 'Not yet',
    );
    if (!sent || !mounted) return;
    try {
      await _api.markSentByHand(e.id);
      await _load();
      if (mounted) snack(context, 'Marked as sent.', kind: Toast.success);
    } catch (err) {
      if (mounted) await showError(context, "Couldn't update it", err);
    }
  }

  Future<void> _cancel(SentEmail e) async {
    final ok = await confirm(
      context,
      title: "Don't send this email?",
      message: 'The email to ${e.toName ?? e.toEmail} won\'t be sent.',
      confirmLabel: "Don't send",
      danger: true,
    );
    if (!ok || !mounted) return;
    try {
      await _api.cancel(e.id);
      await _load();
      if (mounted) snack(context, "Cancelled: the email won't be sent.", kind: Toast.success);
    } catch (err) {
      if (mounted) await showError(context, "Couldn't cancel it", err);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final list = _emails;
    return Scaffold(
      appBar: AppBar(title: const Text('Sent emails')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 32)),
          children: [
            if (_error != null)
              Panel(child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)))
            else if (list == null)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else if (list.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 48),
                child: Text(
                  'No template emails yet. They show up here when you save cards.',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
                ),
              )
            else
              for (final e in list) ...[_EmailCard(email: e, onSend: () => _sendByHand(e), onCancel: () => _cancel(e)), const SizedBox(height: 10)],
          ],
        ),
      ),
    );
  }
}

class _EmailCard extends StatelessWidget {
  const _EmailCard({required this.email, required this.onSend, required this.onCancel});
  final SentEmail email;
  final VoidCallback onSend;
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final e = email;
    final (String label, _, Color color) = emailState(e);
    final canAct = e.status == 'waiting_gmail' || e.status == 'pending' || e.status == 'failed';
    return Panel(
      // Tap: the whole email.
      onTap: () => showEmailDetails(context, e),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(e.toName ?? e.toEmail, style: theme.textTheme.titleSmall),
          if (e.toName != null) Text(e.toEmail, style: theme.textTheme.bodySmall),
          const SizedBox(height: 4),
          Text(e.subject, style: theme.textTheme.bodyMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 6),
          Row(
            children: [
              Icon(Icons.circle, size: 9, color: color),
              const SizedBox(width: 6),
              Expanded(child: Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 13))),
              if (e.templateTitle != null) Text(e.templateTitle!, style: theme.textTheme.bodySmall),
            ],
          ),
          if (e.error != null && e.status != 'sent' && e.status != 'cancelled')
            Padding(padding: const EdgeInsets.only(top: 4), child: Text(e.error!, style: theme.textTheme.bodySmall)),
          if (canAct)
            Wrap(
              spacing: 4,
              children: [
                if (e.status != 'pending') TextButton(onPressed: onSend, child: const Text('Send from mail app')),
                TextButton(
                  onPressed: onCancel,
                  style: TextButton.styleFrom(foregroundColor: const Color(0xFFDC2626)),
                  child: const Text("Don't send"),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

// ---------- Sending one by hand ----------

/// "Email" in the chat or on a contact's page: pick one of the user's templates (any: instant, at a time, manual, or
/// off) and send it to this person now. Returns the queued email, or null if nothing was sent.
Future<SentEmail?> sendTemplateEmail(BuildContext context, Contact c, {List<SentEmail> sent = const []}) async {
  final api = EmailApi(AppScope.read(context).session);
  EmailSetup setup;
  try {
    setup = await api.setup();
  } catch (e) {
    if (context.mounted) await showError(context, "Couldn't load your templates", e);
    return null;
  }
  if (!context.mounted) return null;
  final picked = await showModalBottomSheet<EmailTemplate>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheet) => _TemplatePicker(contact: c, setup: setup, sent: sent),
  );
  if (picked == null || !context.mounted) return null;
  if (picked.id == null) {
    // "Create a template" / "Connect Gmail": the Email templates page.
    await openPage(context, const EmailTemplatesScreen());
    return null;
  }
  try {
    final e = await api.sendNow(cardId: c.cardId!, templateId: picked.id!);
    if (context.mounted) {
      snack(
        context,
        e.status == 'waiting_gmail'
            ? 'Saved. It goes to ${c.email} once you connect Gmail (Profile → Email templates).'
            : 'Sending "${picked.title}" to ${c.email}…',
        kind: e.status == 'waiting_gmail' ? Toast.info : Toast.success,
      );
    }
    return e;
  } catch (e) {
    if (context.mounted) await showError(context, "Couldn't send the email", e);
    return null;
  }
}

/// "Email": the user's templates to choose from, with which were already sent to this person.
/// Pops the chosen template; a template without an id means "open Email templates" (create one, connect Gmail).
class _TemplatePicker extends StatelessWidget {
  const _TemplatePicker({required this.contact, required this.setup, required this.sent});
  final Contact contact;
  final EmailSetup setup;
  final List<SentEmail> sent;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final c = contact;
    final manage = EmailTemplate();
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(0, 0, 0, 12),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
              child: Text('Email ${c.title}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text(
                setup.gmail == null ? 'To ${c.email}' : 'To ${c.email} · from ${setup.gmail}',
                style: theme.textTheme.bodySmall,
              ),
            ),
            if (setup.gmail == null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Panel(
                  color: AppColors.hotSoft,
                  padding: const EdgeInsets.all(12),
                  onTap: () => Navigator.pop(context, manage),
                  child: const Row(
                    children: [
                      Icon(Icons.mail_lock_outlined, color: AppColors.hot),
                      SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Gmail isn\'t connected: the email waits until it is. Tap to connect.',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            if (setup.templates.isEmpty)
              ListTile(
                leading: const Icon(Icons.add_circle_outline_rounded, color: AppColors.primary),
                title: const Text('Create a template'),
                subtitle: const Text('Write it once, send it to anyone you meet'),
                onTap: () => Navigator.pop(context, manage),
              )
            else ...[
              for (final t in setup.templates)
                Builder(builder: (context) {
                  final before = sent.where((e) => e.templateId == t.id && e.status != 'cancelled').toList();
                  final last = before.firstOrNull;
                  return ListTile(
                    leading: Icon(Icons.mail_outline_rounded, color: t.active ? AppColors.primary : AppColors.muted),
                    title: Text(t.title, overflow: TextOverflow.ellipsis),
                    subtitle: Text(
                      [
                        t.subject,
                        if (last != null) emailState(last).$1,
                        if (!t.active && !t.manual) 'Off (not sent automatically)',
                      ].join(' · '),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    trailing: last != null && last.status == 'sent'
                        ? const Icon(Icons.done_all_rounded, color: AppColors.good, size: 20)
                        : const Icon(Icons.send_rounded, size: 20),
                    onTap: () async {
                      if (last != null) {
                        final again = await confirm(
                          context,
                          title: 'Send "${t.title}" again?',
                          message: '${c.title} already has this email (${emailState(last).$1.toLowerCase()}).',
                          confirmLabel: 'Send again',
                        );
                        if (!again || !context.mounted) return;
                      }
                      Navigator.pop(context, t);
                    },
                  );
                }),
              ListTile(
                leading: const Icon(Icons.tune_rounded),
                title: const Text('Manage templates'),
                onTap: () => Navigator.pop(context, manage),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
