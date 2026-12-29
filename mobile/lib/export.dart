/// "Export cards": the user's cards as a file they keep, whatever email they use (no Google account needed).
/// Excel/CSV for spreadsheets, or a contacts file (.vcf) that phones, Outlook and Yahoo can import.
library;

import 'app_icons.dart';
import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import 'activity.dart';
import 'records.dart';
import 'ui.dart';

/// Not useful outside the app.
const _hidden = {cardIdColumn, 'Source'};

/// One quoted CSV cell. A leading tab keeps Excel from reading a value as a formula, or a phone number as a number.
String _cell(String column, String value) {
  var v = value;
  // Photos that are only on our server have no link anyone can open.
  if (v.startsWith(serverPhotoPrefix)) v = '';
  if (v.isNotEmpty && (column.startsWith('Contact') || column == 'Zip Code' || '=+-@'.contains(v[0]))) v = '\t$v';
  return '"${v.replaceAll('"', '""')}"';
}

String toCsv(List<Contact> cards) {
  final cols = [for (final c in columns) if (!_hidden.contains(c)) c];
  final rows = [
    cols.map((c) => '"$c"').join(','),
    for (final card in cards) cols.map((c) => _cell(c, card[c] ?? '')).join(','),
  ];
  // The byte-order mark makes Excel read it as UTF-8 (names in other scripts).
  return '\uFEFF${rows.join('\r\n')}\r\n';
}

String _v(String s) => s.replaceAll('\\', '\\\\').replaceAll(';', r'\;').replaceAll(',', r'\,').replaceAll(RegExp(r'\r?\n'), r'\n');

String toVcard(List<Contact> cards) {
  final out = StringBuffer();
  for (final c in cards) {
    final words = c.title.split(RegExp(r'\s+'));
    final last = words.length > 1 ? words.removeLast() : '';
    out.writeln('BEGIN:VCARD\r\nVERSION:3.0\r');
    out.writeln('N:${_v(last)};${_v(words.join(' '))};;;\r');
    out.writeln('FN:${_v(c.title)}\r');
    if (c.business != null) out.writeln('ORG:${_v(c.business!)}\r');
    if (c.designation != null) out.writeln('TITLE:${_v(c.designation!)}\r');
    for (final k in ['Contact1', 'Contact2', 'Contact3']) {
      if (c[k] != null) out.writeln('TEL;TYPE=WORK:${_v(c[k]!)}\r');
    }
    for (final k in ['Email1', 'Email2']) {
      if (c[k] != null) out.writeln('EMAIL;TYPE=WORK:${_v(c[k]!)}\r');
    }
    if (c['Website'] != null) out.writeln('URL:${_v(c['Website']!)}\r');
    final address = ['Address', 'City', 'State', 'Zip Code', 'Country'];
    if (address.any((k) => c[k] != null)) out.writeln('ADR;TYPE=WORK:;;${address.map((k) => _v(c[k] ?? '')).join(';')}\r');
    final notes = [if (c.event != null) 'Met at ${c.event}', ?c.note].join('\n');
    if (notes.isNotEmpty) out.writeln('NOTE:${_v(notes)}\r');
    out.writeln('END:VCARD\r');
  }
  return out.toString();
}

/// Asks for the format, then where to save the file.
Future<void> exportCards(BuildContext context, List<Contact> cards) async {
  if (cards.isEmpty) {
    await showError(context, 'Nothing to export', 'Scan a card first, or clear the search and filters.');
    return;
  }
  final count = cards.length == 1 ? '1 card' : '${cards.length} cards';
  final vcf = await showModalBottomSheet<bool>(
    context: context,
    showDragHandle: true,
    builder: (c) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('Export $count', style: Theme.of(c).textTheme.titleMedium),
          ListTile(
            leading: const Icon(AppIcons.fileSpreadsheet),
            title: const Text('Excel / CSV'),
            subtitle: const Text('Opens in Excel, Google Sheets or Numbers'),
            onTap: () => Navigator.pop(c, false),
          ),
          ListTile(
            leading: const Icon(AppIcons.bookUser),
            title: const Text('Contacts file (.vcf)'),
            subtitle: const Text('Import into your phone, Outlook or Yahoo contacts'),
            onTap: () => Navigator.pop(c, true),
          ),
        ],
      ),
    ),
  );
  if (vcf == null || !context.mounted) return;
  final day = timestamp(DateTime.now()).substring(0, 10);
  try {
    final saved = await FilePicker.saveFile(
      fileName: 'nokard-cards-$day.${vcf ? 'vcf' : 'csv'}',
      bytes: utf8.encode(vcf ? toVcard(cards) : toCsv(cards)),
      mimeType: vcf ? 'text/x-vcard' : 'text/csv',
    );
    if (saved == null) return;
    Activity.action('cards_exported');
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Saved $count.')));
  } catch (e) {
    if (context.mounted) await showError(context, "Couldn't save the file", e);
  }
}
