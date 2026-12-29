import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

/// The design's coloured action icons (assets/icons: SVGs, and a PNG for WhatsApp).
class BrandIcon extends StatelessWidget {
  const BrandIcon.call({super.key, this.size = 18, this.color}) : _name = 'call';
  const BrandIcon.whatsapp({super.key, this.size = 18, this.color}) : _name = 'whatsapp';
  const BrandIcon.gmail({super.key, this.size = 18, this.color}) : _name = 'gmail';
  const BrandIcon.sparkles({super.key, this.size = 18, this.color}) : _name = 'sparkles';

  const BrandIcon.globe({super.key, this.size = 18, this.color}) : _name = 'globe';
  const BrandIcon.pin({super.key, this.size = 18, this.color}) : _name = 'pin';

  final String _name;
  final double size;

  /// Paints the whole icon in one colour (e.g. white on a purple button).
  final Color? color;

  @override
  Widget build(BuildContext context) => _name == 'whatsapp'
      ? Image.asset('assets/icons/whatsapp.png', width: size, height: size, color: color, filterQuality: FilterQuality.medium)
      : SvgPicture.asset(
        'assets/icons/$_name.svg',
        width: size,
        height: size,
        colorFilter: color == null ? null : ColorFilter.mode(color!, BlendMode.srcIn),
      );
}
