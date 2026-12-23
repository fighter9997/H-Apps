//! Downloading a speech model once: see crates/fetch. It notices a quiet line,
//! retries by itself and goes on from where it stopped, and cancels at once.

pub use hvoice_fetch::{fetch, model_path, Progress};
