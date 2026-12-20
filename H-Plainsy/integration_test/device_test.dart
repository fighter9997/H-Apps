// Runs the real app on a real Android emulator or iOS simulator: real file
// reading, cleaning, saving to the photo gallery, clipboard and maps. Only
// the photo picker is replaced, because the system picker cannot be driven
// from a test; the photos come from test/fixtures.

import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker/image_picker.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:plainsy/app/app.dart';
import 'package:plainsy/core/metadata/metadata_service.dart';
import 'package:plainsy/photos/data/photo_gateway.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fixtures.g.dart';

class FixtureGateway extends DevicePhotoGateway {
  FixtureGateway(this.files);

  final List<XFile> files;
  final saved = <XFile>[];
  final maps = <bool>[];

  @override
  Future<List<XFile>> pickFromGallery() async => files;

  @override
  Future<List<XFile>> pickFromFiles() async => files;

  @override
  Future<bool> saveToGallery(List<XFile> files) async {
    final ok = await super.saveToGallery(files);
    if (ok) saved.addAll(files);
    return ok;
  }

  // The share sheet would cover the app and wait for a person.
  @override
  Future<void> share(List<XFile> files) async {}

  @override
  Future<bool> openMap(double latitude, double longitude) async {
    final ok = await super.openMap(latitude, longitude);
    maps.add(ok);
    return ok;
  }
}

Future<List<XFile>> _writeFixtures() async {
  final dir = Directory(
    p.join((await getTemporaryDirectory()).path, 'device_test'),
  );
  if (dir.existsSync()) dir.deleteSync(recursive: true);
  dir.createSync(recursive: true);
  return [
    for (final e in fixtures.entries)
      XFile(
        (File(p.join(dir.path, e.key))
              ..writeAsBytesSync(base64Decode(e.value), flush: true))
            .path,
      ),
  ];
}

/// Like pumpAndSettle, but gives up after 20 s instead of 10 minutes, so a
/// never-ending animation fails the test with a clear message.
Future<void> _settle(WidgetTester tester) => tester.pumpAndSettle(
  const Duration(milliseconds: 100),
  EnginePhase.sendSemanticsUpdate,
  const Duration(seconds: 20),
);

/// Prints each step, so the run log shows where a failure happened.
void _log(String step) => debugPrint('DEVICE STEP: $step');

/// Pumps real frames until [finder] shows up, failing after [seconds].
Future<void> _waitFor(
  WidgetTester tester,
  Finder finder, {
  int seconds = 30,
}) async {
  final end = DateTime.now().add(Duration(seconds: seconds));
  while (DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().isNotEmpty) return;
  }
  // Say what the screen shows instead, so the log explains the failure.
  final texts = find
      .byType(Text)
      .evaluate()
      .map((e) => (e.widget as Text).data ?? '')
      .where((t) => t.isNotEmpty)
      .toSet();
  _log('screen texts: ${texts.join(' | ')}');
  fail('Did not see $finder within $seconds s');
}

Finder _visibleScrollable() => find.byType(Scrollable).hitTestable().first;

Future<void> _show(WidgetTester tester, Finder finder) async {
  for (final step in const [250.0, -250.0]) {
    if (finder.hitTestable().evaluate().isNotEmpty) break;
    try {
      await tester.scrollUntilVisible(
        finder,
        step,
        scrollable: _visibleScrollable(),
        maxScrolls: 40,
      );
    } on StateError { // ignore: avoid_catching_errors
      // Not in this direction.
    }
  }
  await Scrollable.ensureVisible(tester.element(finder), alignment: 0.3);
  await _settle(tester);
}

Future<void> _back(WidgetTester tester) async {
  await tester.state<NavigatorState>(find.byType(Navigator).first).maybePop();
  await _settle(tester);
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  var shots = 0;

  Future<void> shot(WidgetTester tester, String name) async {
    _log('screenshot $name');
    await _settle(tester);
    if (Platform.isAndroid && shots == 0) {
      await binding.convertFlutterSurfaceToImage();
      await _settle(tester);
    }
    shots++;
    // On the iPhone the test runs without a driver to receive pictures; the
    // workflow keeps pictures of the simulator screen instead.
    if (Platform.isIOS) return;
    await binding.takeScreenshot(
      'android-${shots.toString().padLeft(2, '0')}-$name',
    );
  }

  testWidgets('the whole app on a real phone', (tester) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.clear();
    final files = await _writeFixtures();
    final gateway = FixtureGateway(files);

    await tester.pumpWidget(App(prefs: prefs, gateway: gateway));
    await _settle(tester);
    expect(find.text('تنظيف الصور'), findsOneWidget);
    await shot(tester, 'home');

    _log('Read every photo');
    // Read every photo, the Ultra HDR one too.
    await tester.tap(find.text('اختيار من الصور'));
    await _waitFor(tester, find.text('ultra_hdr.jpg'));
    await _waitFor(tester, find.textContaining('إزالة البيانات من'));
    for (final name in fixtures.keys) {
      await _show(tester, find.text(name));
      expect(find.text(name), findsOneWidget, reason: name);
    }
    await _show(tester, find.text('photo.jpg'));
    await shot(tester, 'list');

    _log('The location card');
    // The location card: open in maps, then copy.
    await tester.tap(find.text('photo.jpg'));
    await _settle(tester);
    await _show(tester, find.text('مكان التقاط الصورة'));
    await shot(tester, 'details-location');
    await tester.tap(find.text('فتح في الخرائط'));
    await tester.pump(const Duration(seconds: 3));
    expect(gateway.maps, hasLength(1));
    // Back in the app if the maps app took over the screen.
    await _settle(tester);
    await _show(tester, find.text('نسخ'));
    await tester.tap(find.text('نسخ'));
    await _waitFor(tester, find.text('تم نسخ الإحداثيات'), seconds: 5);
    // Some emulators do not let a test read the clipboard back (it comes
    // back empty), so the value is only logged; the message above is the
    // check that the copy happened.
    final clip = await Clipboard.getData(Clipboard.kTextPlain);
    _log('clipboard after copy: ${clip?.text}');
    await _back(tester);

    _log('The Ultra HDR photo');
    // The Ultra HDR photo keeps its gain map.
    await _show(tester, find.text('ultra_hdr.jpg'));
    await tester.tap(find.text('ultra_hdr.jpg'));
    await _settle(tester);
    await shot(tester, 'hdr-details');
    await _back(tester);

    _log('Clean everything');
    // Clean everything and save it to the real gallery.
    await _show(tester, find.textContaining('إزالة البيانات من'));
    await tester.tap(find.textContaining('إزالة البيانات من'));
    // The emulator has no graphics card, so cleaning 7 photos is slow. The
    // save button shows when cleaning is done; the "clean" banner sits at the
    // top of the list, which may be scrolled away, so it is looked up after.
    await _waitFor(tester, find.text('حفظ في الصور'), seconds: 240);
    await _show(tester, find.text('أصبحت صورك نظيفة'));
    await shot(tester, 'cleaned');
    await tester.tap(find.text('حفظ في الصور'));
    await _waitFor(tester, find.textContaining('معرض الصور'), seconds: 20);
    expect(gateway.saved, isNotEmpty);
    await shot(tester, 'saved');

    _log('What was saved');
    // What was saved has no location and nothing personal left.
    const service = MetadataService();
    for (final f in gateway.saved) {
      final report = await service.analyze(await f.readAsBytes());
      expect(report.location, isNull, reason: f.name);
      expect(report.personalCount, 0, reason: f.name);
    }
    final hdr = gateway.saved.where((f) => f.name.contains('ultra_hdr'));
    expect(hdr, hasLength(1));
    final hdrReport = await service.analyze(await hdr.single.readAsBytes());
    expect(
      hdrReport.entries.any((e) => e.key == 'HDR gain map'),
      isTrue,
      reason: 'the cleaned Ultra HDR photo lost its gain map',
    );

    _log('Auto save');
    // Auto save: switch it on, clean again, and it saves by itself.
    await tester.tap(find.byIcon(Icons.tune_rounded));
    await _settle(tester);
    final autoSave = find.widgetWithText(SwitchListTile, 'الحفظ التلقائي');
    await _show(tester, autoSave);
    await tester.tap(autoSave);
    await _settle(tester);
    expect(prefs.getBool('auto_save'), isTrue);
    await shot(tester, 'settings-auto-save');
    Navigator.of(tester.element(autoSave)).pop();
    await _settle(tester);
    final before = gateway.saved.length;
    await tester.tap(find.byIcon(Icons.delete_sweep_outlined).first);
    await _settle(tester);
    await tester.tap(find.text('اختيار من الصور'));
    await _waitFor(tester, find.textContaining('إزالة البيانات من'));
    await tester.tap(find.textContaining('إزالة البيانات من'));
    await _waitFor(tester, find.textContaining('معرض الصور'), seconds: 60);
    expect(gateway.saved.length, greaterThan(before));

    _log('The text tool');
    // The text tool.
    await tester.tap(find.text('النصوص'));
    await _settle(tester);
    await tester.enterText(
      find.byType(TextField),
      '**مرحبا**  بك\u200B — هذا نص   تجريبي',
    );
    await tester.tap(find.text('نظّف النص'));
    await _waitFor(tester, find.text('النتيجة'), seconds: 10);
    await shot(tester, 'text-cleaned');

    _log('English and dark');
    // English and dark mode.
    await tester.tap(find.byIcon(Icons.tune_rounded));
    await _settle(tester);
    await tester.tap(find.text('English'));
    await _settle(tester);
    await tester.tap(find.text('Dark'));
    await _settle(tester);
    Navigator.of(tester.element(find.text('Settings'))).pop();
    await _settle(tester);
    await tester.tap(find.text('Photos').hitTestable().last);
    await _settle(tester);
    await shot(tester, 'english-dark');
  });
}
