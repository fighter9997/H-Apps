import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:plainsy/app/app.dart';
import 'package:plainsy/app/incoming_share.dart';
import 'package:plainsy/photos/data/photo_gateway.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Gives the app real fixture photos and records saves and shares.
class FakeGateway implements PhotoGateway {
  FakeGateway(this.files);

  final List<String> files;
  final saved = <XFile>[];
  final shared = <XFile>[];
  final written = <String, Uint8List>{};

  List<XFile> _load() => [
    for (final f in files) XFile('test/fixtures/$f', name: f),
  ];

  @override
  Future<List<XFile>> pickFromGallery() async => _load();

  @override
  Future<List<XFile>> pickFromFiles() async => _load();

  @override
  Future<XFile> writeOutput(Uint8List bytes, String name, String mime) async {
    written[name] = bytes;
    return XFile.fromData(bytes, name: name, mimeType: mime);
  }

  @override
  Future<bool> saveToGallery(List<XFile> files) async {
    saved.addAll(files);
    return true;
  }

  @override
  Future<void> share(List<XFile> files) async => shared.addAll(files);

  final maps = <(double, double)>[];

  @override
  Future<bool> openMap(double latitude, double longitude) async {
    maps.add((latitude, longitude));
    return true;
  }
}

class _OneFile extends FakeGateway {
  _OneFile(this.path) : super(const []);

  final String path;

  @override
  Future<List<XFile>> pickFromFiles() async => [XFile(path, name: 'note.jpg')];
}

/// Stands in for the phone's Share and Open with.
class _FakeShare implements IncomingShare {
  _FakeShare({this.start});

  final SharedPayload? start;
  final _controller = StreamController<SharedPayload>.broadcast();

  void send(SharedPayload p) => _controller.add(p);

  Future<void> close() => _controller.close();

  @override
  Future<SharedPayload?> initial() async => start;

  @override
  Stream<SharedPayload> get updates => _controller.stream;
}

Future<SharedPreferences> _prefs([Map<String, Object> values = const {}]) {
  SharedPreferences.setMockInitialValues(values);
  return SharedPreferences.getInstance();
}

/// Phone-sized screen, so layout overflows show up as test failures.
void _phone(WidgetTester tester, {Size size = const Size(360, 720)}) {
  tester.view.physicalSize = size * 2;
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

/// The scroll view the user can see (the other tab stays mounted).
Finder _visibleScrollable() => find.byType(Scrollable).hitTestable().first;

/// Scrolls until [finder] is on screen and fully visible.
Future<void> _show(WidgetTester tester, Finder finder) async {
  for (final step in const [200.0, -200.0]) {
    if (finder.evaluate().isNotEmpty) break;
    try {
      await tester.scrollUntilVisible(
        finder,
        step,
        scrollable: _visibleScrollable(),
        maxScrolls: 30,
      );
    } on StateError {
      // Not in this direction; try the other one.
    }
  }
  // Bring it to the upper third, clear of the glass bars that float over
  // the top and bottom of the list.
  final element = tester.element(finder);
  await tester.runAsync(() async {});
  final done = Scrollable.ensureVisible(element, alignment: 0.3);
  await tester.pumpAndSettle();
  await done;
}

/// Goes back one screen, like the system back gesture.
Future<void> _back(WidgetTester tester) async {
  await tester.state<NavigatorState>(find.byType(Navigator).first).maybePop();
  await tester.pumpAndSettle();
}

/// Lets background work (file reads, isolates) finish.
Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 30; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  testWidgets('opens in Arabic, right to left, on the photo tool', (
    tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(
      App(prefs: await _prefs(), gateway: FakeGateway([])),
    );
    await tester.pumpAndSettle();
    expect(find.text('تنظيف الصور'), findsOneWidget);
    expect(find.text('اختيار من الصور'), findsOneWidget);
    expect(find.text('اختيار من الملفات'), findsOneWidget);
    final dir = Directionality.of(tester.element(find.text('تنظيف الصور')));
    expect(dir, TextDirection.rtl);
  });

  testWidgets('photos: pick, read, open details, clean, save and share', (
    tester,
  ) async {
    _phone(tester);
    final gateway = FakeGateway([
      'photo.jpg',
      'photo.heic',
      'photo.png',
      'photo.webp',
      'plain.jpg',
    ]);
    await tester.pumpWidget(App(prefs: await _prefs(), gateway: gateway));
    await tester.pumpAndSettle();

    await tester.tap(find.text('اختيار من الصور'));
    await _settle(tester);

    expect(find.text('photo.jpg'), findsOneWidget);
    expect(find.text('photo.heic'), findsOneWidget);
    final clean = find.text('لا توجد بيانات مخفية'); // plain.jpg
    await _show(tester, clean);
    expect(clean, findsOneWidget);
    await _show(tester, find.text('photo.jpg'));
    expect(find.textContaining('شخصية'), findsWidgets);

    // Details of the JPEG show the location card and groups.
    await tester.tap(find.text('photo.jpg'));
    await tester.pumpAndSettle();
    expect(find.text('مكان التقاط الصورة'), findsOneWidget);
    expect(find.text('الموقع'), findsOneWidget);
    await _show(tester, find.text('الكاميرا والعدسة'));
    await tester.tap(find.text('الكاميرا والعدسة'));
    await tester.pumpAndSettle();
    await _back(tester);
    await tester.pumpAndSettle();

    // Clean everything.
    await tester.tap(find.textContaining('إزالة البيانات من'));
    await _settle(tester);
    expect(gateway.written.length, 4);
    await _show(tester, find.text('أصبحت صورك نظيفة'));
    expect(gateway.written.length, 4);

    await tester.tap(find.text('حفظ في الصور'));
    await tester.pumpAndSettle();
    expect(gateway.saved.length, 4);
    expect(find.textContaining('معرض الصور'), findsOneWidget);

    await tester.tap(find.text('مشاركة'));
    await tester.pumpAndSettle();
    expect(gateway.shared.length, 4);
  });

  testWidgets('photos: an unsupported file is reported, not crashed on', (
    tester,
  ) async {
    _phone(tester);
    final tmp = Directory.systemTemp.createTempSync();
    final bad = File('${tmp.path}/note.jpg')..writeAsStringSync('not a photo');
    await tester.pumpWidget(
      App(prefs: await _prefs(), gateway: _OneFile(bad.path)),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('اختيار من الملفات'));
    await _settle(tester);
    expect(find.text('صيغة غير مدعومة'), findsOneWidget);
  });

  testWidgets('text: cleans Arabic text and shows the result', (tester) async {
    _phone(tester);
    await tester.pumpWidget(
      App(prefs: await _prefs(), gateway: FakeGateway([])),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('النصوص'));
    await tester.pumpAndSettle();

    // Empty text shows a hint instead of failing.
    await tester.tap(find.text('نظّف النص'));
    await tester.pump();
    expect(find.text('اكتب نصاً أو الصقه أولاً.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 5));

    await tester.enterText(
      find.byType(TextField),
      '## عنوان\n**مرحبا**\u200B بكم…  في  “صافي”',
    );
    await tester.pump();
    await tester.tap(find.text('نظّف النص'));
    await tester.pumpAndSettle();

    expect(find.text('النتيجة'), findsOneWidget);
    final result = tester.widget<SelectableText>(
      find.byType(SelectableText).first,
    );
    expect(result.data, 'عنوان\nمرحبا بكم... في "صافي"');
  });

  testWidgets('text: options can be switched off and reset', (tester) async {
    _phone(tester);
    final prefs = await _prefs();
    await tester.pumpWidget(App(prefs: prefs, gateway: FakeGateway([])));
    await tester.pumpAndSettle();
    await tester.tap(find.text('النصوص'));
    await tester.pumpAndSettle();
    final tile = find.widgetWithText(SwitchListTile, 'توحيد الشرطات');
    await _show(tester, tile);
    await tester.tap(tile);
    await tester.pumpAndSettle();
    expect(prefs.getStringList('text_options'), isNot(contains('dashes')));
    await _show(tester, find.text('إعادة الضبط'));
    await tester.tap(find.text('إعادة الضبط'));
    await tester.pumpAndSettle();
    expect(prefs.getStringList('text_options'), contains('dashes'));
  });

  testWidgets('settings: switches to English and dark mode', (tester) async {
    _phone(tester);
    final prefs = await _prefs();
    await tester.pumpWidget(App(prefs: prefs, gateway: FakeGateway([])));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.tune_rounded));
    await tester.pumpAndSettle();
    await tester.tap(find.text('English'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Dark'));
    await tester.pumpAndSettle();
    expect(prefs.getString('locale'), 'en');
    expect(prefs.getString('theme_mode'), 'dark');
    Navigator.of(tester.element(find.text('Settings'))).pop();
    await tester.pumpAndSettle();
    expect(find.text('Photo cleaner'), findsOneWidget);
    final dir = Directionality.of(tester.element(find.text('Photo cleaner')));
    expect(dir, TextDirection.ltr);
  });

  testWidgets('location: opens in maps and copies the coordinates', (
    tester,
  ) async {
    _phone(tester);
    final gateway = FakeGateway(['photo.jpg']);
    await tester.pumpWidget(App(prefs: await _prefs(), gateway: gateway));
    await tester.pumpAndSettle();
    await tester.tap(find.text('اختيار من الصور'));
    await _settle(tester);
    await tester.tap(find.text('photo.jpg'));
    await tester.pumpAndSettle();
    expect(find.text('مكان التقاط الصورة'), findsOneWidget);

    await tester.tap(find.text('فتح في الخرائط'));
    await tester.pumpAndSettle();
    expect(gateway.maps, hasLength(1));
    final (lat, lon) = gateway.maps.single;
    expect(lat.abs() <= 90 && lon.abs() <= 180, isTrue);
    expect(lat == 0 && lon == 0, isFalse);

    String? copied;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') {
          copied = (call.arguments as Map)['text'] as String?;
        }
        return null;
      },
    );
    addTearDown(
      () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        null,
      ),
    );
    await tester.tap(find.text('نسخ'));
    await tester.pumpAndSettle();
    expect(copied, '${lat.toStringAsFixed(5)}, ${lon.toStringAsFixed(5)}');
    expect(find.text('تم نسخ الإحداثيات'), findsOneWidget);
  });

  testWidgets('auto save: off by default, saves right after cleaning when on', (
    tester,
  ) async {
    _phone(tester);
    final prefs = await _prefs();
    final gateway = FakeGateway(['photo.jpg', 'photo.png']);
    await tester.pumpWidget(App(prefs: prefs, gateway: gateway));
    await tester.pumpAndSettle();

    await tester.tap(find.byIcon(Icons.tune_rounded));
    await tester.pumpAndSettle();
    final tile = find.widgetWithText(SwitchListTile, 'الحفظ التلقائي');
    await _show(tester, tile);
    expect(tester.widget<SwitchListTile>(tile).value, isFalse);
    await tester.tap(tile);
    await tester.pumpAndSettle();
    expect(prefs.getBool('auto_save'), isTrue);
    Navigator.of(tester.element(tile)).pop();
    await tester.pumpAndSettle();

    await tester.tap(find.text('اختيار من الصور'));
    await _settle(tester);
    await tester.tap(find.textContaining('إزالة البيانات من'));
    await _settle(tester);
    expect(gateway.written.length, 2);
    expect(gateway.saved.length, 2);
    // The saved files are the cleaned ones.
    final savedBytes = await tester.runAsync(
      () => Future.wait(gateway.saved.map((f) => f.readAsBytes())),
    );
    expect(
      savedBytes!.map((b) => b.length).toSet(),
      gateway.written.values.map((b) => b.length).toSet(),
    );
    expect(find.textContaining('معرض الصور'), findsOneWidget);
  });

  testWidgets('auto save off: cleaning saves nothing by itself', (
    tester,
  ) async {
    _phone(tester);
    final gateway = FakeGateway(['photo.jpg']);
    await tester.pumpWidget(App(prefs: await _prefs(), gateway: gateway));
    await tester.pumpAndSettle();
    await tester.tap(find.text('اختيار من الصور'));
    await _settle(tester);
    await tester.tap(find.textContaining('إزالة البيانات من'));
    await _settle(tester);
    expect(gateway.written.length, 1);
    expect(gateway.saved, isEmpty);
  });

  testWidgets('share: photos opened with Plainsy go to the photo tool', (
    tester,
  ) async {
    _phone(tester);
    final share = _FakeShare(
      start: SharedPayload(files: [XFile('test/fixtures/photo.jpg')]),
    );
    await tester.pumpWidget(
      App(prefs: await _prefs(), gateway: FakeGateway([]), incoming: share),
    );
    await _settle(tester);
    expect(find.text('photo.jpg'), findsOneWidget);

    // Shared while the app is open, from the text tool.
    await tester.tap(find.text('النصوص'));
    await tester.pumpAndSettle();
    share.send(SharedPayload(files: [XFile('test/fixtures/photo.png')]));
    await _settle(tester);
    expect(find.text('تنظيف الصور'), findsOneWidget);
    expect(find.text('photo.png'), findsOneWidget);
    expect(find.text('photo.jpg'), findsOneWidget);
    await share.close();
  });

  testWidgets('share: text shared to Plainsy is cleaned in the text tool', (
    tester,
  ) async {
    _phone(tester);
    final share = _FakeShare();
    await tester.pumpWidget(
      App(prefs: await _prefs(), gateway: FakeGateway([]), incoming: share),
    );
    await tester.pumpAndSettle();
    share.send(const SharedPayload(text: '**مرحبا**\u200B بكم'));
    await tester.pumpAndSettle();
    expect(find.text('تنظيف النصوص'), findsOneWidget);
    expect(
      tester.widget<TextField>(find.byType(TextField)).controller?.text,
      '**مرحبا**\u200B بكم',
    );
    expect(find.text('النتيجة'), findsOneWidget);
    final result = tester.widget<SelectableText>(
      find.byType(SelectableText).first,
    );
    expect(result.data, 'مرحبا بكم');
    await share.close();
  });

  test('share: reads the Android message and ignores bad parts', () {
    final p = SharedPayload.fromMessage({
      'files': [
        {'path': '/cache/incoming/1/a.jpg', 'name': 'a.jpg'},
        {'path': ''},
        'junk',
        {'name': 'no path'},
      ],
      'text': null,
    });
    expect(p, isNotNull);
    expect(p!.files.map((f) => f.path), ['/cache/incoming/1/a.jpg']);
    expect(p.files.single.name, 'a.jpg');
    expect(SharedPayload.fromMessage({'files': <Object>[]}), isNull);
    expect(SharedPayload.fromMessage({'text': '   '}), isNull);
    expect(SharedPayload.fromMessage('nope'), isNull);
    expect(SharedPayload.fromMessage({'text': 'hi'})?.text, 'hi');
  });

  for (final size in const [Size(320, 568), Size(430, 932), Size(800, 1280)]) {
    testWidgets('no layout overflow at ${size.width}x${size.height}, '
        'large text', (tester) async {
      _phone(tester, size: size);
      tester.platformDispatcher.textScaleFactorTestValue = 1.4;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final gateway = FakeGateway(['photo.jpg', 'c2pa.jpg']);
      await tester.pumpWidget(
        App(prefs: await _prefs({'theme_mode': 'dark'}), gateway: gateway),
      );
      await tester.pumpAndSettle();
      await _show(tester, find.text('اختيار من الصور'));
      await tester.tap(find.text('اختيار من الصور'));
      await _settle(tester);
      await _show(tester, find.text('photo.jpg'));
      await tester.tap(find.text('photo.jpg'));
      await tester.pumpAndSettle();
      for (final g in ['الكاميرا والعدسة', 'التاريخ والوقت', 'بيانات أخرى']) {
        final f = find.text(g);
        await _show(tester, f);
        await tester.tap(f);
        await tester.pumpAndSettle();
      }
      await _back(tester);
      await tester.pumpAndSettle();
      await tester.tap(find.text('النصوص'));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.tune_rounded));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }
}
