//! Microphone recording on its own thread (audio streams cannot move between
//! threads on every OS). Nothing is recorded unless `start` was called, and
//! audio is kept only in memory.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};

pub struct Recording {
    pub samples: Vec<f32>,
    pub channels: u16,
    pub rate: u32,
}

enum Cmd {
    Start(Option<String>, Sender<Result<(), String>>),
    Stop(Sender<Option<Recording>>),
}

#[derive(Clone)]
pub struct Recorder {
    tx: Sender<Cmd>,
    /// Current input level (0..1) as f32 bits, for the level meter.
    pub level: Arc<AtomicU32>,
    /// Set once the first audio arrives after `start`. Some systems take a
    /// moment to open the microphone; the user is told to speak only then.
    pub live: Arc<AtomicBool>,
}

pub fn input_devices() -> Vec<String> {
    let host = cpal::default_host();
    host.input_devices()
        .map(|it| it.filter_map(|d| d.name().ok()).collect())
        .unwrap_or_default()
}

impl Recorder {
    pub fn spawn() -> Recorder {
        let (tx, rx) = channel::<Cmd>();
        let level = Arc::new(AtomicU32::new(0));
        let lvl = level.clone();
        let live = Arc::new(AtomicBool::new(false));
        let lv = live.clone();
        std::thread::Builder::new()
            .name("h-voice-mic".into())
            .spawn(move || {
                let mut active: Option<Active> = None;
                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        Cmd::Start(device, reply) => {
                            active = None;
                            lv.store(false, Ordering::SeqCst);
                            let r = open(device.as_deref(), lvl.clone(), lv.clone());
                            let _ = reply.send(r.as_ref().map(|_| ()).map_err(|e| e.clone()));
                            if let Ok(a) = r {
                                active = Some(a);
                            }
                        }
                        Cmd::Stop(reply) => {
                            let out = active.take().map(|(stream, buf, channels, rate)| {
                                drop(stream);
                                let samples = std::mem::take(&mut *buf.lock().unwrap());
                                Recording {
                                    samples,
                                    channels,
                                    rate,
                                }
                            });
                            lvl.store(0, Ordering::Relaxed);
                            let _ = reply.send(out);
                        }
                    }
                }
            })
            .expect("mic thread");
        Recorder { tx, level, live }
    }

    pub fn start(&self, device: Option<String>) -> Result<(), String> {
        let (tx, rx) = channel();
        self.tx
            .send(Cmd::Start(device, tx))
            .map_err(|e| e.to_string())?;
        rx.recv().map_err(|e| e.to_string())?
    }

    pub fn stop(&self) -> Option<Recording> {
        let (tx, rx) = channel();
        self.tx.send(Cmd::Stop(tx)).ok()?;
        rx.recv().ok().flatten()
    }

    pub fn is_live(&self) -> bool {
        self.live.load(Ordering::Relaxed)
    }

    pub fn level(&self) -> f32 {
        f32::from_bits(self.level.load(Ordering::Relaxed))
    }
}

type Active = (cpal::Stream, Arc<Mutex<Vec<f32>>>, u16, u32);

fn open(
    device_name: Option<&str>,
    level: Arc<AtomicU32>,
    live: Arc<AtomicBool>,
) -> Result<Active, String> {
    let host = cpal::default_host();
    let device = match device_name {
        Some(name) => host
            .input_devices()
            .map_err(|e| e.to_string())?
            .find(|d| d.name().map(|n| n == name).unwrap_or(false))
            .or_else(|| host.default_input_device()),
        None => host.default_input_device(),
    }
    .ok_or_else(|| "no microphone found".to_string())?;
    let cfg = device.default_input_config().map_err(|e| e.to_string())?;
    let channels = cfg.channels();
    let rate = cfg.sample_rate().0;
    eprintln!(
        "h-voice: microphone {:?}, {} ch, {} Hz, {:?}",
        device.name().unwrap_or_default(),
        channels,
        rate,
        cfg.sample_format()
    );
    let buf = Arc::new(Mutex::new(Vec::<f32>::with_capacity(rate as usize * 30)));
    let err = |e| eprintln!("microphone error: {e}");
    let stream_cfg: cpal::StreamConfig = cfg.clone().into();

    macro_rules! build {
        ($t:ty, $conv:expr) => {{
            let b = buf.clone();
            let l = level.clone();
            let lv = live.clone();
            device.build_input_stream(
                &stream_cfg,
                move |data: &[$t], _: &cpal::InputCallbackInfo| {
                    let conv: Vec<f32> = data.iter().map($conv).collect();
                    let rms = hvoice_core::audio::rms(&conv);
                    l.store(rms.to_bits(), Ordering::Relaxed);
                    b.lock().unwrap().extend_from_slice(&conv);
                    if !conv.is_empty() {
                        lv.store(true, Ordering::Relaxed);
                    }
                },
                err,
                None,
            )
        }};
    }
    let stream = match cfg.sample_format() {
        cpal::SampleFormat::F32 => build!(f32, |&s| s),
        cpal::SampleFormat::I16 => build!(i16, |&s| s as f32 / 32768.0),
        cpal::SampleFormat::U16 => build!(u16, |&s| (s as f32 - 32768.0) / 32768.0),
        cpal::SampleFormat::I32 => build!(i32, |&s| s as f32 / 2147483648.0),
        cpal::SampleFormat::U8 => build!(u8, |&s| (s as f32 - 128.0) / 128.0),
        cpal::SampleFormat::I8 => build!(i8, |&s| s as f32 / 128.0),
        cpal::SampleFormat::F64 => build!(f64, |&s| s as f32),
        other => return Err(format!("unsupported microphone format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok((stream, buf, channels, rate))
}
