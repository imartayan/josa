use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const SETTINGS_SCHEMA_VERSION: u32 = 1;
const SETTINGS_FILE: &str = "settings.json";
const HISTORY_FILE: &str = "history.json";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub schema_version: u32,
    pub voice_id: String,
    pub check_updates_on_startup: bool,
    pub last_update_check_ms: u64,
    pub skipped_version: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            voice_id: String::new(),
            check_updates_on_startup: false,
            last_update_check_ms: 0,
            skipped_version: String::new(),
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub voice_id: Option<String>,
    pub check_updates_on_startup: Option<bool>,
    pub last_update_check_ms: Option<u64>,
    pub skipped_version: Option<String>,
}

impl Settings {
    pub fn apply_patch(&mut self, patch: SettingsPatch) {
        if let Some(v) = patch.voice_id {
            self.voice_id = v;
        }
        if let Some(v) = patch.check_updates_on_startup {
            self.check_updates_on_startup = v;
        }
        if let Some(v) = patch.last_update_check_ms {
            self.last_update_check_ms = v;
        }
        if let Some(v) = patch.skipped_version {
            self.skipped_version = v;
        }
        self.schema_version = SETTINGS_SCHEMA_VERSION;
    }
}

pub fn load_settings(data_dir: &Path) -> (Settings, bool) {
    let path = data_dir.join(SETTINGS_FILE);
    let Ok(raw) = fs::read_to_string(&path) else {
        return (Settings::default(), false);
    };
    match serde_json::from_str::<Settings>(&raw) {
        Ok(mut s) => {
            s.schema_version = SETTINGS_SCHEMA_VERSION;
            (s, true)
        }
        Err(err) => {
            eprintln!("josa: corrupt settings.json ({err}), backing up");
            let _ = fs::rename(&path, data_dir.join("settings.json.corrupt"));
            (Settings::default(), false)
        }
    }
}

pub fn save_settings(data_dir: &Path, settings: &Settings) -> Result<(), String> {
    let mut normalized = settings.clone();
    normalized.schema_version = SETTINGS_SCHEMA_VERSION;
    let body = serde_json::to_string_pretty(&normalized).map_err(|e| e.to_string())?;
    atomic_write(&data_dir.join(SETTINGS_FILE), body.as_bytes())
}

pub fn load_history(data_dir: &Path) -> (Vec<serde_json::Value>, bool) {
    let path = data_dir.join(HISTORY_FILE);
    let Ok(raw) = fs::read_to_string(&path) else {
        return (Vec::new(), false);
    };
    match serde_json::from_str::<Vec<serde_json::Value>>(&raw) {
        Ok(items) => (items, true),
        Err(err) => {
            eprintln!("josa: corrupt history.json ({err}), backing up");
            let _ = fs::rename(&path, data_dir.join("history.json.corrupt"));
            (Vec::new(), false)
        }
    }
}

pub fn save_history(data_dir: &Path, items: &[serde_json::Value]) -> Result<(), String> {
    let body = serde_json::to_string(items).map_err(|e| e.to_string())?;
    atomic_write(&data_dir.join(HISTORY_FILE), body.as_bytes())
}

fn atomic_write(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = tmp_path(dest);
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    if let Err(err) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(err.to_string());
    }
    Ok(())
}

fn tmp_path(dest: &Path) -> PathBuf {
    let name = dest.file_name().unwrap_or_default().to_string_lossy();
    dest.with_file_name(format!("{name}.{}.tmp", std::process::id()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_handles_forward_backward_compat() {
        let root = std::env::temp_dir().join(format!("josa-settings-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);

        let (s, exists) = load_settings(&root);
        assert!(!exists);
        assert_eq!(s, Settings::default());

        // Partial older JSON + unknown future field both deserialize cleanly.
        fs::create_dir_all(&root).unwrap();
        fs::write(
            root.join(SETTINGS_FILE),
            r#"{"voiceId":"yuna","futureFlag":true}"#,
        )
        .unwrap();
        let (mut loaded, exists) = load_settings(&root);
        assert!(exists);
        assert_eq!(loaded.voice_id, "yuna");
        assert!(!loaded.check_updates_on_startup);
        assert_eq!(loaded.schema_version, SETTINGS_SCHEMA_VERSION);

        loaded.apply_patch(SettingsPatch {
            check_updates_on_startup: Some(true),
            skipped_version: Some("1.3.0".into()),
            ..Default::default()
        });
        save_settings(&root, &loaded).unwrap();
        let (reloaded, _) = load_settings(&root);
        assert_eq!(reloaded, loaded);

        // Corrupt JSON is backed up rather than crashing.
        fs::write(root.join(SETTINGS_FILE), "{not json").unwrap();
        let (fallback, exists) = load_settings(&root);
        assert!(!exists);
        assert_eq!(fallback, Settings::default());
        assert!(root.join("settings.json.corrupt").is_file());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn round_trips_history_json() {
        let root = std::env::temp_dir().join(format!("josa-history-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);

        let (items, exists) = load_history(&root);
        assert!(!exists);
        assert!(items.is_empty());

        let sample = vec![serde_json::json!({
            "text": "안녕하세요",
            "date": "2027-01-02T00:00:00.000Z",
            "starred": true
        })];
        save_history(&root, &sample).unwrap();
        let (reloaded, exists) = load_history(&root);
        assert!(exists);
        assert_eq!(reloaded, sample);

        let _ = fs::remove_dir_all(&root);
    }
}
