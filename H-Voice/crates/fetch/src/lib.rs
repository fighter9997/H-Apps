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
    if status.as_u16() == 404 || status.as_u16() == 403 || status.as_u16() == 410 {
        return Try::Stop(format!("server answered {status}"));
    }
    if !status.is_success() {
        return Try::Again(format!("server answered {status}"));
    }
    // 206: the server goes on from `have`. 200: it sends the whole file again.
    let resumed = status.as_u16() == 206 && have > 0;
    let mut file = match if resumed {
        tokio::fs::OpenOptions::new().append(true).open(part).await
    } else {
        tokio::fs::File::create(part).await
    } {
        Ok(f) => f,
        Err(e) => return Try::Stop(e.to_string()),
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
        if let Err(e) = file.write_all(&chunk).await {
            return Try::Stop(e.to_string());
        }
        done += chunk.len() as u64;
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
    }
    if let Err(e) = file.flush().await {
        return Try::Stop(e.to_string());
    }
    drop(file);
    if m.bytes != 0 && done < m.bytes {
        return Try::Again(format!("the line closed at {done} of {} bytes", m.bytes));
    }
    Try::Done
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
