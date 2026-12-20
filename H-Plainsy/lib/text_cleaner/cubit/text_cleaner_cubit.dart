import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:plainsy/core/text/text_cleaner.dart';
import 'package:shared_preferences/shared_preferences.dart';

class TextCleanerState extends Equatable {
  const TextCleanerState({
    this.options = defaultOptions,
    this.result,
    this.cleanedInput,
  });

  final Set<CleanOption> options;
  final TextCleanResult? result;

  /// The input the current result was made from.
  final String? cleanedInput;

  TextCleanerState copyWith({
    Set<CleanOption>? options,
    TextCleanResult? Function()? result,
    String? Function()? cleanedInput,
  }) => TextCleanerState(
    options: options ?? this.options,
    result: result != null ? result() : this.result,
    cleanedInput: cleanedInput != null ? cleanedInput() : this.cleanedInput,
  );

  @override
  List<Object?> get props => [options, result, cleanedInput];
}

class TextCleanerCubit extends Cubit<TextCleanerState> {
  TextCleanerCubit(this._prefs, {this._cleaner = const TextCleaner()})
    : super(TextCleanerState(options: _readOptions(_prefs)));

  final SharedPreferences _prefs;
  final TextCleaner _cleaner;

  static const _key = 'text_options';

  static Set<CleanOption> _readOptions(SharedPreferences prefs) {
    final saved = prefs.getStringList(_key);
    if (saved == null) return defaultOptions;
    return {
      for (final name in saved)
        ...CleanOption.values.where((o) => o.name == name),
    };
  }

  void toggle(CleanOption option, {required bool enabled}) {
    final next = {...state.options};
    if (enabled) {
      next.add(option);
    } else {
      next.remove(option);
    }
    emit(state.copyWith(options: next));
    _save(next);
  }

  void resetOptions() {
    emit(state.copyWith(options: defaultOptions));
    _save(defaultOptions);
  }

  void clean(String input) {
    final result = _cleaner.clean(input, state.options);
    emit(state.copyWith(result: () => result, cleanedInput: () => input));
  }

  /// Text shared to Plainsy from another app: cleaned straight away.
  void receive(String input) => clean(input);

  void clearResult() {
    emit(state.copyWith(result: () => null, cleanedInput: () => null));
  }

  void _save(Set<CleanOption> options) {
    _prefs.setStringList(_key, [for (final o in options) o.name]);
  }
}
