import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'app_state.dart';
import 'theme.dart';
import 'ui.dart';

/// The Terms & Conditions and Privacy Policy pages, written in the admin panel (Legal pages) and served at
/// /terms and /privacy on the server.
enum LegalPage {
  terms('Terms & Conditions', '/terms'),
  privacy('Privacy Policy', '/privacy');

  const LegalPage(this.title, this.path);
  final String title;
  final String path;
}

/// Opens a legal page in the in-app browser (the system browser if that can't open).
Future<void> openLegalPage(BuildContext context, LegalPage page) async {
  final server = (await ServerConfig.url()).replaceAll(RegExp(r'/+$'), '');
  if (!context.mounted) return;
  if (server.isEmpty) {
    snack(context, 'Set the server address first.');
    return;
  }
  // An unlimited account gets the pages without the plan and payment parts.
  final plans = AppScope.maybeRead(context)?.unlimited == true ? '?plans=0' : '';
  final uri = Uri.parse('$server${page.path}$plans');
  try {
    if (await launchUrl(uri, mode: LaunchMode.inAppBrowserView)) return;
  } catch (_) {
    // No in-app browser on this phone: the system browser below.
  }
  if (context.mounted) await openLink(context, uri);
}

/// "By continuing, you agree to our Terms & Conditions and Privacy Policy." with both as links.
class LegalLinks extends StatelessWidget {
  const LegalLinks({super.key, this.lead = 'By continuing, you agree to our'});
  final String lead;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodySmall;
    Widget link(LegalPage p) => InkWell(
          borderRadius: BorderRadius.circular(4),
          onTap: () => openLegalPage(context, p),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Text(p.title, style: style?.copyWith(color: AppColors.primary, fontWeight: FontWeight.w600)),
          ),
        );
    return Wrap(
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        Text('$lead ', style: style),
        link(LegalPage.terms),
        Text(' and ', style: style),
        link(LegalPage.privacy),
        Text('.', style: style),
      ],
    );
  }
}
