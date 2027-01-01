use std::env;
use std::ffi::{CStr, CString, c_char, c_float, c_int, c_void};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::ptr;
use std::time::{Duration, Instant};

use libloading::Library;
use serde::{Deserialize, Serialize};
use tiny_http::{Header, Method, Request, Response, Server};

pub const DEFAULT_PORT: u16 = 41839;
const DEFAULT_IDLE_SECS: u64 = 1800;
const MAX_BODY_BYTES: usize = 8 * 1024 * 1024;
const MODEL_VERSION: &str = "josa-kiwi-v0.26.0";

const KIWI_BUILD_CONG_DEFAULT: c_int = 15 | 0x0400;
const KIWI_MATCH_SPLIT: c_int = 8_454_207;
const KIWI_MATCH_ANALYZE: c_int = KIWI_MATCH_SPLIT | 256;

#[cfg(target_os = "macos")]
const LIB_NAMES: &[&str] = &["libkiwi.dylib", "libkiwi.0.dylib", "libkiwi.0.26.0.dylib"];
#[cfg(target_os = "linux")]
const LIB_NAMES: &[&str] = &["libkiwi.so", "libkiwi.so.0", "libkiwi.so.0.26.0"];
#[cfg(target_os = "windows")]
const LIB_NAMES: &[&str] = &["kiwi.dll"];

#[repr(C)]
#[derive(Clone, Copy)]
struct KiwiAnalyzeOption {
    match_options: c_int,
    blocklist: *mut c_void,
    open_ending: c_int,
    allowed_dialects: c_int,
    dialect_cost: c_float,
    typo_transformer: *mut c_void,
    typo_threshold: c_float,
}

impl Default for KiwiAnalyzeOption {
    fn default() -> Self {
        Self {
            match_options: KIWI_MATCH_ANALYZE,
            blocklist: ptr::null_mut(),
            open_ending: 0,
            allowed_dialects: 0,
            dialect_cost: 3.0,
            typo_transformer: ptr::null_mut(),
            typo_threshold: 2.5,
        }
    }
}

struct Config {
    port: u16,
    model_dir: PathBuf,
    lib_path: PathBuf,
    idle_secs: u64,
    threads: c_int,
}

struct Kiwi {
    _lib: Library,
    handle: *mut c_void,
    version: String,
    close: unsafe extern "C" fn(*mut c_void) -> c_int,
    analyze: unsafe extern "C" fn(
        *mut c_void,
        *const c_char,
        c_int,
        KiwiAnalyzeOption,
        *mut c_void,
    ) -> *mut c_void,
    res_size: unsafe extern "C" fn(*mut c_void) -> c_int,
    res_prob: unsafe extern "C" fn(*mut c_void, c_int) -> c_float,
    res_word_num: unsafe extern "C" fn(*mut c_void, c_int) -> c_int,
    res_form: unsafe extern "C" fn(*mut c_void, c_int, c_int) -> *const c_char,
    res_tag: unsafe extern "C" fn(*mut c_void, c_int, c_int) -> *const c_char,
    res_position: unsafe extern "C" fn(*mut c_void, c_int, c_int) -> c_int,
    res_length: unsafe extern "C" fn(*mut c_void, c_int, c_int) -> c_int,
    res_word_position: unsafe extern "C" fn(*mut c_void, c_int, c_int) -> c_int,
    res_close: unsafe extern "C" fn(*mut c_void) -> c_int,
    split_into_sents:
        unsafe extern "C" fn(*mut c_void, *const c_char, c_int, *mut *mut c_void) -> *mut c_void,
    ss_size: unsafe extern "C" fn(*mut c_void) -> c_int,
    ss_begin: unsafe extern "C" fn(*mut c_void, c_int) -> c_int,
    ss_end: unsafe extern "C" fn(*mut c_void, c_int) -> c_int,
    ss_close: unsafe extern "C" fn(*mut c_void) -> c_int,
}

#[derive(Deserialize)]
struct TokenizeReq {
    text: Option<String>,
    texts: Option<Vec<String>>,
    #[serde(rename = "topN", default = "default_top_n")]
    top_n: c_int,
}

#[derive(Deserialize)]
struct SplitReq {
    text: String,
}

#[derive(Serialize)]
struct TokenOut {
    str: String,
    tag: String,
    #[serde(rename = "wordPosition")]
    word_position: c_int,
    position: c_int,
    length: c_int,
}

#[derive(Serialize)]
struct CandidateOut {
    score: f32,
    tokens: Vec<TokenOut>,
}

impl Kiwi {
    fn load(lib_path: &Path, model_dir: &Path, threads: c_int) -> Result<Self, String> {
        let lib = unsafe { Library::new(lib_path) }
            .map_err(|e| format!("failed to load {}: {e}", lib_path.display()))?;
        let version_fn: unsafe extern "C" fn() -> *const c_char = load_sym(&lib, b"kiwi_version")?;
        let error_fn: unsafe extern "C" fn() -> *const c_char = load_sym(&lib, b"kiwi_error")?;
        let init_fn: unsafe extern "C" fn(*const c_char, c_int, c_int, c_int) -> *mut c_void =
            load_sym(&lib, b"kiwi_init")?;

        let version = unsafe { cstr_to_string(version_fn()) };
        let model_c = CString::new(model_dir.to_string_lossy().as_bytes())
            .map_err(|_| "invalid model_dir path")?;
        let handle = unsafe { init_fn(model_c.as_ptr(), threads, KIWI_BUILD_CONG_DEFAULT, 0) };
        if handle.is_null() {
            let err = unsafe { cstr_to_string(error_fn()) };
            return Err(format!("kiwi_init failed: {err}"));
        }

        Ok(Self {
            close: load_sym(&lib, b"kiwi_close")?,
            analyze: load_sym(&lib, b"kiwi_analyze")?,
            res_size: load_sym(&lib, b"kiwi_res_size")?,
            res_prob: load_sym(&lib, b"kiwi_res_prob")?,
            res_word_num: load_sym(&lib, b"kiwi_res_word_num")?,
            res_form: load_sym(&lib, b"kiwi_res_form")?,
            res_tag: load_sym(&lib, b"kiwi_res_tag")?,
            res_position: load_sym(&lib, b"kiwi_res_position")?,
            res_length: load_sym(&lib, b"kiwi_res_length")?,
            res_word_position: load_sym(&lib, b"kiwi_res_word_position")?,
            res_close: load_sym(&lib, b"kiwi_res_close")?,
            split_into_sents: load_sym(&lib, b"kiwi_split_into_sents")?,
            ss_size: load_sym(&lib, b"kiwi_ss_size")?,
            ss_begin: load_sym(&lib, b"kiwi_ss_begin_position")?,
            ss_end: load_sym(&lib, b"kiwi_ss_end_position")?,
            ss_close: load_sym(&lib, b"kiwi_ss_close")?,
            handle,
            version,
            _lib: lib,
        })
    }

    fn analyze(&self, text: &str, top_n: c_int) -> Result<Vec<CandidateOut>, String> {
        let top_n = top_n.clamp(1, 10);
        let c_text = to_cstring(text);
        let opt = KiwiAnalyzeOption::default();
        let res =
            unsafe { (self.analyze)(self.handle, c_text.as_ptr(), top_n, opt, ptr::null_mut()) };
        if res.is_null() {
            return Err("kiwi_analyze returned null".into());
        }
        let n_cands = unsafe { (self.res_size)(res) }.max(0);
        let mut out = Vec::with_capacity(n_cands as usize);
        for i in 0..n_cands {
            let score = unsafe { (self.res_prob)(res, i) };
            let n_toks = unsafe { (self.res_word_num)(res, i) }.max(0);
            let mut tokens = Vec::with_capacity(n_toks as usize);
            for j in 0..n_toks {
                let raw_tag = unsafe { cstr_to_string((self.res_tag)(res, i, j)) };
                // Match kiwi-nlp WASM, which emits -I for irregulars and omits -R.
                let tag = raw_tag.strip_suffix("-R").unwrap_or(&raw_tag).to_owned();
                tokens.push(TokenOut {
                    str: unsafe { cstr_to_string((self.res_form)(res, i, j)) },
                    tag,
                    word_position: unsafe { (self.res_word_position)(res, i, j) },
                    position: unsafe { (self.res_position)(res, i, j) },
                    length: unsafe { (self.res_length)(res, i, j) },
                });
            }
            out.push(CandidateOut { score, tokens });
        }
        unsafe { (self.res_close)(res) };
        Ok(out)
    }

    fn split(&self, text: &str) -> Result<Vec<String>, String> {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let c_text = to_cstring(trimmed);
        let ss = unsafe {
            (self.split_into_sents)(
                self.handle,
                c_text.as_ptr(),
                KIWI_MATCH_SPLIT,
                ptr::null_mut(),
            )
        };
        if ss.is_null() {
            return Err("kiwi_split_into_sents returned null".into());
        }
        let n = unsafe { (self.ss_size)(ss) }.max(0);
        let mut out = Vec::with_capacity(n as usize);
        for i in 0..n {
            let begin = unsafe { (self.ss_begin)(ss, i) }.max(0) as usize;
            let end = unsafe { (self.ss_end)(ss, i) }.max(0) as usize;
            if let Some(slice) = trimmed.get(begin..end) {
                let s = slice.trim();
                if !s.is_empty() {
                    out.push(s.to_owned());
                }
            }
        }
        unsafe { (self.ss_close)(ss) };
        if out.is_empty() {
            out.push(trimmed.to_owned());
        }
        Ok(out)
    }
}

impl Drop for Kiwi {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe { (self.close)(self.handle) };
        }
    }
}

pub fn run(args: impl Iterator<Item = String>) -> i32 {
    let cfg = match parse_args(args) {
        Ok(c) => c,
        Err(msg) => {
            eprintln!("{msg}");
            return 2;
        }
    };
    let t0 = Instant::now();
    let kiwi = match Kiwi::load(&cfg.lib_path, &cfg.model_dir, cfg.threads) {
        Ok(k) => k,
        Err(e) => {
            eprintln!("josa-kiwid: {e}");
            return 1;
        }
    };
    let addr = format!("127.0.0.1:{}", cfg.port);
    let server = match Server::http(&addr) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("josa-kiwid: cannot listen on {addr}: {e}");
            return 1;
        }
    };
    eprintln!(
        "josa-kiwid listening on http://{addr} (kiwi {}, loaded in {} ms, idle {}s)",
        kiwi.version,
        t0.elapsed().as_millis(),
        cfg.idle_secs
    );

    let mut last_active = Instant::now();
    loop {
        match server.recv_timeout(Duration::from_secs(1)) {
            Ok(Some(req)) => {
                last_active = Instant::now();
                handle_request(req, &kiwi, &cfg);
            }
            Ok(None) => {
                if cfg.idle_secs > 0 && last_active.elapsed() >= Duration::from_secs(cfg.idle_secs)
                {
                    eprintln!("josa-kiwid: idle timeout ({}s), exiting", cfg.idle_secs);
                    break;
                }
            }
            Err(e) => {
                eprintln!("josa-kiwid: server error: {e}");
                break;
            }
        }
    }
    0
}

fn handle_request(mut req: Request, kiwi: &Kiwi, cfg: &Config) {
    let host_ok = req
        .headers()
        .iter()
        .any(|h| h.field.equiv("Host") && is_local_host(h.value.as_str(), cfg.port));
    let origin = req
        .headers()
        .iter()
        .find(|h| h.field.equiv("Origin"))
        .map(|h| h.value.as_str().to_owned())
        .filter(|o| is_allowed_origin(o));

    if !host_ok {
        respond(
            req,
            403,
            r#"{"error":"Forbidden"}"#.into(),
            origin.as_deref(),
        );
        return;
    }
    if *req.method() == Method::Options {
        respond(req, 204, String::new(), origin.as_deref());
        return;
    }

    let path = req
        .url()
        .split_once('?')
        .map_or_else(|| req.url(), |(p, _)| p)
        .to_owned();
    let (status, body) = match (req.method(), path.as_str()) {
        (&Method::Get, "/health") => (
            200,
            serde_json::json!({
                "ok": true,
                "version": kiwi.version,
                "model": "cong",
                "idleSecs": cfg.idle_secs,
            })
            .to_string(),
        ),
        (&Method::Post, "/tokenize") => handle_tokenize(&mut req, kiwi),
        (&Method::Post, "/split") => handle_split(&mut req, kiwi),
        _ => (404, r#"{"error":"Not found"}"#.into()),
    };
    respond(req, status, body, origin.as_deref());
}

fn handle_tokenize(req: &mut Request, kiwi: &Kiwi) -> (u16, String) {
    let body = match read_body(req) {
        Ok(b) => b,
        Err(e) => return (400, serde_json::json!({ "error": e }).to_string()),
    };
    let parsed: TokenizeReq = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return (
                400,
                serde_json::json!({ "error": e.to_string() }).to_string(),
            );
        }
    };
    if let Some(texts) = parsed.texts {
        let mut results = Vec::with_capacity(texts.len());
        for text in &texts {
            match kiwi.analyze(text, parsed.top_n) {
                Ok(cands) => results.push(cands),
                Err(e) => return (500, serde_json::json!({ "error": e }).to_string()),
            }
        }
        return (200, serde_json::json!({ "results": results }).to_string());
    }
    let Some(text) = parsed.text else {
        return (400, r#"{"error":"Missing text or texts"}"#.into());
    };
    match kiwi.analyze(&text, parsed.top_n) {
        Ok(candidates) => (
            200,
            serde_json::json!({ "candidates": candidates }).to_string(),
        ),
        Err(e) => (500, serde_json::json!({ "error": e }).to_string()),
    }
}

fn handle_split(req: &mut Request, kiwi: &Kiwi) -> (u16, String) {
    let body = match read_body(req) {
        Ok(b) => b,
        Err(e) => return (400, serde_json::json!({ "error": e }).to_string()),
    };
    let parsed: SplitReq = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return (
                400,
                serde_json::json!({ "error": e.to_string() }).to_string(),
            );
        }
    };
    match kiwi.split(&parsed.text) {
        Ok(sentences) => (
            200,
            serde_json::json!({ "sentences": sentences }).to_string(),
        ),
        Err(e) => (500, serde_json::json!({ "error": e }).to_string()),
    }
}

fn respond(req: Request, status: u16, body: String, origin: Option<&str>) {
    let mut resp = Response::from_data(body.into_bytes())
        .with_status_code(status)
        .with_header(
            Header::from_bytes("Content-Type", "application/json; charset=utf-8").unwrap(),
        );
    if let Some(o) = origin {
        resp = resp
            .with_header(Header::from_bytes("Access-Control-Allow-Origin", o).unwrap())
            .with_header(
                Header::from_bytes("Access-Control-Allow-Methods", "GET, POST, OPTIONS").unwrap(),
            )
            .with_header(
                Header::from_bytes("Access-Control-Allow-Headers", "Content-Type").unwrap(),
            );
    }
    let _ = req.respond(resp);
}

fn read_body(req: &mut Request) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    let n = req
        .as_reader()
        .take((MAX_BODY_BYTES + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    if n > MAX_BODY_BYTES {
        return Err("request body too large".into());
    }
    Ok(buf)
}

fn load_sym<T: Copy>(lib: &Library, name: &[u8]) -> Result<T, String> {
    let sym = unsafe { lib.get::<T>(name) }
        .map_err(|e| format!("missing symbol {}: {e}", String::from_utf8_lossy(name)))?;
    Ok(*sym)
}

unsafe fn cstr_to_string(ptr: *const c_char) -> String {
    if ptr.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(ptr) }
        .to_string_lossy()
        .into_owned()
}

fn to_cstring(s: &str) -> CString {
    if s.as_bytes().contains(&0) {
        CString::new(s.replace('\0', " ")).unwrap()
    } else {
        CString::new(s).unwrap()
    }
}

const fn default_top_n() -> c_int {
    1
}

fn is_local_host(host: &str, port: u16) -> bool {
    host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}")
}

fn is_allowed_origin(origin: &str) -> bool {
    origin.starts_with("http://127.0.0.1:")
        || origin.starts_with("http://localhost:")
        || origin == "http://127.0.0.1"
        || origin == "http://localhost"
        || origin == "tauri://localhost"
        || origin == "http://tauri.localhost"
}

fn parse_args(mut args: impl Iterator<Item = String>) -> Result<Config, String> {
    let mut port = DEFAULT_PORT;
    let mut model_dir = env::var_os("JOSA_KIWI_MODEL_DIR").map(PathBuf::from);
    let mut lib_path = env::var_os("JOSA_KIWI_LIB").map(PathBuf::from);
    let mut idle_secs = DEFAULT_IDLE_SECS;
    let mut threads: c_int = 1;

    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--port" => {
                port = next_arg(&mut args, "--port")?
                    .parse()
                    .map_err(|_| "invalid --port")?;
            }
            "--model-dir" => model_dir = Some(PathBuf::from(next_arg(&mut args, "--model-dir")?)),
            "--lib" => lib_path = Some(PathBuf::from(next_arg(&mut args, "--lib")?)),
            "--idle-secs" => {
                idle_secs = next_arg(&mut args, "--idle-secs")?
                    .parse()
                    .map_err(|_| "invalid --idle-secs")?;
            }
            "--threads" => {
                threads = next_arg(&mut args, "--threads")?
                    .parse()
                    .map_err(|_| "invalid --threads")?;
            }
            "-h" | "--help" => {
                return Err(format!(
                    "Usage: josa-kiwid [--port {DEFAULT_PORT}] [--model-dir DIR] [--lib PATH] [--idle-secs {DEFAULT_IDLE_SECS}] [--threads 1]"
                ));
            }
            other => return Err(format!("unknown argument: {other}")),
        }
    }

    let model_dir = model_dir
        .or_else(discover_model_dir)
        .ok_or("model directory not found; pass --model-dir")?;
    let lib_path = lib_path.unwrap_or_else(discover_lib_path);
    Ok(Config {
        port,
        model_dir,
        lib_path,
        idle_secs,
        threads,
    })
}

fn next_arg(args: &mut impl Iterator<Item = String>, flag: &str) -> Result<String, String> {
    args.next()
        .ok_or_else(|| format!("missing value for {flag}"))
}

fn discover_model_dir() -> Option<PathBuf> {
    let base = app_data_root()?;
    let candidates = [
        base.join("io.github.imartayan.josa/cache")
            .join(MODEL_VERSION)
            .join("kiwi_model"),
        base.join("io.github.imartayan.banchan/josa")
            .join(MODEL_VERSION)
            .join("kiwi_model"),
    ];
    candidates
        .into_iter()
        .find(|p| p.join("cong.mdl").is_file())
}

fn discover_lib_path() -> PathBuf {
    if let Ok(exe) = env::current_exe()
        && let Some(dir) = exe.parent()
    {
        for name in LIB_NAMES {
            let p = dir.join(name);
            if p.is_file() {
                return p;
            }
        }
    }
    PathBuf::from(LIB_NAMES[0])
}

fn app_data_root() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        Some(PathBuf::from(env::var_os("HOME")?).join("Library/Application Support"))
    }
    #[cfg(target_os = "linux")]
    {
        env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| Some(PathBuf::from(env::var_os("HOME")?).join(".local/share")))
    }
    #[cfg(target_os = "windows")]
    {
        env::var_os("APPDATA").map(PathBuf::from)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_local_hosts_and_origins() {
        assert!(is_local_host("127.0.0.1:41839", 41839));
        assert!(is_local_host("localhost:41839", 41839));
        assert!(!is_local_host("evil.com:41839", 41839));
        assert!(!is_local_host("127.0.0.1:41838", 41839));

        assert!(is_allowed_origin("http://127.0.0.1:41838"));
        assert!(is_allowed_origin("http://localhost:5173"));
        assert!(is_allowed_origin("tauri://localhost"));
        assert!(!is_allowed_origin("https://example.com"));
    }

    #[test]
    fn parses_cli_flags() {
        let cfg = parse_args(
            [
                "--port",
                "42000",
                "--model-dir",
                "/tmp/m",
                "--lib",
                "/tmp/libkiwi.dylib",
                "--idle-secs",
                "60",
                "--threads",
                "2",
            ]
            .into_iter()
            .map(String::from),
        )
        .unwrap();
        assert_eq!(cfg.port, 42000);
        assert_eq!(cfg.model_dir, PathBuf::from("/tmp/m"));
        assert_eq!(cfg.lib_path, PathBuf::from("/tmp/libkiwi.dylib"));
        assert_eq!(cfg.idle_secs, 60);
        assert_eq!(cfg.threads, 2);
    }
}
