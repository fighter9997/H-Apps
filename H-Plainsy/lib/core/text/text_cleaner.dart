import 'package:equatable/equatable.dart';
import 'package:unorm_dart/unorm_dart.dart' as unorm;

/// The cleaning options, in the order they are shown.
enum CleanOption {
  invisible,
  nonBreakingSpaces,
  dashes,
  quotes,
  ellipsis,
  whitespace,
  asterisks,
  markdownHeadings,
  lookalikes,
  normalize,
  tatweel,
}

/// Options switched on when the app opens. Tatweel removal is optional
/// because some writers use it on purpose.
const Set<CleanOption> defaultOptions = {
  CleanOption.invisible,
  CleanOption.nonBreakingSpaces,
  CleanOption.dashes,
  CleanOption.quotes,
  CleanOption.ellipsis,
  CleanOption.whitespace,
  CleanOption.asterisks,
  CleanOption.markdownHeadings,
  CleanOption.lookalikes,
  CleanOption.normalize,
};

class TextCleanResult extends Equatable {
  const TextCleanResult(this.text, this.changes);

  final String text;

  /// How many changes each option made.
  final Map<CleanOption, int> changes;

  int get totalChanges => changes.values.fold(0, (a, b) => a + b);

  @override
  List<Object?> get props => [text, changes];
}

/// Cleans text formatting. Safe for Arabic: it never changes Arabic letters,
/// diacritics or the Arabic quotation marks « ».
class TextCleaner {
  const TextCleaner();

  TextCleanResult clean(String input, Set<CleanOption> options) {
    final changes = <CleanOption, int>{};
    var t = input.replaceAll('\r\n', '\n').replaceAll('\r', '\n');

    void run(CleanOption o, (String, int) Function(String) step) {
      if (!options.contains(o)) return;
      final (out, n) = step(t);
      t = out;
      if (n > 0) changes[o] = n;
    }

    // Order matters: normalise first, tidy spaces last.
    run(CleanOption.normalize, _normalize);
    run(CleanOption.invisible, _invisible);
    run(CleanOption.nonBreakingSpaces, _spaces);
    run(CleanOption.lookalikes, _lookalikes);
    run(CleanOption.dashes, _dashes);
    run(CleanOption.quotes, _quotes);
    run(CleanOption.ellipsis, _ellipsis);
    run(CleanOption.markdownHeadings, _headings);
    run(CleanOption.asterisks, _asterisks);
    run(CleanOption.tatweel, _tatweel);
    run(CleanOption.whitespace, _whitespace);

    return TextCleanResult(t, changes);
  }
}

// ---------------------------------------------------------------- normalize

(String, int) _normalize(String t) {
  final nfc = unorm.nfc(t);
  var count = 0;
  if (nfc != t) count++;
  final b = StringBuffer();
  for (final r in nfc.runes) {
    final isPresentationForm =
        (r >= 0xFB50 && r <= 0xFDCF) || (r >= 0xFE70 && r <= 0xFEFC);
    final isFullwidth = r >= 0xFF01 && r <= 0xFF5E;
    final isMathLetter = r >= 0x1D400 && r <= 0x1D7FF;
    if (isPresentationForm || isFullwidth || isMathLetter) {
      final s = String.fromCharCode(r);
      final k = unorm.nfkc(s);
      if (k != s) {
        b.write(k);
        count++;
        continue;
      }
    }
    b.writeCharCode(r);
  }
  return (b.toString(), count);
}

// ---------------------------------------------------------------- invisible

bool _alwaysInvisible(int r) =>
    r == 0x200B || // zero width space
    r == 0x2060 || // word joiner
    r == 0xFEFF || // byte order mark
    r == 0x00AD || // soft hyphen
    r == 0x180E || // Mongolian vowel separator
    (r >= 0x2061 && r <= 0x2064) || // invisible math operators
    (r >= 0x202A && r <= 0x202E) || // embeddings and overrides
    (r >= 0x2066 && r <= 0x2069) || // isolates
    (r >= 0x206A && r <= 0x206F) || // deprecated format characters
    (r >= 0xFFF9 && r <= 0xFFFB) || // interlinear annotation
    r == 0x034F || // combining grapheme joiner
    r == 0x115F ||
    r == 0x1160 ||
    r == 0x3164 ||
    r == 0xFFA0; // Hangul fillers

bool _isJoiner(int r) => r == 0x200C || r == 0x200D;

bool _isTag(int r) => r >= 0xE0000 && r <= 0xE007F;

bool _isSpaceLike(int? r) =>
    r == null || r == 0x20 || r == 0x0A || r == 0x09 || _alwaysInvisible(r);

(String, int) _invisible(String t) {
  final runes = t.runes.toList();
  final b = StringBuffer();
  var count = 0;
  var inFlagTags = false;
  for (var i = 0; i < runes.length; i++) {
    final r = runes[i];
    if (_alwaysInvisible(r)) {
      count++;
      continue;
    }
    if (_isTag(r)) {
      // Tag characters are only valid right after a black flag (🏴).
      final prev = i > 0 ? runes[i - 1] : null;
      if (prev == 0x1F3F4 || (inFlagTags && prev != null && _isTag(prev))) {
        inFlagTags = true;
        b.writeCharCode(r);
      } else {
        count++;
      }
      continue;
    }
    inFlagTags = false;
    if (_isJoiner(r)) {
      // ZWNJ and ZWJ shape Persian, Kurdish and emoji; keep them between two
      // visible characters, drop them at edges, next to spaces or repeated.
      final prev = i > 0 ? runes[i - 1] : null;
      final next = i + 1 < runes.length ? runes[i + 1] : null;
      if (_isSpaceLike(prev) ||
          _isSpaceLike(next) ||
          (prev != null && _isJoiner(prev))) {
        count++;
        continue;
      }
    }
    b.writeCharCode(r);
  }
  return (b.toString(), count);
}

// ------------------------------------------------------------------- spaces

final _oddSpaces = RegExp('[   -   　]');

(String, int) _spaces(String t) {
  final n = _oddSpaces.allMatches(t).length;
  return (t.replaceAll(_oddSpaces, ' '), n);
}

// --------------------------------------------------------------- lookalikes

const _cyrillicGreek = <int, String>{
  // Cyrillic
  0x0410: 'A', 0x0412: 'B', 0x0415: 'E', 0x041A: 'K', 0x041C: 'M', //
  0x041D: 'H', 0x041E: 'O', 0x0420: 'P', 0x0421: 'C', 0x0422: 'T',
  0x0425: 'X', 0x0423: 'Y', 0x0405: 'S', 0x0406: 'I', 0x0408: 'J',
  0x0430: 'a', 0x0435: 'e', 0x043E: 'o', 0x0440: 'p', 0x0441: 'c',
  0x0443: 'y', 0x0445: 'x', 0x0455: 's', 0x0456: 'i', 0x0458: 'j',
  0x0501: 'd', 0x051B: 'q', 0x051D: 'w', 0x04BB: 'h',
  // Greek
  0x0391: 'A', 0x0392: 'B', 0x0395: 'E', 0x0396: 'Z', 0x0397: 'H',
  0x0399: 'I', 0x039A: 'K', 0x039C: 'M', 0x039D: 'N', 0x039F: 'O',
  0x03A1: 'P', 0x03A4: 'T', 0x03A5: 'Y', 0x03A7: 'X', 0x03BF: 'o',
  0x03BD: 'v', 0x03B9: 'i',
};

bool _isAsciiLetter(int r) =>
    (r >= 0x41 && r <= 0x5A) || (r >= 0x61 && r <= 0x7A);

bool _isWordChar(int r) =>
    _isAsciiLetter(r) ||
    (r >= 0x0400 && r <= 0x052F) ||
    (r >= 0x0370 && r <= 0x03FF);

/// Replaces Cyrillic and Greek letters that sit inside an otherwise Latin
/// word (for example "pаypal" with a Cyrillic а). Real Russian or Greek
/// words, and all Arabic text, are left as they are.
(String, int) _lookalikes(String t) {
  final runes = t.runes.toList();
  final out = StringBuffer();
  var count = 0;
  var i = 0;
  while (i < runes.length) {
    if (!_isWordChar(runes[i])) {
      out.writeCharCode(runes[i]);
      i++;
      continue;
    }
    var j = i;
    while (j < runes.length && _isWordChar(runes[j])) {
      j++;
    }
    final word = runes.sublist(i, j);
    final latin = word.where(_isAsciiLetter).length;
    final mappable = word.where(_cyrillicGreek.containsKey).length;
    final foreign = word.length - latin;
    // Only fix mixed words where every foreign letter has a Latin twin.
    if (latin > 0 && mappable > 0 && mappable == foreign) {
      for (final r in word) {
        final m = _cyrillicGreek[r];
        if (m != null) {
          out.write(m);
          count++;
        } else {
          out.writeCharCode(r);
        }
      }
    } else {
      word.forEach(out.writeCharCode);
    }
    i = j;
  }
  return (out.toString(), count);
}

// ------------------------------------------------------------------- dashes

final _longDash = RegExp('[ \t]*[—―][ \t]*');
final _shortDash = RegExp('[‐‑‒–−﹘﹣－]');

(String, int) _dashes(String t) {
  var n = _shortDash.allMatches(t).length;
  final mid = t.replaceAll(_shortDash, '-');
  n += _longDash.allMatches(mid).length;
  final out = mid.replaceAllMapped(_longDash, (m) {
    final atLineStart = m.start == 0 || mid[m.start - 1] == '\n';
    final atLineEnd = m.end >= mid.length || mid[m.end] == '\n';
    if (atLineStart) return '- ';
    if (atLineEnd) return ' -';
    return ' - ';
  });
  return (out, n);
}

// ------------------------------------------------------------------- quotes

final _doubleQuotes = RegExp('[“”„‟″❝❞＂]');
final _singleQuotes = RegExp('[‘’‚‛′❛❜＇]');

(String, int) _quotes(String t) {
  final n =
      _doubleQuotes.allMatches(t).length + _singleQuotes.allMatches(t).length;
  return (t.replaceAll(_doubleQuotes, '"').replaceAll(_singleQuotes, "'"), n);
}

// ----------------------------------------------------------------- ellipsis

(String, int) _ellipsis(String t) {
  final n = '…'.allMatches(t).length;
  return (t.replaceAll('…', '...'), n);
}

// ----------------------------------------------------------------- headings

final _heading = RegExp(
  r'^[ \t]{0,3}#{1,6}(?:[ \t]+(.*?))?[ \t]*#*[ \t]*$',
  multiLine: true,
);

(String, int) _headings(String t) {
  var n = 0;
  final out = t.replaceAllMapped(_heading, (m) {
    n++;
    return (m.group(1) ?? '').trim();
  });
  return (out, n);
}

// ---------------------------------------------------------------- asterisks

final _rule = RegExp(r'^[ \t]*\*(?:[ \t]*\*){2,}[ \t]*$', multiLine: true);
final _bullet = RegExp(r'^([ \t]*)\*[ \t]+', multiLine: true);
final _mathStar = RegExp(r'(?<=\d)[ \t]*\*[ \t]*(?=\d)');

(String, int) _asterisks(String t) {
  final before = '*'.allMatches(t).length;
  if (before == 0) return (t, 0);
  var out = t.replaceAll(_rule, '');
  out = out.replaceAllMapped(_bullet, (m) => '${m.group(1)}• ');
  // Keep multiplication such as 2*3 by marking it first.
  const keep = '\u{F8FF}';
  out = out.replaceAllMapped(_mathStar, (m) => m[0]!.replaceAll('*', keep));
  out = out.replaceAll('*', '').replaceAll(keep, '*');
  final after = '*'.allMatches(out).length;
  return (out, before - after);
}

// ------------------------------------------------------------------ tatweel

(String, int) _tatweel(String t) {
  final n = 'ـ'.allMatches(t).length;
  return (t.replaceAll('ـ', ''), n);
}

// --------------------------------------------------------------- whitespace

final _runs = RegExp('[ \t]+');
final _blankLines = RegExp(r'\n{3,}');

(String, int) _whitespace(String t) {
  var n = 0;
  final lines = t.split('\n').map((line) {
    final tidy = line.replaceAll(_runs, ' ').trim();
    if (tidy != line) n++;
    return tidy;
  });
  final joined = lines.join('\n');
  n += _blankLines.allMatches(joined).length;
  final out = joined.replaceAll(_blankLines, '\n\n').trim();
  if (out.length != joined.length && n == 0) n = 1;
  return (out, n);
}
