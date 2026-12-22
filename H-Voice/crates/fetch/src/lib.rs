//! Downloading a speech model once. The file is written as `.part`, checked,
//! and only then renamed, so a cut connection never leaves a broken model
//! behind.
//!
//! Made for slow and unreliable lines:
//! - a line that goes quiet is noticed (no data for `stall` seconds) instead
//!   of waiting forever at the same number;
//! - a cut or quiet line is retried by itself, a few times, with a short wait,
//!   and the download goes on from where it stopped (HTTP Range), so a 500 MB
//!   model is not started again from zero;
//! - "Cancel" works at once, even while the line is quiet, and keeps what was
//!   already downloaded for next time.

use futures_util::StreamExt;
use hvoice_core::models::{self, ModelInfo};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

#[derive(Clone, Debug, serde::Serialize)]
pub struct Progress {
    pub id: String,
    pub done: u64,
    pub total: u64,
    /// "downloading", "retrying", "checking", and from the app "done" / "error".
    pub state: &'static str,
    /// For "retrying": what happened. For "error": why it stopped.
    pub error: Option<String>,
    /// For "retrying": this try and how many there will be.
    pub attempt: u32,
    pub attempts: u32,
}

#[derive(Clone, Debug)]
pub struct Options {
    /// No data for this long counts as a cut line.
    pub stall: Duration,
    /// How many times to try in all.
    pub attempts: u32,
    /// Wait before the first retry; doubles each time, up to 30 s.
    pub backoff: Duration,
    pub connect_timeout: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            stall: Duration::from_secs(45),
            // About ten minutes of trying (the waits grow to 30 s): power and internet
            // cuts in Iraq often last that long, and the user may have walked away.
            attempts: 20,
            backoff: Duration::from_secs(3),
            connect_timeout: Duration::from_secs(20),
        }
    }
}

pub fn model_path(dir: &Path, m: &ModelInfo) -> PathBuf {
    dir.join(m.file)
}

pub fn part_path(dir: &Path, m: &ModelInfo) -> PathBuf {
    model_path(dir, m).with_extension("bin.part")
}

/// Where models come from. `H_VOICE_MODEL_BASE` points tests at a local server.
pub fn url_for(m: &ModelInfo) -> String {
    match std::env::var("H_VOICE_MODEL_BASE") {
        Ok(b) if !b.is_empty() => format!("{}/{}", b.trim_end_matches('/'), m.file),
        _ => models::url(m),
    }
}

pub async fn fetch(
    dir: PathBuf,
    m: &'static ModelInfo,
    cancel: Arc<AtomicBool>,
    on_progress: impl FnMut(Progress) + Send,
) -> Result<PathBuf, String> {
    fetch_from(&url_for(m), dir, m, cancel, Options::default(), on_progress).await
}

enum Try {
    Done,
    Cancelled,
    /// Worth trying again (cut, quiet line, server busy).
    Again(String),
    /// Not worth trying again (file not there, disk full).
    Stop(String),
}

pub async fn fetch_from(
    url: &str,
    dir: PathBuf,
    m: &'static ModelInfo,
    cancel: Arc<AtomicBool>,
    opts: Options,
    mut on_progress: impl FnMut(Progress) + Send,
) -> Result<PathBuf, String> {
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| e.to_string())?;
    let target = model_path(&dir, m);
    let part = part_path(&dir, m);
    let client = reqwest::Client::builder()
        .user_agent(concat!("H-Voice/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(opts.connect_timeout)
        .redirect(reqwest::redirect::Policy::custom(|a| {
            if a.previous().len() >= 10 {
                return a.error("more than 10 redirects");
            }
            // A link that starts on https never ends on plain http.
            let from_https = a.previous().iter().any(|u| u.scheme() == "https");
            if from_https && a.url().scheme() != "https" {
                return a.error("a redirect from https to plain http");
            }
            a.follow()
        }))
        .build()
        .map_err(|e| e.to_string())?;
    let mut wait = opts.backoff;
    let mut last_err = String::new();
    for attempt in 1..=opts.attempts.max(1) {
        if attempt > 1 {
            let have = file_len(&part).await;
            on_progress(Progress {
                id: m.id.into(),
                done: have,
                total: m.bytes,
                state: "retrying",
                error: Some(last_err.clone()),
                attempt,
                attempts: opts.attempts,
            });
            if sleep_or_cancel(wait, &cancel).await {
                return Err("cancelled".into());
            }
            wait = (wait * 2).min(Duration::from_secs(30));
        }
        match one_try(&client, url, &part, m, &cancel, &opts, &mut on_progress).await {
            Try::Done => break,
            Try::Cancelled => return Err("cancelled".into()),
            Try::Stop(e) => return Err(e),
            Try::Again(e) => {
                last_err = e;
                if attempt == opts.attempts.max(1) {
                    return Err(last_err);
                }
            }
        }
    }
    let done = file_len(&part).await;
    on_progress(Progress {
        id: m.id.into(),
        done,
        total: done,
        state: "checking",
        error: None,
        attempt: 0,
        attempts: 0,
    });
    let p2 = part.clone();
    let verified = tokio::task::spawn_blocking(move || models::verify(&p2, m))
        .await
        .map_err(|e| e.to_string())?;
    if let Err(e) = verified {
        // A wrong or broken file is never kept, so the next try starts clean.
        let _ = tokio::fs::remove_file(&part).await;
        return Err(e.to_string());
    }
    rename_when_free(&part, &target)
        .await
        .map_err(|e| e.to_string())?;
    Ok(target)
}

/// Renames the checked `.part` to the model's name. On Windows an antivirus
/// often holds a file it has just seen written, and the rename fails for a
/// moment ("access is denied", "being used by another process"), which threw
/// away a finished 500 MB download as an error. Tries again for a few seconds;
/// if it still fails, the `.part` stays, so the next try only renames it.
async fn rename_when_free(part: &Path, target: &Path) -> std::io::Result<()> {
    const TRIES: u32 = 20;
    let mut tries = 0;
    loop {
        match tokio::fs::rename(part, target).await {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(e),
            Err(e) => {
                tries += 1;
                if tries >= TRIES {
                    return Err(e);
                }
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
        }
    }
}

async fn file_len(p: &Path) -> u64 {
    tokio::fs::metadata(p).await.map(|x| x.len()).unwrap_or(0)
}

/// Sleeps, waking early (true) if cancelled.
async fn sleep_or_cancel(d: Duration, cancel: &AtomicBool) -> bool {
    let step = Duration::from_millis(200);
    let mut left = d;
    while !left.is_zero() {
        if cancel.load(Ordering::Relaxed) {
            return true;
        }
        let s = step.min(left);
        tokio::time::sleep(s).await;
        left -= s;
    }
    cancel.load(Ordering::Relaxed)
}

async fn one_try(
    client: &reqwest::Client,
    url: &str,
    part: &Path,
    m: &ModelInfo,
    cancel: &AtomicBool,
    opts: &Options,
    on_progress: &mut (impl FnMut(Progress) + Send),
) -> Try {
    let mut have = file_len(part).await;
    if m.bytes != 0 && have > m.bytes {
        let _ = tokio::fs::remove_file(part).await;
        have = 0;
    }
    if m.bytes != 0 && have == m.bytes {
        return Try::Done;
    }
    let mut req = client.get(url);
    if have > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={have}-"));
    }
    // Waiting for the server's answer also counts as quiet time.
    let send = req.send();
    tokio::pin!(send);
    let tick = Duration::from_millis(250);
    let mut waited = Duration::ZERO;
    let resp = loop {
        if cancel.load(Ordering::Relaxed) {
            return Try::Cancelled;
        }
        match tokio::time::timeout(tick, &mut send).await {
            Ok(Ok(r)) => break r,
            // A redirect loop or a downgrade to http does not get better by waiting.
            Ok(Err(e)) if e.is_redirect() => return Try::Stop(format!("redirect refused: {e}")),
            Ok(Err(e)) => return Try::Again(describe(&e)),
            Err(_) => {
                waited += tick;
                if waited >= opts.stall {
                    return Try::Again("no answer from the server".into());
                }
            }
        }
    };
    let status = resp.status();
    if status.as_u16() == 416 {
        // The saved part does not fit the file the server has now: start it again.
        let _ = tokio::fs::remove_file(part).await;
        return Try::Again("the server could not go on from the saved part".into());
    }
    if status.as_u16() == 404 || status.as_u16() == 403 || status.as_u16() == 410 {
        return Try::Stop(format!("server answered {status}"));
    }
    if !status.is_success() {
        return Try::Again(format!("server answered {status}"));
    }
    // A Wi-Fi sign-in page (hotel, café) answers 200 with a web page. It must
    // not replace what was downloaded, so the saved part is left as it is.
    let html = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.to_ascii_lowercase().contains("text/html"));
    if html {
        return Try::Again("got a web page instead of the model (a Wi-Fi sign-in page?)".into());
    }
    let len = resp.content_length();
    // 206: the server goes on from `have`, and only that is glued on. 200: it
    // sends the whole file again, which replaces the saved part only when it
    // is the whole model.
    let resumed = if status.as_u16() == 206 && have > 0 {
        match content_range(resp.headers()) {
            Some((start, total)) => {
                if start != have || (m.bytes != 0 && total.is_some_and(|t| t != m.bytes)) {
                    return Try::Again("the server sent another part of the file".into());
                }
            }
            None => {
                if m.bytes == 0 || len != Some(m.bytes - have) {
                    return Try::Again("the server sent a part of the file it did not name".into());
                }
            }
        }
        true
    } else {
        if have > 0 && m.bytes != 0 && len != Some(m.bytes) {
            return Try::Again("the server sent something other than the whole file".into());
        }
        false
    };
    let mut file = match if resumed {
        tokio::fs::OpenOptions::new().append(true).open(part).await
    } else {
        tokio::fs::File::create(part).await
    } {
        Ok(f) => f,
        Err(e) => return Try::Stop(disk_error(&e)),
    };
    let mut done = if resumed { have } else { 0 };
    let total = if m.bytes != 0 {
        m.bytes
    } else {
        resp.content_length().map(|l| l + done).unwrap_or(0)
    };
    let mut last_report = u64::MAX;
    let mut stream = resp.bytes_stream();
    let mut quiet = Duration::ZERO;
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = file.flush().await;
            return Try::Cancelled;
        }
        let next = match tokio::time::timeout(tick, stream.next()).await {
            Err(_) => {
                quiet += tick;
                if quiet >= opts.stall {
                    let _ = file.flush().await;
                    return Try::Again(format!("no data for {} seconds", opts.stall.as_secs()));
                }
                continue;
            }
            Ok(n) => n,
        };
        quiet = Duration::ZERO;
        let chunk = match next {
            None => break,
            Some(Ok(c)) => c,
            Some(Err(e)) => {
                let _ = file.flush().await;
                return Try::Again(describe(&e));
            }
        };
        // Never more than the model's size, whatever the server sends.
        let take = if m.bytes != 0 {
            (m.bytes - done).min(chunk.len() as u64) as usize
        } else {
            chunk.len()
        };
        if let Err(e) = file.write_all(&chunk[..take]).await {
            return Try::Stop(disk_error(&e));
        }
        done += take as u64;
        // About every 2 MB: enough to move the bar, few enough for a slow PC.
        if last_report == u64::MAX || done - last_report >= 2_000_000 || done == total {
            last_report = done;
            on_progress(Progress {
                id: m.id.into(),
                done,
                total,
                state: "downloading",
                error: None,
                attempt: 0,
                attempts: 0,
            });
        }
        if m.bytes != 0 && done == m.bytes {
            break;
        }
    }
    if let Err(e) = file.flush().await {
        return Try::Stop(disk_error(&e));
    }
    drop(file);
    if m.bytes != 0 && done < m.bytes {
        return Try::Again(format!("the line closed at {done} of {} bytes", m.bytes));
    }
    Try::Done
}

/// Content-Range: bytes START-END/TOTAL (TOTAL may be "*").
fn content_range(h: &reqwest::header::HeaderMap) -> Option<(u64, Option<u64>)> {
    let v = h.get(reqwest::header::CONTENT_RANGE)?.to_str().ok()?;
    let rest = v.trim().strip_prefix("bytes")?.trim();
    let (range, total) = rest.split_once('/')?;
    let start = range.split_once('-')?.0.trim().parse().ok()?;
    Some((start, total.trim().parse().ok()))
}

/// A full disk or a folder it may not write to: said plainly (the app shows
/// it in the user's language), and not retried, since waiting does not help.
fn disk_error(e: &std::io::Error) -> String {
    let full = match e.raw_os_error() {
        // ENOSPC, EDQUOT
        #[cfg(target_os = "linux")]
        Some(28) | Some(122) => true,
        #[cfg(target_os = "macos")]
        Some(28) | Some(69) => true,
        // ERROR_DISK_FULL, ERROR_HANDLE_DISK_FULL
        #[cfg(windows)]
        Some(112) | Some(39) => true,
        _ => false,
    };
    if full {
        "DISK_FULL".into()
    } else if e.kind() == std::io::ErrorKind::PermissionDenied
        || (cfg!(unix) && e.raw_os_error() == Some(30))
    {
        format!("CANT_WRITE {e}")
    } else {
        e.to_string()
    }
}

fn describe(e: &reqwest::Error) -> String {
    if e.is_connect() {
        format!("could not connect: {e}")
    } else if e.is_timeout() {
        "timed out".into()
    } else {
        e.to_string()
    }
}

#[cfg(test)]
mod tests;
