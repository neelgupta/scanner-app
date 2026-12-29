import '../app_icons.dart';
import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../app_state.dart';
import '../filter_sheet.dart';
import '../main.dart';
import '../network.dart';
import '../theme.dart';
import '../ui.dart';
import '../whatsapp_share.dart';

/// My network: an Active / Inactive switch, the distance (1–50 km, 5 to start) and a map of the other NoKard users
/// who are active within it. Tapping someone shows their name and lets you send them a note and files on WhatsApp.
class NetworkScreen extends StatefulWidget {
  const NetworkScreen({super.key});

  @override
  State<NetworkScreen> createState() => _NetworkScreenState();
}

class _NetworkScreenState extends State<NetworkScreen> with WidgetsBindingObserver {
  final _map = MapController();
  int _km = defaultKm;
  NetworkStatus? _status;
  String? _error;
  LocationProblem? _problem;
  bool _busy = false;
  bool _mapReady = false;
  Timer? _timer;
  StreamSubscription<Position>? _moves;
  bool _polling = false;

  /// When your location was last sent from this screen.
  DateTime? _lastSent;

  /// How often the people on the map are reloaded while it's open (someone who goes active shows up within this).
  static const _pollEvery = Duration(seconds: 5);

  /// Sent at least this often even when you don't move, so you stay "seen just now".
  static const _sendEvery = Duration(minutes: 1);

  /// Moving: your new place is sent once you've moved this far, at most every [_minSendGap].
  static const _moveMeters = 25;
  static const _minSendGap = Duration(seconds: 10);

  Session get _session => AppScope.read(context).session;

  /// The WhatsApp number to share: My card's (kept on the phone), else the server uses the account's.
  String? get _myPhone => AppScope.read(context).myCard?.phone;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _start();
    _live(true);
  }

  @override
  void dispose() {
    _live(false);
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// While the map is on screen: reload who's near every few seconds, and send your place when you move.
  /// Stopped while the app is in the background (nothing is sent then).
  void _live(bool on) {
    _timer?.cancel();
    _moves?.cancel();
    _timer = null;
    _moves = null;
    if (!on) return;
    _timer = Timer.periodic(_pollEvery, (_) => _tick());
    _followMoves();
  }

  void _tick() {
    if (_status?.active != true || _busy || _polling) return;
    final sent = _lastSent;
    if (sent == null || DateTime.now().difference(sent) >= _sendEvery) {
      _refresh(quiet: true);
      return;
    }
    _polling = true;
    _guard(() async => _show(await Network.status(_session, _km)), quiet: true).whenComplete(() => _polling = false);
  }

  /// Your position as the phone reports it (only with permission already given; never asks here).
  Future<void> _followMoves() async {
    if (_moves != null) return;
    final p = await Geolocator.checkPermission();
    if (!mounted || _timer == null || !(p == LocationPermission.always || p == LocationPermission.whileInUse)) return;
    _moves = Geolocator.getPositionStream(
      locationSettings: LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: _moveMeters),
    ).listen((at) {
      if (_status?.active != true || _busy) return;
      final sent = _lastSent;
      if (sent != null && DateTime.now().difference(sent) < _minSendGap) return;
      _lastSent = DateTime.now();
      _guard(() async => _show(await Network.share(_session, at, _km, phone: _myPhone)), quiet: true);
    }, onError: (_) {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) _live(false);
    if (state != AppLifecycleState.resumed) return;
    _live(true);
    // Back from Settings (after allowing location), or just back: send where you are and reload.
    if (_status?.active == true) _refresh(quiet: _problem == null);
  }

  Future<void> _start() async {
    _km = await Network.savedKm();
    await _guard(() async {
      final s = await Network.status(_session, _km);
      _show(s);
      // On: send where you are now (the server only has where you were last seen).
      if (s.active) await _refresh(quiet: true);
    });
  }

  /// Runs a server call, showing its error (or sending a logged-out user to the login screen).
  Future<void> _guard(Future<void> Function() fn, {bool quiet = false}) async {
    if (!quiet) setState(() => _busy = true);
    try {
      await fn();
      if (mounted) setState(() => _error = null);
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
    } on ApiException catch (e) {
      if (!mounted) return;
      if (_status == null || !quiet) setState(() => _error = e.message);
    } on LocationProblem catch (e) {
      if (mounted) setState(() => _problem = e);
    } finally {
      if (mounted && !quiet) setState(() => _busy = false);
    }
  }

  void _show(NetworkStatus s) {
    if (!mounted) return;
    // Zoom to the circle when the map first has your place (not on every update: you may have moved the map).
    final first = _status?.lat == null && s.lat != null;
    // No place (inactive): the map goes away; a new one is made when you're back, and zooms once it's ready.
    if (s.lat == null) _mapReady = false;
    setState(() => _status = s);
    if (first) _fit();
  }

  /// Sends where you are now and loads who's near.
  Future<void> _refresh({bool quiet = false}) => _guard(() async {
        _lastSent = DateTime.now();
        final at = await Network.currentPosition(ask: !quiet);
        if (mounted) setState(() => _problem = null);
        _show(await Network.share(_session, at, _km, phone: _myPhone));
      }, quiet: quiet);

  Future<void> _setActive(bool on) async {
    if (!on) {
      final ok = await confirm(
        context,
        icon: AppIcons.mapPinOff,
        title: 'Go inactive?',
        message: "People near you won't see you any more, and you won't see them. Your location is removed.",
        confirmLabel: 'Go inactive',
        danger: true,
      );
      if (!ok || !mounted) return;
      await _guard(() async {
        _show(await Network.stop(_session, _km));
        if (!mounted) return;
        setState(() => _problem = null);
        snack(context, "You're inactive: people near you can't see you now.", kind: Toast.success);
      });
      return;
    }
    final s = AppScope.read(context);
    if (_myPhone == null && (s.session.phone?.isEmpty ?? true)) {
      snack(context, 'Add your mobile number in My card so people near you can WhatsApp you.');
    }
    await _refresh();
    if (_timer != null) _followMoves();
    if (mounted && _status?.active == true) snack(context, "You're active: people within range can see you.", kind: Toast.success);
  }

  Future<void> _setKm(int km) async {
    await Network.saveKm(km);
    _fit();
    await _guard(() async => _show(await Network.status(_session, km)), quiet: true);
  }

  Future<void> _openFilters() async {
    final km = await openPage<int>(context, _DistanceFilter(_km));
    if (km == null || km == _km || !mounted) return;
    setState(() => _km = km);
    await _setKm(km);
  }

  /// The map shows the whole circle around you.
  void _fit() {
    final s = _status;
    if (!_mapReady || s?.lat == null) return;
    final center = LatLng(s!.lat!, s.lng!);
    const d = Distance();
    final meters = _km * 1000.0;
    _map.fitCamera(CameraFit.bounds(
      bounds: LatLngBounds.fromPoints([
        d.offset(center, meters, 0),
        d.offset(center, meters, 90),
        d.offset(center, meters, 180),
        d.offset(center, meters, 270),
      ]),
      padding: const EdgeInsets.all(24),
    ));
  }

  Future<void> _fixProblem(LocationProblem p) async {
    if (p.openAppSettings) {
      await Geolocator.openAppSettings();
    } else if (p.openLocationSettings) {
      await Geolocator.openLocationSettings();
    } else {
      await _refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = _status;
    final active = s?.active ?? false;
    return Scaffold(
      appBar: PageHeader(
        'My network',
        actions: [
          if (active) ...[
            CircleButton(icon: AppIcons.refreshCw, tooltip: 'Refresh', onPressed: _busy ? null : () => _refresh()),
            const SizedBox(width: 8),
          ],
          FilterButton(count: _km == defaultKm ? 0 : 1, onPressed: _openFilters),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
              child: Panel(
                padding: const EdgeInsets.fromLTRB(16, 12, 8, 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        CircleAvatar(
                          radius: 17,
                          backgroundColor: active ? AppColors.goodSoft : AppColors.primarySoft,
                          child: Icon(active ? AppIcons.mapPin : AppIcons.mapPinOff,
                              size: 19, color: active ? AppColors.good : AppColors.muted),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(active ? 'Active' : 'Inactive',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 16,
                                    color: active ? AppColors.good : AppColors.text,
                                  )),
                              Text(
                                active
                                    ? 'People within range see your name and location, and can WhatsApp you.'
                                    : 'Go active to see NoKard users near you, and be seen by them.',
                                style: const TextStyle(color: AppColors.muted, fontSize: 12.5),
                              ),
                            ],
                          ),
                        ),
                        if (_busy && s != null)
                          const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 12),
                            child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)),
                          )
                        else
                          Switch(value: active, onChanged: s == null ? null : _setActive),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        const Icon(AppIcons.radar, size: 20, color: AppColors.primary),
                        const SizedBox(width: 10),
                        Text('Range', style: Theme.of(context).textTheme.bodyMedium),
                        Expanded(
                          child: Slider(
                            value: _km.toDouble(),
                            min: minKm.toDouble(),
                            max: maxKm.toDouble(),
                            divisions: maxKm - minKm,
                            label: '$_km km',
                            onChanged: (v) => setState(() => _km = v.round()),
                            onChangeEnd: (v) => _setKm(v.round()),
                          ),
                        ),
                        SizedBox(
                          width: 52,
                          child: Text('$_km km', style: const TextStyle(fontWeight: FontWeight.w700)),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
                child: Panel(child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
              ),
            if (_problem != null && active)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
                child: Panel(
                  color: AppColors.hotSoft,
                  child: Row(
                    children: [
                      Expanded(child: Text(_problem!.message)),
                      TextButton(
                        onPressed: () => _fixProblem(_problem!),
                        child: Text(_problem!.openAppSettings || _problem!.openLocationSettings ? 'Settings' : 'Try again'),
                      ),
                    ],
                  ),
                ),
              ),
            if (active && s?.lat != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 10, 20, 6),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    s!.people.isEmpty
                        ? 'Nobody active within $_km km right now'
                        : '${s.people.length} ${s.people.length == 1 ? 'person' : 'people'} within $_km km · tap one to message',
                    style: const TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(18),
                  child: s == null
                      ? Center(child: _error == null ? const CircularProgressIndicator() : const SizedBox.shrink())
                      : active && s.lat != null
                          ? _buildMap(s)
                          : _Inactive(onActivate: _busy ? null : () => _setActive(true)),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMap(NetworkStatus s) {
    final me = LatLng(s.lat!, s.lng!);
    return FlutterMap(
      mapController: _map,
      options: MapOptions(
        initialCenter: me,
        initialZoom: 12,
        onMapReady: () {
          _mapReady = true;
          _fit();
        },
      ),
      children: [
        TileLayer(
          urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          userAgentPackageName: 'com.nokard',
        ),
        CircleLayer(circles: [
          CircleMarker(
            point: me,
            radius: _km * 1000.0,
            useRadiusInMeter: true,
            color: AppColors.primary.withValues(alpha: 0.08),
            borderColor: AppColors.primary.withValues(alpha: 0.6),
            borderStrokeWidth: 2,
          ),
        ]),
        MarkerLayer(markers: [
          // You, underneath: someone standing right where you are stays visible and can be tapped.
          Marker(
            point: me,
            width: 22,
            height: 22,
            child: IgnorePointer(
              child: Container(
                decoration: BoxDecoration(
                  color: AppColors.primary,
                  shape: BoxShape.circle,
                  border: Border.all(color: Colors.white, width: 3),
                  boxShadow: const [BoxShadow(color: Color(0x557C5CFF), blurRadius: 8)],
                ),
              ),
            ),
          ),
          for (final p in s.people)
            Marker(
              point: LatLng(p.lat, p.lng),
              width: 46,
              height: 46,
              child: GestureDetector(onTap: () => _openPerson(p), child: _PersonPin(p)),
            ),
        ]),
        SimpleAttributionLayer(builder: (_) => const Text('© OpenStreetMap contributors', style: TextStyle(fontSize: 11))),
      ],
    );
  }

  void _openPerson(NearbyPerson p) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) {
        final s = AppScope.read(context);
        final card = s.myCard;
        return _PersonSheet(
          person: p,
          me: (name: card?.name ?? s.session.displayName, title: card?.title, company: card?.company),
          user: s.user,
        );
      },
    );
  }
}

/// "Distance range".
class _DistanceFilter extends StatefulWidget {
  const _DistanceFilter(this.km);
  final int km;

  @override
  State<_DistanceFilter> createState() => _DistanceFilterState();
}

class _DistanceFilterState extends State<_DistanceFilter> {
  late int _km = widget.km;

  @override
  Widget build(BuildContext context) => FilterPage(
        count: _km == defaultKm ? 0 : 1,
        onClear: () => setState(() => _km = defaultKm),
        onApply: () => Navigator.pop(context, _km),
        sections: [
          FilterSection('Distance range', children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text('Within $_km km', style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.w700)),
              ),
            ),
            Slider(
              value: _km.toDouble(),
              min: minKm.toDouble(),
              max: maxKm.toDouble(),
              divisions: maxKm - minKm,
              onChanged: (v) => setState(() => _km = v.round()),
            ),
            const SliderEnds('$minKm km', '$maxKm km'),
            const SizedBox(height: 6),
          ]),
        ],
      );
}

String _ago(DateTime t) {
  final m = DateTime.now().difference(t).inMinutes;
  if (m < 2) return 'just now';
  if (m < 60) return '$m min ago';
  final h = m ~/ 60;
  return h == 1 ? '1 hour ago' : '$h hours ago';
}

String _distance(double km) => km < 1 ? '${(km * 1000).round()} m away' : '${km.toStringAsFixed(1)} km away';

/// A person on the map: their photo, or their initials.
class _PersonPin extends StatelessWidget {
  const _PersonPin(this.person);
  final NearbyPerson person;

  @override
  Widget build(BuildContext context) {
    final initials = Container(
      color: AppColors.lime,
      alignment: Alignment.center,
      child: Text(person.initials, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
    );
    return Container(
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: Colors.white, width: 3),
        boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 6, offset: Offset(0, 2))],
      ),
      child: ClipOval(
        child: person.photoUrl == null
            ? initials
            : Image.network(person.photoUrl!, fit: BoxFit.cover, errorBuilder: (_, _, _) => initials),
      ),
    );
  }
}

class _Inactive extends StatelessWidget {
  const _Inactive({required this.onActivate});
  final VoidCallback? onActivate;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppColors.surface,
      padding: const EdgeInsets.all(28),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Icon(AppIcons.globe, size: 56, color: AppColors.primary),
          const SizedBox(height: 14),
          Text('Find NoKard users near you', style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center),
          const SizedBox(height: 8),
          const Text(
            'Go active to see everyone who is active within your range on a map, and send them a note or files on '
            'WhatsApp. They see your name and where you are while you are active.',
            textAlign: TextAlign.center,
            style: TextStyle(color: AppColors.muted),
          ),
          const SizedBox(height: 18),
          FilledButton.icon(
            onPressed: onActivate,
            icon: const Icon(AppIcons.mapPin),
            label: const Text('Go active'),
          ),
        ],
      ),
    );
  }
}

/// Someone on the map: name, how far, and a note plus files to send them on WhatsApp.
class _PersonSheet extends StatefulWidget {
  const _PersonSheet({required this.person, required this.me, required this.user});
  final NearbyPerson person;

  /// You, for the ready-made messages (from My card, else the account's name).
  final ({String name, String? title, String? company}) me;

  /// Whose saved message to use (kept on this phone, per user).
  final String user;

  @override
  State<_PersonSheet> createState() => _PersonSheetState();
}

class _PersonSheetState extends State<_PersonSheet> {
  final _note = TextEditingController();
  final List<({String name, String path})> _files = [];
  bool _sending = false;

  static const _maxFiles = 10;

  /// Your own message, saved with "Save as my message" (null: none yet). {name} in it becomes their first name.
  String? _saved;

  String get _key => 'network.message|${widget.user}';

  String get _their => widget.person.name.trim().split(RegExp(r'\s+')).first;

  /// "Neel, Founder at NoKard" (or as much as My card has).
  String get _whoIAm {
    final m = widget.me;
    final role = [m.title, m.company].whereType<String>().where((x) => x.trim().isNotEmpty).join(' at ');
    return role.isEmpty ? m.name : '${m.name}, $role';
  }

  /// The ready-made messages: a label for the chip, and the text.
  List<(String, String)> get _presets => [
        ('Say hello', "Hi $_their, I'm $_whoIAm. I saw on NoKard that we're close by. Would be great to connect!"),
        ('Meet up', "Hi $_their, I'm $_whoIAm. Looks like we're nearby. Free for a quick coffee or a chat?"),
        ('Share my details', "Hi $_their, sharing my details so we stay in touch. $_whoIAm. Let me know if I can help with anything."),
      ];

  /// A saved message with their name put in.
  String _fill(String text) => text.replaceAll('{name}', _their);

  @override
  void initState() {
    super.initState();
    // Opens with your saved message, or the first ready-made one.
    _note.text = _presets.first.$2;
    SharedPreferences.getInstance().then((p) {
      final saved = p.getString(_key);
      if (!mounted || saved == null) return;
      setState(() {
        _saved = saved;
        // Not typed over yet: use your own message.
        if (_note.text == _presets.first.$2) _note.text = _fill(saved);
      });
    });
  }

  /// Keeps the message as yours for next time; their first name becomes {name}, so it fits anyone.
  Future<void> _saveMine() async {
    final text = _note.text.trim();
    if (text.isEmpty) return;
    final template = _their.isEmpty ? text : text.replaceAll(_their, '{name}');
    final p = await SharedPreferences.getInstance();
    await p.setString(_key, template);
    if (!mounted) return;
    setState(() => _saved = template);
    snack(context, 'Saved. Your message is filled in each time you open someone.', kind: Toast.success);
  }

  void _use(String text) {
    _note
      ..text = text
      ..selection = TextSelection.collapsed(offset: text.length);
    setState(() {});
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _attach() async {
    final List<PlatformFile> picked;
    try {
      picked = await FilePicker.pickFiles();
    } catch (e) {
      if (mounted) await showError(context, "Couldn't open your files", e);
      return;
    }
    if (picked.isEmpty) return;
    final added = <({String name, String path})>[];
    for (final f in picked.take(_maxFiles - _files.length)) {
      var path = f.path;
      // A file that isn't on the phone as a path (some cloud pickers): keep a copy to send.
      if (path == null) {
        final dir = Directory('${(await getTemporaryDirectory()).path}/network_files')..createSync(recursive: true);
        final copy = File('${dir.path}/${DateTime.now().microsecondsSinceEpoch}_${f.name}');
        await copy.writeAsBytes(await f.readAsBytes());
        path = copy.path;
      }
      added.add((name: f.name, path: path));
    }
    if (!mounted) return;
    setState(() => _files.addAll(added));
    if (picked.length > added.length) snack(context, 'Up to $_maxFiles files at a time.');
  }

  Future<void> _send() async {
    final p = widget.person;
    final note = _note.text.trim();
    setState(() => _sending = true);
    try {
      // WhatsApp may leave out the caption with several files or documents: have the note ready to paste.
      if (note.isNotEmpty && _files.isNotEmpty) await Clipboard.setData(ClipboardData(text: note));
      final ok = await sendOnWhatsApp(phone: p.phone!, note: note, files: [for (final f in _files) f.path]);
      if (!mounted) return;
      if (!ok) {
        snack(context, "Couldn't open WhatsApp. Is it installed on this phone?", kind: Toast.error);
        return;
      }
      if (note.isNotEmpty && _files.isNotEmpty) snack(context, 'Note copied too, in case WhatsApp leaves it out.');
      Navigator.pop(context);
    } catch (e) {
      if (mounted) await showError(context, "Couldn't open WhatsApp", e);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.person;
    final canSend = p.phone != null && (_note.text.trim().isNotEmpty || _files.isNotEmpty) && !_sending;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  SizedBox(width: 52, height: 52, child: _PersonPin(p)),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(p.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                        const SizedBox(height: 2),
                        Text('${_distance(p.km)} · seen ${_ago(p.updated)}', style: const TextStyle(color: AppColors.muted)),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              if (p.phone == null)
                const Panel(
                  child: Text("This person hasn't added a mobile number, so they can't be messaged on WhatsApp."),
                )
              else ...[
                // Ready-made messages (and yours, once saved): tap one to put it in the box, then change it if you like.
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      if (_saved != null) _MessageChip('My message', icon: Icons.star_rounded, on: _note.text == _fill(_saved!), onTap: () => _use(_fill(_saved!))),
                      for (final (label, text) in _presets) _MessageChip(label, on: _note.text == text, onTap: () => _use(text)),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _note,
                  minLines: 3,
                  maxLines: 6,
                  textCapitalization: TextCapitalization.sentences,
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(labelText: 'Message', hintText: 'Hi! We met nearby. Here are my details…'),
                ),
                // Changed from what's saved: keep it as yours for next time.
                if (_note.text.trim().isNotEmpty && (_saved == null || _note.text.trim() != _fill(_saved!)))
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton.icon(
                      onPressed: _saveMine,
                      icon: const Icon(AppIcons.bookmarkPlus, size: 18),
                      label: Text(_saved == null ? 'Save as my message' : 'Save as my message (replace)'),
                    ),
                  ),
                const SizedBox(height: 10),
                for (final (i, f) in _files.indexed)
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(AppIcons.file),
                    title: Text(f.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                    trailing: IconButton(
                      tooltip: 'Remove',
                      icon: const Icon(AppIcons.x),
                      onPressed: () => setState(() => _files.removeAt(i)),
                    ),
                  ),
                if (canAttachToWhatsApp)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: _sending || _files.length >= _maxFiles ? null : _attach,
                      icon: const Icon(AppIcons.paperclip),
                      label: const Text('Add attachment'),
                    ),
                  ),
                const SizedBox(height: 8),
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: whatsappTone.strong, foregroundColor: Colors.white),
                  onPressed: canSend ? _send : null,
                  icon: _sending
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                      : const Icon(AppIcons.messagesSquare),
                  label: const Text('Send on WhatsApp'),
                ),
                const SizedBox(height: 6),
                Text(
                  'Opens WhatsApp to ${p.name} with this ready. Tap Send there.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: AppColors.muted, fontSize: 12.5),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// A ready-made message to pick, above the message box.
class _MessageChip extends StatelessWidget {
  const _MessageChip(this.label, {required this.on, required this.onTap, this.icon});
  final String label;
  final bool on;
  final VoidCallback onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Material(
        color: on ? whatsappTone.soft : AppColors.surface,
        shape: StadiumBorder(side: BorderSide(color: on ? whatsappTone.strong : AppColors.border)),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[Icon(icon, size: 16, color: on ? const Color(0xFF128C4A) : AppColors.hot), const SizedBox(width: 6)],
                Text(
                  label,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 13.5,
                    color: on ? const Color(0xFF128C4A) : AppColors.text,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
