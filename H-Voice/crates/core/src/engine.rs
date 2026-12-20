//! Speech-to-text with whisper.cpp. Runs fully on this computer.

use crate::{audio, prompt, settings::Quality, text};
use std::path::Path;
use std::time::Instant;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("could not load the model: {0}")]
    Load(String),
    #[error("speech recognition failed: {0}")]
    Run(String),
}

#[derive(Debug, Clone)]
pub struct Options {
    /// "auto" or a language code.
    pub language: String,
    /// Languages "auto" may choose from. Empty = any language.
    pub auto_languages: Vec<String>,
    pub iraqi_hint: bool,
    pub vocabulary: String,
    pub spoken_commands: bool,
    pub quality: Quality,
    pub threads: usize,
    /// Encode only as much of Whisper's 30-second window as the clip needs.
    /// Much faster for short dictation; accuracy is checked in CI.
    pub short_window: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            language: "auto".into(),
            auto_languages: vec!["ar".into(), "en".into()],
            iraqi_hint: true,
            vocabulary: String::new(),
            spoken_commands: true,
            quality: Quality::Fast,
            threads: 4,
            short_window: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Transcript {
    /// Text ready to type.
    pub text: String,
    /// What Whisper returned before cleaning.
    pub raw: String,
    pub language: String,
    pub audio_secs: f32,
    pub elapsed_ms: u128,
    /// Time spent choosing the language (part of elapsed_ms).
    pub detect_ms: u128,
    /// How the language was chosen, e.g. "best=en ar=0.01 en=0.97" (empty
    /// when it was not detected). For diagnostics only.
    pub detect_note: String,
}

pub struct Engine {
    ctx: WhisperContext,
    pub gpu: bool,
}

/// whisper.cpp build flags (AVX2, NEON, Metal, ...), for diagnostics.
pub fn system_info() -> String {
    whisper_rs::print_system_info().trim().to_string()
}

/// Encoder context for a clip: 50 positions per second of audio, plus a
/// margin, never more than Whisper's full 1500 (30 s).
pub fn short_audio_ctx(samples16k: usize) -> i32 {
    let secs = samples16k as f32 / audio::WHISPER_RATE as f32;
    let ctx = ((secs + 1.0) * 50.0).ceil() as i32;
    let ctx = (ctx + 63) / 64 * 64;
    ctx.clamp(128, 1500)
}

static LOG_HOOK: std::sync::Once = std::sync::Once::new();

impl Engine {
    pub fn load(model: &Path, use_gpu: bool) -> Result<Engine, EngineError> {
        // Keep whisper.cpp's own console output quiet.
        LOG_HOOK.call_once(whisper_rs::install_logging_hooks);
        if !crate::models::looks_like_model(model) {
            return Err(EngineError::Load(format!(
                "{} is not a whisper model file",
                model.display()
            )));
        }
        let mut p = WhisperContextParameters::default();
        p.use_gpu(use_gpu);
        let path = model
            .to_str()
            .ok_or_else(|| EngineError::Load("model path is not valid text".into()))?;
        let ctx = WhisperContext::new_with_params(path, p)
            .map_err(|e| EngineError::Load(e.to_string()))?;
        Ok(Engine { ctx, gpu: use_gpu })
    }

    pub fn is_multilingual(&self) -> bool {
        self.ctx.is_multilingual()
    }

    /// Transcribe 16 kHz mono audio. Returns empty text for silence.
    pub fn transcribe(&self, samples16k: &[f32], o: &Options) -> Result<Transcript, EngineError> {
        let start = Instant::now();
        let audio_secs = samples16k.len() as f32 / audio::WHISPER_RATE as f32;
        let empty = |lang: &str| Transcript {
            text: String::new(),
            raw: String::new(),
            language: lang.to_string(),
            audio_secs,
            elapsed_ms: start.elapsed().as_millis(),
            detect_ms: 0,
            detect_note: String::new(),
        };
        if audio::is_silent(samples16k, audio::WHISPER_RATE) {
            return Ok(empty(&o.language));
        }
        let samples = audio::pad_to_min(samples16k.to_vec(), audio::WHISPER_RATE, 1100);
        let mut state = self
            .ctx
            .create_state()
            .map_err(|e| EngineError::Run(e.to_string()))?;
        let threads = o.threads.max(1);

        let detect_start = Instant::now();
        let mut detect_note = String::new();
        let lang = if o.language == "auto" && self.is_multilingual() {
            let (l, note) = self.pick_language(&mut state, &samples, &o.auto_languages, threads)?;
            detect_note = note;
            l
        } else if self.is_multilingual() {
            o.language.clone()
        } else {
            "en".to_string()
        };
        let detect_ms = detect_start.elapsed().as_millis();

        let strategy = match o.quality {
            Quality::Fast => SamplingStrategy::Greedy { best_of: 1 },
            Quality::Accurate => SamplingStrategy::BeamSearch {
                beam_size: 5,
                patience: -1.0,
            },
        };
        let mut params = FullParams::new(strategy);
        params.set_n_threads(threads as i32);
        params.set_translate(false);
        params.set_language(Some(&lang));
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);
        params.set_no_timestamps(true);
        params.set_suppress_blank(true);
        params.set_suppress_nst(true);
        params.set_no_context(true);
        if o.short_window {
            params.set_audio_ctx(short_audio_ctx(samples.len()));
        }
        let prompt_text = prompt::build(&lang, o.iraqi_hint, &o.vocabulary);
        if let Some(p) = &prompt_text {
            params.set_initial_prompt(p);
        }
        state
            .full(params, &samples)
            .map_err(|e| EngineError::Run(e.to_string()))?;

        let mut raw = String::new();
        for seg in state.as_iter() {
            // Skip segments Whisper itself thinks are not speech.
            if seg.no_speech_probability() > 0.8 {
                continue;
            }
            if let Ok(s) = seg.to_str_lossy() {
                raw.push_str(&s);
            }
        }
        let mut out = text::finalize(&raw, o.spoken_commands);
        if prompt::is_prompt_echo(&out, prompt_text.as_deref()) {
            out.clear();
        }
        Ok(Transcript {
            text: out,
            raw: raw.trim().to_string(),
            language: lang,
            audio_secs,
            elapsed_ms: start.elapsed().as_millis(),
            detect_ms,
            detect_note,
        })
    }

    /// Detect the spoken language, but only choose among `allowed`.
    /// Returns the choice and a short note of the scores.
    fn pick_language(
        &self,
        state: &mut whisper_rs::WhisperState,
        samples: &[f32],
        allowed: &[String],
        threads: usize,
    ) -> Result<(String, String), EngineError> {
        state
            .pcm_to_mel(samples, threads)
            .map_err(|e| EngineError::Run(e.to_string()))?;
        let (best, probs) = state
            .lang_detect(0, threads)
            .map_err(|e| EngineError::Run(e.to_string()))?;
        let best_code = whisper_rs::get_lang_str(best).unwrap_or("en").to_string();
        let mut note = format!("best={best_code}");
        if allowed.is_empty() {
            return Ok((best_code, note));
        }
        let mut choice: Option<(String, f32)> = None;
        for code in allowed {
            if let Some(id) = whisper_rs::get_lang_id(code) {
                let p = probs.get(id as usize).copied().unwrap_or(0.0);
                note.push_str(&format!(" {code}={p:.3}"));
                if choice.as_ref().map(|(_, top)| p > *top).unwrap_or(true) {
                    choice = Some((code.clone(), p));
                }
            }
        }
        let choice = match choice {
            // Whisper's own pick wins when it is one of the allowed languages.
            _ if allowed.contains(&best_code) => best_code,
            Some((c, _)) => c,
            None => allowed[0].clone(),
        };
        Ok((choice, note))
    }
}

#[cfg(test)]
mod tests {
    use super::short_audio_ctx;

    #[test]
    fn short_window_grows_with_audio_and_stops_at_full() {
        let r = crate::audio::WHISPER_RATE as usize;
        let a = short_audio_ctx(r * 2);
        let b = short_audio_ctx(r * 10);
        assert!(a >= 150 && a % 64 == 0, "{a}");
        assert!(b > a && b >= 550);
        assert_eq!(short_audio_ctx(r * 40), 1500);
        assert_eq!(short_audio_ctx(0), 128);
    }
}
