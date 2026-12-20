import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/app/widgets/glass.dart';
import 'package:plainsy/app/widgets/ui.dart';
import 'package:plainsy/core/text/text_cleaner.dart';
import 'package:plainsy/l10n/l10n.dart';
import 'package:plainsy/text_cleaner/cubit/text_cleaner_cubit.dart';
import 'package:plainsy/theme/app_theme.dart';

class TextCleanerPage extends StatefulWidget {
  const TextCleanerPage({super.key});

  @override
  State<TextCleanerPage> createState() => _TextCleanerPageState();
}

class _TextCleanerPageState extends State<TextCleanerPage> {
  final _input = TextEditingController();
  final GlobalKey<State<StatefulWidget>> _resultKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    _input.addListener(_onInput);
  }

  void _onInput() => setState(() {});

  @override
  void dispose() {
    _input
      ..removeListener(_onInput)
      ..dispose();
    super.dispose();
  }

  Future<void> _paste() async {
    final data = await Clipboard.getData(Clipboard.kTextPlain);
    final text = data?.text;
    if (text == null || text.isEmpty) return;
    _input.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }

  void _clean() {
    FocusScope.of(context).unfocus();
    if (_input.text.trim().isEmpty) {
      showMessage(context, context.l10n.emptyTextError, error: true);
      return;
    }
    context.read<TextCleanerCubit>().clean(_input.text);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ctx = _resultKey.currentContext;
      if (ctx != null && ctx.mounted) {
        Scrollable.ensureVisible(
          ctx,
          duration: const Duration(milliseconds: 350),
          curve: Curves.easeOutCubic,
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return BlocConsumer<TextCleanerCubit, TextCleanerState>(
      // Shared text arrives through the cubit: show it in the box.
      listenWhen: (a, b) => a.cleanedInput != b.cleanedInput,
      listener: (context, state) {
        final input = state.cleanedInput;
        if (input != null && input != _input.text) {
          _input.value = TextEditingValue(
            text: input,
            selection: TextSelection.collapsed(offset: input.length),
          );
        }
      },
      builder: (context, state) {
        final result = state.result;
        final current = result != null && state.cleanedInput == _input.text;
        return ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: screenPadding(context),
          children: [
            _InputCard(
              controller: _input,
              onPaste: _paste,
              onClear: () {
                _input.clear();
                context.read<TextCleanerCubit>().clearResult();
              },
            ),
            const SizedBox(height: Space.md),
            PressScale(
              child: FilledButton.icon(
                onPressed: _clean,
                icon: const Icon(Icons.auto_fix_high_rounded),
                label: Text(l10n.cleanText),
              ),
            ),
            if (current) ...[
              const SizedBox(height: Space.xl),
              Reveal(
                key: ValueKey(result.text),
                child: _ResultCard(key: _resultKey, result: result),
              ),
            ],
            const SizedBox(height: Space.xl),
            _OptionsCard(options: state.options),
          ],
        );
      },
    );
  }
}

class _InputCard extends StatelessWidget {
  const _InputCard({
    required this.controller,
    required this.onPaste,
    required this.onClear,
  });

  final TextEditingController controller;
  final VoidCallback onPaste;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = controller.text;
    final noBorder = OutlineInputBorder(
      borderRadius: BorderRadius.circular(Radii.md),
      borderSide: BorderSide.none,
    );
    return AppCard(
      padding: const EdgeInsets.fromLTRB(
        Space.lg,
        Space.md,
        Space.lg,
        Space.lg,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  l10n.textInputLabel,
                  style: context.text.titleMedium,
                ),
              ),
              TextButton.icon(
                onPressed: onPaste,
                icon: const Icon(Icons.content_paste_rounded, size: 18),
                label: Text(l10n.paste),
              ),
              if (text.isNotEmpty)
                IconButton(
                  tooltip: l10n.clear,
                  onPressed: onClear,
                  icon: const Icon(Icons.close_rounded),
                ),
            ],
          ),
          const SizedBox(height: Space.sm),
          TextField(
            controller: controller,
            minLines: 6,
            maxLines: 14,
            keyboardType: TextInputType.multiline,
            textDirection: contentDirection(text),
            style: context.text.bodyLarge,
            decoration: InputDecoration(
              hintText: l10n.textHint,
              fillColor: context.colors.subtle,
              border: noBorder,
              enabledBorder: noBorder,
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(Radii.md),
                borderSide: BorderSide(
                  color: context.scheme.primary,
                  width: 1.6,
                ),
              ),
            ),
          ),
          const SizedBox(height: Space.sm),
          Text(
            l10n.charCount(text.characters.length),
            style: context.text.bodySmall?.copyWith(
              color: context.scheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

class _ResultCard extends StatelessWidget {
  const _ResultCard({required this.result, super.key});

  final TextCleanResult result;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final changed = result.totalChanges > 0;
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(l10n.resultTitle, style: context.text.titleMedium),
              ),
              Pill(
                label: l10n.changesCount(result.totalChanges),
                icon: changed
                    ? Icons.auto_fix_high_rounded
                    : Icons.check_circle_outline_rounded,
                tone: changed ? Tone.primary : Tone.success,
              ),
            ],
          ),
          const SizedBox(height: Space.md),
          if (!changed) ...[
            Text(
              l10n.alreadyClean,
              style: context.text.bodyMedium?.copyWith(
                color: context.scheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: Space.md),
          ],
          Container(
            constraints: const BoxConstraints(maxHeight: 360),
            padding: const EdgeInsets.all(Space.lg),
            decoration: BoxDecoration(
              color: context.colors.subtle,
              borderRadius: BorderRadius.circular(Radii.md),
            ),
            child: SingleChildScrollView(
              child: SelectableText(
                result.text,
                textDirection: contentDirection(result.text),
                style: context.text.bodyLarge,
              ),
            ),
          ),
          if (changed) ...[
            const SizedBox(height: Space.md),
            Wrap(
              spacing: Space.xs,
              runSpacing: Space.xs,
              children: [
                for (final MapEntry(:key, :value) in result.changes.entries)
                  Pill(label: '${optionTitle(l10n, key)}: $value'),
              ],
            ),
          ],
          const SizedBox(height: Space.lg),
          OutlinedButton.icon(
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: result.text));
              if (context.mounted) showMessage(context, l10n.copied);
            },
            icon: const Icon(Icons.copy_rounded),
            label: Text(l10n.copy),
          ),
        ],
      ),
    );
  }
}

class _OptionsCard extends StatelessWidget {
  const _OptionsCard({required this.options});

  final Set<CleanOption> options;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final cubit = context.read<TextCleanerCubit>();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader(
          l10n.optionsTitle,
          trailing: TextButton.icon(
            onPressed: cubit.resetOptions,
            icon: const Icon(Icons.restart_alt_rounded, size: 18),
            label: Text(l10n.resetOptions),
          ),
        ),
        AppCard(
          padding: const EdgeInsets.symmetric(vertical: Space.xs),
          child: Column(
            children: [
              for (final (i, o) in CleanOption.values.indexed) ...[
                if (i > 0) const Divider(indent: Space.lg, endIndent: Space.lg),
                SwitchListTile(
                  value: options.contains(o),
                  onChanged: (v) => cubit.toggle(o, enabled: v),
                  title: Text(
                    optionTitle(l10n, o),
                    style: context.text.titleSmall,
                  ),
                  subtitle: Text(
                    optionSubtitle(l10n, o),
                    style: context.text.bodySmall?.copyWith(
                      color: context.scheme.onSurfaceVariant,
                    ),
                  ),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: Space.lg,
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

String optionTitle(AppLocalizations l10n, CleanOption o) => switch (o) {
  CleanOption.invisible => l10n.optInvisible,
  CleanOption.nonBreakingSpaces => l10n.optSpaces,
  CleanOption.dashes => l10n.optDashes,
  CleanOption.quotes => l10n.optQuotes,
  CleanOption.ellipsis => l10n.optEllipsis,
  CleanOption.whitespace => l10n.optWhitespace,
  CleanOption.asterisks => l10n.optAsterisks,
  CleanOption.markdownHeadings => l10n.optHeadings,
  CleanOption.lookalikes => l10n.optLookalikes,
  CleanOption.normalize => l10n.optNormalize,
  CleanOption.tatweel => l10n.optTatweel,
};

String optionSubtitle(AppLocalizations l10n, CleanOption o) => switch (o) {
  CleanOption.invisible => l10n.optInvisibleSub,
  CleanOption.nonBreakingSpaces => l10n.optSpacesSub,
  CleanOption.dashes => l10n.optDashesSub,
  CleanOption.quotes => l10n.optQuotesSub,
  CleanOption.ellipsis => l10n.optEllipsisSub,
  CleanOption.whitespace => l10n.optWhitespaceSub,
  CleanOption.asterisks => l10n.optAsterisksSub,
  CleanOption.markdownHeadings => l10n.optHeadingsSub,
  CleanOption.lookalikes => l10n.optLookalikesSub,
  CleanOption.normalize => l10n.optNormalizeSub,
  CleanOption.tatweel => l10n.optTatweelSub,
};
