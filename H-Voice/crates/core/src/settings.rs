//! User settings, saved as JSON in the app's config folder.
//! Every field has a default, so an old or partly broken file still loads.

use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// Hold the shortcut while speaking, let go to type.
    Hold,
    /// Press once to start, press again to stop.
    Toggle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Output {
    /// Put the text in the clipboard and paste it into the app you are in.
    Paste,
    /// Only copy it; you paste it yourself.
    Clipboard,
    /// Type it letter by letter, for apps that block pasting.
    Type,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Quality {
    /// Greedy decoding: quickest.
    Fast,
    /// Beam search (5): a bit more accurate, slower.
    Accurate,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// "auto" picks between the languages in `auto_languages`; or a fixed code like "ar".
    pub language: String,
    /// Languages "auto" chooses between. Keeping this short stops Whisper
    /// mistaking Iraqi Arabic for Persian or Urdu.
    pub auto_languages: Vec<String>,
    pub model: String,
    /// Path to a model file the user picked instead of a downloaded one.
    pub custom_model_path: Option<String>,
    pub shortcut: String,
    pub mode: Mode,
    pub output: Output,
    /// Put back what was in the clipboard after pasting.
    pub restore_clipboard: bool,
    /// Hint Whisper with everyday Iraqi words when the language is Arabic.
    pub iraqi_hint: bool,
    /// Names and words the user wants spelled right (comma separated).
    pub vocabulary: String,
    /// Turn "new line" / "سطر جديد" into a line break.
    pub spoken_commands: bool,
    pub quality: Quality,
    /// Stop recording after this many seconds.
    pub max_seconds: u32,
    /// 0 = choose automatically.
    pub threads: u32,
    pub use_gpu: bool,
    pub ui_language: String,
    /// Small "listening" bar at the bottom of the screen while recording.
    pub show_overlay: bool,
    pub keep_history: bool,
    pub launch_at_login: bool,
    pub input_device: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            language: "auto".into(),
            auto_languages: vec!["ar".into(), "en".into()],
            model: crate::models::DEFAULT_MODEL.into(),
            custom_model_path: None,
            shortcut: default_shortcut().into(),
            mode: Mode::Hold,
            output: Output::Paste,
            restore_clipboard: true,
            iraqi_hint: true,
            vocabulary: String::new(),
            spoken_commands: true,
            quality: Quality::Fast,
            max_seconds: 120,
            threads: 0,
            use_gpu: true,
            ui_language: "ar".into(),
            show_overlay: true,
            keep_history: true,
            launch_at_login: false,
            input_device: None,
        }
    }
}

/// The Esc shortcuts that cancel a recording: plain Esc, and Esc with the
/// dictation shortcut's modifiers, because while the shortcut is still held
/// the system sees "Ctrl+Shift+Esc", which a plain Esc shortcut does not catch.
pub fn cancel_shortcuts(shortcut: &str) -> Vec<String> {
    let mut out = vec!["Escape".to_string()];
    if let Some((mods, _key)) = shortcut.trim().rsplit_once('+') {
        let mods = mods.trim();
        if !mods.is_empty() {
            out.push(format!("{mods}+Escape"));
        }
    }
    out
}

pub fn default_shortcut() -> &'static str {
    if cfg!(target_os = "macos") {
        "Alt+Space"
    } else {
        "Ctrl+Shift+Space"
    }
}

pub const SUPPORTED_LANGUAGES: &[(&str, &str, &str)] = &[
    ("auto", "تلقائي", "Automatic"),
    ("ar", "العربي", "Arabic"),
    ("en", "الإنكليزي", "English"),
    ("ku", "الكردي", "Kurdish"),
    ("fa", "الفارسي", "Persian"),
    ("tr", "التركي", "Turkish"),
    ("fr", "الفرنسي", "French"),
    ("de", "الألماني", "German"),
];

impl Settings {
    /// Fix values that would break the app (an empty language list, a zero
    /// time limit) instead of refusing to start.
    pub fn sanitized(mut self) -> Self {
        let codes: Vec<&str> = SUPPORTED_LANGUAGES.iter().map(|l| l.0).collect();
        if !codes.contains(&self.language.as_str()) {
            self.language = "auto".into();
        }
        self.auto_languages
            .retain(|l| l != "auto" && codes.contains(&l.as_str()));
        self.auto_languages.dedup();
        if self.auto_languages.is_empty() {
            self.auto_languages = vec!["ar".into(), "en".into()];
        }
        if crate::models::find(&self.model).is_none() && self.custom_model_path.is_none() {
            self.model = crate::models::DEFAULT_MODEL.into();
        }
        self.max_seconds = self.max_seconds.clamp(5, 600);
        self.threads = self.threads.min(64);
        if self.shortcut.trim().is_empty() {
            self.shortcut = default_shortcut().into();
        }
        if self.ui_language != "ar" && self.ui_language != "en" {
            self.ui_language = "ar".into();
        }
        self.vocabulary = self.vocabulary.chars().take(500).collect();
        self
    }

    pub fn load(path: &Path) -> Settings {
        match std::fs::read_to_string(path) {
            Ok(s) => serde_json::from_str::<Settings>(&s)
                .unwrap_or_default()
                .sanitized(),
            Err(_) => Settings::default(),
        }
    }

    /// Write to a temp file first and rename, so a crash never leaves half a file.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(
            &tmp,
            serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?,
        )?;
        std::fs::rename(&tmp, path)
    }

    pub fn thread_count(&self) -> usize {
        if self.threads > 0 {
            return self.threads as usize;
        }
        let n = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        n.clamp(1, 8)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn esc_also_works_while_the_shortcut_is_held() {
        assert_eq!(
            cancel_shortcuts("Ctrl+Shift+Space"),
            vec!["Escape", "Ctrl+Shift+Escape"]
        );
        assert_eq!(cancel_shortcuts("Alt+Space"), vec!["Escape", "Alt+Escape"]);
        assert_eq!(cancel_shortcuts("F9"), vec!["Escape"]);
    }

    use super::*;

    #[test]
    fn defaults_are_sane() {
        let s = Settings::default();
        assert_eq!(s.language, "auto");
        assert_eq!(s.auto_languages, vec!["ar", "en"]);
        assert_eq!(s.mode, Mode::Hold);
        assert_eq!(s.clone().sanitized(), s);
        assert!(s.thread_count() >= 1 && s.thread_count() <= 8);
    }

    #[test]
    fn partial_and_unknown_json_loads() {
        let s: Settings = serde_json::from_str(r#"{"mode":"toggle","future_field":1}"#).unwrap();
        assert_eq!(s.mode, Mode::Toggle);
        assert_eq!(s.language, "auto");
    }

    #[test]
    fn broken_file_falls_back() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("settings.json");
        std::fs::write(&p, "{not json").unwrap();
        assert_eq!(Settings::load(&p), Settings::default());
        assert_eq!(
            Settings::load(&dir.path().join("missing.json")),
            Settings::default()
        );
    }

    #[test]
    fn save_and_load_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("sub").join("settings.json");
        let s = Settings {
            language: "ar".into(),
            vocabulary: "H!, Plainsy, بلانسي".into(),
            mode: Mode::Toggle,
            output: Output::Clipboard,
            ..Settings::default()
        };
        s.save(&p).unwrap();
        assert_eq!(Settings::load(&p), s);
        assert!(!p.with_extension("json.tmp").exists());
    }

    #[test]
    fn sanitize_fixes_bad_values() {
        let s = Settings {
            language: "xx".into(),
            auto_languages: vec!["auto".into(), "zz".into()],
            model: "missing".into(),
            max_seconds: 0,
            shortcut: "  ".into(),
            ui_language: "fr".into(),
            vocabulary: "a".repeat(2000),
            ..Settings::default()
        }
        .sanitized();
        assert_eq!(s.language, "auto");
        assert_eq!(s.auto_languages, vec!["ar", "en"]);
        assert_eq!(s.model, crate::models::DEFAULT_MODEL);
        assert_eq!(s.max_seconds, 5);
        assert_eq!(s.shortcut, default_shortcut());
        assert_eq!(s.ui_language, "ar");
        assert_eq!(s.vocabulary.chars().count(), 500);
    }
}
