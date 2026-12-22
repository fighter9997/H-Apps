//! H! Voice core: everything that is not window or keyboard code, so it can
//! be tested on its own.

pub mod audio;
pub mod eval;
pub mod models;
pub mod prompt;
pub mod session;
pub mod settings;
pub mod text;

#[cfg(feature = "whisper")]
pub mod engine;
#[cfg(feature = "whisper")]
pub mod serve;

pub const APP_NAME: &str = "H! Voice";
