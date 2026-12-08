import 'package:material_ui/material_ui.dart';

import '../records.dart';
import '../theme.dart';
import '../ui.dart';
import 'contact_screen.dart';

/// Duplicates → Compare: the cards of one group side by side, field by field, each field marked Same or Different,
/// so the user doesn't have to open each card. Nothing is changed here; tap a card to open it.
class DuplicateCompareScreen extends StatefulWidget {
  const DuplicateCompareScreen({super.key, required this.group});
  final DuplicateGroup group;

  @override
  State<DuplicateCompareScreen> createState() => _DuplicateCompareScreenState();
}

/// The fields compared, in this order (photo links and ids left out).
const _fields = [
  'Name', 'Designation', 'Business', 'Email1', 'Email2', 'Contact1', 'Contact2', 'Contact3', 'Website',
  'Address', 'City', 'State', 'Country', 'Zip Code', 'Category', 'Social Media', 'Event', 'Status', 'Tags',
  'Conversation Note', 'Notes', 'Date', 'Source',
];

/// Which fields are listed.
enum _Show { all, different, same }

class _DuplicateCompareScreenState extends State<DuplicateCompareScreen> {
  _Show _show = _Show.all;

  @override
  Widget build(BuildContext context) {
    final cards = widget.group.contacts;
    // Each field some card has: Same (all the cards have it, equal), else Different.
    final rows = [
      for (final f in _fields)
        if (cards.any((c) => c[f] != null))
          (field: f, same: cards.every((c) => c[f] != null && sameValue(f, c[f], cards.first[f]))),
    ];
    final different = rows.where((r) => !r.same).length;
    final same = rows.length - different;
    final shown = switch (_show) {
      _Show.all => rows,
      _Show.different => rows.where((r) => !r.same).toList(),
      _Show.same => rows.where((r) => r.same).toList(),
    };

    return Scaffold(
      appBar: AppBar(title: const Text('Compare duplicates')),
      body: ListView(
        padding: withNavBar(context, const EdgeInsets.fromLTRB(16, 4, 16, 24)),
        children: [
          // The cards, numbered: the numbers are used below.
          for (final (i, c) in cards.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Panel(
                padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                onTap: () => openPage(context, ContactScreen(contact: c)),
                child: Row(
                  children: [
                    _Number(i + 1),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(c.title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                          Text(
                            [c.business, if (c.date != null) 'saved ${longDate(c.date!)}'].whereType<String>().join(' · '),
                            style: const TextStyle(color: AppColors.muted, fontSize: 12.5),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 10),
          // All / Different / Same: which fields are listed.
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                FilterPill('All (${rows.length})', on: _show == _Show.all, onTap: () => setState(() => _show = _Show.all)),
                FilterPill(
                  'Different ($different)',
                  on: _show == _Show.different,
                  tone: amberTone,
                  icon: Icons.difference_outlined,
                  onTap: () => setState(() => _show = _Show.different),
                ),
                FilterPill(
                  'Same ($same)',
                  on: _show == _Show.same,
                  tone: greenTone,
                  icon: Icons.check_circle_outline_rounded,
                  onTap: () => setState(() => _show = _Show.same),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          if (shown.isEmpty)
            Panel(
              child: Text(
                _show == _Show.different ? 'Every field is the same.' : 'No field is the same on all of them.',
                style: const TextStyle(color: AppColors.muted),
              ),
            ),
          for (final r in shown) _FieldRow(field: r.field, same: r.same, cards: cards),
        ],
      ),
    );
  }
}

/// One field: Same (one value, green) or Different (each card's value, by number; "—" for none).
class _FieldRow extends StatelessWidget {
  const _FieldRow({required this.field, required this.same, required this.cards});
  final String field;
  final bool same;
  final List<Contact> cards;

  @override
  Widget build(BuildContext context) {
    final tone = same ? greenTone : amberTone;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Container(
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border(left: BorderSide(color: tone.strong, width: 4)),
        ),
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(field, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13))),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(8)),
                  child: Text(same ? 'Same' : 'Different',
                      style: TextStyle(color: tone.strong, fontWeight: FontWeight.w700, fontSize: 11.5)),
                ),
              ],
            ),
            const SizedBox(height: 6),
            if (same)
              SelectableText(cards.first[field]!, style: const TextStyle(fontSize: 14))
            else
              for (final (i, c) in cards.indexed)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _Number(i + 1, small: true),
                      const SizedBox(width: 8),
                      Expanded(
                        child: c[field] == null
                            ? const Text('—', style: TextStyle(color: AppColors.muted, fontSize: 14))
                            : SelectableText(c[field]!, style: const TextStyle(fontSize: 14)),
                      ),
                    ],
                  ),
                ),
          ],
        ),
      ),
    );
  }
}

/// The card's number in the comparison.
class _Number extends StatelessWidget {
  const _Number(this.n, {this.small = false});
  final int n;
  final bool small;

  @override
  Widget build(BuildContext context) {
    final size = small ? 20.0 : 30.0;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: const BoxDecoration(color: AppColors.navy, shape: BoxShape.circle),
      child: Text('$n', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: small ? 11 : 14)),
    );
  }
}
