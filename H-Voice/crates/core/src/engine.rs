//! Speech-to-text with whisper.cpp. Runs fully on this computer.

use crate::{audio, prompt, settings::Quality, text};
use std::path::Path;
use std::time::Instant;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

/// A spoken "شكرا" has about half a second of voice; noise has much less.
const MIN_VOICE_FOR_FILLER_MS: u32 = 240;
/// Longest piece of a long dictation that Whisper hears in one go (its window is 30 s).
const LONG_PIECE_SECS: f32 = 25.0;
/// Pieces up to this long are decoded without timestamps.
const NO_TIMESTAMPS_UP_TO_SECS: usize = 12;

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("could not load the model: {0}")]
    Load(String),
    #[error("speech recognition failed: {0}")]
    Run(String),
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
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

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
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
    /// Language of the last clip, tried first next time.
    last_lang: std::sync::Mutex<Option<String>>,
    /// large-v3 family (32 encoder layers). These break with a shortened
    /// encoder window, so they always get the full one.
    large: bool,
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

/// Token limit for one 30-second window of a clip this long.
pub fn max_tokens(samples16k: usize) -> i32 {
    let secs = (samples16k as f32 / audio::WHISPER_RATE as f32).min(30.0);
    ((secs * 12.0) as i32 + 24).clamp(32, 400)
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
        let large = ctx.model_n_audio_layer() >= 32;
        Ok(Engine {
            ctx,
            gpu: use_gpu,
            last_lang: std::sync::Mutex::new(None),
            large,
        })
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
        let mut state = self
            .ctx
            .create_state()
            .map_err(|e| EngineError::Run(e.to_string()))?;
        let threads = o.threads.max(1);
        // Whisper hears 30 seconds at a time. A long dictation is cut at its
        // pauses into pieces shorter than that, and each piece is heard on its
        // own; in one go, whole stretches of a two-minute dictation were lost.
        let pieces = audio::split_long(samples16k, audio::WHISPER_RATE, LONG_PIECE_SECS);
        let mut lang: Option<String> = None;
        let (mut raws, mut outs) = (Vec::new(), Vec::new());
        let (mut detect_ms, mut detect_note) = (0, String::new());
        for piece in pieces {
            let samples = audio::pad_to_min(piece.to_vec(), audio::WHISPER_RATE, 1100);
            let (l, raw, out) = match &lang {
                // Later pieces keep the language of the first one.
                Some(l) => {
                    let (raw, out) = self.decode(&mut state, &samples, l, o, threads)?;
                    (l.clone(), raw, out)
                }
                None => {
                    let (l, raw, out, ms, note) =
                        self.first_piece(&mut state, &samples, o, threads)?;
                    detect_ms = ms;
                    detect_note = note;
                    (l, raw, out)
                }
            };
            if std::env::var_os("H_VOICE_DEBUG_PIECES").is_some() {
                eprintln!(
                    "piece {} at {:.1} s, {:.1} s long, {l}: {raw}",
                    raws.len() + 1,
                    (piece.as_ptr() as usize - samples16k.as_ptr() as usize) as f32
                        / 4.0
                        / audio::WHISPER_RATE as f32,
                    piece.len() as f32 / audio::WHISPER_RATE as f32
                );
            }
            lang = Some(l);
            raws.push(raw);
            if !out.is_empty() {
                outs.push(out);
            }
        }
        let lang = lang.unwrap_or_else(|| o.language.clone());
        let raw = raws.join(" ").trim().to_string();
        let out = outs.join(" ");
        Ok(Transcript {
            text: out,
            raw,
            language: lang,
            audio_secs,
            elapsed_ms: start.elapsed().as_millis(),
            detect_ms,
            detect_note,
        })
    }

    /// The first piece: picks the language (for "auto") and hears it.
    /// Returns (language, raw, cleaned, detection ms, detection note).
    fn first_piece(
        &self,
        state: &mut whisper_rs::WhisperState,
        samples: &[f32],
        o: &Options,
        threads: usize,
    ) -> Result<(String, String, String, u128, String), EngineError> {
        let mut detect_note = String::new();
        let mut detect_ms = 0;
        let auto = o.language == "auto" && self.is_multilingual();
        let (lang, raw, out) = if auto {
            // Decode in the likely language first, then read the language
            // from the same encoder pass. Only if it was the wrong guess do
            // we decode again, so the usual cost is one pass, not two.
            let guess = self
                .last_lang
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .filter(|g| o.auto_languages.is_empty() || o.auto_languages.contains(g))
                .or_else(|| o.auto_languages.first().cloned())
                .unwrap_or_else(|| "en".into());
            let first = self.decode(state, samples, &guess, o, threads)?;
            let t = Instant::now();
            let (picked, note) = match self.language_of_last_pass(state, &o.auto_languages, threads)
            {
                Ok(x) => x,
                // Fall back to Whisper's own (slower) detection.
                Err(_) => self.pick_language(state, samples, &o.auto_languages, threads)?,
            };
            detect_ms = t.elapsed().as_millis();
            detect_note = format!("guess={guess} {note}");
            if let Ok(mut g) = self.last_lang.lock() {
                *g = Some(picked.clone());
            }
            if picked == guess {
                (guess, first.0, first.1)
            } else {
                let again = self.decode(state, samples, &picked, o, threads)?;
                (picked, again.0, again.1)
            }
        } else {
            let lang = if self.is_multilingual() {
                o.language.clone()
            } else {
                "en".to_string()
            };
            let (raw, out) = self.decode(state, samples, &lang, o, threads)?;
            (lang, raw, out)
        };

        Ok((lang, raw, out, detect_ms, detect_note))
    }

    /// Run Whisper in `lang`; returns (raw text, cleaned text).
    fn decode(
        &self,
        state: &mut whisper_rs::WhisperState,
        samples: &[f32],
        lang: &str,
        o: &Options,
        threads: usize,
    ) -> Result<(String, String), EngineError> {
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
        params.set_language(Some(lang));
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);
        // Short dictation: one stretch of text, no timestamps (faster). A long
        // piece is decoded with them, as Whisper was trained for longer audio:
        // without them it dropped whole sentences, the first one too.
        params.set_no_timestamps(
            samples.len() <= audio::WHISPER_RATE as usize * NO_TIMESTAMPS_UP_TO_SECS,
        );
        params.set_suppress_blank(true);
        params.set_suppress_nst(true);
        params.set_no_context(true);
        if o.short_window && !self.large {
            params.set_audio_ctx(short_audio_ctx(samples.len()));
        }
        // Room for fast speech (Arabic takes more tokens per word), but not
        // for a runaway loop.
        params.set_max_tokens(max_tokens(samples.len()));
        let prompt_text = prompt::build(lang, o.iraqi_hint, &o.vocabulary);
        if let Some(p) = &prompt_text {
            params.set_initial_prompt(p);
        }
        state
            .full(params, samples)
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
        // "شكرا" or "thank you" with hardly any voice in the clip is Whisper
        // inventing it on noise; said for real it has a voice behind it.
        if text::is_short_filler(&out)
            && audio::voiced_ms(samples, audio::WHISPER_RATE) < MIN_VOICE_FOR_FILLER_MS
        {
            out.clear();
        }
        Ok((raw.trim().to_string(), out))
    }

    /// Language scores from the encoder pass the last decode left in `state`:
    /// the same first step Whisper's own detection takes, without encoding
    /// the audio a second time. Only chooses among `allowed` (any if empty).
    fn language_of_last_pass(
        &self,
        state: &mut whisper_rs::WhisperState,
        allowed: &[String],
        threads: usize,
    ) -> Result<(String, String), EngineError> {
        let sot = self.ctx.token_sot();
        state
            .decode(&[sot], 0, threads)
            .map_err(|e| EngineError::Run(e.to_string()))?;
        let logits = state
            .get_logits()
            .map_err(|e| EngineError::Run(e.to_string()))?;
        let max_id = whisper_rs::get_lang_max_id();
        let mut scores: Vec<(i32, f32)> = (0..=max_id)
            .filter_map(|id| {
                let tok = self.ctx.token_lang(id);
                logits.get(tok as usize).map(|l| (id, *l))
            })
            .collect();
        if scores.is_empty() {
            return Err(EngineError::Run("no language scores".into()));
        }
        // Softmax over all languages, like Whisper's detection.
        let top = scores.iter().map(|s| s.1).fold(f32::MIN, f32::max);
        let sum: f32 = scores.iter().map(|s| (s.1 - top).exp()).sum();
        for s in scores.iter_mut() {
            s.1 = (s.1 - top).exp() / sum;
        }
        let (best_id, _) =
            scores
                .iter()
                .copied()
                .fold((0, f32::MIN), |a, b| if b.1 > a.1 { b } else { a });
        let best = whisper_rs::get_lang_str(best_id)
            .unwrap_or("en")
            .to_string();
        let prob = |code: &str| {
            whisper_rs::get_lang_id(code)
                .and_then(|id| scores.iter().find(|s| s.0 == id))
                .map(|s| s.1)
                .unwrap_or(0.0)
        };
        let mut note = format!("best={best}");
        if allowed.is_empty() || allowed.contains(&best) {
            for code in allowed {
                note.push_str(&format!(" {code}={:.3}", prob(code)));
            }
            return Ok((best, note));
        }
        let mut choice = allowed[0].clone();
        let mut top = f32::MIN;
        for code in allowed {
            let p = prob(code);
            note.push_str(&format!(" {code}={p:.3}"));
            if p > top {
                top = p;
                choice = code.clone();
            }
        }
        Ok((choice, note))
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

    #[test]
    fn token_limit_grows_with_audio() {
        let r = crate::audio::WHISPER_RATE as usize;
        assert_eq!(super::max_tokens(r * 3), 60);
        assert_eq!(super::max_tokens(r * 30), 384);
        assert_eq!(super::max_tokens(r * 90), 384);
        assert_eq!(super::max_tokens(0), 32);
    }
}
