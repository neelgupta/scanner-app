// Renders the main screens to PNGs for a visual check (not part of the normal test run):
//   flutter test test_preview --update-goldens
import 'dart:io';

import 'package:flutter/services.dart';

import 'package:card_scanner/api.dart';
import 'package:card_scanner/app_state.dart';
import 'package:card_scanner/records.dart';
import 'package:card_scanner/screens/card_scanned_screen.dart';
import 'package:card_scanner/screens/contact_screen.dart';
import 'package:card_scanner/screens/follow_up_screen.dart';
import 'package:card_scanner/my_card.dart';
import 'package:card_scanner/screens/login_screen.dart';
import 'package:card_scanner/screens/my_card_screen.dart';
import 'package:card_scanner/screens/shell_screen.dart';
import 'package:card_scanner/theme.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<void> _font(String family, List<String> files) async {
  final dir = '${Platform.environment['HOME']}/development/flutter/bin/cache/artifacts/material_fonts';
  final loader = FontLoader(family);
  for (final f in files) {
    loader.addFont(File('$dir/$f').readAsBytes().then((b) => ByteData.sublistView(b)));
  }
  await loader.load();
}

AppState _state() {
  final s = AppState(Session('t', 'rahul', 'Rahul Verma'))
    ..restoring = false
    ..googleEmail = 'rahul@example.com'
    ..currentEvent = 'Solar Expo 2026 · Dec 1 – 2';
  final now = DateTime.now();
  Contact c(int row, Map<String, dynamic> f, {List<String> tags = const [], String? note, String? status, int daysAgo = 0}) =>
      Contact(
        buildRecord(f, 'https://drive.google.com/file/d/x/view',
            tags: tags, note: note, status: status, event: 'Solar Expo 2026', now: now.subtract(Duration(days: daysAgo))),
        row,
      );
  s.contacts = [
    c(2, {'name': 'Amit Sharma', 'designation': 'Director', 'business': 'Sunrise Energy', 'phones': ['+919876500021'],
      'emails': ['amit@sunrise.in'], 'city': 'Jaipur', 'website': 'sunrise.in'},
        tags: ['Hot lead', 'Needs quote'], note: 'Needs a 50 kW quote next week'),
    c(3, {'name': 'Priya Mehta', 'designation': 'Procurement', 'business': 'GreenVolt Systems', 'phones': ['+919800000002']},
        tags: ['Interested'], note: 'Interested in solar, send pricing', status: 'Warm', daysAgo: 4),
    c(4, {'name': 'Neha Jain', 'designation': 'Founder', 'business': 'BrightPower', 'emails': ['neha@bright.in']},
        tags: ['Distributor'], note: 'Price list for factory rooftop', status: 'Quoted', daysAgo: 2),
    c(5, {'name': 'Rakesh Gupta', 'designation': 'Owner', 'business': 'Gupta Traders'}, tags: ['Distributor'], daysAgo: 1),
  ];
  return s;
}

Widget _app(Widget home, AppState s) =>
    MaterialApp(debugShowCheckedModeBanner: false, theme: buildTheme(fontFamily: 'Roboto'), home: AppScope(state: s, child: home));

void main() {
  setUpAll(() async {
    await _font('Roboto', ['Roboto-Regular.ttf', 'Roboto-Medium.ttf', 'Roboto-Bold.ttf', 'Roboto-Black.ttf']);
    await _font('MaterialIcons', ['MaterialIcons-Regular.otf']);
  });
  // ignore: invalid_use_of_visible_for_testing_member
  setUp(() => SharedPreferences.setMockInitialValues({'backendUrl': 'https://card-scanner.tail3994d8.ts.net'}));

  Future<void> shot(WidgetTester t, String name, Widget w) async {
    t.view.physicalSize = const Size(1170, 2532); // 390 × 844 at 3x
    t.view.devicePixelRatio = 3;
    addTearDown(t.view.reset);
    await t.pumpWidget(w);
    await t.pump(const Duration(milliseconds: 300));
    await t.pump(const Duration(seconds: 1));
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('out/$name.png'));
  }

  testWidgets('home', (t) async {
    final s = _state();
    await shot(t, '1_home', MaterialApp(theme: buildTheme(fontFamily: 'Roboto'), debugShowCheckedModeBanner: false,
        home: ShellScreen(session: s.session, state: s)));
  });
  testWidgets('contacts', (t) async {
    final s = _state();
    await shot(t, '2_contacts', MaterialApp(theme: buildTheme(fontFamily: 'Roboto'), debugShowCheckedModeBanner: false,
        home: ShellScreen(session: s.session, state: s, initialTab: 1)));
  });
  testWidgets('followups', (t) async {
    final s = _state();
    await shot(t, '3_followups', MaterialApp(theme: buildTheme(fontFamily: 'Roboto'), debugShowCheckedModeBanner: false,
        home: ShellScreen(session: s.session, state: s, initialTab: 2)));
  });
  testWidgets('insights', (t) async {
    final s = _state();
    await shot(t, '4_insights', MaterialApp(theme: buildTheme(fontFamily: 'Roboto'), debugShowCheckedModeBanner: false,
        home: ShellScreen(session: s.session, state: s, initialTab: 3)));
  });
  testWidgets('contact', (t) async {
    final s = _state();
    await shot(t, '5_contact', _app(ContactScreen(contact: s.contacts.first), s));
  });
  testWidgets('follow up', (t) async {
    final s = _state();
    await shot(t, '6_follow_up', _app(FollowUpScreen(contact: s.contacts.first), s));
  });
  testWidgets('card scanned', (t) async {
    final s = _state();
    final img = File('${Directory.systemTemp.path}/preview_card.png');
    if (!img.existsSync()) img.writeAsBytesSync(File('test_preview/card.png').readAsBytesSync());
    await shot(
      t,
      '7_card_scanned',
      _app(
        CardScannedScreen(
          fields: {'name': 'Amit Sharma', 'designation': 'Director', 'business': 'Sunrise Energy', 'phones': ['+91 98XXX XXX21'],
            'emails': ['amit@sunrise.in'], 'city': 'Jaipur', 'website': 'sunrise.in'},
          frontPath: img.path,
        ),
        s,
      ),
    );
  });
  testWidgets('my card', (t) async {
    final s = _state()
      ..myCard = const MyCardInfo(
          name: 'Rahul Verma', title: 'Head of Sales', company: 'Sunrise Energy', phone: '+919876543210', email: 'rahul@sunrise.in');
    await shot(t, '9_my_card', _app(const MyCardScreen(), s));
  });
  testWidgets('login', (t) async {
    await shot(t, '8_login', MaterialApp(theme: buildTheme(fontFamily: 'Roboto'), debugShowCheckedModeBanner: false, home: const LoginScreen()));
  });
}
