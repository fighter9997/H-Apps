//! Downloading a speech model once. The file is written as `.part`,
//! checked, and only then renamed, so a cut connection never leaves a
//! broken model behind.

use futures_util::StreamExt;
use hvoice_core::models::{self, ModelInfo};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tokio::io::AsyncWriteExt;

#[derive(Clone, serde::Serialize)]
pub struct Progress {
    pub id: String,
    pub done: u64,
    pub total: u64,
    pub state: &'static str,
    pub error: Option<String>,
}

pub fn model_path(dir: &Path, m: &ModelInfo) -> PathBuf {
    dir.join(m.file)
}

pub async fn fetch(
    dir: PathBuf,
    m: &'static ModelInfo,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(Progress) + Send,
) -> Result<PathBuf, String> {
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| e.to_string())?;
    let target = model_path(&dir, m);
    let part = target.with_extension("bin.part");
    let client = reqwest::Client::builder()
        .user_agent(concat!("H-Voice/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(models::url(m))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("server answered {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(m.bytes);
    let mut file = tokio::fs::File::create(&part)
        .await
        .map_err(|e| e.to_string())?;
    let mut done = 0u64;
    let mut last_report = 0u64;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            drop(file);
            let _ = tokio::fs::remove_file(&part).await;
            return Err("cancelled".into());
        }
        let chunk = chunk.map_err(|e| e.to_string())?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        done += chunk.len() as u64;
        if done - last_report > 2_000_000 || done == total {
            last_report = done;
            on_progress(Progress {
                id: m.id.into(),
                done,
                total,
                state: "downloading",
                error: None,
            });
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    on_progress(Progress {
        id: m.id.into(),
        done,
        total,
        state: "checking",
        error: None,
    });
    let p2 = part.clone();
    let verified = tokio::task::spawn_blocking(move || models::verify(&p2, m))
        .await
        .map_err(|e| e.to_string())?;
    if let Err(e) = verified {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(e.to_string());
    }
    tokio::fs::rename(&part, &target)
        .await
        .map_err(|e| e.to_string())?;
    Ok(target)
}
