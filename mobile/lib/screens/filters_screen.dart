import '../app_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../filter_sheet.dart';
import '../records.dart';
import '../theme.dart';
import '../ui.dart';

/// What Contacts, Follow-ups and Chat are narrowed to. Within a section any choice matches; sections add up.
class ContactFilters {
  const ContactFilters({
    this.quick = const {},
    this.statuses = const {},
    this.tags = const {},
    this.events = const {},
    this.cities = const {},
    this.added,
    this.from,
    this.to,
    this.minWaiting = 0,
    this.maxWaiting = waitingLimit,
    this.scan = const {},
  });

  /// [hot], [due], [duplicates].
  final Set<String> quick;
  final Set<String> statuses;
  final Set<String> tags;

  /// An event's name, or [noEvent].
  final Set<String> events;

  /// A city as [cityKey] gives it, or [noCity].
  final Set<String> cities;

  /// "Date added": one of [today], [yesterday], [week], [month] or [custom] (from [from] to [to], either optional).
  final String? added;
  final DateTime? from;
  final DateTime? to;

  /// Met between this many and that many days ago. [waitingLimit] as the maximum means no upper end.
  final int minWaiting;
  final int maxWaiting;

  /// "Card scan" (Chat only): [saved], [reading].
  final Set<String> scan;

  static const hot = 'Hot leads', due = 'Follow-up due', duplicates = 'Duplicates', noEvent = 'No event', noCity = 'No city';
  static const today = 'Today', yesterday = 'Yesterday', week = 'Last 7 days', month = 'Last 30 days', custom = 'Custom range';
  static const saved = 'Saved', reading = 'Reading';
  static const waitingLimit = 30;

  /// "NASHIK", "Nashik " and "nashik" are one city.
  static String cityKey(Contact c) {
    final city = (c.city ?? '').trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    return city.isEmpty ? noCity : city;
  }

  bool get _byDate => added != null && (added != custom || from != null || to != null);
  bool get _byWaiting => minWaiting > 0 || maxWaiting < waitingLimit;

  /// Filters that only a saved card can match (all but "Card scan").
  int get contactCount =>
      quick.length + statuses.length + tags.length + events.length + cities.length + (_byDate ? 1 : 0) + (_byWaiting ? 1 : 0);

  int get count => contactCount + scan.length;

  bool matches(Contact c) {
    if (scan.isNotEmpty && !scan.contains(saved)) return false;
    if (quick.contains(hot) && !c.isHot) return false;
    if (quick.contains(due) && !c.isFollowUpDue) return false;
    if (statuses.isNotEmpty && !statuses.contains(c.status)) return false;
    if (tags.isNotEmpty && !c.tags.any(tags.contains)) return false;
    final event = c.event?.trim();
    if (events.isNotEmpty && !events.contains(event == null || event.isEmpty ? noEvent : event)) return false;
    if (cities.isNotEmpty && !cities.contains(cityKey(c))) return false;
    if (!_byDate && !_byWaiting) return true;
    final date = c.date;
    if (date == null) return false;
    // Whole days, counted in UTC so a clock change doesn't lose one.
    DateTime day(DateTime d) => DateTime.utc(d.year, d.month, d.day);
    final now = day(DateTime.now()), met = day(date);
    final days = now.difference(met).inDays;
    if (_byWaiting && (days < minWaiting || (maxWaiting < waitingLimit && days > maxWaiting))) return false;
    if (!_byDate) return true;
    return switch (added) {
      today => days <= 0,
      yesterday => days == 1,
      week => days < 7,
      month => days < 30,
      _ => (from == null || !met.isBefore(day(from!))) && (to == null || !met.isAfter(day(to!))),
    };
  }
}

const _statuses = ['New', 'Hot', 'Warm', 'Followed up', 'Quoted', 'Cold'];
const _dates = [ContactFilters.today, ContactFilters.yesterday, ContactFilters.week, ContactFilters.month, ContactFilters.custom];

/// The full-page filter list for saved cards. Returns the new filters on Apply, or null when closed.
class FiltersScreen extends StatefulWidget {
  const FiltersScreen({super.key, required this.filters, required this.contacts, this.duplicates = true, this.cardScan = false});
  final ContactFilters filters;
  final List<Contact> contacts;

  /// Whether "Duplicates" is offered (Contacts only).
  final bool duplicates;

  /// Whether "Card scan" is offered (Chat only: the one place cards still being read are listed).
  final bool cardScan;

  @override
  State<FiltersScreen> createState() => _FiltersScreenState();
}

class _FiltersScreenState extends State<FiltersScreen> {
  late final _quick = {...widget.filters.quick};
  late final _status = {...widget.filters.statuses};
  late final _tags = {...widget.filters.tags};
  late final _events = {...widget.filters.events};
  late final _cities = {...widget.filters.cities};
  late final _scan = {...widget.filters.scan};
  late String? _added = widget.filters.added;
  late DateTime? _from = widget.filters.from;
  late DateTime? _to = widget.filters.to;
  late int _minWaiting = widget.filters.minWaiting;
  late int _maxWaiting = widget.filters.maxWaiting;

  ContactFilters get _result => ContactFilters(
        quick: _quick,
        statuses: _status,
        tags: _tags,
        events: _events,
        cities: _cities,
        scan: _scan,
        added: _added,
        from: _from,
        to: _to,
        minWaiting: _minWaiting,
        maxWaiting: _maxWaiting,
      );

  void _changed() => setState(() {});

  void _clear() => setState(() {
        for (final s in [_quick, _status, _tags, _events, _cities, _scan]) {
          s.clear();
        }
        _added = _from = _to = null;
        _minWaiting = 0;
        _maxWaiting = ContactFilters.waitingLimit;
      });

  static String _cityName(String raw) {
    final city = raw.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (city != city.toUpperCase() && city != city.toLowerCase()) return city;
    return city.split(' ').map((w) => w.isEmpty ? w : w[0].toUpperCase() + w.substring(1).toLowerCase()).join(' ');
  }

  Future<void> _pickDate({required bool from}) async {
    final picked = await showDatePicker(
      context: context,
      initialDate: (from ? _from : _to) ?? (from ? _to : null) ?? DateTime.now(),
      firstDate: DateTime(2000),
      lastDate: DateTime(DateTime.now().year + 1, 12, 31),
    );
    if (picked == null || !mounted) return;
    setState(() {
      _added = ContactFilters.custom;
      if (from) {
        _from = picked;
        if (_to?.isBefore(picked) ?? false) _to = picked;
      } else {
        _to = picked;
        if (_from?.isAfter(picked) ?? false) _from = picked;
      }
    });
  }

  Widget _dateBox(String label, DateTime? value, {required bool from}) => Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 4),
            InkWell(
              borderRadius: BorderRadius.circular(12),
              onTap: () => _pickDate(from: from),
              child: Container(
                height: 46,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                decoration: BoxDecoration(
                  border: Border.all(color: AppColors.border),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        value == null ? 'Select' : longDate(value),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13, color: value == null ? AppColors.muted : AppColors.text),
                      ),
                    ),
                    const Icon(AppIcons.calendar, size: 16, color: AppColors.muted),
                  ],
                ),
              ),
            ),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    // The design's tags first, then any others the cards have.
    final tags = <String>{
      ...defaultTags.where((t) => t != 'Cold'),
      ...({for (final c in widget.contacts) ...c.tags, ..._tags}.toList()..sort()),
    };
    final events = ({
      for (final c in widget.contacts)
        if (c.event?.trim().isNotEmpty ?? false) c.event!.trim(),
      ..._events.where((e) => e != ContactFilters.noEvent),
    }.toList())
      ..sort();
    // Key to the name shown: the first spelling found, with each word capitalised if the card printed it all in one case.
    final cities = <String, String>{};
    for (final c in widget.contacts) {
      final key = ContactFilters.cityKey(c);
      if (key != ContactFilters.noCity) cities.putIfAbsent(key, () => _cityName(c.city!));
    }
    for (final key in _cities) {
      if (key != ContactFilters.noCity) cities.putIfAbsent(key, () => _cityName(key));
    }
    final cityKeys = [...cities.keys.toList()..sort(), ContactFilters.noCity];
    final result = _result;
    return FilterPage(
      count: result.count,
      onClear: _clear,
      onApply: () => Navigator.pop(context, result),
      sections: [
        FilterSection('Quick view', chosen: _quick.length, children: [
          ...filterOptions(
            [ContactFilters.hot, ContactFilters.due, if (widget.duplicates) ContactFilters.duplicates],
            _quick,
            _changed,
          ),
        ]),
        FilterSection('Status', chosen: _status.length, children: [
          ...filterOptions(_statuses, _status, _changed, dot: (v) => statusTone(v).strong),
        ]),
        FilterSection('Tags', chosen: _tags.length, children: [
          ...filterOptions(tags, _tags, _changed, dot: (v) => tagTone(v).strong),
        ]),
        FilterSection('Event', chosen: _events.length, children: [
          ...filterOptions([...events, ContactFilters.noEvent], _events, _changed),
        ]),
        FilterSection('City', chosen: _cities.length, children: [
          for (final key in cityKeys)
            FilterOption(
              cities[key] ?? ContactFilters.noCity,
              selected: _cities.contains(key),
              onTap: () => setState(() => _cities.contains(key) ? _cities.remove(key) : _cities.add(key)),
            ),
        ]),
        FilterSection('Date added', chosen: result._byDate ? 1 : 0, children: [
          for (final v in _dates)
            FilterOption(v, round: true, selected: _added == v, onTap: () => setState(() => _added = _added == v ? null : v)),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 4, 14, 8),
            child: Row(
              children: [
                _dateBox('From', _from, from: true),
                const SizedBox(width: 10),
                _dateBox('To', _to, from: false),
              ],
            ),
          ),
        ]),
        FilterSection('Follow-up waiting (days)', chosen: result._byWaiting ? 1 : 0, children: [
          DaysRange(
            min: _minWaiting,
            max: _maxWaiting,
            limit: ContactFilters.waitingLimit,
            onChanged: (min, max) => setState(() {
              _minWaiting = min;
              _maxWaiting = max;
            }),
          ),
        ]),
        if (widget.cardScan)
          FilterSection('Card scan', chosen: _scan.length, children: [
            ...filterOptions([ContactFilters.saved, ContactFilters.reading], _scan, _changed),
          ]),
      ],
    );
  }
}
