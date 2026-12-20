import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/app/incoming_share.dart';
import 'package:plainsy/app/page_colors.dart';
import 'package:plainsy/app/view/home_shell.dart';
import 'package:plainsy/app/widgets/glass.dart';
import 'package:plainsy/l10n/l10n.dart';
import 'package:plainsy/photos/cubit/photos_cubit.dart';
import 'package:plainsy/photos/data/photo_gateway.dart';
import 'package:plainsy/settings/settings_cubit.dart';
import 'package:plainsy/text_cleaner/cubit/text_cleaner_cubit.dart';
import 'package:plainsy/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

class App extends StatelessWidget {
  const App({required this.prefs, this.gateway, this.incoming, super.key});

  final SharedPreferences prefs;

  /// Replaced with a fake in tests.
  final PhotoGateway? gateway;

  /// Photos and text shared to Plainsy. Replaced with a fake in tests.
  final IncomingShare? incoming;

  @override
  Widget build(BuildContext context) {
    return MultiBlocProvider(
      providers: [
        BlocProvider(create: (_) => SettingsCubit(prefs)),
        BlocProvider(
          create: (context) => PhotosCubit(
            gateway ?? DevicePhotoGateway(),
            autoSave: () => context.read<SettingsCubit>().state.autoSave,
          ),
        ),
        BlocProvider(create: (_) => TextCleanerCubit(prefs)),
      ],
      child: BlocBuilder<SettingsCubit, SettingsState>(
        builder: (context, settings) => MaterialApp(
          debugShowCheckedModeBanner: false,
          onGenerateTitle: (context) => context.l10n.appName,
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: settings.themeMode,
          locale: settings.locale,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          builder: (context, child) {
            syncPageColors(GlassStyle.of(context).base.toARGB32());
            return GlassBackdrop(child: child ?? const SizedBox.shrink());
          },
          home: HomeShell(incoming: incoming ?? deviceIncomingShare),
        ),
      ),
    );
  }
}
