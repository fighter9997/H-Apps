@Tags(['screens'])
library;

import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/app/app.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app/view/app_test.dart' show FakeGateway;

/// Renders real screens with the real fonts into build/screens/*.png, so
/// the design can be checked by eye. Run with: flutter test --tags screens
Future<void> _loadFonts() async {
  Future<void> load(String family, List<String> paths) async {
    final loader = FontLoader(family);
    for (final p in paths) {
      loader.addFont(
        Future.value(ByteData.sublistView(File(p).readAsBytesSync())),
      );
    }
    await loader.load();
  }

  const fonts = 'assets/fonts/IBMPlexSansArabic';
  await load('IBMPlexSansArabic', [
    '$fonts-Regular.ttf',
    '$fonts-Medium.ttf',
    '$fonts-SemiBold.ttf',
    '$fonts-Bold.ttf',
  ]);
  final flutterRoot =
      Platform.environment['FLUTTER_ROOT'] ?? '/home/user/tools/flutter';
  await load('MaterialIcons', [
    '$flutterRoot/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf',
  ]);
}

Future<void> _shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  final boundary = tester.renderObject<RenderRepaintBoundary>(
    find.byKey(const ValueKey('shot')),
  );
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 2);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    final dir = Directory('build/screens')..createSync(recursive: true);
    File('${dir.path}/$name.png').writeAsBytesSync(data!.buffer.asUint8List());
  });
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 30; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  setUpAll(_loadFonts);

  for (final dark in [false, true]) {
    final mode = dark ? 'dark' : 'light';
    testWidgets('screens $mode', (tester) async {
      tester.view.physicalSize = const Size(390, 844) * 2;
      tester.view.devicePixelRatio = 2;
      addTearDown(tester.view.reset);
      SharedPreferences.setMockInitialValues({'theme_mode': mode});
      final prefs = await SharedPreferences.getInstance();
      final gateway = FakeGateway([
        'photo.heic',
        'photo.jpg',
        'photo.png',
        'plain.jpg',
        'ids.jpg',
        'c2pa.jpg',
        'makernote.jpg',
      ]);
      await tester.pumpWidget(
        RepaintBoundary(
          key: const ValueKey('shot'),
          child: App(prefs: prefs, gateway: gateway),
        ),
      );
      await _shot(tester, '${mode}_1_photos_empty');

      await tester.tap(find.text('اختيار من الصور'));
      await _settle(tester);
      await _shot(tester, '${mode}_2_photos_list');

      await _settle(tester);
      await tester.tap(find.text('photo.jpg'));
      await tester.pumpAndSettle();
      await _shot(tester, '${mode}_3_details');
      tester.state<NavigatorState>(find.byType(Navigator).first).pop();
      await tester.pumpAndSettle();

      for (final name in ['ids.jpg', 'c2pa.jpg', 'makernote.jpg']) {
        // Upper third, clear of the floating bars.
        final done = Scrollable.ensureVisible(
          tester.element(find.text(name)),
          alignment: 0.3,
        );
        await tester.pumpAndSettle();
        await done;
        await tester.tap(find.text(name));
        await tester.pumpAndSettle();
        await _shot(tester, '${mode}_3_details_${name.split('.').first}');
        await tester.tap(find.text('رجوع'));
        await tester.pumpAndSettle();
      }

      await tester.tap(find.textContaining('إزالة البيانات من'));
      await _settle(tester);
      await _shot(tester, '${mode}_4_photos_done');

      await tester.tap(find.text('النصوص'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextField),
        '## ملاحظات الاجتماع\n**النقاط المهمة:**\u200B\n* مراجعة الأسعار…  '
        'قبل “الخميس”\n* إرسال التقرير — بعد الموافقة',
      );
      await tester.tap(find.text('نظّف النص'));
      await tester.pumpAndSettle();
      await _shot(tester, '${mode}_5_text');

      await tester.tap(find.byIcon(Icons.tune_rounded));
      await tester.pumpAndSettle();
      await _shot(tester, '${mode}_6_settings');
    });
  }
}
