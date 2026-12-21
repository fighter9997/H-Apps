//! What a press or release of the shortcut means, as a small state machine
//! with no OS code in it, so every case can be tested.

use crate::settings::Mode;

/// A press-and-release shorter than this counts as a tap.
/// In hold mode, a tap starts hands-free recording until the next press.
pub const TAP_MS: u64 = 350;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Idle,
    /// Recording while the key is held (hold mode) or after a press (toggle mode).
    Recording,
    /// Hold mode after a quick tap: keeps recording until the next press.
    HandsFree,
    /// Turning speech into text.
    Working,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event {
    Pressed,
    /// Released after being held for this many milliseconds.
    Released {
        held_ms: u64,
    },
    /// Escape or the tray's cancel item.
    Cancel,
    /// Recording reached the time limit.
    TimeLimit,
    /// Text was typed (or the attempt failed).
    Finished,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Nothing,
    StartRecording,
    StopAndTranscribe,
    Discard,
}

pub fn step(phase: Phase, mode: Mode, ev: Event) -> (Phase, Action) {
    use Action::*;
    use Event::*;
    use Phase::*;
    match (phase, mode, ev) {
        (Idle, _, Pressed) => (Recording, StartRecording),
        (Idle, _, _) => (Idle, Nothing),

        (Recording, Mode::Hold, Released { held_ms }) if held_ms < TAP_MS => (HandsFree, Nothing),
        (Recording, Mode::Hold, Released { .. }) => (Working, StopAndTranscribe),
        (Recording, Mode::Hold, Pressed) => (Recording, Nothing), // key repeat
        (Recording, Mode::Toggle, Pressed) => (Working, StopAndTranscribe),
        (Recording, Mode::Toggle, Released { .. }) => (Recording, Nothing),

        (HandsFree, _, Pressed) => (Working, StopAndTranscribe),
        (HandsFree, _, Released { .. }) => (HandsFree, Nothing),

        (Recording | HandsFree, _, TimeLimit) => (Working, StopAndTranscribe),
        (Recording | HandsFree, _, Cancel) => (Idle, Discard),
        (Recording | HandsFree, _, Finished) => (phase, Nothing),

        (Working, _, Finished) => (Idle, Nothing),
        // While working, a new press is ignored so text is never typed twice
        // or out of order.
        (Working, _, _) => (Working, Nothing),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Action::*;
    use Event::*;
    use Phase::*;

    fn run(mode: Mode, events: &[Event]) -> Vec<(Phase, Action)> {
        let mut p = Idle;
        events
            .iter()
            .map(|&e| {
                let r = step(p, mode, e);
                p = r.0;
                r
            })
            .collect()
    }

    #[test]
    fn hold_to_talk() {
        let r = run(
            Mode::Hold,
            &[Pressed, Pressed, Released { held_ms: 2000 }, Finished],
        );
        assert_eq!(
            r,
            vec![
                (Recording, StartRecording),
                (Recording, Nothing),
                (Working, StopAndTranscribe),
                (Idle, Nothing)
            ]
        );
    }

    #[test]
    fn hold_mode_tap_goes_hands_free() {
        let r = run(
            Mode::Hold,
            &[
                Pressed,
                Released { held_ms: 120 },
                Pressed,
                Released { held_ms: 80 },
                Finished,
            ],
        );
        assert_eq!(r[1], (HandsFree, Nothing));
        assert_eq!(r[2], (Working, StopAndTranscribe));
        assert_eq!(r[3], (Working, Nothing));
        assert_eq!(r[4], (Idle, Nothing));
    }

    #[test]
    fn toggle_mode() {
        let r = run(
            Mode::Toggle,
            &[
                Pressed,
                Released { held_ms: 50 },
                Pressed,
                Released { held_ms: 50 },
                Finished,
            ],
        );
        assert_eq!(r[0], (Recording, StartRecording));
        assert_eq!(r[1], (Recording, Nothing));
        assert_eq!(r[2], (Working, StopAndTranscribe));
        assert_eq!(r[4], (Idle, Nothing));
    }

    #[test]
    fn cancel_and_limits() {
        assert_eq!(step(Recording, Mode::Hold, Cancel), (Idle, Discard));
        assert_eq!(step(HandsFree, Mode::Hold, Cancel), (Idle, Discard));
        assert_eq!(
            step(Recording, Mode::Toggle, TimeLimit),
            (Working, StopAndTranscribe)
        );
        assert_eq!(step(Idle, Mode::Hold, Cancel), (Idle, Nothing));
        assert_eq!(
            step(Idle, Mode::Hold, Released { held_ms: 5 }),
            (Idle, Nothing)
        );
    }

    #[test]
    fn busy_ignores_presses() {
        for e in [Pressed, Released { held_ms: 1000 }, Cancel, TimeLimit] {
            assert_eq!(step(Working, Mode::Hold, e), (Working, Nothing));
            assert_eq!(step(Working, Mode::Toggle, e), (Working, Nothing));
        }
    }

    #[test]
    fn every_state_event_pair_is_handled() {
        // No combination panics and Working is only left by Finished.
        for p in [Idle, Recording, HandsFree, Working] {
            for m in [Mode::Hold, Mode::Toggle] {
                for e in [
                    Pressed,
                    Released { held_ms: 0 },
                    Released { held_ms: 9999 },
                    Cancel,
                    TimeLimit,
                    Finished,
                ] {
                    let (np, _) = step(p, m, e);
                    if p == Working && np != Working {
                        assert_eq!(e, Finished);
                    }
                }
            }
        }
    }
}
