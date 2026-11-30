/// Writes cards into the signed-in user's *own* Google Sheet and photos into their *own* Drive.
/// Uses only the drive.file permission: the app can see just the files it created.
library;

import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'records.dart';

class GoogleApiException implements Exception {
  GoogleApiException(this.message, [this.status]);
  final String message;
  final int? status;
  @override
  String toString() => message;
}

/// Returns a Google access token. `forceRefresh` asks for a new one after a 401.
typedef TokenProvider = Future<String> Function({bool forceRefresh});

const sheetName = 'Card Scanner';
const photoFolderName = 'Card Scanner Photos';
const _folderMime = 'application/vnd.google-apps.folder';
const _sheetMime = 'application/vnd.google-apps.spreadsheet';
final _lastCol = String.fromCharCode('A'.codeUnitAt(0) + columns.length - 1); // "S"

class SaveResult {
  SaveResult(this.record, this.warning);
  final SavedRecord record;
  final String? warning;
}

class UserSheet {
  UserSheet({required this.tokens, required this.storageKey, http.Client? client}) : _http = client ?? http.Client();

  final TokenProvider tokens;

  /// Where the sheet/folder IDs are remembered, e.g. `"<app user>|<google email>"`.
  final String storageKey;
  final http.Client _http;

  String? _sheetId;
  String? _folderId;

  /// After a permission error, make fresh files instead of reusing ones found by name.
  bool _skipFind = false;
  bool _skipFindFolder = false;

  GoogleApiException _step(String what, GoogleApiException e) =>
      GoogleApiException("Couldn't $what: ${e.message} (${e.status ?? 'no status'})", e.status);

  // ---------- HTTP ----------

  Future<dynamic> _call(String method, String url, {Object? json, List<int>? body, String? contentType}) async {
    for (var attempt = 0; attempt < 2; attempt++) {
      final token = await tokens(forceRefresh: attempt > 0);
      final req = http.Request(method, Uri.parse(url))..headers['Authorization'] = 'Bearer $token';
      if (json != null) {
        req.headers['Content-Type'] = 'application/json';
        req.body = jsonEncode(json);
      } else if (body != null) {
        req.headers['Content-Type'] = contentType!;
        req.bodyBytes = body;
      }
      final http.Response res;
      try {
        res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(seconds: 60)));
      } on Exception {
        throw GoogleApiException("Couldn't reach Google. Check the phone's internet connection.");
      }
      if (res.statusCode == 401 && attempt == 0) continue; // token expired: refresh once
      if (res.statusCode >= 400) {
        var msg = 'Google returned an error (${res.statusCode}).';
        var reason = '';
        try {
          final err = (jsonDecode(res.body) as Map)['error'] as Map;
          msg = err['message'] as String? ?? msg;
          final details = [
            for (final d in (err['details'] as List? ?? [])) (d as Map)['reason'],
            for (final d in (err['errors'] as List? ?? [])) (d as Map)['reason'],
          ].whereType<String>();
          reason = [err['status'], ...details].whereType<String>().join(', ');
        } catch (_) {}
        if (res.statusCode == 403 && msg.contains('has not been used')) {
          msg = 'The Google Sheets/Drive API is not enabled for this app. Ask the admin to enable it.';
        } else if (res.statusCode == 403) {
          msg = '$msg\n\nDetails: $method ${req.url.host}${req.url.path}'
              '${reason.isEmpty ? '' : '\nReason: $reason'}\n${await _tokenInfo(token)}';
        }
        throw GoogleApiException(msg, res.statusCode);
      }
      return res.body.isEmpty ? null : jsonDecode(res.body);
    }
    throw GoogleApiException('Google sign-in expired. Reconnect Google Drive.', 401);
  }

  /// For diagnosing 403s: which client the token came from and what it is allowed to do.
  Future<String> _tokenInfo(String token) async {
    try {
      final r = await _http
          .get(Uri.parse('https://oauth2.googleapis.com/tokeninfo?access_token=$token'))
          .timeout(const Duration(seconds: 15));
      final j = jsonDecode(r.body) as Map;
      return 'Token client: ${j['azp'] ?? '?'}\nToken scopes: ${j['scope'] ?? j['error_description'] ?? '?'}';
    } catch (_) {
      return 'Token info unavailable';
    }
  }

  // ---------- Remembered IDs ----------

  Future<void> _loadIds() async {
    if (_sheetId != null) return;
    final p = await SharedPreferences.getInstance();
    _sheetId = p.getString('sheet|$storageKey');
    _folderId = p.getString('folder|$storageKey');
  }

  Future<void> _saveIds() async {
    final p = await SharedPreferences.getInstance();
    _sheetId == null ? await p.remove('sheet|$storageKey') : await p.setString('sheet|$storageKey', _sheetId!);
    _folderId == null ? await p.remove('folder|$storageKey') : await p.setString('folder|$storageKey', _folderId!);
  }

  /// Finds a file this app created earlier (e.g. after reinstalling), by name and type.
  Future<String?> _findOwn(String name, String mime) async {
    final q = Uri.encodeQueryComponent("name = '$name' and mimeType = '$mime' and trashed = false");
    final res = await _call(
        'GET', 'https://www.googleapis.com/drive/v3/files?q=$q&fields=files(id,capabilities/canEdit)&pageSize=20');
    final files = ((res as Map)['files'] as List? ?? []).cast<Map>();
    // Only reuse a file this account can actually write to.
    final usable = files.where((f) => (f['capabilities'] as Map?)?['canEdit'] != false);
    return usable.isEmpty ? null : usable.first['id'] as String;
  }

  // ---------- Sheet ----------

  /// Creates the sheet through Drive (Android sign-in tokens may not call Sheets' "create"),
  /// then writes the header. Formatting (bold, frozen, tab name) is best-effort.
  Future<String> _createSheet() async {
    final created = await _call('POST', 'https://www.googleapis.com/drive/v3/files?fields=id',
        json: {'name': sheetName, 'mimeType': _sheetMime}) as Map;
    final id = created['id'] as String;
    await _call(
      'PUT',
      'https://sheets.googleapis.com/v4/spreadsheets/$id/values/${Uri.encodeComponent('A1')}?valueInputOption=RAW',
      json: {
        'values': [columns],
      },
    );
    try {
      final meta = await _call('GET', 'https://sheets.googleapis.com/v4/spreadsheets/$id?fields=sheets.properties.sheetId') as Map;
      final tab = (((meta['sheets'] as List).first as Map)['properties'] as Map)['sheetId'];
      await _call('POST', 'https://sheets.googleapis.com/v4/spreadsheets/$id:batchUpdate', json: {
        'requests': [
          {
            'updateSheetProperties': {
              'properties': {'sheetId': tab, 'title': tabTitle, 'gridProperties': {'frozenRowCount': 1}},
              'fields': 'title,gridProperties.frozenRowCount',
            },
          },
          {
            'repeatCell': {
              'range': {'sheetId': tab, 'startRowIndex': 0, 'endRowIndex': 1},
              'cell': {
                'userEnteredFormat': {'textFormat': {'bold': true}},
              },
              'fields': 'userEnteredFormat.textFormat.bold',
            },
          },
        ],
      });
    } on GoogleApiException {
      // Cosmetic only; the sheet works without it.
    }
    return id;
  }

  /// The user's sheet: remembered, found again by name, or created.
  Future<String> sheetId() async {
    await _loadIds();
    _sheetId ??= (_skipFind ? null : await _findOwn(sheetName, _sheetMime)) ?? await _createSheet();
    await _saveIds();
    return _sheetId!;
  }

  Future<String> sheetUrl() async => 'https://docs.google.com/spreadsheets/d/${await sheetId()}/edit';

  Future<void> _append(SavedRecord record) async {
    final id = await sheetId();
    final range = Uri.encodeComponent('A1');
    await _call(
      'POST',
      'https://sheets.googleapis.com/v4/spreadsheets/$id/values/$range:append'
          '?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
      json: {
        'values': [
          [for (final c in columns) toCell(c, record[c])],
        ],
      },
    );
  }

  // ---------- Photos ----------

  Future<String> _photoFolder() async {
    await _loadIds();
    _folderId ??= (_skipFindFolder ? null : await _findOwn(photoFolderName, _folderMime)) ??
        ((await _call('POST', 'https://www.googleapis.com/drive/v3/files?fields=id',
                json: {'name': photoFolderName, 'mimeType': _folderMime})) as Map)['id'] as String;
    await _saveIds();
    return _folderId!;
  }

  Future<String> _uploadPhoto(List<int> jpeg, String name) async {
    final boundary = 'cardscanner${DateTime.now().microsecondsSinceEpoch}';
    final meta = jsonEncode({
      'name': name,
      'mimeType': 'image/jpeg',
      'parents': [await _photoFolder()],
    });
    final body = <int>[
      ...utf8.encode('--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n$meta\r\n'),
      ...utf8.encode('--$boundary\r\nContent-Type: image/jpeg\r\n\r\n'),
      ...jpeg,
      ...utf8.encode('\r\n--$boundary--'),
    ];
    final res = await _call(
      'POST',
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
      body: body,
      contentType: 'multipart/related; boundary=$boundary',
    ) as Map;
    return res['webViewLink'] as String? ?? 'https://drive.google.com/file/d/${res['id']}/view';
  }

  // ---------- Public ----------

  /// Uploads the photo (for the Card link), then adds the row. If the photo upload fails the row is
  /// still saved and the warning says why. If the sheet or folder was deleted, it is recreated.
  Future<SaveResult> save(Map<String, dynamic> fields, {List<int>? photo, String? photoName}) async {
    String? link;
    String? warning;
    if (photo != null) {
      try {
        link = await _uploadPhoto(photo, photoName ?? 'card.jpg');
      } on GoogleApiException catch (e) {
        if (e.status == 404 || e.status == 403) {
          _folderId = null; // folder deleted or not ours to write: make a new one and retry once
          _skipFindFolder = true;
          await _saveIds();
          try {
            link = await _uploadPhoto(photo, photoName ?? 'card.jpg');
          } on GoogleApiException catch (e2) {
            warning = 'Saved, but without the card photo: ${e2.message} (${e2.status})';
          }
        } else {
          warning = 'Saved, but without the card photo: ${e.message} (${e.status})';
        }
      }
    }
    final record = buildRecord(fields, link);
    try {
      await _append(record);
    } on GoogleApiException catch (e) {
      if (e.status != 404 && e.status != 403) throw _step('save to your Google Sheet', e);
      _sheetId = null; // sheet deleted or not ours to write: make a new one and retry once
      _skipFind = true;
      await _saveIds();
      try {
        await _append(record);
      } on GoogleApiException catch (e2) {
        throw _step('save to your Google Sheet', e2);
      }
    }
    return SaveResult(record, warning);
  }

  /// All saved cards, newest first.
  Future<List<SavedRecord>> list() async {
    final id = await sheetId();
    final all = Uri.encodeComponent('A:$_lastCol');
    final cards = Uri.encodeComponent('$_lastCol:$_lastCol');
    final results = await Future.wait([
      _call('GET', 'https://sheets.googleapis.com/v4/spreadsheets/$id/values/$all'),
      _call('GET', 'https://sheets.googleapis.com/v4/spreadsheets/$id/values/$cards?valueRenderOption=FORMULA'),
    ]);
    final rows = ((results[0] as Map)['values'] as List? ?? []).cast<List>();
    final formulas = ((results[1] as Map)['values'] as List? ?? []).cast<List>();
    if (rows.isEmpty) return [];
    final headers = rows.first.map((h) => '$h').toList();
    final out = <SavedRecord>[];
    for (var i = 1; i < rows.length; i++) {
      final values = rows[i];
      if (values.every((v) => '$v'.isEmpty)) continue;
      final rec = <String, String?>{for (final c in columns) c: null};
      for (var j = 0; j < headers.length && j < values.length; j++) {
        if (columns.contains(headers[j])) rec[headers[j]] = '${values[j]}'.isEmpty ? null : '${values[j]}';
      }
      final f = i < formulas.length && formulas[i].isNotEmpty ? '${formulas[i].first}' : null;
      rec['Card'] = linkFromFormula(f) ?? rec['Card'];
      out.add(rec);
    }
    out.sort((a, b) => (b['Date'] ?? '').compareTo(a['Date'] ?? ''));
    return out;
  }
}
