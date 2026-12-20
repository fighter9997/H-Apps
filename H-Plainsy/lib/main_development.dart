import 'package:plainsy/app/app.dart';
import 'package:plainsy/bootstrap.dart';

Future<void> main() async {
  await bootstrap((prefs) => App(prefs: prefs));
}
