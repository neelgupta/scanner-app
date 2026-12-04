import 'dart:async';
import 'dart:io';
import 'dart:ui' show ImageFilter;

import 'package:camera/camera.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../app_state.dart';
import '../main.dart';
import '../scan_queue.dart';
import '../theme.dart';
import '../ui.dart';
import 'card_scanned_screen.dart';
import 'plans_screen.dart';

/// Quick scan: in-app camera with a card frame. Takes the front (and the back when "Front + back" is on).
/// With "Keep scanning" (the default) each card goes to the background queue (scan_queue.dart) and the camera is
/// ready for the next one straight away; the cards are read and saved meanwhile and show up in Chat and Contacts.
/// With it off, the card is read while you wait and the Card scanned screen opens (tags, note, edits).
///
/// With `backOnly`, it takes one photo and returns its path (used by "Scan back side").
class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key, this.backOnly = false});
  final bool backOnly;

  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> with WidgetsBindingObserver {
  CameraController? _camera;
  String? _cameraError;
  bool _flash = false;
  // Which camera: the back one by default; the choice is remembered.
  CameraLensDirection _lens = CameraLensDirection.back;
  bool _hasFrontCamera = false;
  bool _frontBack = false;
  // Keep scanning: read cards in the background instead of waiting for each one.
  bool _background = true;
  String? _frontPath; // set while waiting for the back side
  bool _busy = false;
  // The photos being read, shown on the "scanning" screen.
  String? _readingFront;
  String? _readingBack;

  bool get _waitingForBack => _frontPath != null;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    SharedPreferences.getInstance().then((p) {
      if (!mounted) return;
      setState(() {
        _frontBack = p.getBool('scan.frontBack') ?? false;
        _background = p.getBool('scan.background') ?? true;
        if (p.getBool('scan.frontCamera') ?? false) _lens = CameraLensDirection.front;
      });
      _startCamera();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _camera?.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final cam = _camera;
    if (state == AppLifecycleState.inactive) {
      _camera = null;
      cam?.dispose();
      if (mounted) setState(() {});
    } else if (state == AppLifecycleState.resumed && cam == null) {
      _startCamera();
    }
  }

  Future<void> _startCamera() async {
    try {
      final cams = await availableCameras();
      if (cams.isEmpty) throw CameraException('none', 'No camera found on this phone.');
      _hasFrontCamera = cams.any((c) => c.lensDirection == CameraLensDirection.front);
      final chosen = cams.firstWhere((c) => c.lensDirection == _lens, orElse: () => cams.first);
      _lens = chosen.lensDirection;
      final controller = CameraController(chosen, ResolutionPreset.veryHigh, enableAudio: false);
      await controller.initialize();
      if (!mounted) {
        await controller.dispose();
        return;
      }
      if (_flash && _lens == CameraLensDirection.back) await controller.setFlashMode(FlashMode.torch);
      setState(() => (_camera = controller, _cameraError = null));
    } on CameraException catch (e) {
      if (mounted) {
        setState(() => _cameraError = e.code == 'CameraAccessDenied'
            ? 'Camera permission is off. Allow it in the phone settings, or choose a photo instead.'
            : (e.description ?? "Couldn't start the camera. Choose a photo instead."));
      }
    }
  }

  /// Back ↔ front camera.
  Future<void> _switchCamera() async {
    if (_busy) return;
    final old = _camera;
    setState(() {
      _camera = null;
      _flash = false;
      _lens = _lens == CameraLensDirection.back ? CameraLensDirection.front : CameraLensDirection.back;
    });
    await old?.dispose();
    (await SharedPreferences.getInstance()).setBool('scan.frontCamera', _lens == CameraLensDirection.front);
    await _startCamera();
  }

  Future<void> _toggleFlash() async {
    final cam = _camera;
    if (cam == null) return;
    final on = !_flash;
    try {
      await cam.setFlashMode(on ? FlashMode.torch : FlashMode.off);
      setState(() => _flash = on);
    } on CameraException {
      if (mounted) snack(context, 'This phone has no flash.');
    }
  }

  Future<void> _setBackground(bool v) async {
    setState(() => _background = v);
    (await SharedPreferences.getInstance()).setBool('scan.background', v);
  }

  /// A card is ready (front, and back if taken): into the background queue, or read now for review.
  Future<void> _done(String front, String? back) => _background ? _queue(front, back) : _read(front, back);

  /// Keep scanning: the card is read and saved in the background; the camera is ready for the next one.
  Future<void> _queue(String front, String? back) async {
    final s = AppScope.read(context);
    if (s.plan?.canScan == false) {
      await openPage<void>(context, PlansScreen(message: s.plan!.blockedMessage));
      return;
    }
    await s.queue.addCard(front, back: back);
    if (!mounted) return;
    setState(() => _frontPath = null);
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(
        content: Text('Card added. Reading it in the background…'),
        duration: Duration(milliseconds: 1400),
        behavior: SnackBarBehavior.floating,
      ));
  }

  Future<void> _setFrontBack(bool v) async {
    setState(() => (_frontBack = v, _frontPath = v ? _frontPath : null));
    (await SharedPreferences.getInstance()).setBool('scan.frontBack', v);
  }

  Future<void> _capture() async {
    final cam = _camera;
    if (cam == null || _busy || cam.value.isTakingPicture) return;
    final XFile shot;
    try {
      shot = await cam.takePicture();
    } on CameraException catch (e) {
      if (mounted) snack(context, "Couldn't take the photo: ${e.description ?? e.code}");
      return;
    }
    if (!mounted) return;
    if (widget.backOnly) {
      Navigator.pop(context, shot.path);
    } else if (_frontBack && !_waitingForBack) {
      setState(() => _frontPath = shot.path);
    } else if (_waitingForBack) {
      await _done(_frontPath!, shot.path);
    } else {
      await _done(shot.path, null);
    }
  }

  Future<void> _pickPhoto() async {
    final photo = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1600, maxHeight: 1600, imageQuality: 85);
    if (photo == null || !mounted) return;
    if (widget.backOnly) {
      Navigator.pop(context, photo.path);
    } else if (_waitingForBack) {
      await _done(_frontPath!, photo.path);
    } else {
      await _done(photo.path, null);
    }
  }

  Future<void> _read(String front, String? back) async {
    final s = AppScope.read(context);
    setState(() => (_busy = true, _readingFront = front, _readingBack = back));
    try {
      final result = await Api.scanCard(s.session, front, backPath: back);
      s.setPlan(result.plan);
      if (!mounted) return;
      setState(() => _busy = false);
      await _camera?.pausePreview();
      if (!mounted) return;
      final next = await openPage<String>(
        context,
        CardScannedScreen(fields: result.fields, frontPath: front, backPath: back, scanId: result.cardId),
      );
      if (!mounted) return;
      if (next == 'done') {
        Navigator.pop(context);
        return;
      }
      await _camera?.resumePreview();
    } on SessionExpired catch (e) {
      if (mounted) await goToLogin(context, message: e.message);
      return;
    } on PaymentRequired catch (e) {
      // No scans left: show the plans; after buying, they can take the photo again here.
      if (mounted) await openPage<void>(context, PlansScreen(message: e.message));
    } on ApiException catch (e) {
      if (mounted) await showError(context, "Couldn't read the card", e.message);
    } finally {
      if (mounted) setState(() => (_busy = false, _frontPath = null));
    }
  }

  Future<void> _chooseEvent() async {
    final s = AppScope.read(context);
    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text('Save new cards to', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            ),
            ListTile(
              leading: const Icon(Icons.add),
              title: const Text('New event…'),
              onTap: () => Navigator.pop(c, '\u0000new'),
            ),
            ListTile(
              leading: const Icon(Icons.block),
              title: const Text('No event'),
              selected: s.currentEvent == null,
              onTap: () => Navigator.pop(c, ''),
            ),
            for (final e in s.events)
              ListTile(
                leading: const Icon(Icons.event_outlined),
                title: Text(e),
                selected: e == s.currentEvent,
                onTap: () => Navigator.pop(c, e),
              ),
          ],
        ),
      ),
    );
    if (picked == null || !mounted) return;
    if (picked == '\u0000new') {
      final name = await askText(context, title: 'Event name', hint: 'e.g. Solar Expo 2026 · Dec 1–2');
      if (name != null && name.isNotEmpty) await s.setEvent(name);
    } else {
      await s.setEvent(picked);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final title = widget.backOnly ? 'Back side' : 'Quick scan';
    final today = s.savedToday;
    final status = widget.backOnly || _waitingForBack
        ? 'Now the back side · hold steady'
        : _frontBack
            ? 'Front + back · hold steady'
            : 'Front side · hold steady';

    return Scaffold(
      backgroundColor: AppColors.navy,
      body: SafeArea(
        child: Stack(
          children: [
            Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: Row(
                    children: [
                      _DarkCircle(icon: Icons.close, tooltip: 'Close', onTap: () => Navigator.pop(context)),
                      Expanded(
                        child: Column(
                          children: [
                            Text(title, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
                            if (!widget.backOnly)
                              Text(
                                '$today ${today == 1 ? 'card' : 'cards'} saved today',
                                style: const TextStyle(color: Color(0xFF93A8F5), fontSize: 12.5),
                              ),
                          ],
                        ),
                      ),
                      if (_hasFrontCamera) ...[
                        _DarkCircle(
                          icon: Icons.cameraswitch_outlined,
                          tooltip: _lens == CameraLensDirection.back ? 'Use front camera' : 'Use back camera',
                          onTap: _switchCamera,
                        ),
                        const SizedBox(width: 8),
                      ],
                      // Front cameras have no flash.
                      if (_lens == CameraLensDirection.back)
                        _DarkCircle(
                          icon: _flash ? Icons.flash_on : Icons.flash_off,
                          tooltip: _flash ? 'Flash off' : 'Flash on',
                          onTap: _toggleFlash,
                        )
                      else
                        const SizedBox(width: 46),
                    ],
                  ),
                ),
                if (!widget.backOnly)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                    child: Material(
                      color: AppColors.navySoft,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                        side: const BorderSide(color: Color(0xFF2E3A57)),
                      ),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: _chooseEvent,
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Row(
                            children: [
                              Container(
                                width: 34,
                                height: 34,
                                decoration: BoxDecoration(color: AppColors.primary, borderRadius: BorderRadius.circular(9)),
                                child: const Icon(Icons.calendar_month_outlined, color: Colors.white, size: 19),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text('SAVING TO',
                                        style: TextStyle(
                                            color: Color(0xFF93A8F5), fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 0.8)),
                                    Text(
                                      s.currentEvent ?? 'No event · tap to choose',
                                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ],
                                ),
                              ),
                              const Icon(Icons.keyboard_arrow_down, color: Colors.white),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 18),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                  decoration: BoxDecoration(color: const Color(0xFF173B36), borderRadius: BorderRadius.circular(20)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.circle, color: AppColors.scanGreen, size: 9),
                      const SizedBox(width: 8),
                      Text(status, style: const TextStyle(color: AppColors.scanGreen, fontWeight: FontWeight.w700, fontSize: 13)),
                    ],
                  ),
                ),
                if (!widget.backOnly) _QueueChip(onOpen: () => Navigator.pop(context, 'chat')),
                const SizedBox(height: 14),
                Expanded(child: _viewfinder()),
                Padding(
                  padding: const EdgeInsets.fromLTRB(32, 12, 32, 0),
                  child: Text(
                    _waitingForBack
                        ? 'Front saved. Turn the card over and take the back.'
                        : _background
                            ? 'Fit the card in the frame and keep going: each card is read and saved in the background.'
                            : 'Fit the card in the frame. Tags and a note open right after capture.',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Color(0xFFC5CDE0), fontSize: 14, height: 1.4),
                  ),
                ),
                if (!widget.backOnly)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
                      decoration: BoxDecoration(color: AppColors.navySoft, borderRadius: BorderRadius.circular(14)),
                      child: Column(
                        children: [
                          Row(
                            children: [
                              const Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Keep scanning',
                                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15)),
                                    Text('Read in the background · off to review each card',
                                        style: TextStyle(color: Color(0xFFA7B1C8), fontSize: 12.5)),
                                  ],
                                ),
                              ),
                              Switch(value: _background, onChanged: _waitingForBack ? null : _setBackground),
                            ],
                          ),
                          const Divider(color: Color(0xFF2E3A57), height: 14),
                          Row(
                            children: [
                              const Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Front + back',
                                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15)),
                                    Text('Capture both sides in one go', style: TextStyle(color: Color(0xFFA7B1C8), fontSize: 12.5)),
                                  ],
                                ),
                              ),
                              if (_waitingForBack)
                                TextButton(
                                  onPressed: () => _done(_frontPath!, null),
                                  child: const Text('Skip back'),
                                )
                              else
                                Switch(value: _frontBack, onChanged: _setFrontBack),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(32, 18, 32, 16),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      _DarkSquare(icon: Icons.image_outlined, tooltip: 'Choose a photo', onTap: _busy ? null : _pickPhoto),
                      Semantics(
                        button: true,
                        label: 'Take photo',
                        child: GestureDetector(
                          onTap: _capture,
                          child: Container(
                            width: 78,
                            height: 78,
                            padding: const EdgeInsets.all(5),
                            decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 4)),
                            child: Container(
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: _camera == null ? const Color(0xFF4A5675) : AppColors.primary,
                              ),
                            ),
                          ),
                        ),
                      ),
                      widget.backOnly
                          ? const SizedBox(width: 52)
                          : _DarkSquare(
                              icon: Icons.people_outline,
                              tooltip: 'Contacts',
                              onTap: () => Navigator.pop(context, 'contacts'),
                            ),
                    ],
                  ),
                ),
              ],
            ),
            if (_busy && _readingFront != null)
              Positioned.fill(child: _ReadingOverlay(front: _readingFront!, back: _readingBack)),
          ],
        ),
      ),
    );
  }

  Widget _viewfinder() {
    final cam = _camera;
    Widget inner;
    if (_cameraError != null) {
      inner = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(_cameraError!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white)),
        ),
      );
    } else if (cam == null || !cam.value.isInitialized) {
      inner = const Center(child: CircularProgressIndicator(color: Colors.white));
    } else {
      final size = cam.value.previewSize!;
      inner = FittedBox(
        fit: BoxFit.cover,
        clipBehavior: Clip.hardEdge,
        // Preview size is reported in landscape; the phone is portrait.
        child: SizedBox(width: size.height, height: size.width, child: CameraPreview(cam)),
      );
    }
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 28),
      child: Stack(
        fit: StackFit.expand,
        children: [
          ClipRRect(borderRadius: BorderRadius.circular(18), child: inner),
          const IgnorePointer(child: CustomPaint(painter: _CornersPainter())),
        ],
      ),
    );
  }
}

/// Shown while the server reads the card: the photo blurred behind, the card itself in front with a scan beam
/// sweeping over it, and what's happening underneath.
class _ReadingOverlay extends StatefulWidget {
  const _ReadingOverlay({required this.front, this.back});
  final String front;
  final String? back;

  @override
  State<_ReadingOverlay> createState() => _ReadingOverlayState();
}

class _ReadingOverlayState extends State<_ReadingOverlay> with SingleTickerProviderStateMixin {
  late final AnimationController _sweep = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600))..repeat();
  static const _steps = ['Reading the text…', 'Finding name and company…', 'Sorting phones and email…', 'Almost done…'];
  int _step = 0;
  late final Timer _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(milliseconds: 1800), (_) {
      if (mounted && _step < _steps.length - 1) setState(() => _step++);
    });
  }

  @override
  void dispose() {
    _timer.cancel();
    _sweep.dispose();
    super.dispose();
  }

  Widget _card(String path) => AspectRatio(
        aspectRatio: 1.6,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: Stack(
            fit: StackFit.expand,
            children: [
              Image.file(File(path), fit: BoxFit.cover),
              // The scan beam: a bright band with a soft glow, sweeping top to bottom.
              AnimatedBuilder(
                animation: _sweep,
                builder: (context, _) => FractionallySizedBox(
                  alignment: Alignment(0, -1.4 + 2.8 * Curves.easeInOut.transform(_sweep.value)),
                  heightFactor: 0.28,
                  widthFactor: 1,
                  child: const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [Color(0x003459E6), Color(0x553459E6), Color(0xCC7C9BFF), Color(0x003459E6)],
                        stops: [0, 0.6, 0.8, 1],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final back = widget.back;
    return Stack(
      fit: StackFit.expand,
      children: [
        // Background: the same photo, blurred and darkened.
        ImageFiltered(
          imageFilter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
          child: Image.file(File(widget.front), fit: BoxFit.cover),
        ),
        const ColoredBox(color: Color(0xB30B1120)),
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 36),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (back == null)
                  _card(widget.front)
                else
                  // Front and back, slightly fanned.
                  SizedBox(
                    height: 260,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        Transform.translate(
                          offset: const Offset(18, 34),
                          child: Transform.rotate(angle: 0.06, child: Opacity(opacity: 0.85, child: _card(back))),
                        ),
                        Transform.translate(
                          offset: const Offset(-10, -30),
                          child: Transform.rotate(angle: -0.04, child: _card(widget.front)),
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: 32),
                Text(
                  back == null ? 'Scanning card' : 'Scanning both sides',
                  style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 8),
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 300),
                  child: Text(
                    _steps[_step],
                    key: ValueKey(_step),
                    style: const TextStyle(color: Color(0xFFB9C6F7), fontSize: 15),
                  ),
                ),
                const SizedBox(height: 22),
                const SizedBox(
                  width: 160,
                  child: LinearProgressIndicator(minHeight: 3, color: Color(0xFF7C9BFF), backgroundColor: Color(0x33FFFFFF)),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Cards from this screen still being read in the background ("3 reading"), or that couldn't be read. Tap: Chat.
class _QueueChip extends StatelessWidget {
  const _QueueChip({required this.onOpen});
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final q = AppScope.of(context).queue;
    return ListenableBuilder(
      listenable: q,
      builder: (context, _) {
        final mine = q.items.where((i) => i.fromScan);
        final reading = mine.where((i) => i.status != QueueStatus.failed).length;
        final failed = mine.where((i) => i.status == QueueStatus.failed).length;
        if (reading == 0 && failed == 0) return const SizedBox.shrink();
        final text = [if (reading > 0) '$reading reading', if (failed > 0) "$failed couldn't be read"].join(' · ');
        return Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Material(
            color: failed > 0 ? const Color(0xFF4A1D1D) : AppColors.navySoft,
            shape: const StadiumBorder(side: BorderSide(color: Color(0xFF2E3A57))),
            child: InkWell(
              customBorder: const StadiumBorder(),
              onTap: onOpen,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (reading > 0)
                      const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    else
                      const Icon(Icons.error_outline_rounded, size: 15, color: Color(0xFFFCA5A5)),
                    const SizedBox(width: 8),
                    Text(text, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
                    const SizedBox(width: 6),
                    const Text('See in Chat ›', style: TextStyle(color: Color(0xFF93A8F5), fontSize: 13)),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _CornersPainter extends CustomPainter {
  const _CornersPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = AppColors.primary
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round;
    const l = 34.0;
    const r = 18.0;
    final w = size.width;
    final h = size.height;
    // Each corner: a short line, a rounded bend, a short line.
    canvas.drawPath(
      Path()
        ..moveTo(0, l)
        ..lineTo(0, r)
        ..arcToPoint(const Offset(r, 0), radius: const Radius.circular(r))
        ..lineTo(l, 0),
      p,
    );
    canvas.drawPath(
      Path()
        ..moveTo(w - l, 0)
        ..lineTo(w - r, 0)
        ..arcToPoint(Offset(w, r), radius: const Radius.circular(r))
        ..lineTo(w, l),
      p,
    );
    canvas.drawPath(
      Path()
        ..moveTo(w, h - l)
        ..lineTo(w, h - r)
        ..arcToPoint(Offset(w - r, h), radius: const Radius.circular(r))
        ..lineTo(w - l, h),
      p,
    );
    canvas.drawPath(
      Path()
        ..moveTo(l, h)
        ..lineTo(r, h)
        ..arcToPoint(Offset(0, h - r), radius: const Radius.circular(r))
        ..lineTo(0, h - l),
      p,
    );
  }

  @override
  bool shouldRepaint(_CornersPainter old) => false;
}

class _DarkCircle extends StatelessWidget {
  const _DarkCircle({required this.icon, required this.onTap, required this.tooltip});
  final IconData icon;
  final VoidCallback onTap;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: tooltip,
      onPressed: onTap,
      style: IconButton.styleFrom(backgroundColor: AppColors.navySoft, fixedSize: const Size(46, 46)),
      icon: Icon(icon, color: Colors.white),
    );
  }
}

class _DarkSquare extends StatelessWidget {
  const _DarkSquare({required this.icon, required this.onTap, required this.tooltip});
  final IconData icon;
  final VoidCallback? onTap;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: tooltip,
      onPressed: onTap,
      style: IconButton.styleFrom(
        backgroundColor: AppColors.navySoft,
        fixedSize: const Size(52, 52),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: Color(0xFF2E3A57)),
        ),
      ),
      icon: Icon(icon, color: Colors.white),
    );
  }
}
