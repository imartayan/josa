use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const LATEST_RELEASE_URL: &str = "https://api.github.com/repos/imartayan/josa/releases/latest";
const CHECK_INTERVAL_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_url: Option<String>,
    pub checked: bool,
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

pub const fn should_auto_check(last_check_ms: u64, now_ms: u64) -> bool {
    now_ms.saturating_sub(last_check_ms) >= CHECK_INTERVAL_MS
}

pub fn check_latest(current_version: &str) -> Result<UpdateCheckResult, String> {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(6)))
        .build()
        .new_agent();
    let mut resp = agent
        .get(LATEST_RELEASE_URL)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", &format!("josa-desktop/{current_version}"))
        .call()
        .map_err(|e| format!("Could not reach GitHub Releases: {e}"))?;
    let body = resp
        .body_mut()
        .read_to_string()
        .map_err(|e| e.to_string())?;
    let rel: GithubRelease =
        serde_json::from_str(&body).map_err(|e| format!("Invalid release response: {e}"))?;
    let latest = rel.tag_name.trim_start_matches('v').to_owned();
    let update_available = is_newer(&latest, current_version);
    Ok(UpdateCheckResult {
        current_version: current_version.to_owned(),
        latest_version: Some(latest),
        update_available,
        release_url: Some(rel.html_url),
        checked: true,
    })
}

pub fn is_newer(candidate: &str, current: &str) -> bool {
    match (parse_semver(candidate), parse_semver(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

fn parse_semver(raw: &str) -> Option<(u32, u32, u32)> {
    let trimmed = raw.trim().trim_start_matches('v');
    // Ignore pre-release tags when checking stable releases.
    if trimmed.contains('-') {
        return None;
    }
    let mut parts = trimmed.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions() {
        assert!(is_newer("1.2.1", "1.2.0"));
        assert!(is_newer("v1.10.0", "1.2.9"));
        assert!(is_newer("2.0.0", "1.9.9"));
        assert!(!is_newer("1.2.0", "1.2.0"));
        assert!(!is_newer("1.1.9", "1.2.0"));
        assert!(!is_newer("1.3.0-beta.1", "1.2.0"));
    }

    #[test]
    fn throttles_auto_check_to_daily() {
        let day = 24 * 60 * 60 * 1000;
        assert!(should_auto_check(0, day));
        assert!(!should_auto_check(1000, 1000 + day - 1));
        assert!(should_auto_check(1000, 1000 + day));
    }
}
