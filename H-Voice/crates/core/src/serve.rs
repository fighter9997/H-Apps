//! The speech engine in a separate process.
//!
//! The app's own engine is built for processors with AVX2. Many cheap
//! laptops (Celeron, Pentium Silver, older Core i3/i5) don't have it, and
//! the engine would stop the app with "illegal instruction". For those, the
//! installer also carries a copy of the engine built for any 64-bit
//! processor. It runs as a child process ("hvoice-cli serve"), loads the
//! model once, and answers one request at a time over its stdin and stdout:
//!
//!   request:  one JSON line {"samples": N, "options": {...}}, then N
//!             little-endian f32 samples (16 kHz mono)
//!   answer:   one JSON line, a Transcript or {"error": "..."}
//!
//! The first line the child writes says whether the model loaded.

use crate::engine::{Engine, EngineError, Options, Transcript};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

#[derive(serde::Serialize, serde::Deserialize)]
struct Request {
    samples: usize,
    options: Options,
}

/// Run the engine for requests on `input` until it closes.
pub fn serve(model: &Path, gpu: bool, input: impl Read, mut output: impl Write) -> i32 {
    let eng = match Engine::load(model, gpu) {
        Ok(e) => e,
        Err(e) => {
            let _ = writeln!(output, "{}", serde_json::json!({"error": e.to_string()}));
            return 1;
        }
    };
    let _ = writeln!(
        output,
        "{}",
        serde_json::json!({"ready": true, "system": crate::engine::system_info()})
    );
    let _ = output.flush();
    let mut input = BufReader::new(input);
    loop {
        let mut line = String::new();
        match input.read_line(&mut line) {
            Ok(0) | Err(_) => return 0,
            Ok(_) => {}
        }
        if line.trim().is_empty() {
            continue;
        }
        let answer = match serde_json::from_str::<Request>(&line) {
            Err(e) => serde_json::json!({"error": format!("bad request: {e}")}),
            Ok(r) => {
                let mut bytes = vec![0u8; r.samples * 4];
                if input.read_exact(&mut bytes).is_err() {
                    return 0;
                }
                let samples: Vec<f32> = bytes
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .map(|b| f32::from_le_bytes(*b))
                    .collect();
                match eng.transcribe(&samples, &r.options) {
                    Ok(t) => serde_json::to_value(&t).unwrap_or_default(),
                    Err(e) => serde_json::json!({"error": e.to_string()}),
                }
            }
        };
        if writeln!(output, "{answer}")
            .and_then(|_| output.flush())
            .is_err()
        {
            return 0;
        }
    }
}

/// The app's side: a running child engine.
pub struct Remote {
    io: Mutex<(Child, ChildStdin, BufReader<ChildStdout>)>,
    pub system: String,
}

impl Remote {
    /// Start `exe serve --model MODEL --cpu` and wait until the model is loaded.
    pub fn start(exe: &Path, model: &Path) -> Result<Remote, EngineError> {
        let mut cmd = Command::new(exe);
        cmd.arg("serve")
            .arg("--model")
            .arg(model)
            .arg("--cpu")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // No console window flashing up behind the app.
            cmd.creation_flags(0x0800_0000);
        }
        let mut child = cmd
            .spawn()
            .map_err(|e| EngineError::Load(format!("could not start {}: {e}", exe.display())))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| EngineError::Load("no stdin".into()))?;
        let mut stdout = BufReader::new(
            child
                .stdout
                .take()
                .ok_or_else(|| EngineError::Load("no stdout".into()))?,
        );
        let mut line = String::new();
        stdout
            .read_line(&mut line)
            .map_err(|e| EngineError::Load(e.to_string()))?;
        let v: serde_json::Value = serde_json::from_str(line.trim()).map_err(|_| {
            let _ = child.kill();
            EngineError::Load("the speech engine stopped while loading the model".into())
        })?;
        if let Some(e) = v.get("error").and_then(|e| e.as_str()) {
            let _ = child.kill();
            return Err(EngineError::Load(e.to_string()));
        }
        let system = v["system"].as_str().unwrap_or_default().to_string();
        Ok(Remote {
            io: Mutex::new((child, stdin, stdout)),
            system,
        })
    }

    pub fn transcribe(&self, samples16k: &[f32], o: &Options) -> Result<Transcript, EngineError> {
        let mut g = self
            .io
            .lock()
            .map_err(|_| EngineError::Run("engine busy".into()))?;
        let (_, stdin, stdout) = &mut *g;
        let head = serde_json::to_string(&Request {
            samples: samples16k.len(),
            options: o.clone(),
        })
        .map_err(|e| EngineError::Run(e.to_string()))?;
        let mut body = Vec::with_capacity(head.len() + 1 + samples16k.len() * 4);
        body.extend_from_slice(head.as_bytes());
        body.push(b'\n');
        for s in samples16k {
            body.extend_from_slice(&s.to_le_bytes());
        }
        let gone = |_| EngineError::Run("the speech engine stopped".into());
        stdin.write_all(&body).map_err(gone)?;
        stdin.flush().map_err(gone)?;
        let mut line = String::new();
        match stdout.read_line(&mut line) {
            Ok(n) if n > 0 => {}
            _ => return Err(EngineError::Run("the speech engine stopped".into())),
        }
        let v: serde_json::Value =
            serde_json::from_str(line.trim()).map_err(|e| EngineError::Run(e.to_string()))?;
        if let Some(e) = v.get("error").and_then(|e| e.as_str()) {
            return Err(EngineError::Run(e.to_string()));
        }
        serde_json::from_value(v).map_err(|e| EngineError::Run(e.to_string()))
    }

    /// False once the child has exited (it crashed or was killed).
    pub fn alive(&self) -> bool {
        match self.io.lock() {
            Ok(mut g) => matches!(g.0.try_wait(), Ok(None)),
            Err(_) => false,
        }
    }
}

impl Drop for Remote {
    fn drop(&mut self) {
        if let Ok(mut g) = self.io.lock() {
            let _ = g.0.kill();
            let _ = g.0.wait();
        }
    }
}
