//! Putting the text where the user is typing.

use enigo::{Direction, Enigo, Key, Keyboard, Settings as EnigoSettings};
use hvoice_core::settings::Output;
use std::sync::Mutex;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Delivered {
    Pasted,
    Copied,
    Typed,
}

/// Kept alive for the whole run: on Linux the clipboard only holds our text
/// while this object exists.
pub struct ClipboardKeeper(pub Mutex<Option<arboard::Clipboard>>);

impl ClipboardKeeper {
    pub fn new() -> Self {
        ClipboardKeeper(Mutex::new(arboard::Clipboard::new().ok()))
    }
    fn with<T>(
        &self,
        f: impl FnOnce(&mut arboard::Clipboard) -> Result<T, arboard::Error>,
    ) -> Result<T, String> {
        let mut g = self.0.lock().unwrap();
        if g.is_none() {
            *g = arboard::Clipboard::new().ok();
        }
        let cb = g.as_mut().ok_or("clipboard is not available")?;
        f(cb).map_err(|e| e.to_string())
    }
    pub fn get(&self) -> Option<String> {
        self.with(|c| c.get_text()).ok()
    }
    pub fn set(&self, text: &str) -> Result<(), String> {
        self.with(|c| c.set_text(text.to_string()))
    }
}

/// The V key by its place on the keyboard, not by the letter it types. With
/// the Arabic keyboard on (as for most people in Iraq) there is no "v", and
/// asking for the letter typed a stray "v" on Windows and pressed Cmd+A on a
/// Mac, so the text never arrived.
fn paste_key() -> Key {
    if cfg!(target_os = "windows") {
        Key::Other(0x56) // VK_V
    } else if cfg!(target_os = "macos") {
        Key::Other(9) // kVK_ANSI_V
    } else {
        Key::Unicode('v')
    }
}

fn paste_modifier() -> Key {
    if cfg!(target_os = "macos") {
        Key::Meta
    } else {
        Key::Control
    }
}

/// The shortcut keys may still be down when we paste; let them go first so
/// the app sees a clean Ctrl+V (Cmd+V on Mac).
fn release_modifiers(e: &mut Enigo) {
    for k in [Key::Shift, Key::Control, Key::Alt, Key::Meta] {
        let _ = e.key(k, Direction::Release);
    }
}

pub fn deliver(
    text: &str,
    how: Output,
    restore: bool,
    cb: &ClipboardKeeper,
) -> Result<Delivered, String> {
    if text.is_empty() {
        return Err("empty".into());
    }
    match how {
        Output::Clipboard => {
            cb.set(text)?;
            Ok(Delivered::Copied)
        }
        Output::Type => {
            let mut e = Enigo::new(&EnigoSettings::default()).map_err(|e| e.to_string())?;
            release_modifiers(&mut e);
            std::thread::sleep(Duration::from_millis(40));
            e.text(text).map_err(|e| e.to_string())?;
            Ok(Delivered::Typed)
        }
        Output::Paste => {
            let previous = if restore { cb.get() } else { None };
            cb.set(text)?;
            let pasted = (|| -> Result<(), String> {
                let mut e = Enigo::new(&EnigoSettings::default()).map_err(|e| e.to_string())?;
                release_modifiers(&mut e);
                std::thread::sleep(Duration::from_millis(60));
                let m = paste_modifier();
                e.key(m, Direction::Press).map_err(|e| e.to_string())?;
                let r = e
                    .key(paste_key(), Direction::Click)
                    .map_err(|e| e.to_string());
                let _ = e.key(m, Direction::Release);
                r
            })();
            if let Err(err) = pasted {
                // The text is still in the clipboard, so the user can paste it.
                eprintln!("paste failed, text left in clipboard: {err}");
                return Ok(Delivered::Copied);
            }
            if let Some(prev) = previous {
                // Give the app time to read the clipboard before we put the old text back.
                // A busy app on a slow computer can take most of a second to get to the
                // paste, and then it would paste the old text instead.
                std::thread::sleep(Duration::from_millis(1000));
                let _ = cb.set(&prev);
            }
            Ok(Delivered::Pasted)
        }
    }
}
