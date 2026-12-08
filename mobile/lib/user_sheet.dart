/// Writes cards into the signed-in user's *own* Google Sheet and photos into their *own* Drive.
/// Uses only the drive.file permission: the app can see just the files it created.
library;

import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'google_account.dart';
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

const sheetName = 'NoKard';
const photoFolderName = 'NoKard Photos';

/// The names before the app was called NoKard: a sheet or folder found with one is renamed.
const _oldSheetName = 'Card Scanner';
const _oldPhotoFolderName = 'Card Scanner Photos';

/// Files already checked for their old name in this run of the app (one check per file).
final _namesChecked = <String>{};
const _folderMime = 'application/vnd.google-apps.folder';
const _sheetMime = 'application/vnd.google-apps.spreadsheet';
final _lastCol = columnLetter(columns.length - 1); // "X"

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

  /// The sheet's header row as last read (column order for updates).
  List<String>? _header;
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
      // A token without Drive access (the box left unticked on Google's screen): get a new one once, which asks
      // the user again if needed.
      final noScope = res.statusCode == 403 &&
          (res.body.contains('ACCESS_TOKEN_SCOPE_INSUFFICIENT') || res.body.contains('insufficient authentication scopes'));
      if (noScope && attempt == 0) continue;
      if (noScope) throw GoogleApiException(driveAccessMissing, 403);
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

  /// The user's sheet: remembered, found again by name (also its old name), or created.
  Future<String> sheetId() async {
    await _loadIds();
    _sheetId ??= (_skipFind ? null : await _findOwn(sheetName, _sheetMime) ?? await _findOwn(_oldSheetName, _sheetMime)) ??
        await _createSheet();
    await _saveIds();
    await _rename(_sheetId!, from: _oldSheetName, to: sheetName);
    return _sheetId!;
  }

  /// A sheet or folder made before the app was called NoKard gets the new name (once; best effort).
  Future<void> _rename(String id, {required String from, required String to}) async {
    if (!_namesChecked.add(id)) return;
    try {
      final file = await _call('GET', 'https://www.googleapis.com/drive/v3/files/$id?fields=name') as Map;
      if (file['name'] == from) {
        await _call('PATCH', 'https://www.googleapis.com/drive/v3/files/$id?fields=id', json: {'name': to});
      }
    } on GoogleApiException {
      // Keeps the old name; everything works the same.
    }
  }

  Future<String> sheetUrl() async => 'https://docs.google.com/spreadsheets/d/${await sheetId()}/edit';

  /// Older sheets have only the first 19 headers: add the new ones once. A header row the user has
  /// changed in other ways is left alone (rows are read by header name, so it still works).
  Future<List<String>> _ensureHeader(String id) async {
    if (_header != null) return _header!;
    final res = await _call(
        'GET', 'https://sheets.googleapis.com/v4/spreadsheets/$id/values/${Uri.encodeComponent('A1:${_lastCol}1')}');
    final rows = ((res as Map)['values'] as List? ?? []).cast<List>();
    var header = rows.isEmpty ? <String>[] : rows.first.map((h) => '$h').toList();
    final isPrefix = header.length < columns.length && [for (var i = 0; i < header.length; i++) header[i] == columns[i]].every((x) => x);
    if (isPrefix) {
      await _call(
        'PUT',
        'https://sheets.googleapis.com/v4/spreadsheets/$id/values/${Uri.encodeComponent('A1')}?valueInputOption=RAW',
        json: {
          'values': [columns],
        },
      );
      header = [...columns];
    }
    return _header = header;
  }

  Future<void> _append(SavedRecord record) async {
    final id = await sheetId();
    await _ensureHeader(id);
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

  /// A card photo saved to Drive (by its link in the sheet), downloaded with the user's Google login.
  /// Not cached here: a new UserSheet is made on every `AppState.sheet`, so AppState.photo keeps them.
  Future<Uint8List> photo(String link) async {
    final id = RegExp(r'/d/([\w-]+)').firstMatch(link)?.group(1) ?? Uri.tryParse(link)?.queryParameters['id'];
    if (id == null) throw GoogleApiException("This photo link isn't a Google Drive file.");
    for (var attempt = 0; attempt < 2; attempt++) {
      final token = await tokens(forceRefresh: attempt > 0);
      final http.Response res;
      try {
        res = await _http
            .get(Uri.parse('https://www.googleapis.com/drive/v3/files/$id?alt=media'), headers: {'Authorization': 'Bearer $token'})
            .timeout(const Duration(seconds: 60));
      } on Exception {
        throw GoogleApiException("Couldn't reach Google. Check the phone's internet connection.");
      }
      if (res.statusCode == 401 && attempt == 0) continue;
      if (res.statusCode == 404) throw GoogleApiException('This photo is no longer in Google Drive.', 404);
      if (res.statusCode >= 400) throw GoogleApiException("Couldn't load the photo (${res.statusCode}).", res.statusCode);
      return res.bodyBytes;
    }
    throw GoogleApiException('Google sign-in expired. Reconnect Google Drive.', 401);
  }

  Future<String> _photoFolder() async {
    await _loadIds();
    _folderId ??= (_skipFindFolder
            ? null
            : await _findOwn(photoFolderName, _folderMime) ?? await _findOwn(_oldPhotoFolderName, _folderMime)) ??
        ((await _call('POST', 'https://www.googleapis.com/drive/v3/files?fields=id',
                json: {'name': photoFolderName, 'mimeType': _folderMime})) as Map)['id'] as String;
    await _saveIds();
    await _rename(_folderId!, from: _oldPhotoFolderName, to: photoFolderName);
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

  /// Uploads a photo; on a deleted/unwritable folder makes a new one and retries once.
  /// Returns the link, or null with `warn` called with the reason.
  Future<String?> _uploadWithRetry(List<int> jpeg, String name, void Function(String) warn) async {
    try {
      return await _uploadPhoto(jpeg, name);
    } on GoogleApiException catch (e) {
      if (e.status == 404 || e.status == 403) {
        _folderId = null; // folder deleted or not ours to write: make a new one and retry once
        _skipFindFolder = true;
        await _saveIds();
        try {
          return await _uploadPhoto(jpeg, name);
        } on GoogleApiException catch (e2) {
          warn('${e2.message} (${e2.status})');
        }
      } else {
        warn('${e.message} (${e.status})');
      }
      return null;
    }
  }

  /// Uploads the photo(s) (for the Card / Card Back links), then adds the row. If a photo upload fails
  /// the row is still saved and the warning says why. If the sheet or folder was deleted, it is recreated.
  Future<SaveResult> save(
    Map<String, dynamic> fields, {
    List<int>? photo,
    String? photoName,
    List<int>? backPhoto,
    String? event,
    List<String> tags = const [],
    String? note,
    DateTime? now,
  }) async {
    final record = buildRecord(fields, null, event: event, tags: tags, note: note, now: now);
    return saveRecord(record, photo: photo, backPhoto: backPhoto, photoName: photoName);
  }

  /// Adds a ready-made row (from a new scan, or a card synced from our server): photos to Drive, row to the sheet.
  Future<SaveResult> saveRecord(SavedRecord base, {List<int>? photo, List<int>? backPhoto, String? photoName}) async {
    String? warning;
    void warn(String why) => warning ??= 'Saved, but without the card photo: $why';
    final name = photoName ?? 'card.jpg';
    final link = photo == null ? null : await _uploadWithRetry(photo, name, warn);
    final backLink = backPhoto == null
        ? null
        : await _uploadWithRetry(backPhoto, name.replaceFirst(RegExp(r'\.jpg$'), ' (back).jpg'), warn);
    final record = <String, String?>{...base, 'Card': link, 'Card Back': backLink};
    try {
      await _append(record);
    } on GoogleApiException catch (e) {
      if (e.status != 404 && e.status != 403) throw _step('save to your Google Sheet', e);
      _sheetId = null; // sheet deleted or not ours to write: make a new one and retry once
      _skipFind = true;
      _header = null;
      await _saveIds();
      try {
        await _append(record);
      } on GoogleApiException catch (e2) {
        throw _step('save to your Google Sheet', e2);
      }
    }
    return SaveResult(record, warning);
  }

  /// Deletes one saved card: removes its row and moves its photos to the Drive trash (restorable for 30 days).
  /// First re-reads the row and checks it is still the same card (Date + Name/Business), so a sheet edited
  /// elsewhere in the meantime can't make it delete the wrong row.
  Future<void> delete(Contact contact) async {
    final id = await sheetId();
    final header = await _ensureHeader(id);
    final row = contact.row;
    if (row < 2) throw GoogleApiException('This card is still being saved. Try again in a moment.');
    final cells = (await _grid(id, 'A$row:$_lastCol$row')).firstOrNull ?? const [];
    String cell(String col) {
      final i = header.indexOf(col);
      return i >= 0 && i < cells.length ? cells[i].text.trim() : '';
    }

    String? linkIn(String col) {
      final i = header.indexOf(col);
      return i >= 0 && i < cells.length ? cells[i].link : null;
    }

    final sameCard = cell('Date') == (contact['Date'] ?? '') &&
        cell('Name') == (contact['Name'] ?? '') &&
        cell('Business') == (contact['Business'] ?? '');
    if (!sameCard) {
      throw GoogleApiException('Your sheet changed since this list was loaded. Pull down to refresh, then try again.');
    }

    final meta = await _call('GET', 'https://sheets.googleapis.com/v4/spreadsheets/$id?fields=sheets.properties.sheetId') as Map;
    final tab = (((meta['sheets'] as List).first as Map)['properties'] as Map)['sheetId'];
    try {
      await _call('POST', 'https://sheets.googleapis.com/v4/spreadsheets/$id:batchUpdate', json: {
        'requests': [
          {
            'deleteDimension': {
              'range': {'sheetId': tab, 'dimension': 'ROWS', 'startIndex': row - 1, 'endIndex': row},
            },
          },
        ],
      });
    } on GoogleApiException catch (e) {
      throw _step('delete the card from your Google Sheet', e);
    }

    // Photos: best effort (the row is already gone).
    // The photos of the row that was deleted (read from that row, not from the list on the phone).
    for (final col in linkColumns.keys) {
      final fileId = RegExp(r'/d/([A-Za-z0-9_-]+)').firstMatch(linkIn(col) ?? '')?.group(1);
      if (fileId == null) continue;
      try {
        await _call('PATCH', 'https://www.googleapis.com/drive/v3/files/$fileId?fields=id', json: {'trashed': true});
      } on GoogleApiException {
        // Already deleted, or not made by this app: nothing to do.
      }
    }
  }

  /// Changes some cells of one saved card (e.g. Status, Tags), by header name.
  Future<void> update(int row, Map<String, String?> changes) async {
    final id = await sheetId();
    final header = await _ensureHeader(id);
    final data = [
      for (final e in changes.entries)
        if (header.contains(e.key))
          {
            'range': '${columnLetter(header.indexOf(e.key))}$row',
            'values': [
              [toCell(e.key, e.value)],
            ],
          },
    ];
    if (data.isEmpty) return;
    try {
      await _call('POST', 'https://sheets.googleapis.com/v4/spreadsheets/$id/values:batchUpdate',
          json: {'valueInputOption': 'USER_ENTERED', 'data': data});
    } on GoogleApiException catch (e) {
      throw _step('update your Google Sheet', e);
    }
  }

  /// All saved cards, newest first.
  /// Rows of the first tab in ONE request: each cell's shown text and, for a photo-link cell, its URL.
  /// (Reading text and links in two requests could pair a row's photo with another row's details when cards are
  /// added or deleted in between, e.g. while the Chat saves cards in the background.)
  Future<List<List<({String text, String? link})>>> _grid(String id, String a1) async {
    final fields = Uri.encodeQueryComponent('sheets(data(rowData(values(formattedValue,hyperlink,userEnteredValue(formulaValue)))))');
    final res = await _call(
      'GET',
      'https://sheets.googleapis.com/v4/spreadsheets/$id?ranges=${Uri.encodeQueryComponent(a1)}&includeGridData=true&fields=$fields',
    ) as Map;
    final sheet = (res['sheets'] as List?)?.firstOrNull as Map?;
    final data = (sheet?['data'] as List?)?.firstOrNull as Map?;
    final rowData = data?['rowData'] as List? ?? const [];
    return [
      for (final r in rowData)
        [
          for (final v in ((r as Map)['values'] as List? ?? const []))
            (
              text: '${(v as Map)['formattedValue'] ?? ''}',
              link: v['hyperlink'] as String? ?? linkFromFormula((v['userEnteredValue'] as Map?)?['formulaValue'] as String?),
            ),
        ],
    ];
  }

  Future<List<Contact>> list() async {
    final id = await sheetId();
    final rows = await _grid(id, 'A:$_lastCol');
    if (rows.isEmpty) return [];
    final headers = rows.first.map((c) => c.text).toList();
    _header = headers;
    final out = <Contact>[];
    for (var i = 1; i < rows.length; i++) {
      final cells = rows[i];
      if (cells.every((c) => c.text.isEmpty)) continue;
      final rec = <String, String?>{for (final c in columns) c: null};
      for (var j = 0; j < headers.length && j < cells.length; j++) {
        if (!columns.contains(headers[j])) continue;
        rec[headers[j]] = linkColumns.containsKey(headers[j])
            ? (cells[j].link ?? (cells[j].text.isEmpty ? null : cells[j].text))
            : (cells[j].text.isEmpty ? null : cells[j].text);
      }
      out.add(Contact(rec, i + 1));
    }
    out.sort((a, b) => (b['Date'] ?? '').compareTo(a['Date'] ?? ''));
    return out;
  }
}
