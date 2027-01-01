use std::cell::RefCell;
use std::process::Command;
use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject};
use objc2::{class, msg_send};
use objc2_foundation::{NSArray, NSString};
use tauri::{AppHandle, Wry};

const DEFAULT_RATE: f32 = 0.50;
// AVSpeechUtterance rate is non-linear (0.0 ~= 0.5x, 0.50 = 1.0x), so 0.28 ~= 0.7x.
const SLOW_RATE: f32 = 0.28;
const AV_SPEECH_BOUNDARY_IMMEDIATE: isize = 0;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KoreanVoice {
    pub id: String,
    pub label: String,
    pub quality: isize,
}

thread_local! {
    static SYNTH: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

pub fn korean_voices() -> &'static [KoreanVoice] {
    static VOICES: OnceLock<Vec<KoreanVoice>> = OnceLock::new();
    VOICES.get_or_init(|| {
        let preferred = preferred_macos_ko_voice_id();
        let raw = query_av_korean_voices();
        rank_korean_voices(raw, preferred.as_deref())
    })
}

pub fn speak(app: &AppHandle<Wry>, text: &str, slow: bool, voice_id: Option<&str>) -> bool {
    let voices = korean_voices();
    let chosen_id = voice_id
        .and_then(|id| voices.iter().find(|v| v.id == id))
        .or_else(|| voices.first())
        .map(|v| v.id.clone());
    let Some(chosen_id) = chosen_id else {
        return false;
    };
    let text = text.to_owned();
    let rate = if slow { SLOW_RATE } else { DEFAULT_RATE };
    app.run_on_main_thread(move || speak_on_main(&text, rate, &chosen_id))
        .is_ok()
}

pub fn stop(app: &AppHandle<Wry>) {
    let _ = app.run_on_main_thread(stop_on_main);
}

fn with_synth(f: impl FnOnce(&AnyObject)) {
    SYNTH.with(|cell| {
        let mut slot = cell.borrow_mut();
        let synth = slot.get_or_insert_with(|| unsafe {
            let obj: Option<Retained<AnyObject>> = msg_send![class!(AVSpeechSynthesizer), new];
            obj.expect("AVSpeechSynthesizer new failed")
        });
        f(synth);
    });
}

fn speak_on_main(text: &str, rate: f32, voice_id: &str) {
    with_synth(|synth| unsafe {
        let _: bool = msg_send![synth, stopSpeakingAtBoundary: AV_SPEECH_BOUNDARY_IMMEDIATE];
        let ns_text = NSString::from_str(text);
        let utter: Option<Retained<AnyObject>> =
            msg_send![class!(AVSpeechUtterance), speechUtteranceWithString: &*ns_text];
        let Some(utter) = utter else {
            return;
        };
        let ns_id = NSString::from_str(voice_id);
        let voice: Option<Retained<AnyObject>> =
            msg_send![class!(AVSpeechSynthesisVoice), voiceWithIdentifier: &*ns_id];
        if let Some(voice) = voice {
            let _: () = msg_send![&*utter, setVoice: &*voice];
        }
        let _: () = msg_send![&*utter, setRate: rate];
        let _: () = msg_send![synth, speakUtterance: &*utter];
    });
}

fn stop_on_main() {
    SYNTH.with(|cell| {
        if let Some(synth) = cell.borrow().as_ref() {
            unsafe {
                let _: bool =
                    msg_send![synth, stopSpeakingAtBoundary: AV_SPEECH_BOUNDARY_IMMEDIATE];
            }
        }
    });
}

fn query_av_korean_voices() -> Vec<KoreanVoice> {
    let Some(cls) = AnyClass::get(c"AVSpeechSynthesisVoice") else {
        return Vec::new();
    };
    let arr: Option<Retained<NSArray<AnyObject>>> = unsafe { msg_send![cls, speechVoices] };
    let Some(arr) = arr else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for i in 0..arr.count() {
        let v = arr.objectAtIndex(i);
        let lang: Retained<NSString> = unsafe { msg_send![&*v, language] };
        if !lang.to_string().to_ascii_lowercase().starts_with("ko") {
            continue;
        }
        let id: Retained<NSString> = unsafe { msg_send![&*v, identifier] };
        let name: Retained<NSString> = unsafe { msg_send![&*v, name] };
        let quality: isize = unsafe { msg_send![&*v, quality] };
        let id_str = id.to_string();
        let name_str = name.to_string();
        out.push(KoreanVoice {
            label: format_voice_label(&name_str, &id_str),
            id: id_str,
            quality,
        });
    }
    out
}

fn preferred_macos_ko_voice_id() -> Option<String> {
    let out = Command::new("defaults")
        .args([
            "read",
            "com.apple.Accessibility",
            "SpokenContentDefaultVoiceSelectionsByLanguage",
        ])
        .output()
        .ok()?;
    parse_preferred_ko_voice(&String::from_utf8_lossy(&out.stdout))
}

fn format_voice_label(name: &str, id: &str) -> String {
    let lower_id = id.to_ascii_lowercase();
    if lower_id.contains("neural") {
        // e.g. com.apple.ttsbundle.gryphon-neural_Minji_ko-KR_premium -> "Minji (Neural)"
        if let Some(after) = id.split("neural_").nth(1)
            && let Some(speaker) = after.split('_').next()
            && !speaker.is_empty()
        {
            return format!("{speaker} (Neural)");
        }
        return format!("{name} (Neural)");
    }
    if lower_id.contains(".compact.") && !name.to_ascii_lowercase().contains("compact") {
        return format!("{name} (Compact)");
    }
    name.to_owned()
}

fn parse_preferred_ko_voice(plist: &str) -> Option<String> {
    let mut in_ko = false;
    for line in plist.lines().map(str::trim) {
        if line.starts_with("boundLanguage =") {
            in_ko = line.contains("= ko;") || line.contains("= \"ko");
        } else if in_ko && let Some(rest) = line.strip_prefix("voiceId =") {
            let id = rest.trim().trim_end_matches(';').trim_matches('"');
            if !id.is_empty() {
                return Some(id.to_owned());
            }
        } else if line.starts_with('}') {
            in_ko = false;
        }
    }
    None
}

fn rank_korean_voices(
    mut voices: Vec<KoreanVoice>,
    preferred_id: Option<&str>,
) -> Vec<KoreanVoice> {
    // Drop novelty Eloquence and super-compact voices when real voices exist
    let clean: Vec<KoreanVoice> = voices
        .iter()
        .filter(|v| {
            let l = v.id.to_ascii_lowercase();
            !l.contains(".eloquence.") && !l.contains(".super-compact.")
        })
        .cloned()
        .collect();
    if !clean.is_empty() {
        voices = clean;
    }
    let priority = |v: &KoreanVoice| -> u8 {
        let l = v.id.to_ascii_lowercase();
        if l.contains("neural") {
            0
        } else if preferred_id == Some(v.id.as_str()) {
            1
        } else if v.quality >= 3 || l.contains(".premium.") {
            2
        } else if v.quality == 2 || l.contains(".enhanced.") {
            3
        } else if l.contains("yuna") {
            4
        } else {
            5
        }
    };
    voices.sort_by_key(|v| (priority(v), v.label.clone()));
    voices
}

#[cfg(test)]
mod tests {
    use super::{KoreanVoice, format_voice_label, parse_preferred_ko_voice, rank_korean_voices};

    #[test]
    fn formats_neural_and_compact_labels() {
        assert_eq!(
            format_voice_label(
                "Voice 2",
                "com.apple.ttsbundle.gryphon-neural_Minji_ko-KR_premium"
            ),
            "Minji (Neural)"
        );
        assert_eq!(
            format_voice_label("Yuna (Premium)", "com.apple.voice.premium.ko-KR.Yuna"),
            "Yuna (Premium)"
        );
        assert_eq!(
            format_voice_label("Yuna", "com.apple.voice.compact.ko-KR.Yuna"),
            "Yuna (Compact)"
        );
    }

    #[test]
    fn ranks_neural_then_preferred_then_premium_and_filters_eloquence() {
        let raw = vec![
            KoreanVoice {
                id: "com.apple.eloquence.ko-KR.Eddy".into(),
                label: "Eddy".into(),
                quality: 1,
            },
            KoreanVoice {
                id: "com.apple.voice.compact.ko-KR.Yuna".into(),
                label: "Yuna (Compact)".into(),
                quality: 1,
            },
            KoreanVoice {
                id: "com.apple.voice.premium.ko-KR.Yuna".into(),
                label: "Yuna (Premium)".into(),
                quality: 3,
            },
            KoreanVoice {
                id: "com.apple.ttsbundle.gryphon-neural_Minji_ko-KR_premium".into(),
                label: "Minji (Neural)".into(),
                quality: 2,
            },
        ];
        let ranked = rank_korean_voices(raw, Some("com.apple.voice.premium.ko-KR.Yuna"));
        let labels: Vec<&str> = ranked.iter().map(|v| v.label.as_str()).collect();
        assert_eq!(
            labels,
            vec!["Minji (Neural)", "Yuna (Premium)", "Yuna (Compact)"]
        );
    }

    #[test]
    fn parses_accessibility_preferred_ko_voice() {
        let plist = r#"(
    ko,
        {
        boundLanguage = ko;
        voiceId = "com.apple.voice.premium.ko-KR.Yuna";
    }
)"#;
        assert_eq!(
            parse_preferred_ko_voice(plist).as_deref(),
            Some("com.apple.voice.premium.ko-KR.Yuna")
        );
    }
}
