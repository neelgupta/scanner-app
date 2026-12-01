import 'dart:convert';

import 'package:card_scanner/api.dart';
import 'package:card_scanner/main.dart';
import 'package:card_scanner/models.dart';
import 'package:card_scanner/my_card.dart';
import 'package:card_scanner/scheduler.dart';
import 'package:card_scanner/phone_contact.dart';
import 'package:card_scanner/records.dart';
import 'package:card_scanner/user_sheet.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// A tiny fake of the Google Drive + Sheets endpoints the app uses.
class FakeGoogle {
  final files = <String, Map<String, String>>{}; // id -> {name, mimeType, parent}
  final rows = <String, List<List<String>>>{}; // sheet id -> rows as entered
  final requests = <String>[];
  final readOnly = <String>{}; // sheet ids that return 403 on write
  var expiredOnce = false;
  var n = 0;

  /// What Sheets shows for an entered value.
  String shown(String v) {
    if (v.startsWith("'")) return v.substring(1);
    final m = RegExp(r'^=HYPERLINK\(".*","(.*)"\)$').firstMatch(v);
    return m?.group(1) ?? v;
  }

  late final client = MockClient((req) async {
    requests.add('${req.method} ${req.url.path}');
    if (expiredOnce) {
      expiredOnce = false;
      return http.Response('{"error":{"message":"expired"}}', 401);
    }
    final u = req.url;
    if (u.path == '/drive/v3/files' && req.method == 'GET') {
      final q = u.queryParameters['q']!;
      final hit = files.entries.where((e) => q.contains("'${e.value['name']}'") && q.contains(e.value['mimeType']!));
      return http.Response(jsonEncode({'files': [for (final e in hit) {'id': e.key}]}), 200);
    }
    if (u.path == '/drive/v3/files' && req.method == 'POST') {
      final b = jsonDecode(req.body) as Map;
      final sheet = b['mimeType'] == 'application/vnd.google-apps.spreadsheet';
      final id = '${sheet ? 's' : 'f'}${++n}';
      files[id] = {'name': b['name'], 'mimeType': b['mimeType']};
      if (sheet) rows[id] = [];
      return http.Response(jsonEncode({'id': id}), 200);
    }
    final file = RegExp(r'^/drive/v3/files/([^/]+)$').firstMatch(u.path);
    if (file != null && req.method == 'PATCH') {
      final f = files[file.group(1)];
      if (f == null) return http.Response('{"error":{"message":"File not found"}}', 404);
      if ((jsonDecode(req.body) as Map)['trashed'] == true) f['trashed'] = 'true';
      return http.Response(jsonEncode({'id': file.group(1)}), 200);
    }
    if (u.path == '/upload/drive/v3/files') {
      final parent = RegExp(r'"parents":\["([^"]+)"\]').firstMatch(utf8.decode(req.bodyBytes, allowMalformed: true))!.group(1)!;
      if (!files.containsKey(parent)) return http.Response('{"error":{"message":"File not found"}}', 404);
      final id = 'p${++n}';
      files[id] = {'name': 'photo', 'mimeType': 'image/jpeg', 'parent': parent};
      return http.Response(jsonEncode({'id': id, 'webViewLink': 'https://drive.google.com/file/d/$id/view'}), 200);
    }
    if (u.path == '/v4/spreadsheets' && req.method == 'POST') {
      return http.Response('{"error":{"message":"The caller does not have permission","status":"PERMISSION_DENIED"}}', 403);
    }
    final meta = RegExp(r'^/v4/spreadsheets/([^/:]+)(:batchUpdate)?$').firstMatch(u.path);
    if (meta != null) {
      if (!rows.containsKey(meta.group(1))) return http.Response('{"error":{"message":"not found"}}', 404);
      if (meta.group(2) != null) {
        for (final r in (jsonDecode(req.body) as Map)['requests'] as List) {
          final del = (r as Map)['deleteDimension'] as Map?;
          if (del != null) {
            final range = del['range'] as Map;
            rows[meta.group(1)]!.removeRange(range['startIndex'] as int, range['endIndex'] as int);
          }
        }
      }
      return http.Response(jsonEncode({'sheets': [{'properties': {'sheetId': 0}}]}), 200);
    }
    final batch = RegExp(r'^/v4/spreadsheets/([^/]+)/values:batchUpdate$').firstMatch(u.path);
    if (batch != null) {
      final id = batch.group(1)!;
      for (final d in (jsonDecode(req.body) as Map)['data'] as List) {
        final cell = RegExp(r'^([A-Z]+)(\d+)$').firstMatch(d['range'] as String)!;
        final col = cell.group(1)!.codeUnitAt(0) - 65;
        final row = rows[id]![int.parse(cell.group(2)!) - 1];
        while (row.length <= col) {
          row.add('');
        }
        row[col] = (d['values'] as List)[0][0] as String;
      }
      return http.Response('{}', 200);
    }
    final m = RegExp(r'^/v4/spreadsheets/([^/]+)/values/(.+)$').firstMatch(u.path);
    if (m != null) {
      final id = m.group(1)!;
      if (!rows.containsKey(id)) return http.Response('{"error":{"message":"not found"}}', 404);
      if (req.method == 'PUT') {
        final v = ((jsonDecode(req.body) as Map)['values'] as List)[0].cast<String>();
        rows[id]!.isEmpty ? rows[id]!.add(v) : rows[id]![0] = v;
        return http.Response('{}', 200);
      }
      if (m.group(2)!.endsWith(':append')) {
        if (readOnly.contains(id)) {
          return http.Response('{"error":{"message":"The caller does not have permission"}}', 403);
        }
        rows[id]!.add(((jsonDecode(req.body) as Map)['values'] as List)[0].cast<String>());
        return http.Response('{}', 200);
      }
      final formula = u.queryParameters['valueRenderOption'] == 'FORMULA';
      var selected = rows[id]!;
      // A single-row range like "A3:X3" returns just that row.
      final one = RegExp(r'^A(\d+):[A-Z]+(\d+)$').firstMatch(Uri.decodeComponent(m.group(2)!));
      if (one != null && one.group(1) == one.group(2)) {
        final i = int.parse(one.group(1)!) - 1;
        selected = i < selected.length ? [selected[i]] : [];
      }
      return http.Response(
        jsonEncode({
          'values': formula ? [for (final r in selected) r] : [for (final r in selected) r.map(shown).toList()],
        }),
        200,
      );
    }
    return http.Response('unexpected ${req.method} ${u.path}', 500);
  });
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  UserSheet sheetWith(FakeGoogle g, {List<bool>? refreshes}) => UserSheet(
        tokens: ({bool forceRefresh = false}) async {
          refreshes?.add(forceRefresh);
          return 'token';
        },
        storageKey: 'asha|asha@gmail.com',
        client: g.client,
      );

  group('buildRecord', () {
    test('maps fields to the exact columns and keeps overflow in Notes', () {
      final r = buildRecord({
        'name': ' Asha ',
        'business': 'Acme',
        'zip_code': '395007',
        'notes': 'Closed Sundays',
        'emails': ['a@x.in', 'b@x.in', 'c@x.in'],
        'phones': ['+911', '+912', '+913', '+914'],
        'social_media': ['@acme'],
      }, 'https://link', now: DateTime(2026, 11, 30, 9, 5));
      expect(r.keys.toList(), columns);
      expect(r['Date'], '2026-11-30 09:05');
      expect(r['Name'], 'Asha');
      expect([r['Email1'], r['Email2']], ['a@x.in', 'b@x.in']);
      expect([r['Contact1'], r['Contact2'], r['Contact3']], ['+911', '+912', '+913']);
      expect(r['Notes'], 'Closed Sundays\nMore emails: c@x.in\nMore contacts: +914');
      expect(r['Card'], 'https://link');
    });

    test('cells: text stays text, date stays a date, card is a link', () {
      expect(toCell('Name', '=SUM(A1)'), "'=SUM(A1)");
      expect(toCell('Contact1', '+919876543210'), "'+919876543210");
      expect(toCell('Date', '2026-11-30 09:05'), '2026-11-30 09:05');
      expect(toCell('Card', 'https://x/"y'), '=HYPERLINK("https://x/""y","View card")');
      expect(linkFromFormula('=HYPERLINK("https://x/""y","View card")'), 'https://x/"y');
      expect(toCell('Email1', null), '');
    });
  });

  group('UserSheet', () {
    test('creates the sheet and photo folder once, uploads the photo, and appends the row', () async {
      final g = FakeGoogle();
      final sheet = sheetWith(g);
      final res = await sheet.save({'name': 'Asha', 'phones': ['+919876543210']}, photo: [1, 2, 3], photoName: 'a.jpg');
      await sheet.save({'name': 'Second'}, photo: [4], photoName: 'b.jpg');

      expect(res.warning, isNull);
      expect(res.record['Card'], startsWith('https://drive.google.com/file/d/'));
      final sheetIds = g.files.entries.where((e) => e.value['name'] == sheetName).map((e) => e.key).toList();
      final folders = g.files.values.where((f) => f['name'] == photoFolderName).toList();
      expect(sheetIds, hasLength(1));
      expect(folders, hasLength(1));
      final rows = g.rows[sheetIds.single]!;
      expect(rows.first, columns);
      expect(rows[1][1], "'Asha");
      expect(rows[1][columns.indexOf('Card')], startsWith('=HYPERLINK("https://drive.google.com/'));
      expect(rows[1][columns.indexOf('Status')], "'New");
      expect(rows, hasLength(3));
    });

    test('a new UserSheet (e.g. after reinstall) finds the existing sheet instead of making another', () async {
      final g = FakeGoogle();
      await sheetWith(g).save({'name': 'One'});
      SharedPreferences.setMockInitialValues({}); // forget remembered IDs
      await sheetWith(g).save({'name': 'Two'});
      expect(g.files.values.where((f) => f['name'] == sheetName), hasLength(1));
    });

    test('lists rows newest first with the real photo link', () async {
      final g = FakeGoogle();
      final sheet = sheetWith(g);
      await sheet.save({'name': 'With photo', 'phones': ['+911']}, photo: [1]);
      final list = await sheet.list();
      expect(list.single['Name'], 'With photo');
      expect(list.single['Contact1'], '+911');
      expect(list.single['Card'], startsWith('https://drive.google.com/'));
      expect(list.single.row, 2);
    });

    test('recreates a deleted sheet and a deleted photo folder', () async {
      final g = FakeGoogle();
      final sheet = sheetWith(g);
      await sheet.save({'name': 'One'}, photo: [1]);
      g.rows.clear(); // user deleted the sheet
      g.files.removeWhere((_, f) => f['name'] == photoFolderName || f['name'] == sheetName); // and the folder
      final res = await sheet.save({'name': 'Two'}, photo: [2]);
      expect(res.warning, isNull);
      expect(res.record['Card'], isNotNull);
      expect(g.rows.values.single.last[1], "'Two");
    });

    test('makes a new sheet when the found one cannot be written (403)', () async {
      final g = FakeGoogle();
      await sheetWith(g).save({'name': 'One'});
      g.readOnly.addAll(g.rows.keys);
      SharedPreferences.setMockInitialValues({});
      final res = await sheetWith(g).save({'name': 'Two'});
      expect(res.record['Name'], 'Two');
      expect(g.rows.values.where((r) => r.length > 1 && r.last[1] == "'Two"), hasLength(1));
    });

    test('refreshes the Google token once after a 401', () async {
      final g = FakeGoogle()..expiredOnce = true;
      final refreshes = <bool>[];
      await sheetWith(g, refreshes: refreshes).save({'name': 'X'});
      expect(refreshes.take(2), [false, true]);
    });
  });

  group('new design data', () {
    test('saves back photo, event, tags, status and note in their columns', () async {
      final g = FakeGoogle();
      await sheetWith(g).save({'name': 'Amit Sharma'},
          photo: [1], backPhoto: [2], event: 'Solar Expo 2026', tags: ['Hot lead', 'Distributor'], note: 'Needs a 50 kW quote');
      final row = g.rows.values.single[1];
      String col(String c) => row[columns.indexOf(c)];
      expect(col('Card Back'), startsWith('=HYPERLINK("https://drive.google.com/'));
      expect(col('Card Back'), endsWith('"View back")'));
      expect(col('Event'), "'Solar Expo 2026");
      expect(col('Tags'), "'Hot lead, Distributor");
      expect(col('Status'), "'Hot");
      expect(col('Conversation Note'), "'Needs a 50 kW quote");
    });

    test('adds the new headers to a sheet made by the older app', () async {
      final g = FakeGoogle();
      g.files['old'] = {'name': sheetName, 'mimeType': 'application/vnd.google-apps.spreadsheet'};
      g.rows['old'] = [columns.take(19).toList()];
      await sheetWith(g).save({'name': 'X'});
      expect(g.rows['old']!.first, columns);
    });

    test('updates one contact by row and header name', () async {
      final g = FakeGoogle();
      final sheet = sheetWith(g);
      await sheet.save({'name': 'One'});
      await sheet.save({'name': 'Two'});
      final two = (await sheet.list()).firstWhere((c) => c.title == 'Two');
      await sheet.update(two.row, {'Status': 'Followed up', 'Tags': 'Distributor'});
      final again = (await sheet.list()).firstWhere((c) => c.title == 'Two');
      expect(again.status, 'Followed up');
      expect(again.tags, ['Distributor']);
      expect((await sheet.list()).firstWhere((c) => c.title == 'One').status, 'New');
    });

    test('deletes the right row and trashes its photos, but refuses when the sheet changed', () async {
      final g = FakeGoogle();
      final sheet = sheetWith(g);
      await sheet.save({'name': 'One'}, photo: [1], now: DateTime(2026, 12, 1, 9));
      await sheet.save({'name': 'Two'}, photo: [2], backPhoto: [3], now: DateTime(2026, 12, 1, 10));
      await sheet.save({'name': 'Three'}, now: DateTime(2026, 12, 1, 11));
      final two = (await sheet.list()).firstWhere((c) => c.title == 'Two');
      await sheet.delete(two);
      final left = await sheet.list();
      expect(left.map((c) => c.title), ['Three', 'One']);
      final trashed = g.files.entries.where((e) => e.value['trashed'] == 'true').map((e) => e.key).toSet();
      expect(trashed, hasLength(2)); // front and back of "Two"
      expect(trashed.any((id) => two['Card']!.contains(id)), true);

      // A stale row number (the sheet changed meanwhile) must not delete another card.
      final stale = Contact({...left.first.record}, 2);
      await expectLater(sheet.delete(stale), throwsA(isA<GoogleApiException>()));
      expect((await sheet.list()).map((c) => c.title), ['Three', 'One']);
    });

    test('contact helpers', () {
      final c = Contact(
        buildRecord({'name': 'Amit Sharma', 'designation': 'Director', 'business': 'Sunrise Energy', 'phones': ['+911']},
            null, tags: ['Cold'], now: DateTime(2026, 12, 1, 10)),
        2,
      );
      expect(c.initials, 'AS');
      expect(c.roleLine, 'Director · Sunrise Energy');
      expect(c.status, 'Cold');
      expect(c.isFollowUpDue, false);
      expect(c.date, DateTime(2026, 12, 1, 10));
      expect(c.matches('sunrise'), true);
      expect(statusFromTags(['Hot lead']), 'Hot');
      expect(columnLetter(23), 'X');
      expect(columnLetter(26), 'AA');
    });
  });

  test('phone contact is filled from the card', () {
    final c = Contact(
      buildRecord({
        'name': 'Amit Kumar Sharma', 'designation': 'Director', 'business': 'Sunrise Energy',
        'phones': ['+919876500021', '+911412345678'], 'emails': ['amit@sunrise.in'], 'website': 'sunrise.in',
        'address': 'Malviya Nagar', 'city': 'Jaipur', 'state': 'Rajasthan', 'zip_code': '302017', 'country': 'India',
      }, null, event: 'Solar Expo 2026', tags: ['Hot lead'], note: 'Needs a quote'),
      2,
    );
    final p = toPhoneContact(c);
    expect([p.name?.first, p.name?.last], ['Amit Kumar', 'Sharma']);
    expect(p.organizations.single.name, 'Sunrise Energy');
    expect(p.organizations.single.jobTitle, 'Director');
    expect(p.phones.map((x) => x.number), ['+919876500021', '+911412345678']);
    expect(p.emails.single.address, 'amit@sunrise.in');
    expect(p.websites.single.url, 'https://sunrise.in');
    expect(p.addresses.single.city, 'Jaipur');
    expect(p.notes.single.note, 'Met at Solar Expo 2026\nNeeds a quote\nTags: Hot lead');
  });

  group('scheduling', () {
    test('offers send now, the 7 PM batch and tomorrow 10 AM', () {
      final morning = sendTimes(DateTime(2026, 12, 1, 9));
      expect(morning.map((t) => t.label), ['Send now', 'Today at 7 PM (batch with others)', 'Tomorrow at 10 AM']);
      expect(morning[0].at, isNull);
      expect(morning[1].at, DateTime(2026, 12, 1, 19));
      expect(morning[1].short, '7 PM');
      // After 6:30 PM the batch moves to tomorrow evening.
      final late = sendTimes(DateTime(2026, 12, 1, 18, 45));
      expect(late[1].at, DateTime(2026, 12, 2, 19));
      expect(late[1].label, 'Tomorrow at 7 PM (batch with others)');
    });

    test('one reminder per time slot, naming who is ready', () {
      ScheduledFollowUp f(String name, DateTime at) =>
          ScheduledFollowUp(id: name, title: name, contactDate: null, channel: 'whatsapp', to: '+91', message: 'Hi', at: at);
      final seven = DateTime(2026, 12, 1, 19);
      expect(slotId(seven), slotId(seven.add(const Duration(seconds: 30))));
      expect(slotId(seven), isNot(slotId(DateTime(2026, 12, 2, 10))));
      expect(reminderText([f('Amit', seven)]).$1, 'Follow up with Amit');
      final four = [for (final n in ['Amit', 'Priya', 'Neha', 'Rakesh']) f(n, seven)];
      expect(reminderText(four), ('4 follow-ups ready to send', 'Amit, Priya, Neha and 1 more'));
      final round = ScheduledFollowUp.fromJson(f('Amit', seven).toJson());
      expect(round.at, seven);
      expect(round.title, 'Amit');
    });
  });

  test('my card link carries the details for the server page', () {
    const card = MyCardInfo(name: 'Rahul Verma', title: 'Head of Sales', company: '', phone: '+919876543210');
    final link = card.link('https://example.ts.net/');
    expect(link, startsWith('https://example.ts.net/card?d='));
    final d = Uri.parse(link).queryParameters['d']!;
    final json = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(d)))) as Map;
    expect(json, {'n': 'Rahul Verma', 't': 'Head of Sales', 'p': '+919876543210'});
    expect(card.roleLine, 'Head of Sales');
  });

  test('form fields match the backend schema keys', () {
    const backendKeys = {
      'name', 'designation', 'business', 'address', 'city', 'state', 'country', 'zip_code', 'website', 'category',
      'social_media', 'emails', 'phones', 'notes',
    };
    expect(formFields.map((f) => f.key).toSet(), backendKeys);
  });

  testWidgets('shows the login screen when not logged in', (tester) async {
    await tester.pumpWidget(const CardScannerApp());
    await tester.pumpAndSettle();
    expect(find.text('Log in'), findsWidgets);
    expect(find.text('Username'), findsOneWidget);
    expect(find.textContaining('Ask your admin'), findsOneWidget);
  });

  testWidgets('a removed user is sent back to the login screen', (tester) async {
    SharedPreferences.setMockInitialValues({'backendUrl': 'https://server.test'});
    final seen = <String>[];
    Api.client = MockClient((req) async {
      seen.add(req.url.path);
      return http.Response('{"detail":"Your login has expired or the account was removed. Please log in again."}', 401);
    });
    await tester.pumpWidget(CardScannerApp(session: Session('old-token', 'ravi', 'Ravi')));
    await tester.pumpAndSettle();
    expect(seen, contains('/me'));
    expect(find.text('Username'), findsOneWidget);
    expect(find.textContaining('account was removed'), findsOneWidget);
    Api.client = http.Client();
  });
}
