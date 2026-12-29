import '../app_icons.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../email_api.dart';
import '../main.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';
import 'email_details.dart';

/// Email templates → Clicks report. Overall first (every template and event together: totals, clicks per day for
/// the last 14 days, top buttons, latest clicks), then each template: emails sent, each button's clicks and who
/// clicked what. Tap a person to open their contact. With [EmailReportScreen.templateId], only that template.
class EmailReportScreen extends StatefulWidget {
  const EmailReportScreen({super.key, this.templateId});

  /// Only this template (tapped on its card); null for all of them.
  final String? templateId;

  @override
  State<EmailReportScreen> createState() => _EmailReportScreenState();
}

class _EmailReportScreenState extends State<EmailReportScreen> {
  List<ClickReport>? _report;
  OverallReport? _overall;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final api = EmailApi(AppScope.read(context).session);
      final tz = (await FlutterTimezone.getLocalTimezone()).identifier;
      final all = await api.report(tz: tz);
      final r = widget.templateId == null ? all.templates : all.templates.where((t) => t.templateId == widget.templateId).toList();
      if (mounted) setState(() => (_report = r, _overall = all.overall, _error = null));
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } catch (e) {
      if (mounted) setState(() => _error = e is ApiException ? e.message : "Couldn't load the report.");
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final report = _report;
    return Scaffold(
      appBar: PageHeader(widget.templateId == null || report == null || report.length != 1 ? 'Clicks report' : report.first.title),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: withNavBar(context, const EdgeInsets.fromLTRB(20, 4, 20, 32)),
          children: [
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 100),
                child: Column(
                  children: [
                    const CircleAvatar(
                      radius: 36,
                      backgroundColor: AppColors.primary,
                      child: Icon(AppIcons.x, color: Colors.white, size: 36),
                    ),
                    const SizedBox(height: 18),
                    Text('Something went wrong.', style: theme.textTheme.titleMedium),
                    const SizedBox(height: 4),
                    Text(_error!, textAlign: TextAlign.center, style: theme.textTheme.bodySmall),
                  ],
                ),
              )
            else if (report == null)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else if (report.isEmpty && (widget.templateId != null || (_overall?.sent ?? 0) == 0))
              Padding(
                padding: const EdgeInsets.only(top: 48),
                child: Text(
                  'No templates yet. Add buttons to a template to see who clicks them.',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.muted),
                ),
              )
            else ...[
              Text(
                'A click is counted each time someone opens a button in your email. Pull down to refresh.',
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              if (widget.templateId == null && _overall != null) ...[
                Text('Overall', style: theme.textTheme.titleMedium),
                const SizedBox(height: 4),
                Text('All templates and events together.', style: theme.textTheme.bodySmall),
                const SizedBox(height: 10),
                _OverallReport(overall: _overall!),
                const SizedBox(height: 22),
                Text('By template', style: theme.textTheme.titleMedium),
                const SizedBox(height: 10),
              ],
              for (final t in report) ...[_TemplateReport(report: t), const SizedBox(height: 14)],
            ],
          ],
        ),
      ),
    );
  }
}

class _TemplateReport extends StatelessWidget {
  const _TemplateReport({required this.report});
  final ClickReport report;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final r = report;
    final rate = r.sent == 0 ? null : (r.clickedBy * 100 / r.sent).round();
    Widget stat(String value, String label) => Expanded(
          child: Column(
            children: [
              Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              Text(label, style: theme.textTheme.bodySmall, textAlign: TextAlign.center),
            ],
          ),
        );
    return Panel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(r.title, style: theme.textTheme.titleMedium, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 12),
          Row(
            children: [
              stat('${r.sent}', 'emails sent'),
              stat('${r.clickedBy}', r.clickedBy == 1 ? 'person clicked' : 'people clicked'),
              stat(rate == null ? '–' : '${rate.clamp(0, 100)}%', 'click rate'),
            ],
          ),
          if (r.buttons.isEmpty) ...[
            const SizedBox(height: 12),
            Text('No buttons in this template. Edit it to add some.', style: theme.textTheme.bodySmall),
          ] else ...[
            const SizedBox(height: 14),
            for (final b in r.buttons)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    const Icon(AppIcons.rectangleHorizontal, size: 18, color: AppColors.primary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(b.label, style: const TextStyle(fontWeight: FontWeight.w700)),
                          Text(b.url, style: theme.textTheme.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
                        ],
                      ),
                    ),
                    Text(
                      '${b.clicks} ${b.clicks == 1 ? 'click' : 'clicks'}\n${b.people} ${b.people == 1 ? 'person' : 'people'}',
                      textAlign: TextAlign.right,
                      style: theme.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
              ),
          ],
          if (r.people.isNotEmpty) ...[
            const Divider(height: 20),
            Text('Who clicked', style: theme.textTheme.titleSmall),
            for (final p in r.people) _PersonRow(person: p),
          ],
        ],
      ),
    );
  }
}

class _PersonRow extends StatelessWidget {
  const _PersonRow({required this.person});
  final ClickPerson person;

  @override
  Widget build(BuildContext context) {
    final p = person;
    final contact = AppScope.read(context).contacts.where((c) => c.cardId == p.cardId).firstOrNull;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      dense: true,
      leading: const Icon(AppIcons.user),
      title: Text(p.name ?? p.email, overflow: TextOverflow.ellipsis),
      subtitle: Text(
        [for (final b in p.buttons) b.clicks == 1 ? b.label : '${b.label} ×${b.clicks}'].join(' · '),
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
      ),
      trailing: Text(emailWhen(p.last), style: Theme.of(context).textTheme.bodySmall),
      onTap: contact == null ? null : () => openPage(context, ContactScreen(contact: contact)),
    );
  }
}

/// Email templates screen, above the list: all template emails at a glance. Tap for the Clicks report.
class OverallStrip extends StatelessWidget {
  const OverallStrip({super.key, required this.overall, required this.onTap});
  final OverallReport overall;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final o = overall;
    Widget stat(String value, String label) => Expanded(
          child: Column(
            children: [
              Text(value, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              Text(label, style: theme.textTheme.bodySmall, textAlign: TextAlign.center),
            ],
          ),
        );
    return Panel(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 10),
      child: Column(
        children: [
          Row(
            children: [
              const Icon(AppIcons.chartLine, size: 18, color: AppColors.primary),
              const SizedBox(width: 6),
              Expanded(child: Text('Overall', style: theme.textTheme.titleSmall)),
              Text('Clicks report', style: theme.textTheme.bodySmall?.copyWith(color: AppColors.primary, fontWeight: FontWeight.w700)),
              const Icon(AppIcons.chevronRight, size: 18, color: AppColors.primary),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              stat('${o.sent}', 'emails sent'),
              stat('${o.clicks}', o.clicks == 1 ? 'click' : 'clicks'),
              stat('${o.clickedBy}', o.clickedBy == 1 ? 'person clicked' : 'people clicked'),
              stat(o.rate == null ? '–' : '${o.rate}%', 'click rate'),
            ],
          ),
        ],
      ),
    );
  }
}

/// Clicks report → Overall: totals, clicks per day (14 days), top buttons and the latest clicks.
class _OverallReport extends StatelessWidget {
  const _OverallReport({required this.overall});
  final OverallReport overall;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final o = overall;
    Widget stat(String value, String label) => Expanded(
          child: Column(
            children: [
              Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              Text(label, style: theme.textTheme.bodySmall, textAlign: TextAlign.center),
            ],
          ),
        );
    final contacts = AppScope.read(context).contacts;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  stat('${o.sent}', 'emails sent'),
                  stat('${o.clicks}', o.clicks == 1 ? 'click' : 'clicks'),
                  stat('${o.clickedBy}', o.clickedBy == 1 ? 'person clicked' : 'people clicked'),
                  stat(o.rate == null ? '–' : '${o.rate}%', 'click rate'),
                ],
              ),
              if (o.sentWithButtons < o.sent) ...[
                const SizedBox(height: 8),
                Text(
                  'Click rate: people who clicked, out of the ${o.sentWithButtons} sent emails that had buttons.',
                  style: theme.textTheme.bodySmall,
                ),
              ],
              const Divider(height: 24),
              Text('Clicks per day, last 14 days', style: theme.textTheme.titleSmall),
              const SizedBox(height: 10),
              _DailyClicks(days: o.days),
            ],
          ),
        ),
        if (o.events.isNotEmpty) ...[
          const SizedBox(height: 12),
          Panel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('By event', style: theme.textTheme.titleSmall),
                const SizedBox(height: 2),
                Text('The event each card was saved under.', style: theme.textTheme.bodySmall),
                const SizedBox(height: 6),
                for (final e in o.events)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      children: [
                        Icon(AppIcons.calendar, size: 18, color: e.event == null ? AppColors.muted : AppColors.primary),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                e.event ?? 'No event',
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontWeight: FontWeight.w700,
                                  color: e.event == null ? AppColors.muted : AppColors.text,
                                ),
                              ),
                              Text(
                                '${e.sent} sent · ${e.clickedBy} ${e.clickedBy == 1 ? 'person' : 'people'} clicked',
                                style: theme.textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              '${e.clicks} ${e.clicks == 1 ? 'click' : 'clicks'}',
                              style: theme.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w700, color: AppColors.text),
                            ),
                            Text(
                              e.sentWithButtons == 0
                                  ? 'no buttons'
                                  : '${(e.clickedBy * 100 / e.sentWithButtons).round().clamp(0, 100)}% rate',
                              style: theme.textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        if (o.topButtons.isNotEmpty) ...[
          const SizedBox(height: 12),
          Panel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Top buttons', style: theme.textTheme.titleSmall),
                const SizedBox(height: 6),
                for (final b in o.topButtons)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 5),
                    child: Row(
                      children: [
                        const Icon(AppIcons.rectangleHorizontal, size: 18, color: AppColors.primary),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(b.label, style: const TextStyle(fontWeight: FontWeight.w700)),
                              Text(b.template ?? 'Deleted template', style: theme.textTheme.bodySmall),
                            ],
                          ),
                        ),
                        Text(
                          '${b.clicks} ${b.clicks == 1 ? 'click' : 'clicks'}\n${b.people} ${b.people == 1 ? 'person' : 'people'}',
                          textAlign: TextAlign.right,
                          style: theme.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        if (o.recent.isNotEmpty) ...[
          const SizedBox(height: 12),
          Panel(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Latest clicks', style: theme.textTheme.titleSmall),
                for (final r in o.recent)
                  Builder(builder: (context) {
                    final contact = contacts.where((c) => c.cardId == r.cardId).firstOrNull;
                    return ListTile(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      leading: const Icon(AppIcons.mousePointerClick),
                      title: Text(r.name ?? r.email, overflow: TextOverflow.ellipsis),
                      subtitle: Text(
                        '${r.label} · ${r.template ?? 'Deleted template'}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      trailing: Text(emailWhen(r.at), style: theme.textTheme.bodySmall),
                      onTap: contact == null ? null : () => openPage(context, ContactScreen(contact: contact)),
                    );
                  }),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

/// Clicks per day as thin bars (one series, so no legend). Tap a day for its clicks and emails sent.
class _DailyClicks extends StatefulWidget {
  const _DailyClicks({required this.days});
  final List<({DateTime day, int sent, int clicks})> days;

  @override
  State<_DailyClicks> createState() => _DailyClicksState();
}

class _DailyClicksState extends State<_DailyClicks> {
  /// The tapped day; the latest one to start.
  late int _picked = widget.days.length - 1;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final days = widget.days;
    if (days.isEmpty) return const SizedBox.shrink();
    final most = days.fold(0, (m, d) => d.clicks > m ? d.clicks : m);
    final picked = days[_picked.clamp(0, days.length - 1)];
    const height = 96.0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '${longDate(picked.day)}: ${picked.clicks} ${picked.clicks == 1 ? 'click' : 'clicks'} · '
          '${picked.sent} ${picked.sent == 1 ? 'email' : 'emails'} sent',
          style: theme.textTheme.bodySmall?.copyWith(color: AppColors.text, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: height,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final (i, d) in days.indexed)
                Expanded(
                  // The whole column is the tap target, not just the bar.
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: () => setState(() => _picked = i),
                    child: Align(
                      alignment: Alignment.bottomCenter,
                      child: Container(
                        margin: const EdgeInsets.symmetric(horizontal: 2),
                        height: d.clicks == 0 || most == 0 ? 2 : 6 + (height - 6) * d.clicks / most,
                        decoration: BoxDecoration(
                          color: d.clicks == 0
                              ? AppColors.border
                              : i == _picked
                                  ? AppColors.primary
                                  : AppColors.primary.withValues(alpha: 0.55),
                          borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 4),
        Row(
          children: [
            Text(shortDate(days.first.day), style: theme.textTheme.bodySmall),
            const Spacer(),
            Text('Today', style: theme.textTheme.bodySmall),
          ],
        ),
      ],
    );
  }
}
