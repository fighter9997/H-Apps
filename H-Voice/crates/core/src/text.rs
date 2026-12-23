//! Cleaning what Whisper returns before we type it for the user.

/// Phrases Whisper is known to invent on silence or noise, mostly learned
/// from video subtitles. If the whole result is one of these, we type nothing.
const HALLUCINATIONS: &[&str] = &[
    "ترجمة نانسي قنقر",
    "نانسي قنقر",
    "اشتركوا في القناة",
    "اشترك في القناة",
    "شكرا للمشاهدة",
    "شكراً للمشاهدة",
    "شكرا على المشاهدة",
    "شكرا لكم على المشاهدة",
    "موسيقى",
    "thank you for watching",
    "thanks for watching",
    "please subscribe",
    "subtitles by the amara.org community",
];

/// Short words Whisper also invents on noise, but that people really say on
/// their own too ("شكرا" to end a chat). Dropped only when the clip has
/// almost no voice in it (see `engine`), never just for being the whole text.
const SHORT_FILLERS: &[&str] = &["شكرا", "شكراً", "you", "thank you", "thanks", "bye"];

/// Remove `[BLANK_AUDIO]`, `(music)`, `♪` and similar markers, collapse
/// spaces, and drop known invented phrases.
pub fn clean(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut depth_sq = 0usize;
    let mut depth_par = 0usize;
    let mut paren_buf = String::new();
    for ch in raw.chars() {
        match ch {
            '[' => depth_sq += 1,
            ']' if depth_sq > 0 => depth_sq -= 1,
            '(' if depth_sq == 0 => {
                depth_par += 1;
                paren_buf.push(ch);
            }
            ')' if depth_par > 0 => {
                depth_par -= 1;
                paren_buf.push(ch);
                if depth_par == 0 {
                    if !is_sound_marker(&paren_buf) {
                        out.push_str(&paren_buf);
                    }
                    paren_buf.clear();
                }
            }
            '♪' | '♫' | '\u{FFFD}' => {}
            _ if depth_sq > 0 => {}
            _ if depth_par > 0 => paren_buf.push(ch),
            _ => out.push(ch),
        }
    }
    out.push_str(&paren_buf);
    let collapsed = collapse_spaces(&out);
    let collapsed = fix_space_before_punct(&collapsed);
    if is_hallucination(&collapsed) {
        return String::new();
    }
    collapsed
}

/// "(music)", "(موسيقى)", "(applause)", "(inaudible)" and so on.
fn is_sound_marker(paren: &str) -> bool {
    let inner = paren
        .trim_matches(|c| c == '(' || c == ')')
        .trim()
        .to_lowercase();
    const MARKERS: &[&str] = &[
        "music",
        "applause",
        "laughter",
        "laughs",
        "inaudible",
        "silence",
        "noise",
        "upbeat music",
        "موسيقى",
        "تصفيق",
        "ضحك",
        "صمت",
    ];
    MARKERS.iter().any(|m| inner == *m) || inner.is_empty()
}

fn collapse_spaces(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn fix_space_before_punct(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let chars: Vec<char> = s.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if c == ' ' {
            if let Some(&n) = chars.get(i + 1) {
                if matches!(n, '.' | ',' | '!' | '?' | ':' | ';' | '،' | '؟' | '؛') {
                    continue;
                }
            }
        }
        out.push(c);
    }
    out
}

fn key(s: &str) -> String {
    let k: String = s
        .to_lowercase()
        .chars()
        .filter(|c| !matches!(c, '.' | '!' | '،' | ',' | '?' | '؟' | '…'))
        .collect();
    k.trim().to_string()
}

/// True when the whole text is one of the phrases Whisper invents.
pub fn is_hallucination(s: &str) -> bool {
    let k = key(s);
    k.is_empty() || HALLUCINATIONS.contains(&k.as_str())
}

/// True when the whole text is one short word that Whisper often invents on
/// noise, but that a person may also have said.
pub fn is_short_filler(s: &str) -> bool {
    SHORT_FILLERS.contains(&key(s).as_str())
}

/// Share of letters that are Arabic script.
pub fn arabic_ratio(s: &str) -> f32 {
    let mut ar = 0usize;
    let mut letters = 0usize;
    for c in s.chars() {
        if c.is_alphabetic() {
            letters += 1;
            if is_arabic(c) {
                ar += 1;
            }
        }
    }
    if letters == 0 {
        0.0
    } else {
        ar as f32 / letters as f32
    }
}

pub fn is_arabic(c: char) -> bool {
    matches!(c as u32, 0x0600..=0x06FF | 0x0750..=0x077F | 0x08A0..=0x08FF | 0xFB50..=0xFDFF | 0xFE70..=0xFEFF)
}

/// In mostly-Arabic text use Arabic comma, question mark and semicolon.
/// A comma between two digits is part of a number (1,500) and stays.
pub fn arabic_punctuation(s: &str) -> String {
    if arabic_ratio(s) < 0.6 {
        return s.to_string();
    }
    let v: Vec<char> = s.chars().collect();
    v.iter()
        .enumerate()
        .map(|(i, &c)| match c {
            ',' if i > 0
                && v[i - 1].is_numeric()
                && v.get(i + 1).is_some_and(|n| n.is_numeric()) =>
            {
                ','
            }
            ',' => '،',
            '?' => '؟',
            ';' => '؛',
            other => other,
        })
        .collect()
}

/// Turn spoken "new line" commands into real line breaks.
/// Only whole phrases count, so "خط" or "line" inside a sentence stay as words.
pub fn spoken_commands(s: &str) -> String {
    const PARA: &[&str] = &["new paragraph", "فقرة جديدة", "باراگراف جديد"];
    const LINE: &[&str] = &["new line", "سطر جديد", "سطر جديده"];
    let mut out = s.to_string();
    for p in PARA {
        out = replace_phrase(&out, p, "\n\n");
    }
    for p in LINE {
        out = replace_phrase(&out, p, "\n");
    }
    // Tidy spaces and punctuation around inserted breaks.
    let lines: Vec<String> = out
        .split('\n')
        .map(|l| {
            l.trim()
                .trim_start_matches(['.', ',', '،'])
                .trim()
                .to_string()
        })
        .collect();
    lines.join("\n").trim_matches('\n').to_string()
}

fn replace_phrase(hay: &str, phrase: &str, with: &str) -> String {
    // Search a lower-case copy, but some letters take more bytes in lower case
    // ("İ" -> "i̇"), so keep where each letter starts in both and only accept
    // matches that begin and end on a letter of the original.
    let mut lower = String::with_capacity(hay.len());
    let mut starts: Vec<(usize, usize)> = Vec::with_capacity(hay.len() + 1);
    for (h, c) in hay.char_indices() {
        starts.push((lower.len(), h));
        lower.extend(c.to_lowercase());
    }
    starts.push((lower.len(), hay.len()));
    let in_hay = |l: usize| {
        starts
            .binary_search_by_key(&l, |&(lo, _)| lo)
            .ok()
            .map(|k| starts[k].1)
    };
    let mut out = String::new();
    let mut i = 0usize; // copied from `hay` up to here
    let mut from = 0usize; // search `lower` from here
    while let Some(pos) = lower[from..].find(phrase) {
        let l_start = from + pos;
        let (Some(start), Some(end)) = (in_hay(l_start), in_hay(l_start + phrase.len())) else {
            from = l_start + lower[l_start..].chars().next().map_or(1, char::len_utf8);
            continue;
        };
        let before_ok = hay[..start]
            .chars()
            .last()
            .is_none_or(|c| !c.is_alphanumeric());
        let after_ok = hay[end..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric());
        out.push_str(&hay[i..start]);
        if before_ok && after_ok {
            out.push_str(with);
            // Skip a trailing full stop or comma that Whisper puts after the phrase.
            let rest = &hay[end..];
            let skip = rest
                .chars()
                .take_while(|c| matches!(c, '.' | ',' | '،'))
                .map(|c| c.len_utf8())
                .sum::<usize>();
            i = end + skip;
        } else {
            out.push_str(&hay[start..end]);
            i = end;
        }
        from = starts
            .iter()
            .find(|&&(_, h)| h >= i)
            .map_or(lower.len(), |&(lo, _)| lo);
    }
    out.push_str(&hay[i..]);
    out
}

/// Everything we do to a transcript before typing it.
/// Whisper sometimes gets stuck and repeats a phrase until it runs out of
/// room ("send the file. send the file. send the file..."). Keep one copy:
/// a phrase of 3+ words said twice in a row, or 1-2 words said 4+ times in a
/// row, plus any cut-off copy at the very end.
pub fn collapse_repeats(text: &str) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    let keys: Vec<String> = words
        .iter()
        .map(|w| {
            w.chars()
                .filter(|c| c.is_alphanumeric())
                .flat_map(|c| c.to_lowercase())
                .collect()
        })
        .collect();
    let len = words.len();
    let mut out: Vec<&str> = Vec::with_capacity(len);
    let mut i = 0;
    while i < len {
        let mut jumped = false;
        for n in (1..=12usize).rev() {
            if i + 2 * n > len || keys[i..i + n].iter().any(|k| k.is_empty()) {
                continue;
            }
            let mut reps = 1;
            while i + (reps + 1) * n <= len
                && keys[i + reps * n..i + (reps + 1) * n] == keys[i..i + n]
            {
                reps += 1;
            }
            let needed = if n >= 3 { 2 } else { 4 };
            if reps < needed {
                continue;
            }
            out.extend_from_slice(&words[i..i + n]);
            let mut j = i + reps * n;
            // A last copy cut off part way: drop it too.
            let mut k = 0;
            while j + k < len && k < n {
                let last = j + k == len - 1;
                let same = keys[j + k] == keys[i + k];
                let cut = last && !keys[j + k].is_empty() && keys[i + k].starts_with(&keys[j + k]);
                if !(same || cut) {
                    break;
                }
                k += 1;
            }
            if j + k == len {
                j = len;
            }
            i = j;
            jumped = true;
            break;
        }
        if !jumped {
            out.push(words[i]);
            i += 1;
        }
    }
    out.join(" ")
}

pub fn finalize(raw: &str, spoken_cmds: bool) -> String {
    let c = clean(&collapse_repeats(raw));
    if c.is_empty() {
        return c;
    }
    let c = arabic_punctuation(&c);
    if spoken_cmds {
        spoken_commands(&c)
    } else {
        c
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn spoken_commands_next_to_letters_that_grow_when_lowercased() {
        // "İ" and "ẞ" take more bytes in lower case; the search must not slice
        // the text in the wrong place (a panic, or the wrong words cut).
        assert_eq!(
            super::replace_phrase("İstanbul new line ok", "new line", "\n"),
            "İstanbul \n ok"
        );
        assert_eq!(
            super::replace_phrase("İİİ new line", "new line", "\n"),
            "İİİ \n"
        );
        assert_eq!(
            super::replace_phrase("ẞ NEW LINE ẞ", "new line", "\n"),
            "ẞ \n ẞ"
        );
        assert_eq!(
            super::replace_phrase("İnew line", "new line", "\n"),
            "İnew line"
        );
    }
    use super::*;

    #[test]
    fn repeated_phrases_are_kept_once() {
        let looped = "دزل الملف وعلى التلبرامي. دزل الملف وعلى التلبرامي. دزل الملف وعلى التلبرامي. دزل الملف وعلى التلبرام";
        assert_eq!(collapse_repeats(looped), "دزل الملف وعلى التلبرامي.");
        assert_eq!(
            collapse_repeats("send the file now, send the file now, send the file now"),
            "send the file now,"
        );
        assert_eq!(collapse_repeats("ok ok ok ok ok"), "ok");
        // Normal speech is left alone.
        for t in [
            "very very good",
            "I said no, no.",
            "هسه راح أروح للسوق وأرجع",
            "one two three four",
            "",
        ] {
            assert_eq!(
                collapse_repeats(t),
                t.split_whitespace().collect::<Vec<_>>().join(" ")
            );
        }
    }

    #[test]
    fn strips_markers() {
        assert_eq!(clean("[BLANK_AUDIO]"), "");
        assert_eq!(clean(" Hello [MUSIC] world  "), "Hello world");
        assert_eq!(clean("(music) هلو شلونك"), "هلو شلونك");
        assert_eq!(clean("♪ la la ♪"), "la la");
        assert_eq!(clean("Call me (maybe) later"), "Call me (maybe) later");
        assert_eq!(clean("unclosed (paren text"), "unclosed (paren text");
    }

    #[test]
    fn drops_hallucinations() {
        assert_eq!(clean("ترجمة نانسي قنقر"), "");
        assert_eq!(clean(" Thank you for watching!"), "");
        // Said on its own it may be real: the engine decides from the audio.
        assert_eq!(clean("شكرا."), "شكرا.");
        assert!(is_short_filler("شكرا.") && is_short_filler(" Thank you!"));
        assert!(!is_short_filler("شكرا على المساعدة"));
        assert_eq!(clean("..."), "");
        // Real sentences that contain those words stay.
        assert_eq!(clean("شكرا على المساعدة"), "شكرا على المساعدة");
        assert_eq!(
            clean("Thank you for the report."),
            "Thank you for the report."
        );
    }

    #[test]
    fn punctuation_spacing() {
        assert_eq!(clean("Hello , world ."), "Hello, world.");
        assert_eq!(clean("شلونك ؟"), "شلونك؟");
    }

    #[test]
    fn arabic_punct_only_for_arabic() {
        assert_eq!(arabic_punctuation("شلونك, اليوم?"), "شلونك، اليوم؟");
        // Numbers keep their comma, Western or Arabic-Indic digits.
        assert_eq!(
            arabic_punctuation("السعر 1,500 دينار, زين"),
            "السعر 1,500 دينار، زين"
        );
        assert_eq!(arabic_punctuation("السعر ١,٥٠٠ دينار"), "السعر ١,٥٠٠ دينار");
        assert_eq!(
            arabic_punctuation("How are you, today?"),
            "How are you, today?"
        );
        assert!(arabic_ratio("hello") < 0.01);
        assert!(arabic_ratio("هلو") > 0.99);
        assert_eq!(arabic_ratio("123"), 0.0);
    }

    #[test]
    fn spoken_new_line() {
        assert_eq!(
            spoken_commands("first item new line second item"),
            "first item\nsecond item"
        );
        assert_eq!(
            spoken_commands("السلام عليكم. سطر جديد. شلونك"),
            "السلام عليكم.\nشلونك"
        );
        assert_eq!(spoken_commands("Hi. New paragraph. Bye"), "Hi.\n\nBye");
        // A word that merely contains the phrase is not a command.
        assert_eq!(spoken_commands("renew lineup"), "renew lineup");
        assert_eq!(spoken_commands("plain"), "plain");
    }

    #[test]
    fn finalize_pipeline() {
        assert_eq!(finalize("[BLANK_AUDIO]", true), "");
        assert_eq!(finalize(" شلونك , هسه ?", true), "شلونك، هسه؟");
        assert_eq!(finalize("one new line two", false), "one new line two");
    }
}
