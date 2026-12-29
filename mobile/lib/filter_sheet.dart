/// The design's full-page filter list, and the sections in it. Each screen shows the sections that apply to it.
library;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'app_icons.dart';
import 'theme.dart';
import 'ui.dart';

/// Close, "Filters" and how many are selected on top; the sections; Clear all and Apply filters at the bottom.
class FilterPage extends StatelessWidget {
  const FilterPage({super.key, required this.count, required this.onClear, required this.onApply, required this.sections});
  final int count;
  final VoidCallback onClear;
  final VoidCallback onApply;
  final List<Widget> sections;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
              child: Row(
                children: [
                  CircleButton(icon: AppIcons.x, tooltip: 'Close', onPressed: () => Navigator.pop(context)),
                  const SizedBox(width: 12),
                  Expanded(child: Text('Filters', style: theme.textTheme.titleLarge?.copyWith(fontSize: 18))),
                  Text('$count selected', style: theme.textTheme.bodySmall),
                ],
              ),
            ),
            // Not a lazy list: the date and day boxes keep their text while scrolled out of view.
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                child: Column(children: sections),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: Row(
            children: [
              Expanded(child: OutlinedButton(onPressed: onClear, child: const Text('Clear all'))),
              const SizedBox(width: 12),
              Expanded(child: FilledButton(onPressed: onApply, child: const Text('Apply filters'))),
            ],
          ),
        ),
      ),
    );
  }
}

/// A white card with a title, how many are chosen in it, and its choices (open to start with).
class FilterSection extends StatelessWidget {
  const FilterSection(this.title, {super.key, this.chosen = 0, required this.children});
  final String title;
  final int chosen;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Material(
          elevation: cardElevation,
          shadowColor: cardShadow,
          color: AppColors.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: AppColors.border),
          ),
          clipBehavior: Clip.antiAlias,
          child: _Collapsible(title: title, chosen: chosen, children: children),
        ),
      );
}

class _Collapsible extends StatefulWidget {
  const _Collapsible({required this.title, required this.chosen, required this.children});
  final String title;
  final int chosen;
  final List<Widget> children;

  @override
  State<_Collapsible> createState() => _CollapsibleState();
}

class _CollapsibleState extends State<_Collapsible> {
  bool _open = true;

  @override
  Widget build(BuildContext context) => ExpansionTile(
        initiallyExpanded: true,
        maintainState: true,
        shape: const Border(),
        collapsedShape: const Border(),
        onExpansionChanged: (open) => setState(() => _open = open),
        title: Text(widget.title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (widget.chosen > 0) ...[
              CircleAvatar(
                radius: 9,
                backgroundColor: AppColors.primary,
                child: Text('${widget.chosen}', style: const TextStyle(color: Colors.white, fontSize: 11)),
              ),
              const SizedBox(width: 8),
            ],
            AnimatedRotation(
              turns: _open ? 0.5 : 0,
              duration: const Duration(milliseconds: 200),
              child: const Icon(AppIcons.chevronDown, size: 18, color: AppColors.text),
            ),
          ],
        ),
        childrenPadding: const EdgeInsets.only(bottom: 6),
        children: widget.children,
      );
}

/// A choice with a tick box on the right, or a round one (`round`) where only one can be chosen.
class FilterOption extends StatelessWidget {
  const FilterOption(this.label, {super.key, required this.selected, required this.onTap, this.dot, this.round = false});
  final String label;
  final bool selected;
  final VoidCallback onTap;
  final Color? dot;
  final bool round;

  @override
  Widget build(BuildContext context) => CheckboxListTile(
        dense: true,
        visualDensity: VisualDensity.compact,
        controlAffinity: ListTileControlAffinity.trailing,
        checkboxShape: round ? const CircleBorder() : null,
        value: selected,
        onChanged: (_) => onTap(),
        title: Row(
          children: [
            if (dot != null) ...[Icon(Icons.circle, size: 8, color: dot), const SizedBox(width: 8)],
            Expanded(
              child: Text(label, style: TextStyle(fontWeight: selected ? FontWeight.w600 : FontWeight.w400)),
            ),
          ],
        ),
      );
}

/// Tick boxes for [options], kept in [selected].
List<Widget> filterOptions(Iterable<String> options, Set<String> selected, VoidCallback changed, {Color Function(String)? dot}) => [
      for (final v in options)
        FilterOption(
          v,
          selected: selected.contains(v),
          dot: dot?.call(v),
          onTap: () {
            selected.contains(v) ? selected.remove(v) : selected.add(v);
            changed();
          },
        ),
    ];

/// The small grey labels at the two ends of a slider.
class SliderEnds extends StatelessWidget {
  const SliderEnds(this.from, this.to, {super.key});
  final String from;
  final String to;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(from, style: Theme.of(context).textTheme.bodySmall),
            Text(to, style: Theme.of(context).textTheme.bodySmall),
          ],
        ),
      );
}

/// "Follow-up waiting (days)": a two-ended slider, with the same two numbers in boxes that can be typed in.
class DaysRange extends StatefulWidget {
  const DaysRange({super.key, required this.min, required this.max, required this.limit, required this.onChanged});
  final int min;
  final int max;
  final int limit;
  final void Function(int min, int max) onChanged;

  @override
  State<DaysRange> createState() => _DaysRangeState();
}

class _DaysRangeState extends State<DaysRange> {
  late final _min = TextEditingController(text: '${widget.min}');
  late final _max = TextEditingController(text: '${widget.max}');

  @override
  void didUpdateWidget(DaysRange old) {
    super.didUpdateWidget(old);
    // Moved by the slider or Clear all.
    if (old.min != widget.min && int.tryParse(_min.text) != widget.min) _min.text = '${widget.min}';
    if (old.max != widget.max && int.tryParse(_max.text) != widget.max) _max.text = '${widget.max}';
  }

  /// Leaving a box: anything typed that wasn't applied goes back to what is.
  void _done() {
    FocusManager.instance.primaryFocus?.unfocus();
    _min.text = '${widget.min}';
    _max.text = '${widget.max}';
  }

  @override
  void dispose() {
    _min.dispose();
    _max.dispose();
    super.dispose();
  }

  Widget _box(String label, TextEditingController box, void Function(int) set) => Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 4),
            TextField(
              controller: box,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(2)],
              decoration: const InputDecoration(suffixText: 'days'),
              onChanged: (t) {
                final v = int.tryParse(t);
                if (v != null) set(v.clamp(0, widget.limit));
              },
              onEditingComplete: _done,
              onTapOutside: (_) => _done(),
            ),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) => Column(
        children: [
          RangeSlider(
            values: RangeValues(widget.min.toDouble(), widget.max.toDouble()),
            max: widget.limit.toDouble(),
            divisions: widget.limit,
            onChanged: (v) => widget.onChanged(v.start.round(), v.end.round()),
          ),
          SliderEnds('0 days', '${widget.limit} days'),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
            child: Row(
              children: [
                // A number past the other end isn't applied: it may be half typed ("1" of "15").
                _box('Minimum', _min, (v) {
                  if (v <= widget.max) widget.onChanged(v, widget.max);
                }),
                const SizedBox(width: 10),
                _box('Maximum', _max, (v) {
                  if (v >= widget.min) widget.onChanged(widget.min, v);
                }),
              ],
            ),
          ),
        ],
      );
}

/// The filter button with how many filters are on.
class FilterButton extends StatelessWidget {
  const FilterButton({super.key, required this.count, required this.onPressed});
  final int count;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Badge(
        isLabelVisible: count > 0,
        label: Text('$count'),
        backgroundColor: AppColors.primary,
        child: CircleButton(icon: AppIcons.listFilter, tooltip: 'Filters', onPressed: onPressed),
      );
}
