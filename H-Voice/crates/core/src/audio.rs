//! Audio helpers: everything needed to turn what a microphone gives us
//! (any sample rate, any channel count) into what Whisper wants
//! (16 kHz, mono, f32 in -1..1), plus simple loudness checks.

/// Sample rate Whisper expects.
pub const WHISPER_RATE: u32 = 16_000;

/// Average interleaved frames down to one channel.
pub fn to_mono(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }
    interleaved
        .chunks(channels)
        .map(|frame| frame.iter().sum::<f32>() / frame.len() as f32)
        .collect()
}

/// Convert signed 16-bit samples to f32.
pub fn i16_to_f32(samples: &[i16]) -> Vec<f32> {
    samples.iter().map(|&s| s as f32 / 32768.0).collect()
}

/// Convert unsigned 16-bit samples (centred on 32768) to f32.
pub fn u16_to_f32(samples: &[u16]) -> Vec<f32> {
    samples
        .iter()
        .map(|&s| (s as f32 - 32768.0) / 32768.0)
        .collect()
}

/// Resample mono audio. When going down in rate we low-pass first with a
/// windowed-sinc filter so higher frequencies do not fold back as noise,
/// then interpolate linearly. Good enough for speech recognition.
pub fn resample(input: &[f32], from_rate: u32, to_rate: u32) -> Vec<f32> {
    if input.is_empty() || from_rate == 0 || to_rate == 0 {
        return Vec::new();
    }
    if from_rate == to_rate {
        return input.to_vec();
    }
    let filtered;
    let src: &[f32] = if to_rate < from_rate {
        let cutoff = 0.5 * to_rate as f32 / from_rate as f32 * 0.9;
        filtered = lowpass(input, cutoff, 32);
        &filtered
    } else {
        input
    };
    let ratio = from_rate as f64 / to_rate as f64;
    let out_len = ((src.len() as f64) / ratio).floor() as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let pos = i as f64 * ratio;
        let idx = pos.floor() as usize;
        let frac = (pos - idx as f64) as f32;
        let a = src[idx.min(src.len() - 1)];
        let b = src[(idx + 1).min(src.len() - 1)];
        out.push(a + (b - a) * frac);
    }
    out
}

/// Windowed-sinc low-pass FIR. `cutoff` is a fraction of the sample rate (0..0.5).
fn lowpass(input: &[f32], cutoff: f32, half_taps: usize) -> Vec<f32> {
    let n = half_taps * 2 + 1;
    let mut taps = Vec::with_capacity(n);
    for i in 0..n {
        let m = i as f32 - half_taps as f32;
        let sinc = if m == 0.0 {
            2.0 * cutoff
        } else {
            (2.0 * std::f32::consts::PI * cutoff * m).sin() / (std::f32::consts::PI * m)
        };
        // Blackman window
        let w = 0.42 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (n - 1) as f32).cos()
            + 0.08 * (4.0 * std::f32::consts::PI * i as f32 / (n - 1) as f32).cos();
        taps.push(sinc * w);
    }
    let sum: f32 = taps.iter().sum();
    for t in taps.iter_mut() {
        *t /= sum;
    }
    let len = input.len();
    let mut out = vec![0.0f32; len];
    for (i, o) in out.iter_mut().enumerate() {
        let mut acc = 0.0f32;
        for (k, t) in taps.iter().enumerate() {
            let j = i as isize + k as isize - half_taps as isize;
            if j >= 0 && (j as usize) < len {
                acc += input[j as usize] * t;
            }
        }
        *o = acc;
    }
    out
}

/// Root-mean-square level of a block of samples.
pub fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
}

/// True when a recording of at least half a second is exact zeros. A real
/// microphone always picks up a little noise, so this means the system gave
/// the app no sound at all: on a Mac or Windows the microphone permission
/// was refused, or the microphone is switched off.
pub fn is_blocked_mic(samples: &[f32], channels: usize, rate: u32) -> bool {
    let half_second = (rate as usize * channels.max(1)) / 2;
    samples.len() >= half_second.max(1) && samples.iter().all(|s| *s == 0.0)
}

/// Loudest absolute sample.
pub fn peak(samples: &[f32]) -> f32 {
    samples.iter().fold(0.0f32, |m, s| m.max(s.abs()))
}

/// Below this, the loudest 30 ms of a clip is silence on any microphone.
pub const SILENCE_RMS: f32 = 0.0008;
/// Above this, the loudest 30 ms is always treated as possible speech.
pub const LOUD_RMS: f32 = 0.005;
/// In between, speech must stand this many times above the clip's noise floor.
pub const SPEECH_OVER_FLOOR: f32 = 3.0;

/// When trimming, keep everything louder than this share of the loudest
/// window. Relative, so quiet recordings do not lose their quieter words.
pub const TRIM_RELATIVE: f32 = 0.05;

fn window(rate: u32) -> usize {
    ((rate as usize) * 30 / 1000).max(1)
}

fn window_levels(samples: &[f32], rate: u32) -> Vec<f32> {
    samples.chunks(window(rate)).map(rms).collect()
}

/// RMS of the loudest 30 ms window.
pub fn loudest_window(samples: &[f32], rate: u32) -> f32 {
    window_levels(samples, rate).into_iter().fold(0.0, f32::max)
}

/// How loud the speech is: the 95th percentile of the 30 ms windows that
/// stand out from the background, so a moment much louder than the rest (a
/// knock, a cough) does not set it. Only windows above the background count:
/// over the whole clip, a short word in a long wait is less than a few percent
/// of it, the level fell to the room noise, and far-off clicks were kept as
/// speech, giving Whisper long noise to invent text from.
pub fn speech_level(samples: &[f32], rate: u32) -> f32 {
    let v = window_levels(samples, rate);
    if v.is_empty() {
        return 0.0;
    }
    let above = (noise_floor(samples, rate) * SPEECH_OVER_FLOOR).max(SILENCE_RMS);
    let mut s: Vec<f32> = v.iter().copied().filter(|&l| l >= above).collect();
    if s.is_empty() {
        s = v;
    }
    s.sort_by(|a, b| a.total_cmp(b));
    s[(s.len() - 1) * 95 / 100]
}

/// Background level: the quietest tenth of the 30 ms windows.
pub fn noise_floor(samples: &[f32], rate: u32) -> f32 {
    let mut v = window_levels(samples, rate);
    if v.is_empty() {
        return 0.0;
    }
    v.sort_by(|a, b| a.total_cmp(b));
    v[v.len() / 10]
}

/// True when nothing in the clip sounds like speech: it is near-digital
/// silence, or a quiet clip with nothing standing out from its background.
/// Whisper tends to invent sentences for silence, so we never send it silence.
/// Works on quiet microphones too, because it compares against the clip itself.
pub fn is_silent(samples: &[f32], rate: u32) -> bool {
    let loud = loudest_window(samples, rate);
    if loud < SILENCE_RMS {
        return true;
    }
    if loud >= LOUD_RMS {
        return false;
    }
    loud < noise_floor(samples, rate) * SPEECH_OVER_FLOOR
}

/// How much of the clip sounds like a voice: milliseconds of 30 ms windows
/// that stand out from its background (and from digital silence).
pub fn voiced_ms(samples: &[f32], rate: u32) -> u32 {
    let above = (noise_floor(samples, rate) * SPEECH_OVER_FLOOR).max(SILENCE_RMS);
    let n = window_levels(samples, rate)
        .into_iter()
        .filter(|&l| l >= above)
        .count();
    (n * 30) as u32
}

/// First and last sample index of windows above `threshold`.
pub fn speech_bounds(samples: &[f32], rate: u32, threshold: f32) -> Option<(usize, usize)> {
    let win = window(rate);
    let mut first = None;
    let mut last = None;
    for (i, chunk) in samples.chunks(win).enumerate() {
        if rms(chunk) >= threshold {
            if first.is_none() {
                first = Some(i * win);
            }
            last = Some((i * win + chunk.len()).min(samples.len()));
        }
    }
    match (first, last) {
        (Some(a), Some(b)) => Some((a, b)),
        _ => None,
    }
}

/// A stretch at least this long above the background counts as a voice.
const VOICE_RUN_MS: usize = 300;

/// Start of the first and end of the last run of 30 ms windows above
/// `threshold` that lasts at least `run_ms`.
fn long_runs_bounds(
    samples: &[f32],
    rate: u32,
    threshold: f32,
    run_ms: usize,
) -> Option<(usize, usize)> {
    let win = window(rate);
    let need = (run_ms / 30).max(1);
    let (mut first, mut last) = (None, None);
    let mut run_start = 0;
    let mut run = 0;
    for (i, chunk) in samples.chunks(win).enumerate() {
        if rms(chunk) >= threshold {
            if run == 0 {
                run_start = i;
            }
            run += 1;
            if run >= need {
                first.get_or_insert(run_start * win);
                last = Some((i * win + chunk.len()).min(samples.len()));
            }
        } else {
            run = 0;
        }
    }
    first.zip(last)
}

/// Cut leading and trailing silence, keeping `pad_ms` around the speech.
/// Returns nothing for a silent clip.
pub fn trim_silence(samples: &[f32], rate: u32, pad_ms: u32) -> Vec<f32> {
    if is_silent(samples, rate) {
        return Vec::new();
    }
    // Compare with how loud the speech is, not with the single loudest moment:
    // one knock or cough by the microphone would otherwise make the quieter
    // rest of a long dictation count as silence and cut it off.
    let loud = speech_level(samples, rate);
    let floor = noise_floor(samples, rate);
    let threshold = (loud * TRIM_RELATIVE)
        .max(floor * 2.0)
        .max(SILENCE_RMS / 4.0);
    match speech_bounds(samples, rate, threshold) {
        None => Vec::new(),
        Some((a, b)) => {
            // A quieter voice before or after (a second speaker, or the same
            // person further from the mic) is kept too when it stands out from
            // the background for a while; a click or a far-off knock does not.
            let quiet = (floor * SPEECH_OVER_FLOOR).max(SILENCE_RMS / 4.0);
            let (a, b) = match long_runs_bounds(samples, rate, quiet, VOICE_RUN_MS) {
                Some((qa, qb)) if quiet < threshold => (a.min(qa), b.max(qb)),
                _ => (a, b),
            };
            let pad = (rate as usize) * pad_ms as usize / 1000;
            let start = a.saturating_sub(pad);
            let end = (b + pad).min(samples.len());
            samples[start..end].to_vec()
        }
    }
}

/// Cuts a long clip into pieces of at most `max_secs`, each cut at the
/// quietest 30 ms in the last third of its piece (a pause between words), so
/// no word is split. A clip that fits is one piece.
pub fn split_long(samples: &[f32], rate: u32, max_secs: f32) -> Vec<&[f32]> {
    let max = (rate as f32 * max_secs) as usize;
    let win = window(rate);
    let mut out = Vec::new();
    let mut rest = samples;
    while rest.len() > max {
        let from = max * 2 / 3;
        let mut best = max;
        let mut best_level = f32::MAX;
        let mut i = from;
        while i + win <= max {
            let l = rms(&rest[i..i + win]);
            // Ties go to the later cut, for longer pieces.
            if l <= best_level {
                best_level = l;
                best = i + win / 2;
            }
            i += win;
        }
        let (a, b) = rest.split_at(best);
        out.push(a);
        rest = b;
    }
    if !rest.is_empty() || out.is_empty() {
        out.push(rest);
    }
    out
}

/// A pause at least this long between two stretches of speech ends a piece:
/// Whisper, given speech, a pause and more speech, often stops at the pause
/// and drops what comes after it.
pub const PIECE_PAUSE_MS: usize = 600;

/// The shortest piece a long dictation is cut into. Alone, a phrase of a
/// second or two ("ask not") is misheard and can loop ("As not. As not."),
/// and every piece costs Whisper a full window: on old processors, cutting
/// an 11-second speech at each pause made it five times slower than in one go.
pub const MIN_PIECE_SECS: f32 = 4.0;

/// A dictation of up to `max_secs` is heard in one go, as Whisper hears best.
/// A longer one is cut at its pauses into pieces of at least MIN_PIECE_SECS
/// (a sentence or a few), and any piece still longer than `max_secs` at its
/// quietest moments.
pub fn split_at_pauses(samples: &[f32], rate: u32, max_secs: f32) -> Vec<&[f32]> {
    if samples.len() as f32 <= max_secs * rate as f32 {
        return vec![samples];
    }
    let win = window(rate);
    let min_piece = (MIN_PIECE_SECS * rate as f32) as usize;
    let levels = window_levels(samples, rate);
    let floor = noise_floor(samples, rate);
    let quiet = (speech_level(samples, rate) * TRIM_RELATIVE)
        .min(floor * SPEECH_OVER_FLOOR)
        .max(floor * 2.0)
        .max(SILENCE_RMS / 4.0);
    let need = (PIECE_PAUSE_MS / 30).max(1);
    // Cut in the middle of every long enough pause that has speech on both
    // sides, once the piece before it is long enough.
    let mut cuts: Vec<usize> = Vec::new();
    let mut run_start = None;
    for (i, &l) in levels.iter().enumerate() {
        if l < quiet {
            run_start.get_or_insert(i);
        } else if let Some(st) = run_start.take() {
            let cut = ((st + i) / 2) * win;
            if i - st >= need && st > 0 && cut - cuts.last().copied().unwrap_or(0) >= min_piece {
                cuts.push(cut);
            }
        }
    }
    // A short last stretch joins the piece before it.
    if let Some(&last) = cuts.last() {
        if samples.len() - last.min(samples.len()) < min_piece {
            cuts.pop();
        }
    }
    let mut out = Vec::new();
    let mut from = 0;
    for c in cuts.into_iter().chain(std::iter::once(samples.len())) {
        let c = c.min(samples.len());
        if c > from {
            out.extend(split_long(&samples[from..c], rate, max_secs));
            from = c;
        }
    }
    if out.is_empty() {
        out.push(samples);
    }
    out
}

/// Whisper needs at least one second of audio to work well. Pad short
/// clips with silence at the end.
pub fn pad_to_min(mut samples: Vec<f32>, rate: u32, min_ms: u32) -> Vec<f32> {
    let min = rate as usize * min_ms as usize / 1000;
    if samples.len() < min {
        samples.resize(min, 0.0);
    }
    samples
}

/// Raise quiet recordings so the loudest point is around `target` (0..1).
/// Never amplifies more than 10x so noise stays noise, and never lowers.
pub fn normalize(samples: &mut [f32], target: f32) {
    let p = peak(samples);
    if p <= 1e-6 {
        return;
    }
    let gain = (target / p).min(10.0);
    if gain > 1.0 {
        for s in samples.iter_mut() {
            *s *= gain;
        }
    }
}

/// Full pipeline from raw microphone frames to Whisper input.
/// Returns `None` when the clip has no speech.
///
/// The silence check runs on the original level, before any gain, so a
/// quiet room is never boosted into "speech".
pub fn prepare_for_whisper(interleaved: &[f32], channels: usize, rate: u32) -> Option<Vec<f32>> {
    let mono = to_mono(interleaved, channels);
    let s = resample(&mono, rate, WHISPER_RATE);
    let trimmed = trim_silence(&s, WHISPER_RATE, 500);
    if trimmed.is_empty() {
        return None;
    }
    let mut out = trimmed;
    normalize(&mut out, 0.9);
    Some(pad_to_min(out, WHISPER_RATE, 1100))
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_blocked_microphone_is_told_apart_from_a_quiet_room() {
        // Refused permission: the system hands over exact zeros.
        assert!(is_blocked_mic(&[0.0; 16_000], 1, 16_000));
        assert!(is_blocked_mic(&[0.0; 48_000], 2, 48_000));
        // A quiet room still has a little noise.
        let room: Vec<f32> = (0..16_000)
            .map(|i| 0.0004 * ((i * 7919 % 13) as f32 - 6.0))
            .collect();
        assert!(!is_blocked_mic(&room, 1, 16_000));
        // A tap of the key too short to tell.
        assert!(!is_blocked_mic(&[0.0; 1_000], 1, 16_000));
        assert!(!is_blocked_mic(&[], 1, 16_000));
    }

    use super::*;

    fn sine(freq: f32, rate: u32, secs: f32, amp: f32) -> Vec<f32> {
        let n = (rate as f32 * secs) as usize;
        (0..n)
            .map(|i| amp * (2.0 * std::f32::consts::PI * freq * i as f32 / rate as f32).sin())
            .collect()
    }

    #[test]
    fn a_quiet_speaker_at_the_end_is_not_trimmed() {
        let r = WHISPER_RATE;
        let gap = vec![0.0f32; (r as f32 * 0.8) as usize];
        let mut s = Vec::new();
        for _ in 0..6 {
            s.extend(sine(200.0, r, 4.0, 0.3));
            s.extend(&gap);
        }
        // 15 seconds of someone 40 times quieter, then the clip ends.
        s.extend(sine(200.0, r, 15.0, 0.3 / 40.0));
        let t = trim_silence(&s, r, 0);
        assert!(
            t.len() as f32 / r as f32 > 43.0,
            "{} s kept",
            t.len() as f32 / r as f32
        );
    }

    #[test]
    fn a_dictation_is_cut_at_each_pause_between_sentences() {
        let r = WHISPER_RATE;
        let mut s = Vec::new();
        let mut gaps = Vec::new();
        for k in 0..5 {
            s.extend(sine(200.0, r, 3.0 + k as f32, 0.2));
            // A short breath inside a sentence is not a cut.
            s.extend(vec![0.0f32; r as usize / 5]);
            s.extend(sine(200.0, r, 1.0, 0.2));
            if k < 4 {
                gaps.push(s.len());
                s.extend(vec![0.0f32; r as usize * 8 / 10]);
            }
        }
        let parts = split_at_pauses(&s, r, 15.0);
        assert_eq!(parts.len(), 5);
        assert_eq!(parts.iter().map(|p| p.len()).sum::<usize>(), s.len());
        let mut at = 0;
        for (p, g) in parts.iter().zip(&gaps) {
            at += p.len();
            assert!(
                at > *g && at < g + r as usize * 8 / 10,
                "cut at {at}, gap at {g}"
            );
        }
        // One sentence with no long pause stays one piece.
        assert_eq!(split_at_pauses(&s[..r as usize * 4], r, 15.0).len(), 1);
    }

    #[test]
    fn a_usual_dictation_with_pauses_is_heard_in_one_go() {
        // Like the 11-second JFK sample: four phrases, pauses of 0.8 s.
        let r = WHISPER_RATE;
        let mut s = Vec::new();
        for (k, secs) in [2.5f32, 1.0, 2.0, 3.0].iter().enumerate() {
            if k > 0 {
                s.extend(vec![0.0f32; r as usize * 8 / 10]);
            }
            s.extend(sine(200.0, r, *secs, 0.2));
        }
        assert_eq!(split_at_pauses(&s, r, 15.0).len(), 1);
    }

    #[test]
    fn a_long_dictation_has_no_piece_shorter_than_four_seconds() {
        let r = WHISPER_RATE;
        let mut s = Vec::new();
        for k in 0..16 {
            if k > 0 {
                s.extend(vec![0.0f32; r as usize * 8 / 10]);
            }
            // short phrases and longer sentences, as people speak
            s.extend(sine(200.0, r, if k % 3 == 1 { 1.0 } else { 3.0 }, 0.2));
        }
        let parts = split_at_pauses(&s, r, 15.0);
        assert!(parts.len() > 1);
        assert_eq!(parts.iter().map(|p| p.len()).sum::<usize>(), s.len());
        for p in &parts {
            let secs = p.len() as f32 / r as f32;
            assert!((MIN_PIECE_SECS..=15.0).contains(&secs), "piece of {secs} s");
        }
    }

    #[test]
    fn long_clips_are_cut_at_pauses() {
        let r = WHISPER_RATE;
        let mut s = Vec::new();
        let mut pauses = Vec::new();
        for _ in 0..12 {
            s.extend(sine(200.0, r, 8.0, 0.3));
            pauses.push(s.len());
            s.extend(vec![0.0f32; r as usize / 2]);
        }
        let parts = split_long(&s, r, 25.0);
        assert_eq!(parts.iter().map(|p| p.len()).sum::<usize>(), s.len());
        assert!(parts.iter().all(|p| p.len() as f32 / r as f32 <= 25.0));
        // Every cut falls inside a pause, not in the middle of sound.
        let mut at = 0;
        for p in &parts[..parts.len() - 1] {
            at += p.len();
            assert!(
                pauses.iter().any(|&q| at >= q && at <= q + r as usize / 2),
                "cut at {at}"
            );
        }
        assert_eq!(split_long(&s[..r as usize * 10], r, 25.0).len(), 1);
        assert_eq!(split_long(&[], r, 25.0).len(), 1);
    }

    #[test]
    fn voiced_time_counts_only_what_stands_out() {
        let r = WHISPER_RATE;
        // Half a second of a word in two seconds of quiet room noise.
        let mut v: Vec<f32> = (0..r as usize * 2)
            .map(|i| 0.0005 * ((i * 7919 % 97) as f32 / 48.0 - 1.0))
            .collect();
        let word = sine(220.0, r, 0.5, 0.2);
        v[r as usize / 2..r as usize / 2 + word.len()].copy_from_slice(&word);
        let ms = voiced_ms(&v, r);
        assert!((450..=560).contains(&ms), "{ms}");
        // A single click is not a voice.
        let mut c = vec![0.0005f32; r as usize * 2];
        c[r as usize] = 0.9;
        assert!(voiced_ms(&c, r) <= 60);
        assert_eq!(voiced_ms(&vec![0.0; r as usize], r), 0);
    }

    #[test]
    fn mono_averages_channels() {
        let st = [1.0, 0.0, 0.5, 0.5, -1.0, 1.0];
        assert_eq!(to_mono(&st, 2), vec![0.5, 0.5, 0.0]);
        assert_eq!(to_mono(&[0.1, 0.2], 1), vec![0.1, 0.2]);
    }

    #[test]
    fn int_conversion_range() {
        let f = i16_to_f32(&[0, 16384, -32768, 32767]);
        assert_eq!(f[0], 0.0);
        assert!((f[1] - 0.5).abs() < 1e-6);
        assert_eq!(f[2], -1.0);
        assert!(f[3] < 1.0 && f[3] > 0.999);
        let u = u16_to_f32(&[32768, 0, 65535]);
        assert_eq!(u[0], 0.0);
        assert_eq!(u[1], -1.0);
    }

    #[test]
    fn resample_lengths() {
        for (from, secs) in [
            (48_000u32, 2.0f32),
            (44_100, 1.5),
            (8_000, 1.0),
            (16_000, 1.0),
            (22_050, 0.7),
        ] {
            let s = sine(300.0, from, secs, 0.5);
            let out = resample(&s, from, WHISPER_RATE);
            let expected = if from == WHISPER_RATE {
                s.len()
            } else {
                (s.len() as f64 * WHISPER_RATE as f64 / from as f64).floor() as usize
            };
            assert_eq!(out.len(), expected, "from {from}");
        }
        assert!(resample(&[], 48_000, 16_000).is_empty());
    }

    #[test]
    fn resample_keeps_speech_band_and_removes_aliases() {
        // 1 kHz tone must survive 48k -> 16k almost unchanged in level.
        let s = sine(1000.0, 48_000, 1.0, 0.5);
        let out = resample(&s, 48_000, 16_000);
        let lvl = rms(&out[1000..out.len() - 1000]);
        assert!((lvl - 0.5 / 2f32.sqrt()).abs() < 0.02, "level {lvl}");
        // 12 kHz is above the new Nyquist (8 kHz) and must be removed,
        // not folded back to 4 kHz.
        let hi = sine(12_000.0, 48_000, 1.0, 0.5);
        let out = resample(&hi, 48_000, 16_000);
        assert!(rms(&out[1000..out.len() - 1000]) < 0.01);
    }

    #[test]
    fn resample_matches_frequency() {
        let s = sine(440.0, 44_100, 1.0, 0.5);
        let out = resample(&s, 44_100, 16_000);
        let crossings = out.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count();
        assert!((438..=442).contains(&crossings), "crossings {crossings}");
    }

    #[test]
    fn silence_detection() {
        assert!(is_silent(&vec![0.0f32; 16_000], 16_000));
        let hum = sine(50.0, 16_000, 1.0, 0.003);
        assert!(is_silent(&hum, 16_000), "faint hum is not speech");
        let voice = sine(200.0, 16_000, 1.0, 0.2);
        assert!(!is_silent(&voice, 16_000));
    }

    #[test]
    fn trim_keeps_padding() {
        let mut s = vec![0.0f32; 16_000];
        s.extend(sine(200.0, 16_000, 0.5, 0.3));
        s.extend(vec![0.0f32; 16_000]);
        let t = trim_silence(&s, 16_000, 200);
        let expect = 8_000 + 2 * 3_200;
        assert!(
            (t.len() as i64 - expect as i64).abs() <= 960,
            "len {}",
            t.len()
        );
        assert!(trim_silence(&vec![0.0; 1000], 16_000, 200).is_empty());
    }

    #[test]
    fn very_quiet_speech_is_kept_and_steady_hum_is_not() {
        // Some microphones (and some test recordings) put speech near
        // -50 dBFS. Words that stand out from the background are speech.
        let mut s = vec![0.0002f32; 8_000];
        s.extend(sine(200.0, 16_000, 0.5, 0.004));
        s.extend(vec![0.0002f32; 4_000]);
        s.extend(sine(240.0, 16_000, 0.5, 0.003));
        s.extend(vec![0.0002f32; 8_000]);
        assert!(!is_silent(&s, 16_000));
        let t = trim_silence(&s, 16_000, 0);
        assert!(t.len() >= 16_000 + 4_000 - 960, "kept {}", t.len());
        // A steady faint hum with nothing standing out is not speech.
        assert!(is_silent(&sine(50.0, 16_000, 2.0, 0.004), 16_000));
        // Near-digital silence never is.
        assert!(is_silent(&vec![0.0003f32; 16_000], 16_000));
    }

    #[test]
    fn a_knock_does_not_cut_off_the_end_of_a_long_dictation() {
        // Talking for a while, a knock on the desk right by the laptop's
        // microphone, then talking on a little further from it. One loud
        // moment must not make the rest count as silence.
        let mut s = vec![0.0f32; 8_000];
        s.extend(sine(200.0, 16_000, 3.0, 0.05));
        s.extend(sine(1_000.0, 16_000, 0.06, 0.9));
        s.extend(sine(180.0, 16_000, 3.0, 0.02));
        let end = s.len();
        s.extend(vec![0.0f32; 16_000]);
        let t = trim_silence(&s, 16_000, 0);
        let spoken = end - 8_000;
        assert!(t.len() + 480 >= spoken, "kept {} of {}", t.len(), spoken);
    }

    #[test]
    fn a_short_word_in_a_long_quiet_clip_does_not_bring_in_far_off_noise() {
        // Hands-free left running: one short word, then a long quiet wait with
        // a faint click near the end. Only the word may go to Whisper: long
        // stretches of room noise make it invent sentences.
        let mut x = 1u32;
        let mut hiss = |n: usize, amp: f32| -> Vec<f32> {
            (0..n)
                .map(|_| {
                    x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    amp * ((x >> 8) as f32 / (1u32 << 24) as f32 * 2.0 - 1.0)
                })
                .collect()
        };
        let mut s = hiss(16_000, 0.0009);
        s.extend(sine(200.0, 16_000, 0.3, 0.1));
        s.extend(hiss(16_000 * 15, 0.0009));
        s.extend(sine(3_000.0, 16_000, 0.09, 0.004));
        s.extend(hiss(16_000 * 3, 0.0009));
        let t = trim_silence(&s, 16_000, 0);
        assert!(t.len() < 16_000, "kept {:.1} s", t.len() as f32 / 16_000.0);
    }

    #[test]
    fn trim_keeps_quiet_words_after_loud_ones() {
        // A quiet recording: a word, a short pause, then a much quieter word.
        // Both must survive (an absolute threshold cut sentences short).
        let mut s = vec![0.0f32; 8_000];
        s.extend(sine(200.0, 16_000, 0.6, 0.05));
        s.extend(vec![0.0005f32; 4_000]);
        s.extend(sine(180.0, 16_000, 0.8, 0.006));
        let quiet_end = s.len();
        s.extend(vec![0.0f32; 16_000]);
        let t = trim_silence(&s, 16_000, 0);
        // From the start of the first word to the end of the quiet word.
        let spoken = quiet_end - 8_000;
        assert!(t.len() + 480 >= spoken, "kept {} of {}", t.len(), spoken);
        // A whole clip this quiet is still speech, not silence.
        assert!(!is_silent(&sine(200.0, 16_000, 1.0, 0.012), 16_000));
    }

    #[test]
    fn normalize_caps_gain() {
        let mut quiet = sine(200.0, 16_000, 0.1, 0.05);
        normalize(&mut quiet, 0.9);
        assert!((peak(&quiet) - 0.5).abs() < 0.01, "10x cap");
        let mut loud = sine(200.0, 16_000, 0.1, 0.95);
        normalize(&mut loud, 0.9);
        assert!((peak(&loud) - 0.95).abs() < 0.01, "never lowers");
        let mut zero = vec![0.0; 10];
        normalize(&mut zero, 0.9);
        assert_eq!(zero, vec![0.0; 10]);
    }

    #[test]
    fn prepare_pipeline() {
        let mut mono = vec![0.0f32; 48_000];
        mono.extend(sine(250.0, 48_000, 0.3, 0.3));
        mono.extend(vec![0.0f32; 48_000]);
        let stereo: Vec<f32> = mono.iter().flat_map(|&s| [s, s]).collect();
        let out = prepare_for_whisper(&stereo, 2, 48_000).expect("speech");
        assert!(out.len() >= 16_000 * 11 / 10, "padded to 1.1 s");
        assert!(out.len() < 16_000 * 2);
        assert!(prepare_for_whisper(&vec![0.0; 96_000], 2, 48_000).is_none());
        // A quiet room hum must not be boosted into speech.
        let hum: Vec<f32> = sine(60.0, 48_000, 2.0, 0.004);
        assert!(prepare_for_whisper(&hum, 1, 48_000).is_none());
    }
}
