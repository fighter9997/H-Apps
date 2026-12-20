import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

class SettingsState extends Equatable {
  const SettingsState({
    this.themeMode = ThemeMode.system,
    this.locale = const Locale('ar'),
    this.autoSave = false,
  });

  final ThemeMode themeMode;
  final Locale locale;

  /// Save cleaned photos to Photos right after cleaning.
  final bool autoSave;

  SettingsState copyWith({
    ThemeMode? themeMode,
    Locale? locale,
    bool? autoSave,
  }) => SettingsState(
    themeMode: themeMode ?? this.themeMode,
    locale: locale ?? this.locale,
    autoSave: autoSave ?? this.autoSave,
  );

  @override
  List<Object?> get props => [themeMode, locale, autoSave];
}

/// Theme, language and auto save, remembered between launches.
class SettingsCubit extends Cubit<SettingsState> {
  SettingsCubit(this._prefs) : super(_read(_prefs));

  final SharedPreferences _prefs;

  static const _themeKey = 'theme_mode';
  static const _localeKey = 'locale';
  static const _autoSaveKey = 'auto_save';

  static SettingsState _read(SharedPreferences prefs) {
    final theme = switch (prefs.getString(_themeKey)) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
    final code = prefs.getString(_localeKey);
    final locale = code == 'en' ? const Locale('en') : const Locale('ar');
    return SettingsState(
      themeMode: theme,
      locale: locale,
      autoSave: prefs.getBool(_autoSaveKey) ?? false,
    );
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    emit(state.copyWith(themeMode: mode));
    await _prefs.setString(_themeKey, mode.name);
  }

  Future<void> setLocale(Locale locale) async {
    emit(state.copyWith(locale: locale));
    await _prefs.setString(_localeKey, locale.languageCode);
  }

  Future<void> setAutoSave({required bool enabled}) async {
    emit(state.copyWith(autoSave: enabled));
    await _prefs.setBool(_autoSaveKey, enabled);
  }
}
