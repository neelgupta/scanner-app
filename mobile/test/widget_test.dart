import 'dart:convert';

import 'package:card_scanner/main.dart';
import 'package:card_scanner/models.dart';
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
      return http.Response(jsonEncode({'sheets': [{'properties': {'sheetId': 0}}]}), 200);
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
      return http.Response(
        jsonEncode({
          'values': formula ? [for (final r in rows[id]!) [r.last]] : [for (final r in rows[id]!) r.map(shown).toList()],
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
      expect(rows[1].last, startsWith('=HYPERLINK("https://drive.google.com/'));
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
}
