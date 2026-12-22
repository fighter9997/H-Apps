//! Checks the built app can run on its own, used by CI on each OS.
//! Results are written as JSON to the file given with `--out`, because the
//! Windows app has no console to print to.

use crate::output::{self, ClipboardKeeper};
use crate::recorder::{self, Recorder};
use hvoice_core::engine::{Engine, Options};
use hvoice_core::serve::Remote;
use hvoice_core::settings::{Output, Settings};
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

fn arg(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1).cloned())
}

/// True when this CPU can run the speech engine as built.
pub fn cpu_supported() -> bool {
    // Lets the smoke tests take the path of a processor without AVX2.
    if std::env::var_os("H_VOICE_TEST_OLD_CPU").is_some() {
        return false;
    }
    #[cfg(target_arch = "x86_64")]
    {
        // The release build is compiled for these (GGML_NATIVE=OFF defaults).
        std::arch::is_x86_feature_detected!("avx")
            && std::arch::is_x86_feature_detected!("avx2")
            && std::arch::is_x86_feature_detected!("fma")
            && std::arch::is_x86_feature_detected!("f16c")
            && std::arch::is_x86_feature_detected!("bmi2")
    }
    #[cfg(not(target_arch = "x86_64"))]
    {
        true
    }
}

fn read_wav(p: &Path) -> Result<(Vec<f32>, u16, u32), String> {
    let mut r = hound::WavReader::open(p).map_err(|e| e.to_string())?;
    let s = r.spec();
    let v: Vec<f32> = match s.sample_format {
        hound::SampleFormat::Float => r.samples::<f32>().map(|x| x.unwrap_or(0.0)).collect(),
        hound::SampleFormat::Int => {
            let sc = (1i64 << (s.bits_per_sample - 1)) as f32;
            r.samples::<i32>()
                .map(|x| x.unwrap_or(0) as f32 / sc)
                .collect()
        }
    };
    Ok((v, s.channels, s.sample_rate))
}

fn transcribe(args: &[String]) -> Result<Value, String> {
    let model = arg(args, "--model").ok_or("--model missing")?;
    let wav = arg(args, "--wav").ok_or("--wav missing")?;
    let mut s = Settings::default();
    if let Some(l) = arg(args, "--lang") {
        s.language = l;
    }
    let mut o: Options = crate::options_from(&s);
    // The app's default unless a test asks for one window size.
    if args.iter().any(|a| a == "--full-window") {
        o.short_window = false;
    } else if args.iter().any(|a| a == "--short-window") {
        o.short_window = true;
    }
    let (v, ch, rate) = read_wav(Path::new(&wav))?;
    let samples = hvoice_core::audio::prepare_for_whisper(&v, ch as usize, rate)
        .ok_or("no speech in file")?;
    let t0 = std::time::Instant::now();
    if !cpu_supported() {
        // The same path the app takes on a processor without AVX2.
        let exe = crate::compat_engine().ok_or("cpu not supported")?;
        let r = Remote::start(&exe, Path::new(&model)).map_err(|e| e.to_string())?;
        let load_ms = t0.elapsed().as_millis() as u64;
        let t = r.transcribe(&samples, &o).map_err(|e| e.to_string())?;
        return Ok(
            json!({"text": t.text, "language": t.language, "load_ms": load_ms,
            "elapsed_ms": t.elapsed_ms as u64, "detect_ms": t.detect_ms as u64, "detect": t.detect_note,
            "audio_secs": t.audio_secs, "gpu": false, "threads": o.threads,
            "engine": "any processor (separate process)", "system": r.system}),
        );
    }
    let gpu = !args.iter().any(|a| a == "--cpu");
    let e = Engine::load(Path::new(&model), gpu).map_err(|e| e.to_string())?;
    let load_ms = t0.elapsed().as_millis() as u64;
    let t = e.transcribe(&samples, &o).map_err(|e| e.to_string())?;
    Ok(
        json!({"text": t.text, "language": t.language, "load_ms": load_ms,
        "elapsed_ms": t.elapsed_ms as u64, "detect_ms": t.detect_ms as u64, "detect": t.detect_note,
        "audio_secs": t.audio_secs, "gpu": gpu, "threads": o.threads,
        "engine": "built in", "system": hvoice_core::engine::system_info()}),
    )
}

/// Load a model and exit. The app runs this in a separate process before
/// loading a model itself, so a broken file can never crash the app.
fn load(args: &[String]) -> Result<Value, String> {
    if !cpu_supported() {
        return Err("cpu not supported".into());
    }
    let model = arg(args, "--model").ok_or("--model missing")?;
    let gpu = !args.iter().any(|a| a == "--cpu");
    let e = Engine::load(Path::new(&model), gpu).map_err(|e| e.to_string())?;
    // A tiny run proves the model works, not just that it opens.
    let silence_with_tone: Vec<f32> = (0..16_000 * 2)
        .map(|i| 0.2 * (i as f32 * 0.07).sin())
        .collect();
    e.transcribe(&silence_with_tone, &Options::default())
        .map_err(|e| e.to_string())?;
    Ok(json!({"loaded": true, "gpu": gpu}))
}

fn paste(args: &[String]) -> Result<Value, String> {
    let text = arg(args, "--text").ok_or("--text missing")?;
    let how = match arg(args, "--how").as_deref() {
        Some("type") => Output::Type,
        Some("clipboard") => Output::Clipboard,
        _ => Output::Paste,
    };
    let delay: u64 = arg(args, "--delay-ms")
        .and_then(|d| d.parse().ok())
        .unwrap_or(1500);
    std::thread::sleep(Duration::from_millis(delay));
    let cb = ClipboardKeeper::new();
    // --restore puts the old clipboard text back afterwards, as the app does by default.
    let restore = args.iter().any(|a| a == "--restore");
    let (r, put_back) = output::deliver(&text, how, restore, &cb)?;
    if let Some(ticket) = put_back {
        std::thread::sleep(output::PUT_BACK_AFTER);
        cb.put_back_after_paste(ticket);
    }
    // Keep owning the clipboard a moment so the receiving app can read it.
    std::thread::sleep(Duration::from_millis(1500));
    Ok(json!({"delivered": r, "clipboard": cb.get()}))
}

fn record(args: &[String]) -> Result<Value, String> {
    let secs: f32 = arg(args, "--secs")
        .and_then(|s| s.parse().ok())
        .unwrap_or(3.0);
    let rec = Recorder::spawn();
    let t0 = std::time::Instant::now();
    rec.start(arg(args, "--device"))?;
    let start_ms = t0.elapsed().as_millis() as u64;
    std::thread::sleep(Duration::from_secs_f32(secs));
    let r = rec.stop().ok_or("nothing recorded")?;
    let mono = hvoice_core::audio::to_mono(&r.samples, r.channels as usize);
    if let Some(out) = arg(args, "--wav-out") {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: r.rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut w = hound::WavWriter::create(out, spec).map_err(|e| e.to_string())?;
        for s in &mono {
            w.write_sample((s.clamp(-1.0, 1.0) * 32767.0) as i16)
                .map_err(|e| e.to_string())?;
        }
        w.finalize().map_err(|e| e.to_string())?;
    }
    Ok(
        json!({"rate": r.rate, "channels": r.channels, "samples": mono.len(), "start_ms": start_ms,
        "captured_secs": mono.len() as f32 / r.rate as f32,
        "rms": hvoice_core::audio::rms(&mono), "peak": hvoice_core::audio::peak(&mono)}),
    )
}

fn info() -> Result<Value, String> {
    Ok(
        json!({"version": env!("CARGO_PKG_VERSION"), "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH, "cpu_supported": cpu_supported(),
        "compat_engine": crate::compat_engine().map(|p| p.display().to_string()),
        "devices": recorder::input_devices(),
        "system": hvoice_core::engine::system_info()}),
    )
}

pub fn run(args: &[String]) -> i32 {
    // An AppImage starts us inside its own folder. Go back to where the user
    // was (OWD, or the shell's PWD) so relative paths keep working.
    if std::env::var_os("APPDIR").is_some() {
        if let Some(dir) = std::env::var_os("OWD").or_else(|| std::env::var_os("PWD")) {
            let _ = std::env::set_current_dir(dir);
        }
    }
    let Some(kind) = args.first() else { return 2 };
    let rest = &args[1..];
    let res = match kind.as_str() {
        "transcribe" => transcribe(rest),
        "load" => load(rest),
        "paste" => paste(rest),
        "record" => record(rest),
        "info" => info(),
        _ => Err(format!("unknown self-test {kind}")),
    };
    let (code, v) = match res {
        Ok(v) => (0, json!({"ok": true, "result": v})),
        Err(e) => (1, json!({"ok": false, "error": e})),
    };
    let s = serde_json::to_string_pretty(&v).unwrap();
    match arg(rest, "--out") {
        Some(p) => {
            if let Err(e) = std::fs::write(&p, &s) {
                eprintln!("could not write {p}: {e}");
                return 3;
            }
        }
        None => println!("{s}"),
    }
    code
}
