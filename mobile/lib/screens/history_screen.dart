import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../records.dart';
import '../user_sheet.dart';

class HistoryScreen extends StatefulWidget {
  const HistoryScreen({super.key, required this.sheet});
  final UserSheet sheet;

  @override
  State<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends State<HistoryScreen> {
  List<SavedRecord>? _records;
  String? _error;
  bool _opening = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await widget.sheet.list();
      if (mounted) setState(() => (_records = r, _error = null));
    } on Exception catch (e) {
      if (mounted) setState(() => (_records = [], _error = '$e'));
    }
  }

  Future<void> _openSheet() async {
    setState(() => _opening = true);
    try {
      final url = Uri.parse(await widget.sheet.sheetUrl());
      // Opens the Google Sheets app if installed, otherwise the browser.
      if (!await launchUrl(url, mode: LaunchMode.externalApplication)) {
        throw GoogleApiException("Couldn't open the Google Sheet on this phone.");
      }
    } on Exception catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final records = _records;
    return Scaffold(
      appBar: AppBar(title: const Text('Saved cards')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
            child: FilledButton.icon(
              onPressed: _opening ? null : _openSheet,
              icon: _opening
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.table_chart_outlined),
              label: const Text('Open my Google Sheet'),
            ),
          ),
          Expanded(
            child: records == null
                ? const Center(child: CircularProgressIndicator())
                : RefreshIndicator(
                    onRefresh: _load,
                    child: records.isEmpty
                        ? ListView(children: [
                            Padding(
                              padding: const EdgeInsets.all(32),
                              child: Text(_error ?? 'No cards saved yet.', textAlign: TextAlign.center),
                            ),
                          ])
                        : ListView(
                            padding: const EdgeInsets.all(16),
                            children: [
                              Padding(
                                padding: const EdgeInsets.only(bottom: 4),
                                child: Text(
                                  '${records.length} CARD${records.length == 1 ? '' : 'S'}',
                                  style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.bold),
                                ),
                              ),
                              for (final r in records) _RecordTile(r),
                            ],
                          ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _RecordTile extends StatelessWidget {
  const _RecordTile(this.record);
  final SavedRecord record;

  @override
  Widget build(BuildContext context) {
    final details = detailColumns
        .map((c) => MapEntry(c, record[c]))
        .where((e) => e.value != null && '${e.value}'.isNotEmpty);
    final cardLink = record['Card'];
    return Card(
      child: ExpansionTile(
        title: Text(recordTitle(record)),
        subtitle: Text(recordSubtitle(record)),
        shape: const Border(),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        expandedCrossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final e in details)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text.rich(TextSpan(children: [
                TextSpan(text: '${e.key}: ', style: const TextStyle(fontWeight: FontWeight.w600)),
                TextSpan(text: '${e.value}'),
              ])),
            ),
          if (cardLink != null && cardLink.startsWith('http'))
            TextButton.icon(
              onPressed: () => launchUrl(Uri.parse(cardLink), mode: LaunchMode.externalApplication),
              icon: const Icon(Icons.image_outlined),
              label: const Text('View card photo'),
            ),
        ],
      ),
    );
  }
}
