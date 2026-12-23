//! H! Voice desktop app: hold a shortcut, speak, and the text is typed into
//! whatever app you are using. Speech never leaves the computer.

mod download;
mod output;
mod recorder;
pub mod selftest;

use hvoice_core::engine::{Engine, EngineError, Options, Transcript};
use hvoice_core::models::{self, ModelInfo};
use hvoice_core::serve::Remote;
use hvoice_core::session::{self, Action, Event, Phase};
use hvoice_core::settings::{Mode, Settings};
use output::ClipboardKeeper;
use recorder::Recorder;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const HISTORY_MAX: usize = 50;

#[derive(Clone, Serialize, serde::Deserialize)]
pub struct HistoryItem {
    pub text: String,
    pub at: u64,
    pub language: String,
    pub secs: f32,
}

pub struct Paths {
    pub settings: PathBuf,
    pub models: PathBuf,
    pub history: PathBuf,
}

/// A model file as (path, size, last modified).
type ModelKey = (PathBuf, u64, Option<std::time::SystemTime>);

/// The speech engine: inside the app, or, on processors without AVX2, the
/// copy built for any processor running as a child (see hvoice_core::serve).
pub enum Speech {
    Local(Engine),
    Child(Remote),
}

impl Speech {
    fn transcribe(&self, samples: &[f32], o: &Options) -> Result<Transcript, EngineError> {
        match self {
            Speech::Local(e) => e.transcribe(samples, o),
            Speech::Child(r) => r.transcribe(samples, o),
        }
    }
    fn usable(&self) -> bool {
        match self {
            Speech::Local(_) => true,
            Speech::Child(r) => r.alive(),
        }
    }
}

/// The engine built for any processor, shipped next to the app on Windows
/// and Linux. None when this build has no such file.
pub fn compat_engine() -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let p = dir.join(format!("hvoice-engine{}", std::env::consts::EXE_SUFFIX));
    p.is_file().then_some(p)
}

/// True when this computer can run speech recognition, one way or the other.
pub fn speech_possible() -> bool {
    selftest::cpu_supported() || compat_engine().is_some()
}

pub struct AppState {
    settings: Mutex<Settings>,
    phase: Mutex<Phase>,
    pressed_at: Mutex<Option<Instant>>,
    session_id: AtomicU64,
    recorder: Recorder,
    engine: Mutex<Option<(PathBuf, bool, Arc<Speech>)>>,
    clipboard: ClipboardKeeper,
    history: Mutex<Vec<HistoryItem>>,
    paths: Paths,
    download_cancel: Mutex<Option<Arc<AtomicBool>>>,
    /// The model being downloaded. The window can be reloaded mid-download
    /// (F5, or a WebView2 restart); it asks for this to show the download
    /// again, and a second download of the same file is refused.
    download_running: Mutex<Option<String>>,
    /// The microphones last listed. On a Mac the first listing waits until the
    /// person answers macOS's microphone question; the window must not wait
    /// with it (it stayed blank behind the question), so it gets this list
    /// and a "devices" event when the new one is ready.
    devices: Arc<Mutex<Vec<String>>>,
    listing_devices: Arc<AtomicBool>,
    shortcut_error: Mutex<Option<String>>,
    /// Model files that passed the check in a separate process:
    /// ((path, size, modified), GPU wanted) -> GPU works.
    checked: Mutex<std::collections::HashMap<(ModelKey, bool), bool>>,
    /// Whether a tray icon is on screen to bring the window back.
    tray_shown: AtomicBool,
}

/// Runs `check` once for a model file and GPU choice and remembers it, but
/// only when it passed. A failed check can come from something that passes
/// (little free memory, an antivirus stopping the check for a moment), and
/// remembering it made every dictation fail until the app was restarted. The
/// GPU choice is part of the key: a check made with the GPU off said nothing
/// about the GPU, and kept it off after the user turned it on.
fn checked_once<K: std::hash::Hash + Eq>(
    cache: &Mutex<std::collections::HashMap<K, bool>>,
    key: K,
    check: impl FnOnce() -> Result<bool, String>,
) -> Result<bool, String> {
    if let Some(gpu) = cache.lock().unwrap().get(&key) {
        return Ok(*gpu);
    }
    let gpu = check()?;
    cache.lock().unwrap().insert(key, gpu);
    Ok(gpu)
}

/// Try loading the model in a child process. Returns whether the GPU can be
/// used, or why the model cannot load. A crash there cannot hurt the app.
fn check_model_in_child(path: &std::path::Path, want_gpu: bool) -> Result<bool, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let try_once = |gpu: bool| -> bool {
        let mut c = std::process::Command::new(&exe);
        c.arg("--self-test").arg("load").arg("--model").arg(path);
        if !gpu {
            c.arg("--cpu");
        }
        c.stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        matches!(c.status(), Ok(s) if s.success())
    };
    if want_gpu && try_once(true) {
        return Ok(true);
    }
    if try_once(false) {
        return Ok(false);
    }
    Err("model file is damaged or not supported".into())
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

impl AppState {
    /// The model file to use, if it exists on disk.
    fn model_file(&self) -> Option<PathBuf> {
        let s = self.settings.lock().unwrap();
        if let Some(p) = &s.custom_model_path {
            let p = PathBuf::from(p);
            return models::looks_like_model(&p).then_some(p);
        }
        let m = models::find(&s.model)?;
        let p = download::model_path(&self.paths.models, m);
        p.exists().then_some(p)
    }

    fn engine(&self) -> Result<Arc<Speech>, String> {
        let path = self.model_file().ok_or("no model")?;
        if !selftest::cpu_supported() {
            // This processor has no AVX2: use the engine built for any processor.
            let exe = compat_engine().ok_or("cpu")?;
            let mut g = lock_or_reset(&self.engine);
            if let Some((p, _, e)) = g.as_ref() {
                if *p == path && e.usable() {
                    return Ok(e.clone());
                }
            }
            *g = None;
            let r = Remote::start(&exe, &path).map_err(|e| e.to_string())?;
            let e = Arc::new(Speech::Child(r));
            *g = Some((path, false, e.clone()));
            return Ok(e);
        }
        let want_gpu = self.settings.lock().unwrap().use_gpu;
        let mut g = lock_or_reset(&self.engine);
        let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
        let key = ((path.clone(), meta.len(), meta.modified().ok()), want_gpu);
        let gpu =
            checked_once(&self.checked, key, || check_model_in_child(&path, want_gpu))? && want_gpu;
        if let Some((p, gg, e)) = g.as_ref() {
            if *p == path && *gg == gpu {
                return Ok(e.clone());
            }
        }
        *g = None;
        let e = Engine::load(&path, gpu).map_err(|e| e.to_string())?;
        let e = Arc::new(Speech::Local(e));
        *g = Some((path, gpu, e.clone()));
        Ok(e)
    }

    fn save_history(&self) {
        if !self.settings.lock().unwrap().keep_history {
            let _ = std::fs::remove_file(&self.paths.history);
            return;
        }
        let h = self.history.lock().unwrap();
        if let Ok(b) = serde_json::to_vec(&*h) {
            let _ = std::fs::write(&self.paths.history, b);
        }
    }
}

// ---------- overlay ----------

#[derive(Clone, Serialize)]
struct OverlayMsg {
    state: &'static str,
    text: String,
    // The bar follows the app's language as it is now, not as it was when the bar was made.
    lang: String,
}

fn overlay(app: &AppHandle, state: &'static str, text: impl Into<String>) {
    let st = app.state::<AppState>();
    let (show, lang) = {
        let s = st.settings.lock().unwrap();
        (s.show_overlay, s.ui_language.clone())
    };
    let text = text.into();
    // Status only (never the words spoken), so a problem can be traced.
    eprintln!("h-voice: {state} {text} [{lang}]");
    let _ = app.emit("overlay", OverlayMsg { state, text, lang });
    let _ = app.emit("phase", format!("{:?}", *st.phase.lock().unwrap()));
    let Some(w) = app.get_webview_window("overlay") else {
        return;
    };
    if state == "hidden" || !show {
        let _ = w.hide();
        return;
    }
    if let Ok(Some(m)) = w.primary_monitor() {
        let size = m.size();
        let pos = m.position();
        let scale = m.scale_factor();
        let _ = w.set_size(tauri::LogicalSize::new(240.0, 52.0));
        let ws = tauri::PhysicalSize::new((240.0 * scale) as u32, (52.0 * scale) as u32);
        let x = pos.x + (size.width as i32 - ws.width as i32) / 2;
        let y = pos.y + size.height as i32 - ws.height as i32 - (90.0 * scale) as i32;
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    let _ = w.show();
}

fn hide_overlay_later(app: &AppHandle, ms: u64) {
    let app = app.clone();
    let id = app.state::<AppState>().session_id.load(Ordering::SeqCst);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(ms));
        let st = app.state::<AppState>();
        if st.session_id.load(Ordering::SeqCst) == id && *st.phase.lock().unwrap() == Phase::Idle {
            overlay(&app, "hidden", "");
        }
    });
}

// ---------- dictation ----------

/// Turns the Esc-to-cancel shortcuts on or off. Shortcut handlers run on the
/// main thread, and registering a shortcut waits for the main thread, so doing
/// it inside a handler freezes the app. One worker thread does it instead, in
/// the order asked.
fn escape_shortcut(app: &AppHandle, on: bool) {
    static WORKER: std::sync::OnceLock<Mutex<std::sync::mpsc::Sender<bool>>> =
        std::sync::OnceLock::new();
    let tx = WORKER.get_or_init(|| {
        let (tx, rx) = std::sync::mpsc::channel::<bool>();
        let app = app.clone();
        std::thread::Builder::new()
            .name("h-voice-esc".into())
            .spawn(move || {
                let mut registered = false;
                let mut keys: Vec<String> = Vec::new();
                while let Ok(mut want) = rx.recv() {
                    // Only the latest request matters.
                    while let Ok(next) = rx.try_recv() {
                        want = next;
                    }
                    if want == registered {
                        continue;
                    }
                    let gs = app.global_shortcut();
                    if want {
                        let main = app
                            .state::<AppState>()
                            .settings
                            .lock()
                            .unwrap()
                            .shortcut
                            .clone();
                        keys = hvoice_core::settings::cancel_shortcuts(&main);
                        // Ctrl+Shift+Esc belongs to Task Manager on Windows.
                        keys.retain(|k| {
                            let l = k.to_lowercase();
                            !(cfg!(windows) && l.contains("ctrl") && l.contains("shift"))
                        });
                        for k in &keys {
                            let r = gs.on_shortcut(k.as_str(), |app, _, e| {
                                if e.state == ShortcutState::Pressed {
                                    dispatch(app, Event::Cancel, None);
                                }
                            });
                            if let Err(e) = r {
                                eprintln!("h-voice: cancel shortcut {k}: {e}");
                            }
                        }
                    } else {
                        for k in keys.drain(..) {
                            let _ = gs.unregister(k.as_str());
                        }
                    }
                    registered = want;
                }
            })
            .expect("esc thread");
        Mutex::new(tx)
    });
    let _ = tx.lock().unwrap().send(on);
}

/// Hands an event from a shortcut, the tray or a second instance to one
/// worker thread. Shortcut handlers run on threads that the main thread may be
/// waiting on (Linux X11), and handling an event talks to the main thread, so
/// doing it right there can freeze the app.
pub fn dispatch(app: &AppHandle, ev: Event, mode_override: Option<Mode>) {
    type Job = (Event, Option<Mode>);
    static WORKER: std::sync::OnceLock<Mutex<std::sync::mpsc::Sender<Job>>> =
        std::sync::OnceLock::new();
    let tx = WORKER.get_or_init(|| {
        let (tx, rx) = std::sync::mpsc::channel::<Job>();
        let app = app.clone();
        std::thread::Builder::new()
            .name("h-voice-events".into())
            .spawn(move || {
                while let Ok((ev, mode)) = rx.recv() {
                    handle(&app, ev, mode);
                }
            })
            .expect("events thread");
        Mutex::new(tx)
    });
    let _ = tx.lock().unwrap().send((ev, mode_override));
}

/// Locks the loaded engine. A panic while it was held (loading a model, also
/// in the early load that starts with the recording) "poisons" the lock, and
/// every later dictation then stopped at it with an internal error until the
/// app was restarted. Drop what was loaded and go on.
fn lock_or_reset<T>(m: &Mutex<Option<T>>) -> std::sync::MutexGuard<'_, Option<T>> {
    match m.lock() {
        Ok(g) => g,
        Err(poisoned) => {
            let mut g = poisoned.into_inner();
            *g = None;
            m.clear_poison();
            g
        }
    }
}

/// Runs `work`, then `after` with whether it finished, also when it panicked.
fn run_then(work: impl FnOnce(), after: impl FnOnce(bool)) {
    let ok = std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)).is_ok();
    after(ok);
}

pub fn handle(app: &AppHandle, ev: Event, mode_override: Option<Mode>) {
    let st = app.state::<AppState>();
    let mode = mode_override.unwrap_or(st.settings.lock().unwrap().mode);
    let action = {
        let mut ph = st.phase.lock().unwrap();
        let (next, action) = session::step(*ph, mode, ev);
        *ph = next;
        action
    };
    match action {
        Action::Nothing => {}
        Action::StartRecording => start_recording(app),
        Action::StopAndTranscribe => {
            escape_shortcut(app, false);
            let rec = st.recorder.stop();
            match &rec {
                Some(r) => eprintln!(
                    "h-voice: recorded {:.1} s, {} ch, {} Hz, level {:.4}",
                    r.samples.len() as f32 / (r.rate.max(1) as f32 * r.channels.max(1) as f32),
                    r.channels,
                    r.rate,
                    hvoice_core::audio::rms(&r.samples)
                ),
                None => eprintln!("h-voice: recorded nothing"),
            }
            overlay(app, "working", "");
            let app2 = app.clone();
            std::thread::spawn(move || {
                // Whatever happens while turning speech into text, the app must
                // go back to ready, or every later dictation would be ignored.
                run_then(
                    || transcribe_and_deliver(&app2, rec),
                    |ok| {
                        if !ok {
                            // Load the model afresh next time, in case it was left broken.
                            let st = app2.state::<AppState>();
                            *lock_or_reset(&st.engine) = None;
                            overlay(&app2, "error", "run:internal error");
                            hide_overlay_later(&app2, 3000);
                        }
                        handle(&app2, Event::Finished, None);
                    },
                );
            });
        }
        Action::Discard => {
            escape_shortcut(app, false);
            let _ = st.recorder.stop();
            overlay(app, "cancelled", "");
            hide_overlay_later(app, 700);
        }
    }
}

fn start_recording(app: &AppHandle) {
    let st = app.state::<AppState>();
    let id = st.session_id.fetch_add(1, Ordering::SeqCst) + 1;
    if st.model_file().is_none() {
        *st.phase.lock().unwrap() = Phase::Idle;
        overlay(app, "error", "no_model");
        hide_overlay_later(app, 2500);
        show_main(app);
        return;
    }
    // Load the model now, while the user speaks, so the result comes sooner.
    {
        let app2 = app.clone();
        std::thread::spawn(move || {
            let _ = app2.state::<AppState>().engine();
        });
    }
    let (device, max_secs) = {
        let s = st.settings.lock().unwrap();
        (s.input_device.clone(), s.max_seconds)
    };
    if let Err(e) = st.recorder.start(device) {
        *st.phase.lock().unwrap() = Phase::Idle;
        overlay(app, "error", format!("mic:{e}"));
        hide_overlay_later(app, 3000);
        return;
    }
    escape_shortcut(app, true);
    overlay(app, "starting", "");
    // Level meter, "speak now" once audio flows, and the time limit.
    let app2 = app.clone();
    std::thread::spawn(move || {
        let started = Instant::now();
        let mut live_shown = false;
        loop {
            std::thread::sleep(Duration::from_millis(80));
            let st = app2.state::<AppState>();
            if st.session_id.load(Ordering::SeqCst) != id {
                return;
            }
            let ph = *st.phase.lock().unwrap();
            if !matches!(ph, Phase::Recording | Phase::HandsFree) {
                return;
            }
            if !live_shown && st.recorder.is_live() {
                live_shown = true;
                overlay(&app2, "listening", "");
            }
            let _ = app2.emit("level", st.recorder.level());
            if started.elapsed() >= Duration::from_secs(max_secs as u64) {
                handle(&app2, Event::TimeLimit, None);
                return;
            }
        }
    });
}

pub fn options_from(s: &Settings) -> Options {
    Options {
        language: s.language.clone(),
        auto_languages: s.auto_languages.clone(),
        iraqi_hint: s.iraqi_hint,
        vocabulary: s.vocabulary.clone(),
        spoken_commands: s.spoken_commands,
        quality: s.quality,
        threads: s.thread_count(),
        // "Fast" encodes only as much audio as was spoken; "Accurate" uses
        // Whisper's full window and a beam search.
        short_window: s.quality == hvoice_core::settings::Quality::Fast,
    }
}

fn transcribe_and_deliver(app: &AppHandle, rec: Option<recorder::Recording>) {
    let st = app.state::<AppState>();
    let Some(rec) = rec else {
        overlay(app, "error", "mic:no audio");
        hide_overlay_later(app, 2000);
        return;
    };
    if hvoice_core::audio::is_blocked_mic(&rec.samples, rec.channels as usize, rec.rate) {
        overlay(app, "error", "mic:blocked");
        hide_overlay_later(app, 5000);
        return;
    }
    let Some(samples) =
        hvoice_core::audio::prepare_for_whisper(&rec.samples, rec.channels as usize, rec.rate)
    else {
        overlay(app, "empty", "");
        hide_overlay_later(app, 1500);
        return;
    };
    let engine = match st.engine() {
        Ok(e) => e,
        Err(e) => {
            overlay(app, "error", format!("model:{e}"));
            hide_overlay_later(app, 3000);
            return;
        }
    };
    let (opts, output_mode, restore) = {
        let s = st.settings.lock().unwrap();
        (options_from(&s), s.output, s.restore_clipboard)
    };
    let t = match engine.transcribe(&samples, &opts) {
        Ok(t) => t,
        Err(e) => {
            overlay(app, "error", format!("run:{e}"));
            hide_overlay_later(app, 3000);
            return;
        }
    };
    if t.text.is_empty() {
        overlay(app, "empty", "");
        hide_overlay_later(app, 1500);
        return;
    }
    match output::deliver(&t.text, output_mode, restore, &st.clipboard) {
        Ok((how, put_back)) => {
            if let Some(ticket) = put_back {
                let app3 = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(output::PUT_BACK_AFTER);
                    app3.state::<AppState>()
                        .clipboard
                        .put_back_after_paste(ticket);
                });
            }
            let label = match how {
                output::Delivered::Pasted => "pasted",
                output::Delivered::Copied => "copied",
                output::Delivered::Typed => "typed",
            };
            overlay(app, "done", label);
        }
        Err(e) => overlay(app, "error", format!("paste:{e}")),
    }
    {
        let mut h = st.history.lock().unwrap();
        h.insert(
            0,
            HistoryItem {
                text: t.text.clone(),
                at: now_secs(),
                language: t.language.clone(),
                secs: t.audio_secs,
            },
        );
        h.truncate(HISTORY_MAX);
    }
    st.save_history();
    let _ = app.emit("history", ());
    hide_overlay_later(app, 1200);
}

fn register_shortcut(app: &AppHandle) -> Result<(), String> {
    let st = app.state::<AppState>();
    let sc = st.settings.lock().unwrap().shortcut.clone();
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let r = gs
        .on_shortcut(sc.as_str(), |app, _, e| {
            let st = app.state::<AppState>();
            match e.state {
                ShortcutState::Pressed => {
                    let mut pa = st.pressed_at.lock().unwrap();
                    // Key repeat sends Pressed again while held; keep the first time.
                    if pa.is_none() {
                        *pa = Some(Instant::now());
                    }
                    drop(pa);
                    dispatch(app, Event::Pressed, None);
                }
                ShortcutState::Released => {
                    let held = st
                        .pressed_at
                        .lock()
                        .unwrap()
                        .take()
                        .map(|t| t.elapsed().as_millis() as u64)
                        .unwrap_or(10_000);
                    dispatch(app, Event::Released { held_ms: held }, None);
                }
            }
        })
        .map_err(|e| e.to_string());
    *st.shortcut_error.lock().unwrap() = r.as_ref().err().cloned();
    r
}

/// Whether the desktop shows tray icons. GNOME shows none unless an extension
/// adds them (Fedora, Debian): the icon is made but never seen, and an app
/// started at login stayed invisible with no way to open its window.
#[cfg(target_os = "linux")]
fn desktop_has_tray() -> bool {
    let has = || -> zbus::Result<bool> {
        let c = zbus::blocking::Connection::session()?;
        let p = zbus::blocking::fdo::DBusProxy::new(&c)?;
        Ok(p.name_has_owner("org.kde.StatusNotifierWatcher".try_into()?)?)
    };
    has().unwrap_or(false)
}

#[cfg(not(target_os = "linux"))]
fn desktop_has_tray() -> bool {
    true
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

// ---------- commands for the settings window ----------

#[derive(Serialize)]
struct ModelView {
    id: &'static str,
    file: &'static str,
    size_mb: u32,
    name_ar: &'static str,
    name_en: &'static str,
    note_ar: &'static str,
    note_en: &'static str,
    installed: bool,
}

#[derive(Serialize)]
struct StateView {
    settings: Settings,
    models: Vec<ModelView>,
    languages: Vec<(&'static str, &'static str, &'static str)>,
    devices: Vec<String>,
    model_ready: bool,
    shortcut_error: Option<String>,
    os: &'static str,
    version: &'static str,
    models_dir: String,
    cpu_supported: bool,
    downloading: Option<String>,
}

/// The microphones, waiting at most a moment for the system to list them.
fn devices_now(app: &AppHandle, st: &AppState) -> Vec<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    if !st.listing_devices.swap(true, Ordering::SeqCst) {
        let (cache, busy, app) = (st.devices.clone(), st.listing_devices.clone(), app.clone());
        std::thread::spawn(move || {
            let list = recorder::input_devices();
            let changed = *cache.lock().unwrap() != list;
            *cache.lock().unwrap() = list.clone();
            busy.store(false, Ordering::SeqCst);
            // The window already has its answer when this took long: tell it.
            if tx.send(list).is_err() && changed {
                let _ = app.emit("devices", ());
            }
        });
    } else {
        drop(tx);
    }
    rx.recv_timeout(Duration::from_millis(400))
        .unwrap_or_else(|_| st.devices.lock().unwrap().clone())
}

#[tauri::command]
fn get_state(app: AppHandle, state: tauri::State<AppState>) -> StateView {
    let settings = state.settings.lock().unwrap().clone();
    let models = models::MODELS
        .iter()
        .map(|m: &ModelInfo| ModelView {
            id: m.id,
            file: m.file,
            size_mb: m.size_mb,
            name_ar: m.name_ar,
            name_en: m.name_en,
            note_ar: m.note_ar,
            note_en: m.note_en,
            installed: download::model_path(&state.paths.models, m).exists(),
        })
        .collect();
    StateView {
        settings,
        models,
        languages: hvoice_core::settings::SUPPORTED_LANGUAGES.to_vec(),
        devices: devices_now(&app, &state),
        model_ready: state.model_file().is_some(),
        shortcut_error: state.shortcut_error.lock().unwrap().clone(),
        os: std::env::consts::OS,
        version: env!("CARGO_PKG_VERSION"),
        models_dir: state.paths.models.display().to_string(),
        cpu_supported: speech_possible(),
        downloading: state.download_running.lock().unwrap().clone(),
    }
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    let st = app.state::<AppState>();
    let s = settings.sanitized();
    let old = st.settings.lock().unwrap().clone();
    s.save(&st.paths.settings).map_err(|e| e.to_string())?;
    let shortcut_changed = s.shortcut != old.shortcut;
    let autostart_changed = s.launch_at_login != old.launch_at_login;
    *st.settings.lock().unwrap() = s.clone();
    if !s.keep_history {
        st.history.lock().unwrap().clear();
    }
    st.save_history();
    if autostart_changed {
        use tauri_plugin_autostart::ManagerExt;
        let al = app.autolaunch();
        let _ = if s.launch_at_login {
            al.enable()
        } else {
            al.disable()
        };
    }
    if shortcut_changed {
        if let Err(e) = register_shortcut(&app) {
            // Put the old one back so the app keeps working.
            let restored = Settings {
                shortcut: old.shortcut.clone(),
                ..s
            };
            let _ = restored.save(&st.paths.settings);
            *st.settings.lock().unwrap() = restored;
            let _ = register_shortcut(&app);
            return Err(format!("shortcut:{e}"));
        }
    }
    Ok(())
}

#[tauri::command]
async fn download_model(app: AppHandle, id: String) -> Result<(), String> {
    let m = models::find(&id).ok_or("unknown model")?;
    let st = app.state::<AppState>();
    {
        let mut running = st.download_running.lock().unwrap();
        if let Some(other) = running.as_ref() {
            // Two downloads would write the same file at once.
            return Err(format!("busy:{other}"));
        }
        *running = Some(id.clone());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *st.download_cancel.lock().unwrap() = Some(cancel.clone());
    let dir = st.paths.models.clone();
    let app2 = app.clone();
    let r = download::fetch(dir, m, cancel, move |p| {
        let _ = app2.emit("download", p);
    })
    .await;
    *app.state::<AppState>().download_running.lock().unwrap() = None;
    let (state, error) = match &r {
        Ok(_) => ("done", None),
        Err(e) => ("error", Some(e.clone())),
    };
    let _ = app.emit(
        "download",
        download::Progress {
            id: id.clone(),
            done: 0,
            total: 0,
            state,
            error,
            attempt: 0,
            attempts: 0,
        },
    );
    r.map(|_| ())
}

/// For the first-run test on a Mac whose window shows nothing to the
/// Accessibility API: the id of the button the window presses by itself, as a
/// person would, set only by the test (H_VOICE_TEST_CLICK). Unset for everyone else.
#[tauri::command]
fn test_click() -> Option<String> {
    std::env::var("H_VOICE_TEST_CLICK")
        .ok()
        .filter(|id| id.starts_with("btn-") && id.len() < 40)
}

#[tauri::command]
fn cancel_download(state: tauri::State<AppState>) {
    if let Some(c) = state.download_cancel.lock().unwrap().take() {
        c.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
fn delete_model(state: tauri::State<AppState>, id: String) -> Result<(), String> {
    let m = models::find(&id).ok_or("unknown model")?;
    *lock_or_reset(&state.engine) = None;
    let p = download::model_path(&state.paths.models, m);
    if p.exists() {
        std::fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_history(state: tauri::State<AppState>) -> Vec<HistoryItem> {
    state.history.lock().unwrap().clone()
}

#[tauri::command]
fn clear_history(state: tauri::State<AppState>) {
    state.history.lock().unwrap().clear();
    let _ = std::fs::remove_file(&state.paths.history);
}

#[tauri::command]
fn copy_text(state: tauri::State<AppState>, text: String) -> Result<(), String> {
    state.clipboard.set(&text)
}

/// Record 3 seconds and report how loud it was, so the user can see the mic works.
/// The audio is thrown away.
#[tauri::command]
async fn test_mic(app: AppHandle) -> Result<f32, String> {
    let st = app.state::<AppState>();
    if *st.phase.lock().unwrap() != Phase::Idle {
        return Err("busy".into());
    }
    let dev = st.settings.lock().unwrap().input_device.clone();
    st.recorder.start(dev)?;
    let mut peak = 0f32;
    for _ in 0..30 {
        let _ =
            tauri::async_runtime::spawn_blocking(|| std::thread::sleep(Duration::from_millis(100)))
                .await;
        let l = st.recorder.level();
        peak = peak.max(l);
        let _ = app.emit("level", l);
    }
    if mic_test_may_stop(*st.phase.lock().unwrap()) {
        let _ = st.recorder.stop();
    }
    Ok(peak)
}

/// A dictation started with the shortcut during the 3-second mic test takes
/// the microphone over. Stopping it then threw that dictation's audio away
/// ("no audio"), so the test stops the microphone only when nothing else uses it.
fn mic_test_may_stop(phase: Phase) -> bool {
    phase == Phase::Idle
}

#[tauri::command]
fn toggle_dictation(app: AppHandle) {
    dispatch(&app, Event::Pressed, Some(Mode::Toggle));
}

// ---------- app start ----------

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|a| a == "--toggle") {
                dispatch(app, Event::Pressed, Some(Mode::Toggle));
            } else {
                show_main(app);
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .invoke_handler(tauri::generate_handler![
            get_state,
            save_settings,
            download_model,
            cancel_download,
            delete_model,
            get_history,
            clear_history,
            copy_text,
            test_mic,
            toggle_dictation,
            test_click
        ])
        .setup(|app| {
            // On Linux, GTK gives a window that can't be resized its natural size (200 px high)
            // and ignores set_size, so the bar first showed 240x200. Made resizable here, before it
            // is ever shown; its min and max size still hold it at 240x52, with no frame to drag.
            #[cfg(target_os = "linux")]
            if let Some(bar) = app.get_webview_window("overlay") {
                let _ = bar.set_resizable(true);
                let _ = bar.set_size(tauri::LogicalSize::new(240.0, 52.0));
            }
            let cfg = app.path().app_config_dir()?;
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&cfg)?;
            std::fs::create_dir_all(&data)?;
            let paths = Paths {
                settings: cfg.join("settings.json"),
                models: data.join("models"),
                history: data.join("history.json"),
            };
            let settings = Settings::load(&paths.settings);
            let history: Vec<HistoryItem> = if settings.keep_history {
                std::fs::read(&paths.history)
                    .ok()
                    .and_then(|b| serde_json::from_slice(&b).ok())
                    .unwrap_or_default()
            } else {
                Vec::new()
            };
            app.manage(AppState {
                settings: Mutex::new(settings),
                phase: Mutex::new(Phase::Idle),
                pressed_at: Mutex::new(None),
                session_id: AtomicU64::new(0),
                recorder: Recorder::spawn(),
                engine: Mutex::new(None),
                clipboard: ClipboardKeeper::new(),
                history: Mutex::new(history),
                paths,
                download_cancel: Mutex::new(None),
                download_running: Mutex::new(None),
                devices: Arc::new(Mutex::new(Vec::new())),
                listing_devices: Arc::new(AtomicBool::new(false)),
                shortcut_error: Mutex::new(None),
                checked: Mutex::new(Default::default()),
                tray_shown: AtomicBool::new(false),
            });
            let ah = app.handle().clone();
            if let Err(e) = register_shortcut(&ah) {
                eprintln!("shortcut could not be registered: {e}");
            }

            let open = MenuItem::with_id(app, "open", "H! Voice", true, None::<&str>)?;
            let dictate =
                MenuItem::with_id(app, "dictate", "Start / stop dictation", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&open, &dictate, &sep, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("H! Voice")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    "dictate" => dispatch(app, Event::Pressed, Some(Mode::Toggle)),
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            // A desktop without a tray must not stop the app from starting
            // (on Linux a missing tray library panics), and the window is then
            // the only way in, so it is shown even when started at login.
            let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| tray.build(app)));
            let tray_shown = match built {
                Ok(Ok(_)) => desktop_has_tray(),
                Ok(Err(e)) => {
                    eprintln!("h-voice: no tray icon: {e}");
                    false
                }
                Err(_) => {
                    eprintln!("h-voice: no tray icon: the tray library is missing");
                    false
                }
            };
            let st = app.state::<AppState>();
            st.tray_shown.store(tray_shown, Ordering::SeqCst);

            let background = std::env::args().any(|a| a == "--background");
            if !background
                || !tray_shown
                || st.model_file().is_none()
                || st.shortcut_error.lock().unwrap().is_some()
            {
                show_main(&ah);
            }
            println!("H! Voice ready");
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the settings window keeps H! Voice running in the tray.
            // With no tray icon, it goes down to the taskbar instead, so the
            // user can still find it.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let tray = window
                        .app_handle()
                        .state::<AppState>()
                        .tray_shown
                        .load(Ordering::SeqCst);
                    let _ = if tray {
                        window.hide()
                    } else {
                        window.minimize()
                    };
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running H! Voice");
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_mic_test_leaves_a_dictation_that_started_meanwhile_alone() {
        use hvoice_core::session::Phase;
        assert!(super::mic_test_may_stop(Phase::Idle));
        for p in [Phase::Recording, Phase::HandsFree, Phase::Working] {
            assert!(!super::mic_test_may_stop(p), "{p:?}");
        }
    }

    #[test]
    fn a_failed_model_check_is_tried_again_and_the_gpu_choice_counts() {
        let cache = std::sync::Mutex::new(std::collections::HashMap::new());
        let mut runs = 0;
        let r = super::checked_once(&cache, ("m", false), || {
            runs += 1;
            Err("child stopped".to_string())
        });
        assert!(r.is_err());
        // The next dictation checks again instead of failing until a restart.
        let r = super::checked_once(&cache, ("m", false), || {
            runs += 1;
            Ok(false)
        });
        assert_eq!(r, Ok(false));
        assert_eq!(runs, 2);
        // A good result is remembered...
        let r = super::checked_once(&cache, ("m", false), || panic!("checked again"));
        assert_eq!(r, Ok(false));
        // ...but turning the GPU on checks the GPU.
        let r = super::checked_once(&cache, ("m", true), || Ok(true));
        assert_eq!(r, Ok(true));
    }

    #[test]
    fn a_panic_while_the_engine_was_held_does_not_stop_every_later_dictation() {
        let m = std::sync::Arc::new(std::sync::Mutex::new(Some(1)));
        let m2 = m.clone();
        let _ = std::thread::spawn(move || {
            let _g = m2.lock().unwrap();
            panic!("loading the model fell over");
        })
        .join();
        assert!(m.is_poisoned());
        assert_eq!(*super::lock_or_reset(&m), None);
        // The next dictation locks it normally and loads the model afresh.
        assert!(!m.is_poisoned());
        *m.lock().unwrap() = Some(2);
        assert_eq!(*super::lock_or_reset(&m), Some(2));
    }

    #[test]
    fn after_a_panic_the_app_still_goes_back_to_ready() {
        let mut finished = None;
        super::run_then(|| panic!("whisper fell over"), |ok| finished = Some(ok));
        assert_eq!(finished, Some(false));
        super::run_then(|| {}, |ok| finished = Some(ok));
        assert_eq!(finished, Some(true));
    }
}
