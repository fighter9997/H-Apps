//! Command-line tool for testing H! Voice's speech engine without the app:
//! transcribe a file, score accuracy on a test set, and check model files.

use hvoice_core::{audio, engine, eval, models, settings::Quality};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

fn usage() -> ExitCode {
    eprintln!(
        "usage:
  hvoice-cli transcribe --model FILE [--lang auto|ar|en] [--accurate] [--no-hint] AUDIO.wav
  hvoice-cli eval --model FILE --lang LANG --manifest TSV --audio-dir DIR [--limit N] [--accurate] [--no-hint] [--out FILE.json]
  hvoice-cli hash FILE
  hvoice-cli verify FILE   (checks a downloaded model against the app's list)
  hvoice-cli models
  hvoice-cli serve --model FILE [--cpu]   (the app's engine for processors without AVX2; see hvoice_core::serve)
  hvoice-cli download MODEL_ID --dir DIR [--stall SECS]   (the app's own downloader, for tests on a bad line)"
    );
    ExitCode::from(2)
}

struct Args {
    rest: Vec<String>,
}
impl Args {
    fn value(&mut self, flag: &str) -> Option<String> {
        let i = self.rest.iter().position(|a| a == flag)?;
        self.rest.remove(i);
        if i < self.rest.len() {
            Some(self.rest.remove(i))
        } else {
            None
        }
    }
    fn flag(&mut self, flag: &str) -> bool {
        match self.rest.iter().position(|a| a == flag) {
            Some(i) => {
                self.rest.remove(i);
                true
            }
            None => false,
        }
    }
}

/// Read a WAV file and run it through the same steps the app uses on the microphone.
pub fn read_wav(path: &Path) -> Result<(Vec<f32>, f32), String> {
    let mut r = hound::WavReader::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let spec = r.spec();
    let interleaved: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => r.samples::<f32>().map(|s| s.unwrap_or(0.0)).collect(),
        hound::SampleFormat::Int => {
            let scale = (1i64 << (spec.bits_per_sample - 1)) as f32;
            r.samples::<i32>()
                .map(|s| s.unwrap_or(0) as f32 / scale)
                .collect()
        }
    };
    let secs = interleaved.len() as f32 / spec.channels as f32 / spec.sample_rate as f32;
    let prepared =
        audio::prepare_for_whisper(&interleaved, spec.channels as usize, spec.sample_rate)
            .unwrap_or_default();
    Ok((prepared, secs))
}

fn options(a: &mut Args) -> engine::Options {
    let mut o = engine::Options::default();
    if let Some(l) = a.value("--lang") {
        o.language = l;
    }
    if a.flag("--accurate") {
        o.quality = Quality::Accurate;
    }
    if a.flag("--no-hint") {
        o.iraqi_hint = false;
    }
    if let Some(v) = a.value("--vocab") {
        o.vocabulary = v;
    }
    o.spoken_commands = !a.flag("--no-commands");
    o.short_window = a.flag("--short-window");
    o.threads = a
        .value("--threads")
        .and_then(|t| t.parse().ok())
        .unwrap_or_else(|| {
            std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4)
                .min(8)
        });
    o
}

fn main() -> ExitCode {
    let mut all: Vec<String> = std::env::args().skip(1).collect();
    if all.is_empty() {
        return usage();
    }
    let cmd = all.remove(0);
    let mut a = Args { rest: all };
    match cmd.as_str() {
        "serve" => {
            let Some(model) = a.value("--model") else {
                return usage();
            };
            let gpu = !a.flag("--cpu");
            let code = hvoice_core::serve::serve(
                Path::new(&model),
                gpu,
                std::io::stdin().lock(),
                std::io::stdout().lock(),
            );
            ExitCode::from(code as u8)
        }
        "models" => {
            for m in models::MODELS {
                println!("{}\t{}\t{} MB\t{}", m.id, m.file, m.size_mb, models::url(m));
            }
            ExitCode::SUCCESS
        }
        "hash" => {
            let Some(p) = a.rest.first() else {
                return usage();
            };
            let p = PathBuf::from(p);
            match (std::fs::metadata(&p), models::sha256_file(&p)) {
                (Ok(m), Ok(h)) => {
                    println!(
                        "{}\t{}\t{}\t{}",
                        p.display(),
                        m.len(),
                        h,
                        models::looks_like_model(&p)
                    );
                    ExitCode::SUCCESS
                }
                _ => {
                    eprintln!("cannot read {}", p.display());
                    ExitCode::FAILURE
                }
            }
        }
        "verify" => {
            let Some(p) = a.rest.first() else {
                return usage();
            };
            let p = PathBuf::from(p);
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            let Some(m) = models::MODELS.iter().find(|m| m.file == name) else {
                eprintln!("{name} is not in the model list");
                return ExitCode::FAILURE;
            };
            match models::verify(&p, m) {
                Ok(()) => {
                    println!("{name}: ok (size and SHA-256 match)");
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("{name}: {e}");
                    ExitCode::FAILURE
                }
            }
        }
        "transcribe" => {
            let Some(model) = a.value("--model") else {
                return usage();
            };
            let gpu = !a.flag("--cpu");
            let o = options(&mut a);
            let Some(file) = a.rest.first().cloned() else {
                return usage();
            };
            let eng = match engine::Engine::load(Path::new(&model), gpu) {
                Ok(e) => e,
                Err(e) => {
                    eprintln!("{e}");
                    return ExitCode::FAILURE;
                }
            };
            let (samples, secs) = match read_wav(Path::new(&file)) {
                Ok(x) => x,
                Err(e) => {
                    eprintln!("{e}");
                    return ExitCode::FAILURE;
                }
            };
            match eng.transcribe(&samples, &o) {
                Ok(t) => {
                    println!(
                        "{}",
                        serde_json::json!({"text": t.text, "raw": t.raw, "language": t.language,
                            "audio_secs": secs, "elapsed_ms": t.elapsed_ms as u64,
                            "detect_ms": t.detect_ms as u64, "system": engine::system_info()})
                    );
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("{e}");
                    ExitCode::FAILURE
                }
            }
        }
        "eval" => {
            let (Some(model), Some(manifest), Some(dir)) = (
                a.value("--model"),
                a.value("--manifest"),
                a.value("--audio-dir"),
            ) else {
                return usage();
            };
            let limit: usize = a
                .value("--limit")
                .and_then(|l| l.parse().ok())
                .unwrap_or(usize::MAX);
            let out = a.value("--out");
            let gpu = !a.flag("--cpu");
            let o = options(&mut a);
            let eng = match engine::Engine::load(Path::new(&model), gpu) {
                Ok(e) => e,
                Err(e) => {
                    eprintln!("{e}");
                    return ExitCode::FAILURE;
                }
            };
            let text = std::fs::read_to_string(&manifest).unwrap_or_default();
            let mut total = eval::Counts::default();
            let mut audio_secs = 0f64;
            let mut elapsed = 0f64;
            let mut detect = 0f64;
            let mut items = Vec::new();
            let mut wrong_lang = 0usize;
            for line in text.lines().filter(|l| !l.trim().is_empty()).take(limit) {
                let Some((file, reference)) = line.split_once('\t') else {
                    continue;
                };
                let (samples, secs) = match read_wav(&Path::new(&dir).join(file)) {
                    Ok(x) => x,
                    Err(e) => {
                        eprintln!("skip: {e}");
                        continue;
                    }
                };
                let t = match eng.transcribe(&samples, &o) {
                    Ok(t) => t,
                    Err(e) => {
                        eprintln!("{file}: {e}");
                        return ExitCode::FAILURE;
                    }
                };
                let c = eval::Counts::of(reference, &t.text);
                total.add(c);
                audio_secs += secs as f64;
                elapsed += t.elapsed_ms as f64 / 1000.0;
                detect += t.detect_ms as f64 / 1000.0;
                items.push(
                    serde_json::json!({"file": file, "ref": reference, "hyp": t.text,
                    "lang": t.language, "detect": t.detect_note, "wer": c.wer(), "secs": secs,
                    "ms": t.elapsed_ms as u64}),
                );
                eprintln!(
                    "{file}\t{:.1}s\t{} ({})\tWER {:.2}\t{} ms\t{}",
                    secs,
                    t.language,
                    t.detect_note,
                    c.wer(),
                    t.elapsed_ms,
                    t.text
                );
                if let Ok(expect) = std::env::var("HVOICE_EXPECT_LANG") {
                    if t.language != expect {
                        wrong_lang += 1;
                    }
                }
            }
            let summary = serde_json::json!({
                "model": model, "language": o.language, "quality": format!("{:?}", o.quality),
                "iraqi_hint": o.iraqi_hint, "short_window": o.short_window,
                "threads": o.threads, "system": engine::system_info(),
                "clips": items.len(), "detect_secs": detect,
                "wer": total.wer(), "cer": total.cer(), "words": total.words,
                "audio_secs": audio_secs, "elapsed_secs": elapsed,
                "realtime_factor": if audio_secs > 0.0 { elapsed / audio_secs } else { 0.0 },
                "wrong_language": wrong_lang,
                "items": items,
            });
            println!(
                "clips {}  WER {:.1}%  CER {:.1}%  speed {:.2}x realtime  wrong-language {}",
                summary["clips"],
                total.wer() * 100.0,
                total.cer() * 100.0,
                summary["realtime_factor"].as_f64().unwrap_or(0.0),
                wrong_lang
            );
            if let Some(p) = out {
                let _ = std::fs::write(p, serde_json::to_vec_pretty(&summary).unwrap());
            }
            if items.is_empty() {
                eprintln!("no clips were scored");
                return ExitCode::FAILURE;
            }
            ExitCode::SUCCESS
        }
        "download" => {
            let stall = a.value("--stall").and_then(|v| v.parse().ok());
            let (Some(dir), Some(id)) = (a.value("--dir"), a.rest.first().cloned()) else {
                return usage();
            };
            let Some(m) = models::find(&id) else {
                eprintln!("{id} is not in the model list");
                return ExitCode::FAILURE;
            };
            let mut opts = hvoice_fetch::Options::default();
            if let Some(s) = stall {
                opts.stall = std::time::Duration::from_secs(s);
            }
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .expect("runtime");
            let t0 = std::time::Instant::now();
            let cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
            let r = rt.block_on(hvoice_fetch::fetch_from(
                &hvoice_fetch::url_for(m),
                PathBuf::from(dir),
                m,
                cancel,
                opts,
                move |p| {
                    // One line per update, for the test log: seconds, state, MB.
                    println!(
                        "{:7.1}s {:11} {:7.1} / {:.1} MB{}",
                        t0.elapsed().as_secs_f64(),
                        p.state,
                        p.done as f64 / 1_048_576.0,
                        p.total as f64 / 1_048_576.0,
                        p.error
                            .map(|e| format!("  ({}/{}: {e})", p.attempt, p.attempts))
                            .unwrap_or_default()
                    );
                },
            ));
            match r {
                Ok(p) => {
                    println!(
                        "done in {:.0}s: {}",
                        t0.elapsed().as_secs_f64(),
                        p.display()
                    );
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("failed after {:.0}s: {e}", t0.elapsed().as_secs_f64());
                    ExitCode::FAILURE
                }
            }
        }
        _ => usage(),
    }
}
