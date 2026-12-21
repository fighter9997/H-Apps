//! Word and character error rate, used by the accuracy tests.
//! Arabic text is normalised first (no diacritics, one form of alef, etc.)
//! so we measure recognition, not spelling style.

pub fn normalize(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        let c = match c {
            // diacritics, tatweel, Quranic marks
            '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{0640}' | '\u{06D6}'..='\u{06ED}' => continue,
            'أ' | 'إ' | 'آ' | 'ٱ' => 'ا',
            'ى' => 'ي',
            'ة' => 'ه',
            'ؤ' => 'و',
            'ئ' => 'ي',
            'گ' => 'ك',
            'ڤ' => 'ف',
            'پ' => 'ب',
            'چ' => 'ج',
            '٠'..='٩' => char::from_digit(c as u32 - '٠' as u32, 10).unwrap(),
            '۰'..='۹' => char::from_digit(c as u32 - '۰' as u32, 10).unwrap(),
            c if c.is_alphanumeric() => c,
            _ => ' ',
        };
        out.extend(c.to_lowercase());
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn edit_distance<T: PartialEq>(a: &[T], b: &[T]) -> usize {
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    let mut cur = vec![0usize; b.len() + 1];
    for i in 1..=a.len() {
        cur[0] = i;
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            cur[j] = (prev[j] + 1).min(cur[j - 1] + 1).min(prev[j - 1] + cost);
        }
        std::mem::swap(&mut prev, &mut cur);
    }
    prev[b.len()]
}

/// Errors and reference length, so many clips can be added up.
#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct Counts {
    pub word_errors: usize,
    pub words: usize,
    pub char_errors: usize,
    pub chars: usize,
}

impl Counts {
    pub fn of(reference: &str, hypothesis: &str) -> Counts {
        let r = normalize(reference);
        let h = normalize(hypothesis);
        let rw: Vec<&str> = r.split_whitespace().collect();
        let hw: Vec<&str> = h.split_whitespace().collect();
        let rc: Vec<char> = r.chars().filter(|c| !c.is_whitespace()).collect();
        let hc: Vec<char> = h.chars().filter(|c| !c.is_whitespace()).collect();
        Counts {
            word_errors: edit_distance(&rw, &hw),
            words: rw.len(),
            char_errors: edit_distance(&rc, &hc),
            chars: rc.len(),
        }
    }
    pub fn add(&mut self, o: Counts) {
        self.word_errors += o.word_errors;
        self.words += o.words;
        self.char_errors += o.char_errors;
        self.chars += o.chars;
    }
    pub fn wer(&self) -> f64 {
        if self.words == 0 {
            0.0
        } else {
            self.word_errors as f64 / self.words as f64
        }
    }
    pub fn cer(&self) -> f64 {
        if self.chars == 0 {
            0.0
        } else {
            self.char_errors as f64 / self.chars as f64
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_arabic() {
        assert_eq!(normalize("مَدْرَسَةٌ"), "مدرسه");
        assert_eq!(normalize("إلى أين؟"), "الي اين");
        assert_eq!(normalize("أگلك ٣ مرات"), "اكلك 3 مرات");
        assert_eq!(normalize("Hello, WORLD!"), "hello world");
    }

    #[test]
    fn error_rates() {
        let c = Counts::of("the cat sat on the mat", "the cat sat on mat");
        assert_eq!(c.word_errors, 1);
        assert_eq!(c.words, 6);
        assert!((c.wer() - 1.0 / 6.0).abs() < 1e-9);
        let same = Counts::of("شلونك اليوم", "شلونك اليوم؟");
        assert_eq!(same.word_errors, 0);
        assert_eq!(same.cer(), 0.0);
        let mut t = Counts::default();
        t.add(c);
        t.add(same);
        assert_eq!(t.words, 8);
        assert_eq!(Counts::default().wer(), 0.0);
        let all_wrong = Counts::of("a b", "c d e");
        assert_eq!(all_wrong.word_errors, 3);
    }
}
