import 'package:material_ui/material_ui.dart';

import '../reminders.dart';
import '../api.dart';

import 'dart:async';

import '../app_state.dart';
import '../main.dart';
import '../network.dart';
import '../push.dart';
import '../scheduler.dart';
import '../theme.dart';
import 'chat_tab.dart';
import 'contact_screen.dart';
import 'contacts_tab.dart';
import 'followups_tab.dart';
import 'home_tab.dart';
import 'profile_tab.dart';
import '../ui.dart';
import 'network_screen.dart';
import '../activity.dart';

/// The logged-in app: opens on Chat. Bottom bar: Home, Contacts, Chat (raised, in the middle), Follow-ups, Profile.
class ShellScreen extends StatefulWidget {
  const ShellScreen({super.key, required this.session, this.state, this.initialTab = 4});
  final Session session;

  /// Tests and previews pass a ready-made state (otherwise it is created and started here).
  final AppState? state;
  /// The tab the app opens on: Chat (4).
  final int initialTab;

  @override
  State<ShellScreen> createState() => _ShellScreenState();
}

class _ShellScreenState extends State<ShellScreen> with WidgetsBindingObserver {
  late final AppState _state = widget.state ?? AppState(widget.session);
  late int _tab = widget.initialTab;
  final _contactsKey = GlobalKey<ContactsTabState>();

  StreamSubscription<String>? _reminders;
  StreamSubscription<void>? _nearby;

  @override
  void initState() {
    super.initState();
    if (widget.state == null) {
      _state.start();
      Activity.start(widget.session);
      Activity.action('app_opened');
      Activity.screen(_tabNames[_tab]);
      WidgetsBinding.instance.addObserver(this);
      _checkLogin();
      _shareLocation();
      Push.start(widget.session);
    }
    // Cards not in the Sheet yet (Drive just connected, or saved while it wasn't): ask before syncing them.
    _state.addListener(_maybeAskToSync);
    // Tapping a "follow-ups ready to send" reminder opens the Follow-ups tab; a card's reminder opens the card (or
    // the Chat, while the cards are still loading).
    _reminders = FollowUpScheduler.instance.opened.stream.listen((tap) {
      if (!mounted) return;
      if (!tap.startsWith('card:')) return _go(2);
      final key = tap.substring(5);
      for (final c in _state.contacts) {
        if (reminderKey(c) == key) {
          openPage<void>(context, ContactScreen(contact: c));
          return;
        }
      }
      _go(4);
    });
    // Tapping a "someone is active nearby" notification opens My network. Any other notification (offers, plan and
    // come-back reminders) just opens the app, which Android has already done by the tap.
    _nearby = Push.opened.stream.listen((type) {
      if (mounted && type == 'network') openPage<void>(context, const NetworkScreen());
    });
  }

  bool _askingToSync = false;

  void _maybeAskToSync() {
    if (_askingToSync || !_state.shouldAskToSync) return;
    _askingToSync = true;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        if (mounted && _state.shouldAskToSync) await askToSync(context, _state);
      } finally {
        _askingToSync = false;
      }
    });
  }

  @override
  void dispose() {
    _state.removeListener(_maybeAskToSync);
    WidgetsBinding.instance.removeObserver(this);
    _reminders?.cancel();
    _nearby?.cancel();
    if (widget.state == null) _state.dispose();
    super.dispose();
  }

  /// Coming back to the app: make sure the login is still valid, and pick up events chosen on another phone.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Going to the background: send what's waiting (the app may be closed there).
    if (state == AppLifecycleState.paused) {
      _pausedAt = DateTime.now();
      Activity.flush();
    }
    if (state != AppLifecycleState.resumed) return;
    // Back after a while counts as opening the app (not a quick trip to WhatsApp and back).
    if (_pausedAt != null && DateTime.now().difference(_pausedAt!) > const Duration(minutes: 5)) Activity.action('app_opened');
    _pausedAt = null;
    _checkLogin();
    _state.syncEvents();
    _shareLocation();
  }

  /// My network on: tell the server where you are now (never asks for permission here).
  void _shareLocation() => Network.refreshIfActive(widget.session, phone: _state.myCard?.phone);

  bool _checking = false;
  DateTime? _pausedAt;

  /// If an admin removed this account or reset its password, go back to the login screen.
  /// Offline or server problems are ignored: the app keeps working with Google Sheets.
  Future<void> _checkLogin() async {
    if (_checking) return;
    _checking = true;
    try {
      _state.setAccount(await Api.checkSession(widget.session));
    } on SessionExpired catch (e) {
      if (!mounted) return;
      _state.forgetGoogle();
      await goToLogin(context, message: e.message);
    } on ApiException {
      // Can't reach the server right now; try again next time.
    } finally {
      _checking = false;
    }
  }

  /// The tabs' names in User activity (by index).
  static const _tabNames = ['home', 'contacts', 'follow_ups', 'profile', 'chat'];

  void _go(int tab, {String? filter, bool focusSearch = false}) {
    setState(() => _tab = tab);
    Activity.screen(_tabNames[tab]);
    if (tab == 1) _contactsKey.currentState?.show(filter: filter, focusSearch: focusSearch);
  }

  @override
  Widget build(BuildContext context) {
    return AppScope(
      state: _state,
      child: Builder(
        builder: (context) => PopScope(
          // On Chat (full screen, no bottom bar), the back gesture goes to Home.
          canPop: _tab != 4,
          onPopInvokedWithResult: (didPop, _) {
            if (!didPop && _tab == 4) _go(0);
          },
          child: Scaffold(
            body: SafeArea(
              // Chat covers the whole screen (no bottom bar), so it keeps clear of the system bar itself.
              bottom: _tab == 4,
              child: IndexedStack(
                index: _tab,
                children: [
                  HomeTab(onGo: _go),
                  ContactsTab(key: _contactsKey),
                  const FollowUpsTab(),
                  const ProfileTab(), // 3
                  ChatTab(onBack: () => _go(0)), // 4
                ],
              ),
            ),
            // Chat is full screen: no bottom bar; its back button returns to Home and brings the bar back.
            bottomNavigationBar: _tab == 4
                ? null
                : _BottomBar(
                    current: _tab,
                    onTab: (i) => _go(i),
                  ),
          ),
        ),
      ),
    );
  }
}

class _BottomBar extends StatelessWidget {
  const _BottomBar({required this.current, required this.onTab});
  final int current;
  final ValueChanged<int> onTab;

  @override
  Widget build(BuildContext context) {
    Widget item(int i, IconData icon, IconData active, String label) {
      final on = current == i;
      final color = on ? AppColors.primary : AppColors.muted;
      return Expanded(
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => onTab(i),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(on ? active : icon, color: color, size: 24),
                const SizedBox(height: 3),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.fade,
                  softWrap: false,
                  style: TextStyle(fontSize: 11, color: color, fontWeight: on ? FontWeight.w700 : FontWeight.w500),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
        child: SizedBox(
          height: 84,
          child: Stack(
            clipBehavior: Clip.none,
            alignment: Alignment.bottomCenter,
            children: [
              Container(
                height: 70,
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(24),
                  border: Border.all(color: AppColors.border),
                  boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 16, offset: Offset(0, 4))],
                ),
                child: Row(
                  children: [
                    item(0, Icons.home_outlined, Icons.home_rounded, 'Home'),
                    item(1, Icons.people_outline, Icons.people_rounded, 'Contacts'),
                    // Chat, raised above the bar in the middle (scan cards from its camera button).
                    SizedBox(
                      width: 66,
                      child: Center(
                        child: Transform.translate(
                          offset: const Offset(0, -16),
                          child: Semantics(
                            button: true,
                            label: 'Chat',
                            child: GestureDetector(
                              onTap: () => onTab(4),
                              child: Container(
                                width: 62,
                                height: 62,
                                decoration: BoxDecoration(
                                  color: AppColors.primary,
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(color: Colors.white, width: 4),
                                  boxShadow: const [
                                    BoxShadow(color: Color(0x553459E6), blurRadius: 18, offset: Offset(0, 6)),
                                  ],
                                ),
                                child: const Icon(Icons.forum_rounded, color: Colors.white, size: 28),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    item(2, Icons.schedule_send_outlined, Icons.schedule_send_rounded, 'Follow-ups'),
                    item(3, Icons.person_outline_rounded, Icons.person_rounded, 'Profile'),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
