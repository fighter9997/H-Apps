import 'dart:async';
import 'dart:developer';

import 'package:bloc/bloc.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

class AppBlocObserver extends BlocObserver {
  const AppBlocObserver();

  @override
  void onError(BlocBase<dynamic> bloc, Object error, StackTrace stackTrace) {
    log('onError(${bloc.runtimeType}, $error, $stackTrace)');
    super.onError(bloc, error, stackTrace);
  }
}

Future<void> bootstrap(
  FutureOr<Widget> Function(SharedPreferences prefs) builder,
) async {
  await runZonedGuarded(() async {
    WidgetsFlutterBinding.ensureInitialized();
    // Browser tests open the app with ?semantics=1 to read its screens the
    // way a screen reader would.
    if (kIsWeb && Uri.base.queryParameters.containsKey('semantics')) {
      SemanticsBinding.instance.ensureSemantics();
    }
    FlutterError.onError = (details) {
      log(details.exceptionAsString(), stackTrace: details.stack);
    };
    Bloc.observer = const AppBlocObserver();
    final prefs = await SharedPreferences.getInstance();
    runApp(await builder(prefs));
  }, (error, stack) => log(error.toString(), stackTrace: stack));
}
