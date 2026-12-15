import 'dart:io';
import 'dart:typed_data';
import 'package:material_ui/material_ui.dart';
import 'app_state.dart';
import 'ui.dart';

/// A photo for [openPhotoViewer]: a file on the phone, or a card photo on Google Drive (its link).
class ViewerPhoto {
  const ViewerPhoto.file(String this.path, {required this.label}) : link = null;
  const ViewerPhoto.drive(String this.link, {required this.label}) : path = null;
  final String? path;
  final String? link;

  /// "Front" or "Back".
  final String label;
}

/// Full screen, on black: pinch or double-tap to zoom, drag to move around, swipe between photos (front and back).
/// Opened with openPage, which carries AppScope onto the new page (Drive photos are loaded through it).
Future<void> openPhotoViewer(BuildContext context, List<ViewerPhoto> photos, {int initial = 0}) {
  // Coming back restores focus to the field that had it (the chat's typing box), which would bring the keyboard
  // up again. Letting go of it first means coming back leaves the screen as it was, keyboard closed.
  FocusManager.instance.primaryFocus?.unfocus();
  return openPage<void>(context, _PhotoViewer(photos: photos, initial: initial));
}

class _PhotoViewer extends StatefulWidget {
  const _PhotoViewer({required this.photos, required this.initial});
  final List<ViewerPhoto> photos;
  final int initial;

  @override
  State<_PhotoViewer> createState() => _PhotoViewerState();
}

class _PhotoViewerState extends State<_PhotoViewer> {
  late final _pages = PageController(initialPage: widget.initial);
  late int _index = widget.initial;

  /// While a photo is zoomed in, a drag moves around it instead of going to the other photo.
  bool _zoomed = false;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final many = widget.photos.length > 1;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text('${widget.photos[_index].label} of card${many ? '  (${_index + 1}/${widget.photos.length})' : ''}'),
      ),
      body: PageView.builder(
        controller: _pages,
        itemCount: widget.photos.length,
        physics: _zoomed ? const NeverScrollableScrollPhysics() : null,
        onPageChanged: (i) => setState(() {
          _index = i;
          _zoomed = false;
        }),
        itemBuilder: (context, i) => _ZoomablePhoto(
          photo: widget.photos[i],
          onZoomed: (z) {
            if (z != _zoomed) setState(() => _zoomed = z);
          },
        ),
      ),
    );
  }
}

class _ZoomablePhoto extends StatefulWidget {
  const _ZoomablePhoto({required this.photo, required this.onZoomed});
  final ViewerPhoto photo;
  final ValueChanged<bool> onZoomed;

  @override
  State<_ZoomablePhoto> createState() => _ZoomablePhotoState();
}

class _ZoomablePhotoState extends State<_ZoomablePhoto> with SingleTickerProviderStateMixin {
  static const _doubleTapScale = 2.5;
  final _zoom = TransformationController();
  late final _anim = AnimationController(vsync: this, duration: const Duration(milliseconds: 220));
  Animation<Matrix4>? _tween;
  Offset _tapAt = Offset.zero;

  /// Drive photos come from memory when already downloaded (the chat bubble did).
  late final Future<Uint8List>? _bytes = widget.photo.link == null ? null : AppScope.read(context).photo(widget.photo.link!);

  @override
  void initState() {
    super.initState();
    _anim.addListener(() => _zoom.value = _tween!.value);
    _zoom.addListener(() => widget.onZoomed(_zoom.value.getMaxScaleOnAxis() > 1.01));
  }

  @override
  void dispose() {
    _anim.dispose();
    _zoom.dispose();
    super.dispose();
  }

  /// Double-tap: zoom in on the spot tapped, or back out to the whole photo.
  void _toggleZoom() {
    final Matrix4 end;
    if (_zoom.value.getMaxScaleOnAxis() > 1.01) {
      end = Matrix4.identity();
    } else {
      const s = _doubleTapScale;
      end = Matrix4.identity()
        ..translateByDouble(-_tapAt.dx * (s - 1), -_tapAt.dy * (s - 1), 0, 1)
        ..scaleByDouble(s, s, 1, 1);
    }
    _tween = Matrix4Tween(begin: _zoom.value, end: end).animate(CurvedAnimation(parent: _anim, curve: Curves.easeOut));
    _anim.forward(from: 0);
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.photo;
    final Widget image = p.path != null
        ? Image.file(File(p.path!), fit: BoxFit.contain)
        : FutureBuilder<Uint8List>(
            future: _bytes,
            initialData: AppScope.read(context).cachedPhoto(p.link!),
            builder: (context, snap) => snap.hasData
                ? Image.memory(snap.data!, fit: BoxFit.contain, gaplessPlayback: true)
                : Center(
                    child: snap.hasError
                        ? const Text("Couldn't load this photo.", style: TextStyle(color: Colors.white70))
                        : const CircularProgressIndicator(color: Colors.white),
                  ),
          );
    return GestureDetector(
      onDoubleTapDown: (d) => _tapAt = d.localPosition,
      onDoubleTap: _toggleZoom,
      child: InteractiveViewer(
        transformationController: _zoom,
        minScale: 1,
        maxScale: 5,
        child: SizedBox.expand(child: Center(child: image)),
      ),
    );
  }
}
