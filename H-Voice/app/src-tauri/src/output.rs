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

/// How long the app we pasted into gets to read the clipboard before the old
/// content goes back. A busy app on a slow computer can take most of a second
/// to get to the paste, and then it would paste the old content instead.
pub const PUT_BACK_AFTER: Duration = Duration::from_millis(1000);

/// Kept alive for the whole run: on Linux the clipboard only holds our text
/// while this object exists.
pub struct ClipboardKeeper {
    cb: Mutex<Option<arboard::Clipboard>>,
    /// What goes back on the clipboard once the wait after a paste is over,
    /// with the text we pasted, numbered so a late wait knows it was replaced.
    /// The wait runs on its own, so the next dictation can start at once; a
    /// paste during the wait takes over what the user had copied.
    pending: Mutex<(u64, Option<(Saved, String)>)>,
}

impl ClipboardKeeper {
    pub fn new() -> Self {
        ClipboardKeeper {
            cb: Mutex::new(arboard::Clipboard::new().ok()),
            pending: Mutex::new((0, None)),
        }
    }
    fn with<T>(
        &self,
        f: impl FnOnce(&mut arboard::Clipboard) -> Result<T, arboard::Error>,
    ) -> Result<T, String> {
        let mut g = self.cb.lock().unwrap();
        if g.is_none() {
            *g = arboard::Clipboard::new().ok();
        }
        let cb = g.as_mut().ok_or("clipboard is not available")?;
        f(cb).map_err(|e| e.to_string())
    }
    pub fn get(&self) -> Option<String> {
        self.with(|c| c.get_text()).ok()
    }
    /// The text on the clipboard now, keeping why it could not be read.
    fn text_now(&self) -> Result<String, arboard::Error> {
        let mut g = self.cb.lock().unwrap();
        if g.is_none() {
            *g = arboard::Clipboard::new().ok();
        }
        match g.as_mut() {
            Some(c) => c.get_text(),
            None => Err(arboard::Error::ClipboardNotSupported),
        }
    }
    pub fn set(&self, text: &str) -> Result<(), String> {
        self.with(|c| c.set_text(text.to_string()))
    }
    /// Whatever the user has copied: files, formatted text, plain text or a
    /// picture. Asking only for text lost a copied screenshot or file when
    /// the clipboard was put back after a paste.
    fn save(&self) -> Saved {
        let files = self.with(|c| c.get().file_list()).ok();
        let html = self.with(|c| c.get().html()).ok();
        let text = self.get();
        let wants_image = files.as_ref().is_none_or(|f| f.is_empty())
            && html.as_ref().is_none_or(|h| h.is_empty())
            && text.as_ref().is_none_or(|t| t.is_empty());
        let image = if wants_image {
            self.with(|c| c.get_image()).ok()
        } else {
            None
        };
        Saved::pick(files, html, text, image)
    }
    /// What to put back after this paste: what the user had copied. When an
    /// earlier paste is still waiting to put that back, it is taken over, so a
    /// second dictation right after the first does not keep the first one's
    /// text instead of the user's own.
    fn before_paste(&self) -> Saved {
        let mut p = self.pending.lock().unwrap();
        p.0 += 1;
        let waiting = p.1.take();
        // Holding `pending` until the old content is read keeps a late wait
        // from putting it back in the middle.
        match take_over(waiting, || self.text_now()) {
            Some(saved) => saved,
            None => self.save(),
        }
    }
    /// Nothing goes back after this paste; an earlier wait is called off.
    fn forget_waiting(&self) {
        let mut p = self.pending.lock().unwrap();
        p.0 += 1;
        p.1 = None;
    }
    fn hold(&self, saved: Saved, ours: &str) -> u64 {
        let mut p = self.pending.lock().unwrap();
        p.0 += 1;
        p.1 = Some((saved, ours.to_string()));
        p.0
    }
    /// After `PUT_BACK_AFTER`, puts back what the user had copied, unless a
    /// newer paste took it over or something new was copied meanwhile.
    pub fn put_back_after_paste(&self, ticket: u64) {
        let mut p = self.pending.lock().unwrap();
        if p.0 != ticket {
            return;
        }
        let Some((saved, ours)) = p.1.take() else {
            return;
        };
        if !still_ours(self.text_now(), &ours) {
            eprintln!("h-voice: something new was copied; the clipboard is left as it is");
        } else if let Err(e) = self.put_back(saved) {
            eprintln!("h-voice: could not put the clipboard back: {e}");
        }
    }
    fn put_back(&self, saved: Saved) -> Result<(), String> {
        match saved {
            Saved::Nothing => Ok(()),
            Saved::Files(f) => self.with(|c| c.set().file_list(&f)),
            Saved::Html { html, text } => self.with(|c| c.set().html(html, text)),
            Saved::Text(t) => self.set(&t),
            Saved::Image(i) => self.with(|c| c.set_image(i)),
        }
    }
}

/// What was on the clipboard before we pasted, to put back afterwards.
#[derive(Debug)]
enum Saved {
    Nothing,
    Files(Vec<std::path::PathBuf>),
    Html { html: String, text: Option<String> },
    Text(String),
    Image(arboard::ImageData<'static>),
}

impl Saved {
    /// Copied files first (Explorer and Finder also offer their names as
    /// text), then formatted text with its plain version, then plain text,
    /// then a picture.
    fn pick(
        files: Option<Vec<std::path::PathBuf>>,
        html: Option<String>,
        text: Option<String>,
        image: Option<arboard::ImageData<'static>>,
    ) -> Saved {
        let text = text.filter(|t| !t.is_empty());
        if let Some(f) = files.filter(|f| !f.is_empty()) {
            return Saved::Files(f);
        }
        if let Some(h) = html.map(|h| html_fragment(&h)).filter(|h| !h.is_empty()) {
            return Saved::Html { html: h, text };
        }
        if let Some(t) = text {
            return Saved::Text(t);
        }
        match image {
            Some(i) if i.width > 0 && i.height > 0 => Saved::Image(i),
            _ => Saved::Nothing,
        }
    }
}

/// What an earlier paste was waiting to put back, if the clipboard still holds
/// that paste's text. If the user copied something since, that is what they
/// have now, and it is read afresh instead.
fn take_over(
    waiting: Option<(Saved, String)>,
    now: impl FnOnce() -> Result<String, arboard::Error>,
) -> Option<Saved> {
    let (saved, ours) = waiting?;
    still_ours(now(), &ours).then_some(saved)
}

/// Whether the clipboard still holds the text we pasted. If something else
/// was copied while we waited (the user pressed Ctrl+C, or the app copied),
/// putting the old content back would wipe what was just copied.
fn still_ours(now: Result<String, arboard::Error>, ours: &str) -> bool {
    match now {
        Ok(t) => t.replace("\r\n", "\n") == ours.replace("\r\n", "\n"),
        // Something without text (a file, a picture) was copied.
        Err(arboard::Error::ContentNotAvailable) => false,
        // The clipboard could not be read just now: we cannot tell, so put
        // the old content back as before.
        Err(_) => true,
    }
}

/// Windows keeps HTML on the clipboard with a header ("Version:0.9
/// StartHTML:..."). Putting that back as it is would wrap it a second time,
/// so keep only the part that was copied.
fn html_fragment(h: &str) -> String {
    if !h.starts_with("Version:") {
        return h.to_string();
    }
    let num = |key: &str| -> Option<usize> {
        let at = h.find(key)? + key.len();
        let digits: String = h[at..].chars().take_while(|c| c.is_ascii_digit()).collect();
        digits.parse().ok()
    };
    match (num("StartFragment:"), num("EndFragment:")) {
        (Some(a), Some(b))
            if a <= b && b <= h.len() && h.is_char_boundary(a) && h.is_char_boundary(b) =>
        {
            h[a..b].to_string()
        }
        _ => h.to_string(),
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
) -> Result<(Delivered, Option<u64>), String> {
    if text.is_empty() {
        return Err("empty".into());
    }
    match how {
        Output::Clipboard => {
            cb.set(text)?;
            Ok((Delivered::Copied, None))
        }
        Output::Type => {
            let mut e = Enigo::new(&EnigoSettings::default()).map_err(|e| e.to_string())?;
            release_modifiers(&mut e);
            std::thread::sleep(Duration::from_millis(40));
            e.text(text).map_err(|e| e.to_string())?;
            Ok((Delivered::Typed, None))
        }
        Output::Paste => {
            let previous = if restore {
                cb.before_paste()
            } else {
                cb.forget_waiting();
                Saved::Nothing
            };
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
                return Ok((Delivered::Copied, None));
            }
            // The old content goes back later, from `put_back_after_paste`, so
            // the app is ready for the next dictation as soon as it pasted.
            let ticket = match previous {
                Saved::Nothing => None,
                saved => Some(cb.hold(saved, text)),
            };
            Ok((Delivered::Pasted, ticket))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::borrow::Cow;
    use std::path::PathBuf;

    fn img() -> arboard::ImageData<'static> {
        arboard::ImageData {
            width: 1,
            height: 1,
            bytes: Cow::Owned(vec![255, 0, 0, 255]),
        }
    }

    #[test]
    fn copied_files_and_pictures_are_kept_not_only_text() {
        let f = vec![PathBuf::from("C:/Users/me/report.pdf")];
        let s = Saved::pick(Some(f.clone()), None, Some("report.pdf".into()), None);
        assert!(matches!(s, Saved::Files(x) if x == f));
        let s = Saved::pick(None, None, None, Some(img()));
        assert!(matches!(s, Saved::Image(i) if i.width == 1));
        let s = Saved::pick(
            None,
            Some("<b>hi</b>".into()),
            Some("hi".into()),
            Some(img()),
        );
        assert!(
            matches!(s, Saved::Html { html, text } if html == "<b>hi</b>" && text.as_deref() == Some("hi"))
        );
        let s = Saved::pick(Some(vec![]), Some(String::new()), Some("old".into()), None);
        assert!(matches!(s, Saved::Text(t) if t == "old"));
        assert!(matches!(
            Saved::pick(None, None, Some(String::new()), None),
            Saved::Nothing
        ));
    }

    #[test]
    fn a_second_paste_during_the_wait_keeps_what_the_user_had_copied() {
        // The first dictation still waits to put "user's" back, and the
        // clipboard holds its text: the second paste takes "user's" over.
        let waiting = Some((Saved::Text("user's".into()), "first".to_string()));
        match take_over(waiting, || Ok("first".into())) {
            Some(Saved::Text(t)) => assert_eq!(t, "user's"),
            other => panic!("expected the user's text, got {other:?}"),
        }
        // The user copied something new meanwhile: that is read afresh.
        let waiting = Some((Saved::Text("user's".into()), "first".to_string()));
        assert!(take_over(waiting, || Ok("new copy".into())).is_none());
        // Nothing was waiting.
        assert!(take_over(None, || Ok("x".into())).is_none());
    }

    #[test]
    fn what_was_copied_during_the_wait_is_not_overwritten() {
        // Our text is still there: put the old content back.
        assert!(still_ours(Ok("hello".into()), "hello"));
        assert!(still_ours(Ok("a\r\nb".into()), "a\nb"));
        // The user copied other text, a file or a picture meanwhile: leave it.
        assert!(!still_ours(Ok("just copied".into()), "hello"));
        assert!(!still_ours(
            Err(arboard::Error::ContentNotAvailable),
            "hello"
        ));
        // Could not read it: as before, put the old content back.
        assert!(still_ours(Err(arboard::Error::ClipboardOccupied), "hello"));
    }

    #[test]
    fn windows_html_header_is_not_put_back_twice() {
        let body = "<html><body><!--StartFragment--><b>hi</b><!--EndFragment--></body></html>";
        let head = "Version:0.9\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\nStartFragment:FFFFFFFFFF\r\nEndFragment:EEEEEEEEEE\r\n";
        let start = head.len() + body.find("<b>").unwrap();
        let end = head.len() + body.find("<!--EndFragment").unwrap();
        let h = head
            .replace("FFFFFFFFFF", &format!("{start:010}"))
            .replace("EEEEEEEEEE", &format!("{end:010}"))
            + body;
        assert_eq!(html_fragment(&h), "<b>hi</b>");
        assert_eq!(html_fragment("<b>hi</b>"), "<b>hi</b>");
    }
}
