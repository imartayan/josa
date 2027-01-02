#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod kiwid_launcher;
#[cfg(target_os = "macos")]
mod services_macos;
mod settings;
#[cfg(target_os = "macos")]
mod tts_macos;
mod updater;

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, AssetResolver, Manager, WebviewUrl, WebviewWindowBuilder, Wry};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

// Fixed so the origin (and its localStorage history/voice prefs) persists across launches.
const PORT: u16 = 41838;
const JOSA_ORIGIN: &str = "https://imartayan.github.io/josa/";
const BANCHAN_IDENTIFIER: &str = "io.github.imartayan.banchan";
const TRANSLATOR_CACHE: &str = "josa-bergamot-koen-v3.1";
const TRANSLATOR_FILES: &[&str] = &[
    "bergamot/bergamot-translator.js",
    "bergamot/bergamot-translator.wasm.gz",
    "bergamot/koen/model.koen.intgemm.alphas.bin.gz",
    "bergamot/koen/lex.50.50.koen.s2t.bin.gz",
    "bergamot/koen/vocab.koen.spm.gz",
];
const ENKO_TRANSLATOR_CACHE: &str = "josa-bergamot-enko-v3.1";
const ENKO_TRANSLATOR_FILES: &[&str] = &[
    "bergamot/bergamot-translator.js",
    "bergamot/bergamot-translator.wasm.gz",
    "bergamot/enko/model.enko.intgemm.alphas.bin.gz",
    "bergamot/enko/lex.50.50.enko.s2t.bin.gz",
    "bergamot/enko/srcvocab.enko.spm.gz",
    "bergamot/enko/trgvocab.enko.spm.gz",
];
const CLIPBOARD_SHORTCUT: &str = "CmdOrCtrl+Shift+J";
const MAX_JSON_BODY_BYTES: usize = 4 * 1024 * 1024;

static DOWNLOAD_SEQ: AtomicU64 = AtomicU64::new(0);

struct Ctx {
    assets: AssetResolver<Wry>,
    data_dir: PathBuf,
    app_version: String,
    kiwid: Arc<kiwid_launcher::KiwidState>,
    settings: Mutex<settings::Settings>,
    pending_query: Mutex<Option<String>>,
    #[cfg(target_os = "macos")]
    app: AppHandle<Wry>,
}

enum Reply {
    Data(u16, String, Vec<u8>),
    Stream(Box<dyn Read + Send>, Option<usize>, &'static str),
}

// Copies the upstream body to `part` while streaming it, then renames to `dest` on EOF.
struct TeeToFile {
    upstream: Box<dyn Read + Send>,
    file: File,
    part: PathBuf,
    dest: PathBuf,
}

impl Read for TeeToFile {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.upstream.read(buf)?;
        if n > 0 {
            self.file.write_all(&buf[..n])?;
        } else if fs::rename(&self.part, &self.dest).is_err() {
            let _ = fs::remove_file(&self.part);
        }
        Ok(n)
    }
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--kiwid") {
        std::process::exit(josa_kiwid::run(std::env::args().skip(2)));
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let query = argv.iter().find_map(|arg| parse_deep_link_query(arg));
            if let Some(q) = query {
                dispatch_query(app, &q);
            } else {
                focus_main_window(app);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        handle_clipboard_shortcut(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let initial_query = app
                .deep_link()
                .get_current()
                .ok()
                .flatten()
                .and_then(|urls| urls.iter().find_map(|u| parse_deep_link_query(u.as_str())))
                .or_else(|| std::env::args().find_map(|a| parse_deep_link_query(&a)));

            let data_dir = app.path().app_data_dir()?;
            let app_version = app.package_info().version.to_string();
            let (initial_settings, _) = settings::load_settings(&data_dir);
            let kiwid = kiwid_launcher::KiwidState::start(data_dir.clone());
            let ctx = Arc::new(Ctx {
                assets: app.asset_resolver(),
                data_dir,
                app_version,
                kiwid,
                settings: Mutex::new(initial_settings),
                pending_query: Mutex::new(initial_query),
                #[cfg(target_os = "macos")]
                app: app.handle().clone(),
            });

            let handle_for_links = app.handle().clone();
            let ctx_for_links = ctx.clone();
            app.deep_link().on_open_url(move |event| {
                if let Some(q) = event
                    .urls()
                    .iter()
                    .find_map(|u| parse_deep_link_query(u.as_str()))
                {
                    if let Ok(mut pending) = ctx_for_links.pending_query.lock() {
                        *pending = Some(q.clone());
                    }
                    dispatch_query(&handle_for_links, &q);
                } else {
                    focus_main_window(&handle_for_links);
                }
            });

            if let Err(err) = app.global_shortcut().register(CLIPBOARD_SHORTCUT) {
                eprintln!("Could not register global shortcut {CLIPBOARD_SHORTCUT}: {err}");
            }

            #[cfg(target_os = "macos")]
            {
                let handle_for_services = app.handle().clone();
                let ctx_for_services = ctx.clone();
                services_macos::register(app.handle(), move |text| {
                    if let Ok(mut pending) = ctx_for_services.pending_query.lock() {
                        *pending = Some(text.clone());
                    }
                    dispatch_query(&handle_for_services, &text);
                });
            }

            let server = Server::http(("127.0.0.1", PORT))
                .map_err(|e| format!("cannot listen on 127.0.0.1:{PORT}: {e}"))?;
            let server_ctx = ctx.clone();
            thread::spawn(move || {
                for request in server.incoming_requests() {
                    let ctx = server_ctx.clone();
                    thread::spawn(move || handle(request, &ctx));
                }
            });

            let url = format!("http://127.0.0.1:{PORT}/").parse()?;
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Josa")
                .inner_size(1120.0, 820.0)
                .on_new_window(|url, _| {
                    open_in_browser(url.as_str());
                    NewWindowResponse::Deny
                })
                .on_download(|_, _| true)
                .build()?;

            #[cfg(target_os = "macos")]
            win.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    stop_native_tts(&ctx);
                }
            });
            #[cfg(not(target_os = "macos"))]
            let _ = win;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Josa");
}

fn handle(mut request: Request, ctx: &Ctx) {
    let url = request.url().to_owned();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));
    let host_ok = request
        .headers()
        .iter()
        .any(|h| h.field.equiv("Host") && h.value.as_str() == format!("127.0.0.1:{PORT}"));

    let reply = match path {
        _ if !host_ok => Ok(Reply::Data(403, "text/plain".into(), b"Forbidden".to_vec())),
        "/api/capabilities" => {
            let pending = ctx
                .pending_query
                .lock()
                .ok()
                .and_then(|mut slot| slot.take());
            let kiwi_url = ctx.kiwid.wait_url(Duration::from_secs(4));
            let (disk_settings, settings_exists) = settings::load_settings(&ctx.data_dir);
            if let Ok(mut slot) = ctx.settings.lock() {
                *slot = disk_settings.clone();
            }
            let (history, history_exists) = settings::load_history(&ctx.data_dir);
            Ok(json(
                200,
                serde_json::json!({
                    "desktop": true,
                    "appVersion": ctx.app_version,
                    "nativeTts": native_tts_available(),
                    "ttsVoices": native_tts_voices_json(),
                    "translatorCached": is_translator_cached(&ctx.data_dir),
                    "enKoTranslatorCached": is_enko_translator_cached(&ctx.data_dir),
                    "kiwiUrl": kiwi_url,
                    "settings": disk_settings,
                    "settingsExists": settings_exists,
                    "history": history,
                    "historyExists": history_exists,
                    "pendingQuery": pending,
                })
                .to_string(),
            ))
        }
        "/api/settings" if *request.method() == Method::Get => {
            let current = ctx
                .settings
                .lock()
                .map(|s| s.clone())
                .unwrap_or_else(|_| settings::load_settings(&ctx.data_dir).0);
            Ok(json(
                200,
                serde_json::to_string(&current).unwrap_or_else(|_| "{}".into()),
            ))
        }
        "/api/settings" if *request.method() == Method::Put => update_settings(&mut request, ctx),
        "/api/history" if *request.method() == Method::Get => {
            let (items, exists) = settings::load_history(&ctx.data_dir);
            Ok(json(
                200,
                serde_json::json!({ "exists": exists, "items": items }).to_string(),
            ))
        }
        "/api/history" if *request.method() == Method::Put => write_history(&mut request, ctx),
        "/api/update-check" if *request.method() == Method::Post => {
            handle_update_check(&mut request, ctx)
        }
        "/api/tts" if *request.method() == Method::Post => speak_native(&mut request, ctx),
        "/api/tts" if *request.method() == Method::Delete => {
            stop_native_tts(ctx);
            Ok(json(200, "{}".into()))
        }
        _ => {
            let rel = path.trim_start_matches('/');
            if is_cached_data_path(rel) {
                cached_data_file(rel, query_param(query, "v"), &ctx.data_dir)
            } else {
                Ok(static_asset(&ctx.assets, path))
            }
        }
    };

    let reply =
        reply.unwrap_or_else(|err| json(502, serde_json::json!({ "error": err }).to_string()));
    let _ = match reply {
        Reply::Data(status, mime, body) => request.respond(
            Response::from_data(body)
                .with_status_code(status)
                .with_header(content_type(&mime)),
        ),
        Reply::Stream(body, len, mime) => request.respond(Response::new(
            StatusCode(200),
            vec![content_type(mime)],
            body,
            len,
            None,
        )),
    };
}

fn is_cached_data_path(rel: &str) -> bool {
    rel.starts_with("kiwi_model/") || rel.starts_with("data/") || rel.starts_with("bergamot/")
}

fn static_asset(assets: &AssetResolver<Wry>, path: &str) -> Reply {
    match assets.get(path.to_owned()) {
        Some(asset) => Reply::Data(200, asset.mime_type, asset.bytes),
        None => Reply::Data(404, "text/plain".into(), b"Not found".to_vec()),
    }
}

fn banchan_josa_dir(data_dir: &Path) -> Option<PathBuf> {
    Some(data_dir.parent()?.join(BANCHAN_IDENTIFIER).join("josa"))
}

fn find_cached_file(data_dir: &Path, version: &str, rel: &str) -> Option<PathBuf> {
    let own = data_dir.join("cache").join(version).join(rel);
    if own.is_file() {
        return Some(own);
    }
    if let Some(banchan_dir) = banchan_josa_dir(data_dir) {
        let shared = banchan_dir.join(version).join(rel);
        if shared.is_file() {
            return Some(shared);
        }
    }
    #[cfg(debug_assertions)]
    {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../web/public")
            .join(rel);
        if dev.is_file() {
            return Some(dev);
        }
    }
    None
}

fn is_translator_cached(data_dir: &Path) -> bool {
    TRANSLATOR_FILES
        .iter()
        .all(|rel| find_cached_file(data_dir, TRANSLATOR_CACHE, rel).is_some())
}

fn is_enko_translator_cached(data_dir: &Path) -> bool {
    ENKO_TRANSLATOR_FILES
        .iter()
        .all(|rel| find_cached_file(data_dir, ENKO_TRANSLATOR_CACHE, rel).is_some())
}

// Serves Kiwi, KRDict, and optional Bergamot files from disk, sharing Banchan's cache when present.
fn cached_data_file(rel: &str, version: Option<&str>, data_dir: &Path) -> Result<Reply, String> {
    let version = version.unwrap_or(env!("CARGO_PKG_VERSION"));
    if !is_safe_path(rel) || !is_safe_path(version) {
        return Ok(Reply::Data(404, "text/plain".into(), b"Not found".to_vec()));
    }
    let mime = if rel.ends_with(".js") {
        "application/javascript; charset=utf-8"
    } else if rel.ends_with(".wasm") {
        "application/wasm"
    } else {
        "application/octet-stream"
    };

    if let Some(hit) = find_cached_file(data_dir, version, rel)
        && let Ok(file) = File::open(&hit)
    {
        let len = file.metadata().ok().map(|m| m.len() as usize);
        return Ok(Reply::Stream(Box::new(file), len, mime));
    }

    let cache_root = data_dir.join("cache");
    prune_stale_versions(&cache_root, version);
    let dest = cache_root.join(version).join(rel);

    let resp = ureq::get(format!("{JOSA_ORIGIN}{rel}"))
        .call()
        .map_err(|e| e.to_string())?;
    let len = match resp.headers().get("content-encoding") {
        Some(_) => None,
        None => resp
            .headers()
            .get("content-length")
            .and_then(|v| v.to_str().ok()?.parse().ok()),
    };
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let seq = DOWNLOAD_SEQ.fetch_add(1, Ordering::Relaxed);
    let part = dest.with_file_name(format!(
        "{}.{seq}.part",
        dest.file_name().unwrap_or_default().to_string_lossy()
    ));
    let file = File::create(&part).map_err(|e| e.to_string())?;
    let upstream = Box::new(resp.into_body().into_reader());
    Ok(Reply::Stream(
        Box::new(TeeToFile {
            upstream,
            file,
            part,
            dest,
        }),
        len,
        mime,
    ))
}

fn prune_stale_versions(cache_root: &Path, version: &str) {
    let family = |name: &str| {
        name.trim_end_matches(|c: char| c.is_ascii_digit() || c == '.')
            .to_owned()
    };
    let Ok(entries) = fs::read_dir(cache_root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name != version && family(&name) == family(version) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

fn focus_main_window(app: &AppHandle<Wry>) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn dispatch_query(app: &AppHandle<Wry>, text: &str) {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        focus_main_window(app);
        return;
    }
    focus_main_window(app);
    if let Some(win) = app.get_webview_window("main")
        && let Ok(encoded) = serde_json::to_string(trimmed)
    {
        let script = format!("window.__josaOpenQuery && window.__josaOpenQuery({encoded});");
        let _ = win.eval(&script);
    }
}

fn handle_clipboard_shortcut(app: &AppHandle<Wry>) {
    let text = arboard::Clipboard::new()
        .and_then(|mut cb| cb.get_text())
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty());
    if let Some(q) = text {
        dispatch_query(app, &q);
    } else {
        focus_main_window(app);
    }
}

fn parse_deep_link_query(raw: &str) -> Option<String> {
    let rest = raw
        .strip_prefix("josa://")
        .or_else(|| raw.strip_prefix("JOSA://"))?;
    let (_, query) = rest.split_once('?')?;
    let raw_q = query_param(query, "q")?;
    let decoded = percent_decode(raw_q);
    let trimmed = decoded.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_owned())
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                    out.push((hi << 4) | lo);
                    i += 3;
                } else {
                    out.push(b'%');
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

const fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn query_param<'a>(query: &'a str, key: &str) -> Option<&'a str> {
    query
        .split('&')
        .find_map(|pair| pair.strip_prefix(key)?.strip_prefix('='))
}

fn is_safe_path(path: &str) -> bool {
    !path.is_empty()
        && !path.contains("..")
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-/".contains(&b))
}

fn content_type(mime: &str) -> Header {
    Header::from_bytes("Content-Type", mime).unwrap()
}

fn json(status: u16, body: String) -> Reply {
    Reply::Data(
        status,
        "application/json; charset=utf-8".into(),
        body.into_bytes(),
    )
}

fn read_json_body(request: &mut Request) -> Result<Vec<u8>, String> {
    let mut body = Vec::new();
    let n = request
        .as_reader()
        .take((MAX_JSON_BODY_BYTES + 1) as u64)
        .read_to_end(&mut body)
        .map_err(|e| e.to_string())?;
    if n > MAX_JSON_BODY_BYTES {
        return Err("request body too large".into());
    }
    Ok(body)
}

fn update_settings(request: &mut Request, ctx: &Ctx) -> Result<Reply, String> {
    let body = read_json_body(request)?;
    let patch: settings::SettingsPatch =
        serde_json::from_slice(&body).map_err(|e| format!("invalid settings JSON: {e}"))?;
    let updated = {
        let mut guard = ctx
            .settings
            .lock()
            .map_err(|_| "settings lock poisoned".to_owned())?;
        guard.apply_patch(patch);
        settings::save_settings(&ctx.data_dir, &guard)?;
        guard.clone()
    };
    let out = serde_json::to_string(&updated).map_err(|e| e.to_string())?;
    Ok(json(200, out))
}

fn write_history(request: &mut Request, ctx: &Ctx) -> Result<Reply, String> {
    let body = read_json_body(request)?;
    let items: Vec<serde_json::Value> =
        serde_json::from_slice(&body).map_err(|e| format!("invalid history JSON: {e}"))?;
    settings::save_history(&ctx.data_dir, &items)?;
    Ok(json(200, "{}".into()))
}

fn handle_update_check(request: &mut Request, ctx: &Ctx) -> Result<Reply, String> {
    let body = read_json_body(request)?;
    let force = if body.is_empty() {
        false
    } else {
        serde_json::from_slice::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v.get("force").and_then(serde_json::Value::as_bool))
            .unwrap_or(false)
    };
    let now = updater::now_ms();
    if !force {
        let allowed = ctx.settings.lock().ok().is_some_and(|s| {
            s.check_updates_on_startup && updater::should_auto_check(s.last_update_check_ms, now)
        });
        if !allowed {
            let skipped = updater::UpdateCheckResult {
                current_version: ctx.app_version.clone(),
                latest_version: None,
                update_available: false,
                release_url: None,
                checked: false,
            };
            return Ok(json(
                200,
                serde_json::to_string(&skipped).map_err(|e| e.to_string())?,
            ));
        }
    }

    let result = updater::check_latest(&ctx.app_version)?;
    if let Ok(mut guard) = ctx.settings.lock() {
        guard.last_update_check_ms = now;
        let _ = settings::save_settings(&ctx.data_dir, &guard);
    }
    Ok(json(
        200,
        serde_json::to_string(&result).map_err(|e| e.to_string())?,
    ))
}

fn open_in_browser(url: &str) {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return;
    }
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(url).spawn();
    #[cfg(target_os = "linux")]
    let _ = Command::new("xdg-open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let _ = Command::new("cmd").args(["/C", "start", "", url]).spawn();
}

#[cfg(target_os = "macos")]
fn native_tts_available() -> bool {
    !tts_macos::korean_voices().is_empty()
}

#[cfg(not(target_os = "macos"))]
const fn native_tts_available() -> bool {
    false
}

#[cfg(target_os = "macos")]
fn native_tts_voices_json() -> Vec<serde_json::Value> {
    tts_macos::korean_voices()
        .iter()
        .map(|v| serde_json::json!({ "id": v.id, "label": v.label }))
        .collect()
}

#[cfg(not(target_os = "macos"))]
const fn native_tts_voices_json() -> Vec<serde_json::Value> {
    Vec::new()
}

#[cfg(target_os = "macos")]
fn speak_native(request: &mut Request, ctx: &Ctx) -> Result<Reply, String> {
    let mut body = Vec::new();
    request
        .as_reader()
        .read_to_end(&mut body)
        .map_err(|e| e.to_string())?;
    let payload: serde_json::Value =
        serde_json::from_slice(&body).map_err(|e| format!("invalid JSON: {e}"))?;
    let text = payload
        .get("text")
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if text.is_empty() {
        return Ok(json(400, r#"{"error":"Empty text"}"#.into()));
    }
    let slow = payload
        .get("slow")
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(false);
    let voice_id = payload.get("voice").and_then(serde_json::Value::as_str);
    if !tts_macos::speak(&ctx.app, text, slow, voice_id) {
        return Ok(json(
            404,
            r#"{"error":"No macOS Korean voice installed"}"#.into(),
        ));
    }
    Ok(json(200, "{}".into()))
}

#[cfg(not(target_os = "macos"))]
fn speak_native(_request: &mut Request, _ctx: &Ctx) -> Result<Reply, String> {
    Ok(json(404, r#"{"error":"Native TTS unavailable"}"#.into()))
}

#[cfg(target_os = "macos")]
fn stop_native_tts(ctx: &Ctx) {
    tts_macos::stop(&ctx.app);
}

#[cfg(not(target_os = "macos"))]
fn stop_native_tts(_ctx: &Ctx) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_josa_deep_links() {
        assert_eq!(
            parse_deep_link_query("josa://?q=%ED%95%9C%EA%B5%AD%EC%96%B4"),
            Some("한국어".into())
        );
        assert_eq!(
            parse_deep_link_query("josa://open?foo=1&q=%EC%95%88%EB%85%95+%EC%B9%9C%EA%B5%AC"),
            Some("안녕 친구".into())
        );
        assert_eq!(parse_deep_link_query("josa://?q=%20%20"), None);
        assert_eq!(parse_deep_link_query("https://example.com/?q=abc"), None);
    }

    #[test]
    fn validates_safe_paths() {
        assert!(is_safe_path("kiwi_model/cong.mdl"));
        assert!(is_safe_path(
            "bergamot/koen/model.koen.intgemm.alphas.bin.gz"
        ));
        assert!(!is_safe_path("../secret"));
        assert!(!is_safe_path(""));
    }

    #[test]
    fn finds_own_and_banchan_shared_cache() {
        let root = std::env::temp_dir().join(format!("josa-desktop-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let josa_data = root.join("io.github.imartayan.josa");
        let banchan_shared = root
            .join(BANCHAN_IDENTIFIER)
            .join("josa/josa-kiwi-v0.26.0/kiwi_model");
        fs::create_dir_all(&banchan_shared).unwrap();
        let shared_file = banchan_shared.join("cong.mdl");
        fs::write(&shared_file, b"ok").unwrap();

        let hit = find_cached_file(&josa_data, "josa-kiwi-v0.26.0", "kiwi_model/cong.mdl");
        assert_eq!(hit, Some(shared_file));

        let own_dir = josa_data.join("cache/josa-kiwi-v0.26.0/kiwi_model");
        fs::create_dir_all(&own_dir).unwrap();
        let own_file = own_dir.join("cong.mdl");
        fs::write(&own_file, b"own").unwrap();
        let hit2 = find_cached_file(&josa_data, "josa-kiwi-v0.26.0", "kiwi_model/cong.mdl");
        assert_eq!(hit2, Some(own_file));

        let _ = fs::remove_dir_all(&root);
    }
}
