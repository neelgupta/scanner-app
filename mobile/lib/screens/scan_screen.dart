import '../app_icons.dart';
import 'dart:async';
import 'dart:io';
import 'dart:ui' show ImageFilter;

import 'package:camera/camera.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../app_state.dart';
import '../event_picker.dart';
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

  Future<void> _chooseEvent() => chooseEvent(context);

  /// The settings button: "Keep scanning" and which camera.
  Future<void> _openSettings() => showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        builder: (sheet) => StatefulBuilder(
          builder: (sheet, update) => SafeArea(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                // The back side alone is always handed straight back.
                if (!widget.backOnly)
                  SwitchListTile(
                    secondary: const Icon(AppIcons.zap),
                    title: const Text('Keep scanning'),
                    subtitle: const Text('Cards are read in the background. Off: check each one right away.'),
                    value: _background,
                    // Not between a card's two sides.
                    onChanged: _waitingForBack
                        ? null
                        : (v) {
                            _setBackground(v);
                            update(() {});
                          },
                  ),
                if (_hasFrontCamera)
                  ListTile(
                    leading: const Icon(AppIcons.switchCamera),
                    title: Text(_lens == CameraLensDirection.back ? 'Use front camera' : 'Use back camera'),
                    onTap: () {
                      Navigator.pop(sheet);
                      _switchCamera();
                    },
                  ),
              ],
            ),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final back = widget.backOnly || _waitingForBack;

    return Scaffold(
      backgroundColor: AppColors.navy,
      body: SafeArea(
        child: Stack(
          children: [
            Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                  child: Row(
                    children: [
                      _DarkCircle(icon: AppIcons.x, tooltip: 'Close', onTap: () => Navigator.pop(context)),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Center(
                          child: widget.backOnly
                              ? const Text('Back side', style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w600))
                              : Material(
                                  color: AppColors.navySoft,
                                  shape: const StadiumBorder(),
                                  child: InkWell(
                                    customBorder: const StadiumBorder(),
                                    onTap: _chooseEvent,
                                    child: Padding(
                                      padding: const EdgeInsets.fromLTRB(14, 9, 10, 9),
                                      child: Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          const Icon(AppIcons.calendar, color: AppColors.lime, size: 16),
                                          const SizedBox(width: 8),
                                          Flexible(
                                            child: Text(
                                              s.currentEvent ?? 'No event',
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 13),
                                            ),
                                          ),
                                          const Icon(AppIcons.chevronDown, color: Colors.white, size: 18),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      // Front cameras have no flash.
                      if (_lens == CameraLensDirection.back)
                        _DarkCircle(
                          icon: _flash ? AppIcons.zap : AppIcons.zapOff,
                          tooltip: _flash ? 'Flash off' : 'Flash on',
                          onTap: _toggleFlash,
                        )
                      else
                        const SizedBox(width: 46),
                    ],
                  ),
                ),
                if (!widget.backOnly) _QueueChip(onOpen: () => Navigator.pop(context, 'chat')),
                const SizedBox(height: 14),
                Expanded(flex: 4, child: Center(child: AspectRatio(aspectRatio: 1.55, child: _viewfinder()))),
                Padding(
                  padding: const EdgeInsets.fromLTRB(32, 0, 32, 0),
                  child: Column(
                    children: [
                      Text(
                        _waitingForBack ? 'Now turn the card over' : 'Fit the card inside the frame',
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontFamily: headingFont, color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700),
                      ),
                      // Tap: front only, or front and back.
                      InkWell(
                        borderRadius: BorderRadius.circular(99),
                        onTap: back ? null : () => _setFrontBack(!_frontBack),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                back ? 'Back side · hold steady' : _frontBack ? 'Front and back scanning' : 'Front side scanning',
                                style: const TextStyle(color: Color(0xFFAEADB6), fontSize: 12.5),
                              ),
                              if (!back) ...[
                                const SizedBox(width: 6),
                                const Icon(AppIcons.flipHorizontal2, size: 13, color: Color(0xFFAEADB6)),
                              ],
                            ],
                          ),
                        ),
                      ),
                      if (_waitingForBack)
                        TextButton.icon(
                          style: TextButton.styleFrom(foregroundColor: AppColors.lime),
                          onPressed: () => _done(_frontPath!, null),
                          icon: const Icon(AppIcons.skipForward, size: 16),
                          label: const Text('Skip back'),
                        ),
                    ],
                  ),
                ),
                // As much room below the words as the design leaves above the buttons.
                const Spacer(),
                Padding(
                  padding: const EdgeInsets.fromLTRB(44, 12, 44, 24),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      _DarkCircle(icon: AppIcons.image, tooltip: 'Choose a photo', onTap: _busy ? null : _pickPhoto),
                      Semantics(
                        button: true,
                        label: 'Take photo',
                        child: GestureDetector(
                          onTap: _capture,
                          child: Container(
                            width: 74,
                            height: 74,
                            padding: const EdgeInsets.all(3),
                            decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 3)),
                            child: Container(
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: _camera == null ? const Color(0xFF4A494F) : AppColors.lime,
                              ),
                            ),
                          ),
                        ),
                      ),
                      if (!widget.backOnly || _hasFrontCamera)
                        _DarkCircle(icon: AppIcons.slidersHorizontal, tooltip: 'Scan settings', onTap: _busy ? null : _openSettings)
                      else
                        // Keeps the shutter in the middle.
                        const SizedBox(width: 46),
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
      padding: const EdgeInsets.symmetric(horizontal: 20),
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
                        colors: [Color(0x00C6FF3D), Color(0x55C6FF3D), Color(0xCCC6FF3D), Color(0x00C6FF3D)],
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
        const ColoredBox(color: Color(0xB30E0E10)),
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
                    style: const TextStyle(color: Color(0xFFD6CCFF), fontSize: 15),
                  ),
                ),
                const SizedBox(height: 22),
                const SizedBox(
                  width: 160,
                  child: LinearProgressIndicator(minHeight: 3, color: AppColors.lime, backgroundColor: Color(0x33FFFFFF)),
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
            shape: const StadiumBorder(side: BorderSide(color: Color(0xFF36353D))),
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
                      const Icon(AppIcons.circleAlert, size: 15, color: Color(0xFFFCA5A5)),
                    const SizedBox(width: 8),
                    Text(text, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
                    const SizedBox(width: 6),
                    const Text('See in Chat ›', style: TextStyle(color: Color(0xFFB7A8FF), fontSize: 13)),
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
      ..color = AppColors.lime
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
  final VoidCallback? onTap;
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
