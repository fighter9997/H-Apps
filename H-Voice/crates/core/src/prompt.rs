//! The "initial prompt" Whisper reads before listening. It nudges spelling
//! and style; it is never typed out itself.

/// Everyday Iraqi words, written the way Iraqis write them, so Whisper leans
/// toward dialect spelling (شلونك, هسه, ماكو) instead of formal Arabic.
pub const IRAQI_HINT: &str =
    "هلو شلونك؟ شكو ماكو؟ هسه راح أگلك، اكو شغلة لازم نسويها. زين، تمام، ماكو مشكلة.";

/// Build the prompt for a recording in `lang` ("ar", "en", ...).
/// Returns `None` when there is nothing useful to add.
pub fn build(lang: &str, iraqi_hint: bool, vocabulary: &str) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    if lang == "ar" && iraqi_hint {
        parts.push(IRAQI_HINT.to_string());
    }
    let words: Vec<&str> = vocabulary
        .split([',', '،', '\n'])
        .map(str::trim)
        .filter(|w| !w.is_empty())
        .take(40)
        .collect();
    if !words.is_empty() {
        let sep = if lang == "ar" { "، " } else { ", " };
        parts.push(words.join(sep));
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" "))
    }
}

/// Whisper sometimes repeats its prompt back when the speech is very short.
/// Drop the result only if it copies most of the prompt; short real phrases
/// that happen to appear in the prompt (like "شكو ماكو") are kept.
pub fn is_prompt_echo(text: &str, prompt: Option<&str>) -> bool {
    let Some(p) = prompt else { return false };
    let norm = |s: &str| -> String { s.chars().filter(|c| c.is_alphanumeric()).collect() };
    let t = norm(text);
    let p = norm(p);
    let tl = t.chars().count();
    tl >= 6 && tl * 2 >= p.chars().count() && p.contains(&t)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_prompts() {
        assert_eq!(build("en", true, ""), None);
        assert_eq!(build("ar", false, ""), None);
        assert_eq!(build("ar", true, "").as_deref(), Some(IRAQI_HINT));
        assert_eq!(
            build("en", false, "Plainsy, H!,  ,Hussien").as_deref(),
            Some("Plainsy, H!, Hussien")
        );
        let p = build("ar", true, "بلانسي، كربلاء").unwrap();
        assert!(p.starts_with(IRAQI_HINT) && p.ends_with("بلانسي، كربلاء"));
    }

    #[test]
    fn detects_echo() {
        let p = Some(IRAQI_HINT);
        assert!(is_prompt_echo(IRAQI_HINT, p));
        assert!(is_prompt_echo(
            "شكو ماكو؟ هسه راح أگلك، اكو شغلة لازم نسويها.",
            p
        ));
        assert!(
            !is_prompt_echo("شكو ماكو؟", p),
            "a real short phrase is kept"
        );
        assert!(!is_prompt_echo("اريد اروح للسوق", p));
        assert!(!is_prompt_echo("زين", p), "too short to call an echo");
        assert!(!is_prompt_echo("anything", None));
    }
}
