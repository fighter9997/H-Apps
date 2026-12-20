import 'package:flutter_test/flutter_test.dart';
import 'package:plainsy/core/text/text_cleaner.dart';

void main() {
  const cleaner = TextCleaner();
  String all(String s) => cleaner.clean(s, defaultOptions).text;
  String only(String s, CleanOption o) => cleaner.clean(s, {o}).text;

  group('Arabic stays intact', () {
    test('letters, diacritics and « » are untouched', () {
      const s = 'السَّلامُ عليكم «مرحبا» يا أصدقاء، كيف حالكم؟';
      expect(all(s), s);
    });

    test('Persian and Kurdish ZWNJ inside a word is kept', () {
      const s = 'می\u200Cخواهم';
      expect(all(s), s);
    });

    test('emoji ZWJ sequences and flag tags are kept', () {
      const family = '👨\u200D👩\u200D👧';
      const scotland =
          '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}';
      expect(all('$family $scotland'), '$family $scotland');
    });

    test('Arabic presentation forms become normal letters', () {
      // Written with presentation forms, as copied from some PDFs.
      expect(all('ﻣﺮﺣﺒﺎ'), 'مرحبا');
    });

    test('Arabic ligatures like ﷺ are kept', () {
      expect(all('محمد ﷺ'), 'محمد ﷺ');
    });

    test('tatweel is only removed when chosen', () {
      expect(all('مـــرحبا'), 'مـــرحبا');
      expect(only('مـــرحبا', CleanOption.tatweel), 'مرحبا');
    });

    test('Persian yeh and keheh are not changed', () {
      expect(all('کتاب یک'), 'کتاب یک');
    });
  });

  group('each option', () {
    test('invisible characters', () {
      final r = cleaner.clean(
        'مر\u200Bحبا\u200B \uFEFFhello\u2060 soft\u00ADhyphen \u202Ex',
        {CleanOption.invisible},
      );
      expect(r.text, 'مرحبا hello softhyphen x');
      expect(r.changes[CleanOption.invisible], 6);
    });

    test('hidden tag characters outside flags are removed', () {
      expect(only('hi\u{E0041}\u{E0042}', CleanOption.invisible), 'hi');
    });

    test('non-breaking and odd spaces', () {
      expect(
        only('a\u00A0b\u202Fc\u2009d\u3000e', CleanOption.nonBreakingSpaces),
        'a b c d e',
      );
    });

    test('dashes', () {
      expect(only('2010–2020', CleanOption.dashes), '2010-2020');
      expect(only('word—word', CleanOption.dashes), 'word - word');
      expect(only('— line', CleanOption.dashes), '- line');
    });

    test('quotes', () {
      expect(only('“hi” ‘yo’ it’s', CleanOption.quotes), '"hi" \'yo\' it\'s');
    });

    test('ellipsis', () {
      expect(only('wait…', CleanOption.ellipsis), 'wait...');
    });

    test('extra whitespace', () {
      expect(
        only('  a   b \n\n\n\n c\t\td  ', CleanOption.whitespace),
        'a b\n\nc d',
      );
    });

    test('asterisks: bold, italic, bullets and rules', () {
      expect(
        only('**عنوان** و *مائل*\n* بند\n***\n2*3', CleanOption.asterisks),
        'عنوان و مائل\n• بند\n\n2*3',
      );
    });

    test('markdown headings', () {
      expect(
        only('# عنوان\n## Sub ##\ntext #tag', CleanOption.markdownHeadings),
        'عنوان\nSub\ntext #tag',
      );
    });

    test('look-alike letters inside Latin words', () {
      // "paypal" with a Cyrillic a.
      expect(only('pаypal', CleanOption.lookalikes), 'paypal');
      // A real Russian word is left alone.
      expect(only('привет', CleanOption.lookalikes), 'привет');
    });

    test('normalisation joins combining marks and fullwidth letters', () {
      expect(only('e\u0301', CleanOption.normalize), 'é');
      expect(only('ＡＢＣ１２３', CleanOption.normalize), 'ABC123');
    });
  });

  group('edge cases', () {
    test('empty text', () {
      final r = cleaner.clean('', defaultOptions);
      expect(r.text, '');
      expect(r.totalChanges, 0);
    });

    test('no options means no change', () {
      const s = '  **x**  \u200B';
      expect(cleaner.clean(s, {}).text, s);
    });

    test('already clean text reports no changes', () {
      final r = cleaner.clean('نص نظيف تماماً.', defaultOptions);
      expect(r.totalChanges, 0);
    });

    test('very long text is cleaned quickly', () {
      final big = List.filled(20000, '**مرحبا**\u200B — “hi”…  ').join('\n');
      final sw = Stopwatch()..start();
      final r = cleaner.clean(big, defaultOptions);
      sw.stop();
      expect(r.text, isNot(contains('\u200B')));
      expect(r.text, isNot(contains('*')));
      expect(sw.elapsedMilliseconds, lessThan(5000));
    });

    test('Windows line endings are unified', () {
      expect(all('a\r\nb'), 'a\nb');
    });
  });
}
