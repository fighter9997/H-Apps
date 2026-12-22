//! The downloader against a local server that behaves like a bad line:
//! slow, cut in the middle, quiet for ever, or refusing to resume.

use super::*;
use std::sync::Mutex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Clone, Copy, Debug)]
enum Line {
    Good,
    /// Sends this many bytes of a response, then closes the connection.
    CutAt(usize),
    /// Sends this many bytes, then stays open and sends nothing more.
    QuietAt(usize),
    /// Ignores Range and always sends the whole file.
    NoResume,
    Missing,
    /// A Wi-Fi sign-in page: 200 with a small HTML page, whatever was asked.
    Portal,
    /// 206, but from byte 0 whatever Range asked (Content-Range says so).
    WrongStart,
    /// 206 with the right bytes but no Content-Range header.
    Rangeless,
    /// 416 Range Not Satisfiable.
    Unsatisfiable,
    /// 302 back to itself, for ever.
    RedirectLoop,
}

struct Server {
    url: String,
    /// The Range start each request asked for (0 = none).
    ranges: Arc<Mutex<Vec<u64>>>,
}

/// Serves `data` at /model.bin. `lines` says how each request in turn behaves;
/// after the list ends every request is Good.
async fn serve(data: Arc<Vec<u8>>, lines: Vec<Line>) -> Server {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/model.bin", l.local_addr().unwrap());
    let ranges = Arc::new(Mutex::new(Vec::new()));
    let r2 = ranges.clone();
    tokio::spawn(async move {
        let mut n = 0usize;
        loop {
            let (mut s, _) = l.accept().await.unwrap();
            let line = lines.get(n).copied().unwrap_or(Line::Good);
            n += 1;
            let data = data.clone();
            let r3 = r2.clone();
            tokio::spawn(async move {
                let mut buf = vec![0u8; 4096];
                let mut req = Vec::new();
                while !req.windows(4).any(|w| w == b"\r\n\r\n") {
                    let k = s.read(&mut buf).await.unwrap_or(0);
                    if k == 0 {
                        return;
                    }
                    req.extend_from_slice(&buf[..k]);
                }
                let head = String::from_utf8_lossy(&req).to_lowercase();
                let start: u64 = head
                    .lines()
                    .find_map(|h| h.strip_prefix("range: bytes="))
                    .and_then(|v| {
                        v.trim_end_matches('-')
                            .trim_end_matches("-\r")
                            .split('-')
                            .next()
                            .map(|x| x.trim().to_string())
                    })
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(0);
                r3.lock().unwrap().push(start);
                if let Line::Missing = line {
                    let _ = s
                        .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                        .await;
                    return;
                }
                match line {
                    Line::Portal => {
                        let page = b"<html><body>Sign in to the Wi-Fi</body></html>";
                        let h = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\n\r\n", page.len());
                        let _ = s.write_all(h.as_bytes()).await;
                        let _ = s.write_all(page).await;
                        return;
                    }
                    Line::Unsatisfiable => {
                        let h = format!("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{}\r\nContent-Length: 0\r\n\r\n", data.len());
                        let _ = s.write_all(h.as_bytes()).await;
                        return;
                    }
                    Line::RedirectLoop => {
                        let _ = s
                            .write_all(b"HTTP/1.1 302 Found\r\nLocation: /model.bin\r\nContent-Length: 0\r\n\r\n")
                            .await;
                        return;
                    }
                    Line::WrongStart => {
                        let h = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes 0-{}/{}\r\n\r\n",
                            data.len(), data.len() - 1, data.len()
                        );
                        let _ = s.write_all(h.as_bytes()).await;
                        for c in data.chunks(64 * 1024) {
                            if s.write_all(c).await.is_err() {
                                return;
                            }
                        }
                        return;
                    }
                    Line::Rangeless => {
                        let body = &data[start as usize..];
                        let h = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\n\r\n",
                            body.len()
                        );
                        let _ = s.write_all(h.as_bytes()).await;
                        for c in body.chunks(64 * 1024) {
                            if s.write_all(c).await.is_err() {
                                return;
                            }
                        }
                        return;
                    }
                    _ => {}
                }
                let resume = start > 0 && !matches!(line, Line::NoResume);
                let body = if resume {
                    &data[start as usize..]
                } else {
                    &data[..]
                };
                let head = if resume {
                    format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\n\r\n",
                        body.len(), start, data.len() - 1, data.len()
                    )
                } else {
                    format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", body.len())
                };
                let _ = s.write_all(head.as_bytes()).await;
                match line {
                    Line::CutAt(k) => {
                        let _ = s.write_all(&body[..k.min(body.len())]).await;
                        let _ = s.shutdown().await;
                    }
                    Line::QuietAt(k) => {
                        let _ = s.write_all(&body[..k.min(body.len())]).await;
                        tokio::time::sleep(Duration::from_secs(3600)).await;
                    }
                    _ => {
                        for c in body.chunks(64 * 1024) {
                            if s.write_all(c).await.is_err() {
                                return;
                            }
                        }
                    }
                }
            });
        }
    });
    Server { url, ranges }
}

fn model(len: usize) -> (Arc<Vec<u8>>, &'static ModelInfo) {
    use sha2::{Digest, Sha256};
    let mut d: Vec<u8> = (0..len).map(|i| (i * 7 % 251) as u8).collect();
    d[..4].copy_from_slice(&models::GGML_MAGIC);
    let sha: &'static str = Box::leak(hex::encode(Sha256::digest(&d)).into_boxed_str());
    let m = Box::leak(Box::new(ModelInfo {
        id: "test",
        file: "ggml-test.bin",
        size_mb: 1,
        bytes: len as u64,
        sha256: sha,
        name_ar: "",
        name_en: "",
        note_ar: "",
        note_en: "",
    }));
    (Arc::new(d), m)
}

fn quick() -> Options {
    Options {
        stall: Duration::from_millis(800),
        attempts: 5,
        backoff: Duration::from_millis(50),
        connect_timeout: Duration::from_secs(2),
    }
}

async fn run(
    url: &str,
    dir: &Path,
    m: &'static ModelInfo,
    opts: Options,
) -> (Result<PathBuf, String>, Vec<Progress>) {
    let seen = Arc::new(Mutex::new(Vec::new()));
    let s2 = seen.clone();
    let r = fetch_from(
        url,
        dir.to_path_buf(),
        m,
        Arc::new(AtomicBool::new(false)),
        opts,
        move |p| s2.lock().unwrap().push(p),
    )
    .await;
    let v = seen.lock().unwrap().clone();
    (r, v)
}

const LEN: usize = 5_000_000;

#[tokio::test]
async fn good_line() {
    let (data, m) = model(LEN);
    let srv = serve(data.clone(), vec![]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, seen) = run(&srv.url, dir.path(), m, quick()).await;
    let p = r.unwrap();
    assert_eq!(std::fs::read(p).unwrap(), *data);
    // Progress only goes forward and ends at the full size.
    let d: Vec<u64> = seen
        .iter()
        .filter(|p| p.state == "downloading")
        .map(|p| p.done)
        .collect();
    assert!(d.windows(2).all(|w| w[0] <= w[1]));
    assert_eq!(*d.last().unwrap(), LEN as u64);
}

#[tokio::test]
async fn cut_twice_goes_on_from_where_it_stopped() {
    let (data, m) = model(LEN);
    let srv = serve(
        data.clone(),
        vec![Line::CutAt(1_200_000), Line::CutAt(1_500_000)],
    )
    .await;
    let dir = tempfile::tempdir().unwrap();
    let (r, seen) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    // Each new request starts where the last one stopped, not from zero.
    assert_eq!(*srv.ranges.lock().unwrap(), vec![0, 1_200_000, 2_700_000]);
    let retries: Vec<_> = seen.iter().filter(|p| p.state == "retrying").collect();
    assert_eq!(retries.len(), 2);
    assert!(retries.iter().all(|p| p.error.is_some()));
    // The bar never goes back on a retry.
    let d: Vec<u64> = seen
        .iter()
        .filter(|p| p.state != "checking")
        .map(|p| p.done)
        .collect();
    assert!(d.windows(2).all(|w| w[0] <= w[1]), "{d:?}");
}

#[tokio::test]
async fn quiet_line_is_noticed_and_retried() {
    let (data, m) = model(LEN);
    let srv = serve(data.clone(), vec![Line::QuietAt(700_000)]).await;
    let dir = tempfile::tempdir().unwrap();
    let t0 = std::time::Instant::now();
    let (r, seen) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    assert!(t0.elapsed() < Duration::from_secs(10));
    let msg = seen
        .iter()
        .find(|p| p.state == "retrying")
        .and_then(|p| p.error.clone())
        .unwrap();
    assert!(msg.contains("no data"), "{msg}");
    assert_eq!(srv.ranges.lock().unwrap()[1], 700_000);
}

#[tokio::test]
async fn gives_up_with_a_reason_when_the_line_stays_down() {
    let (data, m) = model(LEN);
    let srv = serve(data, vec![Line::QuietAt(100_000); 10]).await;
    let dir = tempfile::tempdir().unwrap();
    let mut o = quick();
    o.attempts = 3;
    let (r, seen) = run(&srv.url, dir.path(), m, o).await;
    let e = r.unwrap_err();
    assert!(e.contains("no data"), "{e}");
    assert_eq!(seen.iter().filter(|p| p.state == "retrying").count(), 2);
    // What was downloaded is kept for next time.
    assert!(part_path(dir.path(), m).exists());
}

#[tokio::test]
async fn cancel_works_while_the_line_is_quiet() {
    let (data, m) = model(LEN);
    let srv = serve(data, vec![Line::QuietAt(300_000)]).await;
    let dir = tempfile::tempdir().unwrap();
    let cancel = Arc::new(AtomicBool::new(false));
    let c2 = cancel.clone();
    let mut o = quick();
    o.stall = Duration::from_secs(60);
    let url = srv.url.clone();
    let d = dir.path().to_path_buf();
    let h = tokio::spawn(async move { fetch_from(&url, d, m, c2, o, |_| {}).await });
    tokio::time::sleep(Duration::from_millis(600)).await;
    let t0 = std::time::Instant::now();
    cancel.store(true, Ordering::Relaxed);
    let r = h.await.unwrap();
    assert_eq!(r.unwrap_err(), "cancelled");
    assert!(
        t0.elapsed() < Duration::from_secs(2),
        "cancel took {:?}",
        t0.elapsed()
    );
    // Kept, so the next try does not start from zero.
    assert_eq!(
        std::fs::metadata(part_path(dir.path(), m)).unwrap().len(),
        300_000
    );
}

#[tokio::test]
async fn server_that_ignores_range_still_gives_a_good_file() {
    let (data, m) = model(LEN);
    let srv = serve(data.clone(), vec![Line::CutAt(2_000_000), Line::NoResume]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, _) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
}

#[tokio::test]
async fn wrong_file_is_not_kept() {
    let (_, m) = model(LEN);
    let (other, _) = model(LEN - 1);
    let mut bad = (*other).clone();
    bad.push(0);
    let srv = serve(Arc::new(bad), vec![]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, _) = run(&srv.url, dir.path(), m, quick()).await;
    assert!(r.is_err());
    assert!(!model_path(dir.path(), m).exists());
    assert!(!part_path(dir.path(), m).exists());
}

#[tokio::test]
async fn missing_file_stops_at_once() {
    let (data, m) = model(LEN);
    let srv = serve(data, vec![Line::Missing; 10]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, seen) = run(&srv.url, dir.path(), m, quick()).await;
    assert!(r.unwrap_err().contains("404"));
    assert_eq!(seen.iter().filter(|p| p.state == "retrying").count(), 0);
}

#[tokio::test]
async fn no_server_at_all() {
    let (_, m) = model(LEN);
    let dir = tempfile::tempdir().unwrap();
    let mut o = quick();
    o.attempts = 2;
    let (r, _) = run("http://127.0.0.1:9/model.bin", dir.path(), m, o).await;
    assert!(r.unwrap_err().contains("connect"));
}

#[tokio::test]
async fn file_held_for_a_moment_at_the_end_still_becomes_the_model() {
    // On Windows an antivirus often holds a file it has just seen written, and
    // the last step (renaming .part to the model) fails for a moment. Here the
    // final name is blocked by a folder that goes away after half a second.
    let (data, m) = model(LEN);
    let srv = serve(data.clone(), vec![]).await;
    let dir = tempfile::tempdir().unwrap();
    let target = model_path(dir.path(), m);
    std::fs::create_dir_all(target.join("held")).unwrap();
    let t2 = target.clone();
    let freed = tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(500)).await;
        std::fs::remove_dir_all(&t2).unwrap();
    });
    let (r, _) = run(&srv.url, dir.path(), m, quick()).await;
    freed.await.unwrap();
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    assert!(!part_path(dir.path(), m).exists());
}

#[tokio::test]
async fn file_held_for_good_gives_an_error_and_keeps_the_download() {
    let (data, m) = model(LEN);
    let srv = serve(data, vec![]).await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(model_path(dir.path(), m).join("held")).unwrap();
    let started = std::time::Instant::now();
    let (r, _) = run(&srv.url, dir.path(), m, quick()).await;
    assert!(r.is_err());
    // It gives up after a few seconds, and the checked download stays for next time.
    assert!(started.elapsed() < Duration::from_secs(20));
    assert_eq!(
        std::fs::metadata(part_path(dir.path(), m)).unwrap().len(),
        LEN as u64
    );
}

#[tokio::test]
async fn sign_in_page_during_a_resume_keeps_what_was_downloaded() {
    // A café or hotel Wi-Fi answers every request with its sign-in page. That
    // page must not replace the 2 MB already downloaded, nor become the model.
    let (data, m) = model(LEN);
    let srv = serve(
        data.clone(),
        vec![Line::CutAt(2_000_000), Line::Portal, Line::Portal],
    )
    .await;
    let dir = tempfile::tempdir().unwrap();
    let (r, _) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    // After the two sign-in pages it still asks for byte 2 000 000, not 0.
    assert_eq!(
        *srv.ranges.lock().unwrap(),
        vec![0, 2_000_000, 2_000_000, 2_000_000]
    );
}

#[tokio::test]
async fn sign_in_page_on_the_first_try_is_not_kept() {
    let (data, m) = model(LEN);
    let srv = serve(data.clone(), vec![Line::Portal]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, seen) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    assert_eq!(seen.iter().filter(|p| p.state == "retrying").count(), 1);
}

#[tokio::test]
async fn a_206_from_the_wrong_byte_is_not_glued_on() {
    let (data, m) = model(LEN);
    let srv = serve(data.clone(), vec![Line::CutAt(2_000_000), Line::WrongStart]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, _) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    assert_eq!(*srv.ranges.lock().unwrap(), vec![0, 2_000_000, 2_000_000]);
}

#[tokio::test]
async fn a_206_without_content_range_but_the_right_length_is_used() {
    let (data, m) = model(LEN);
    let srv = serve(data.clone(), vec![Line::CutAt(2_000_000), Line::Rangeless]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, seen) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    assert_eq!(seen.iter().filter(|p| p.state == "retrying").count(), 1);
}

#[tokio::test]
async fn range_not_satisfiable_starts_the_file_again() {
    let (data, m) = model(LEN);
    let srv = serve(
        data.clone(),
        vec![Line::CutAt(2_000_000), Line::Unsatisfiable],
    )
    .await;
    let dir = tempfile::tempdir().unwrap();
    let (r, _) = run(&srv.url, dir.path(), m, quick()).await;
    assert_eq!(std::fs::read(r.unwrap()).unwrap(), *data);
    assert_eq!(*srv.ranges.lock().unwrap(), vec![0, 2_000_000, 0]);
}

#[tokio::test]
async fn a_redirect_loop_stops_at_once_with_a_reason() {
    let (data, m) = model(LEN);
    let srv = serve(data, vec![Line::RedirectLoop; 100]).await;
    let dir = tempfile::tempdir().unwrap();
    let (r, seen) = run(&srv.url, dir.path(), m, quick()).await;
    let e = r.unwrap_err();
    assert!(e.contains("redirect"), "{e}");
    assert_eq!(seen.iter().filter(|p| p.state == "retrying").count(), 0);
}

#[test]
fn a_full_disk_is_named_plainly() {
    assert_eq!(
        disk_error(&std::io::Error::from_raw_os_error(if cfg!(windows) {
            112
        } else {
            28
        })),
        "DISK_FULL"
    );
    assert!(
        disk_error(&std::io::Error::from(std::io::ErrorKind::PermissionDenied))
            .starts_with("CANT_WRITE")
    );
}
