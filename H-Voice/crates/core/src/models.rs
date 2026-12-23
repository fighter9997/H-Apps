//! The speech models H! Voice can use. All are OpenAI Whisper weights
//! (MIT licence) converted for whisper.cpp, downloaded once and then used
//! offline. Nothing else is ever downloaded.

use std::io::Read;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelInfo {
    pub id: &'static str,
    pub file: &'static str,
    /// Download size in MB (rounded), shown to the user before they download.
    pub size_mb: u32,
    /// Exact size in bytes, checked after download. 0 = not pinned.
    pub bytes: u64,
    /// SHA-256 of the file, checked after download. Empty = not pinned.
    pub sha256: &'static str,
    pub name_ar: &'static str,
    pub name_en: &'static str,
    pub note_ar: &'static str,
    pub note_en: &'static str,
}

/// A fixed version of the model repository, so a change there never changes
/// what a user downloads (with "main", a replaced file would fail its
/// checksum below for everyone). CI checks each file's size and SHA-256 here.
pub const MODEL_REV: &str = "5359861c739e955e79d9a303bcbc70fb988958b1";
pub const BASE_URL: &str = concat!(
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/",
    "5359861c739e955e79d9a303bcbc70fb988958b1",
    "/"
);

// Sizes and SHA-256 of the files as downloaded from Hugging Face by CI
// (`hvoice-cli hash`, run 2026-12-20). A download is kept only if it matches.
pub const MODELS: &[ModelInfo] = &[
    ModelInfo {
        id: "base",
        file: "ggml-base-q5_1.bin",
        size_mb: 57,
        bytes: 59_707_625,
        sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
        name_ar: "سريع (صغير)",
        name_en: "Fast (small)",
        note_ar: "سريع جداً على أي حاسبة، بس العربي بيه أخطاء هواية. زين للإنكليزي.",
        note_en: "Very fast on any computer. English is fine, Arabic has many mistakes.",
    },
    ModelInfo {
        id: "small",
        file: "ggml-small-q5_1.bin",
        size_mb: 181,
        bytes: 190_085_487,
        sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
        name_ar: "متوازن",
        name_en: "Balanced",
        note_ar: "سريع على أغلب الحاسبات، والعربي زين.",
        note_en: "Quick on most computers, good Arabic.",
    },
    ModelInfo {
        id: "turbo",
        file: "ggml-large-v3-turbo-q5_0.bin",
        size_mb: 547,
        bytes: 574_041_195,
        sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
        name_ar: "أفضل دقة",
        name_en: "Best accuracy",
        note_ar: "أدق شي بالعربي واللهجة العراقية. سريع على Mac، وعلى Windows وLinux يحتاج معالج قوي.",
        note_en: "Most accurate, also for Iraqi Arabic. Quick on a Mac; on Windows and Linux it needs a strong processor.",
    },
];

/// Default model: the most accurate one where it runs on the GPU (Apple
/// Silicon), the balanced one elsewhere, where the big one runs on the CPU
/// and takes far longer (measured on CI: about 20x the clip length).
#[cfg(target_os = "macos")]
pub const DEFAULT_MODEL: &str = "turbo";
#[cfg(not(target_os = "macos"))]
pub const DEFAULT_MODEL: &str = "small";

pub fn find(id: &str) -> Option<&'static ModelInfo> {
    MODELS.iter().find(|m| m.id == id)
}

pub fn url(m: &ModelInfo) -> String {
    format!("{BASE_URL}{}", m.file)
}

/// whisper.cpp model files start with the bytes "lmgg" (0x67676d6c, little-endian).
pub const GGML_MAGIC: [u8; 4] = [0x6c, 0x6d, 0x67, 0x67];

#[derive(Debug, thiserror::Error)]
pub enum VerifyError {
    #[error("file could not be read: {0}")]
    Io(#[from] std::io::Error),
    #[error("not a whisper model file")]
    BadMagic,
    #[error("size {got} bytes, expected {expected}")]
    Size { got: u64, expected: u64 },
    #[error("checksum does not match")]
    Checksum,
}

/// Check a downloaded file is the model we expect. Fails closed: a file that
/// does not match is never loaded.
pub fn verify(path: &Path, m: &ModelInfo) -> Result<(), VerifyError> {
    let meta = std::fs::metadata(path)?;
    if m.bytes != 0 && meta.len() != m.bytes {
        return Err(VerifyError::Size {
            got: meta.len(),
            expected: m.bytes,
        });
    }
    let mut f = std::fs::File::open(path)?;
    let mut magic = [0u8; 4];
    f.read_exact(&mut magic)?;
    if magic != GGML_MAGIC {
        return Err(VerifyError::BadMagic);
    }
    if !m.sha256.is_empty() && sha256_file(path)? != m.sha256 {
        return Err(VerifyError::Checksum);
    }
    Ok(())
}

/// Lighter check for a model file the user picked themselves.
pub fn looks_like_model(path: &Path) -> bool {
    let mut magic = [0u8; 4];
    std::fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut magic))
        .map(|_| magic == GGML_MAGIC)
        .unwrap_or(false)
}

pub fn sha256_file(path: &Path) -> std::io::Result<String> {
    use sha2::{Digest, Sha256};
    let mut f = std::fs::File::open(path)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn registry_is_consistent() {
        assert!(find(DEFAULT_MODEL).is_some());
        assert!(find("nope").is_none());
        let mut ids: Vec<_> = MODELS.iter().map(|m| m.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), MODELS.len(), "ids unique");
        for m in MODELS {
            assert!(url(m).starts_with("https://huggingface.co/"));
            assert!(
                url(m).contains(MODEL_REV),
                "model links stay on the fixed version"
            );
            assert!(m.file.ends_with(".bin"));
            assert!(m.sha256.is_empty() || m.sha256.len() == 64);
            if m.bytes != 0 {
                let mb = m.bytes as f64 / 1_048_576.0;
                assert!((mb - m.size_mb as f64).abs() < 2.0, "{} size_mb", m.id);
            }
        }
    }

    #[test]
    fn verify_rejects_bad_files() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("m.bin");
        std::fs::write(&p, b"<html>not a model</html>").unwrap();
        let fake = ModelInfo {
            bytes: 0,
            sha256: "",
            ..MODELS[0]
        };
        assert!(matches!(verify(&p, &fake), Err(VerifyError::BadMagic)));
        assert!(!looks_like_model(&p));
        assert!(!looks_like_model(&dir.path().join("missing.bin")));

        let mut f = std::fs::File::create(&p).unwrap();
        f.write_all(&GGML_MAGIC).unwrap();
        f.write_all(&[1, 2, 3, 4]).unwrap();
        drop(f);
        assert!(verify(&p, &fake).is_ok());
        assert!(looks_like_model(&p));
        let sized = ModelInfo { bytes: 99, ..fake };
        assert!(matches!(verify(&p, &sized), Err(VerifyError::Size { .. })));
        let hashed = ModelInfo {
            sha256: "00",
            ..fake
        };
        assert!(matches!(verify(&p, &hashed), Err(VerifyError::Checksum)));
        let sum: &'static str = Box::leak(sha256_file(&p).unwrap().into_boxed_str());
        let right = ModelInfo {
            sha256: sum,
            bytes: 8,
            ..fake
        };
        assert!(verify(&p, &right).is_ok());
    }
}
