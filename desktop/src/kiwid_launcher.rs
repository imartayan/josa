use std::env;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const KIWI_CACHE_VERSION: &str = "josa-kiwi-v0.26.0";
const BANCHAN_IDENTIFIER: &str = "io.github.imartayan.banchan";
const IDLE_SECS: &str = "1800";
const REQUIRED_MODEL_FILES: &[&str] = &[
    "combiningRule.txt",
    "cong.mdl",
    "contraction.dict",
    "default.dict",
    "dialect.dict",
    "extract.mdl",
    "multi.dict",
    "nounchr.mdl",
    "sj.morph",
    "typo.dict",
];

struct LibAsset {
    url: &'static str,
    archive_entry: &'static str,
    filename: &'static str,
}

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const LIB_ASSET: Option<LibAsset> = Some(LibAsset {
    url: "https://github.com/bab2min/Kiwi/releases/download/v0.26.0/kiwi_mac_arm64_v0.26.0.tgz",
    archive_entry: "lib/libkiwi.0.26.0.dylib",
    filename: "libkiwi.0.26.0.dylib",
});
#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
const LIB_ASSET: Option<LibAsset> = Some(LibAsset {
    url: "https://github.com/bab2min/Kiwi/releases/download/v0.26.0/kiwi_mac_x86_64_v0.26.0.tgz",
    archive_entry: "lib/libkiwi.0.26.0.dylib",
    filename: "libkiwi.0.26.0.dylib",
});
#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
const LIB_ASSET: Option<LibAsset> = Some(LibAsset {
    url: "https://github.com/bab2min/Kiwi/releases/download/v0.26.0/kiwi_lnx_x86_64_v0.26.0.tgz",
    archive_entry: "lib/libkiwi.so.0.26.0",
    filename: "libkiwi.so.0.26.0",
});
#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
const LIB_ASSET: Option<LibAsset> = Some(LibAsset {
    url: "https://github.com/bab2min/Kiwi/releases/download/v0.26.0/kiwi_lnx_aarch64_v0.26.0.tgz",
    archive_entry: "lib/libkiwi.so.0.26.0",
    filename: "libkiwi.so.0.26.0",
});
#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
const LIB_ASSET: Option<LibAsset> = Some(LibAsset {
    url: "https://github.com/bab2min/Kiwi/releases/download/v0.26.0/kiwi_win_x64_v0.26.0.zip",
    archive_entry: "lib/kiwi.dll",
    filename: "kiwi.dll",
});
#[cfg(not(any(
    all(
        target_os = "macos",
        any(target_arch = "aarch64", target_arch = "x86_64")
    ),
    all(
        target_os = "linux",
        any(target_arch = "x86_64", target_arch = "aarch64")
    ),
    all(target_os = "windows", target_arch = "x86_64"),
)))]
const LIB_ASSET: Option<LibAsset> = None;

pub struct KiwidState {
    // None = probing/starting, Some(Some(url)) = healthy, Some(None) = fall back to WASM.
    ready: Mutex<Option<Option<String>>>,
    cvar: Condvar,
}

impl KiwidState {
    pub fn start(data_dir: PathBuf) -> Arc<Self> {
        let state = Arc::new(Self {
            ready: Mutex::new(None),
            cvar: Condvar::new(),
        });
        let bg = state.clone();
        thread::spawn(move || bg.init(&data_dir));
        state
    }

    pub fn wait_url(&self, timeout: Duration) -> Option<String> {
        let deadline = Instant::now() + timeout;
        let Ok(mut guard) = self.ready.lock() else {
            return None;
        };
        while guard.is_none() {
            let rem = deadline.checked_duration_since(Instant::now())?;
            let Ok((g, res)) = self.cvar.wait_timeout(guard, rem) else {
                return None;
            };
            guard = g;
            if res.timed_out() {
                return None;
            }
        }
        let url = guard.clone().flatten()?;
        drop(guard);
        if is_healthy(&url, Duration::from_millis(200)) {
            Some(url)
        } else {
            None
        }
    }

    fn finish(&self, url: Option<String>) {
        if let Ok(mut guard) = self.ready.lock() {
            *guard = Some(url);
            self.cvar.notify_all();
        }
    }

    fn init(&self, data_dir: &Path) {
        let port = josa_kiwid::DEFAULT_PORT;
        let url = format!("http://127.0.0.1:{port}");
        if is_healthy(&url, Duration::from_millis(250)) {
            self.finish(Some(url));
            return;
        }

        let Some(asset) = LIB_ASSET else {
            self.finish(None);
            return;
        };
        let lib_path = find_cached_lib(data_dir, asset.filename);
        let model_dir = find_cached_model_dir(data_dir);

        if lib_path.is_none() {
            // Do not block startup on first-run download; cache libkiwi for subsequent launches.
            self.finish(None);
            let dest = data_dir
                .join("cache")
                .join(KIWI_CACHE_VERSION)
                .join("lib")
                .join(asset.filename);
            if let Err(err) = download_lib(&asset, &dest) {
                eprintln!("josa: background libkiwi download failed: {err}");
            }
            return;
        }

        let (Some(lib_path), Some(model_dir)) = (lib_path, model_dir) else {
            self.finish(None);
            return;
        };

        let Ok(exe) = env::current_exe() else {
            self.finish(None);
            return;
        };
        let spawned = Command::new(exe)
            .args([
                "--kiwid",
                "--port",
                &port.to_string(),
                "--idle-secs",
                IDLE_SECS,
            ])
            .arg("--model-dir")
            .arg(&model_dir)
            .arg("--lib")
            .arg(&lib_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        if let Err(err) = spawned {
            eprintln!("josa: failed to spawn kiwid: {err}");
            self.finish(None);
            return;
        }

        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            if is_healthy(&url, Duration::from_millis(150)) {
                self.finish(Some(url));
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        self.finish(None);
    }
}

fn is_healthy(base_url: &str, timeout: Duration) -> bool {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .build()
        .new_agent();
    let Ok(mut resp) = agent.get(format!("{base_url}/health")).call() else {
        return false;
    };
    if resp.status() != 200 {
        return false;
    }
    resp.body_mut()
        .read_to_string()
        .ok()
        .is_some_and(|s| s.contains("\"ok\":true"))
}

fn banchan_kiwi_dir(data_dir: &Path) -> Option<PathBuf> {
    Some(
        data_dir
            .parent()?
            .join(BANCHAN_IDENTIFIER)
            .join("josa")
            .join(KIWI_CACHE_VERSION),
    )
}

fn find_cached_lib(data_dir: &Path, filename: &str) -> Option<PathBuf> {
    if let Some(env_path) = env::var_os("JOSA_KIWI_LIB").map(PathBuf::from)
        && env_path.is_file()
    {
        return Some(env_path);
    }
    let own = data_dir
        .join("cache")
        .join(KIWI_CACHE_VERSION)
        .join("lib")
        .join(filename);
    if own.is_file() {
        return Some(own);
    }
    if let Some(shared) = banchan_kiwi_dir(data_dir).map(|d| d.join("lib").join(filename))
        && shared.is_file()
    {
        return Some(shared);
    }
    None
}

fn has_all_model_files(dir: &Path) -> bool {
    REQUIRED_MODEL_FILES.iter().all(|f| dir.join(f).is_file())
}

fn find_cached_model_dir(data_dir: &Path) -> Option<PathBuf> {
    if let Some(env_dir) = env::var_os("JOSA_KIWI_MODEL_DIR").map(PathBuf::from)
        && has_all_model_files(&env_dir)
    {
        return Some(env_dir);
    }
    let own = data_dir
        .join("cache")
        .join(KIWI_CACHE_VERSION)
        .join("kiwi_model");
    if has_all_model_files(&own) {
        return Some(own);
    }
    if let Some(shared) = banchan_kiwi_dir(data_dir).map(|d| d.join("kiwi_model"))
        && has_all_model_files(&shared)
    {
        return Some(shared);
    }
    #[cfg(debug_assertions)]
    {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/public/kiwi_model");
        if has_all_model_files(&dev) {
            return Some(dev);
        }
    }
    None
}

fn download_lib(asset: &LibAsset, dest: &Path) -> Result<(), String> {
    let parent = dest.parent().ok_or("invalid lib destination")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let pid = std::process::id();
    let archive_path = parent.join(format!("kiwi-archive.{pid}.part"));
    let extract_dir = parent.join(format!("kiwi-extract.{pid}.part"));

    let res = (|| -> Result<(), String> {
        let resp = ureq::get(asset.url).call().map_err(|e| e.to_string())?;
        let mut reader = resp.into_body().into_reader();
        let mut out = File::create(&archive_path).map_err(|e| e.to_string())?;
        io::copy(&mut reader, &mut out).map_err(|e| e.to_string())?;
        drop(out);

        fs::create_dir_all(&extract_dir).map_err(|e| e.to_string())?;
        let status = Command::new("tar")
            .arg("-xf")
            .arg(&archive_path)
            .arg("-C")
            .arg(&extract_dir)
            .arg(asset.archive_entry)
            .status()
            .map_err(|e| format!("tar failed: {e}"))?;
        if !status.success() {
            return Err(format!("tar exited with {status}"));
        }

        let extracted = extract_dir.join(asset.archive_entry);
        let size = fs::metadata(&extracted).map_err(|e| e.to_string())?.len();
        if size < 1_000_000 {
            return Err(format!("extracted library too small ({size} bytes)"));
        }
        fs::rename(&extracted, dest).map_err(|e| e.to_string())?;
        Ok(())
    })();

    let _ = fs::remove_file(&archive_path);
    let _ = fs::remove_dir_all(&extract_dir);
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_lib_and_model_in_own_and_banchan_caches() {
        let root = env::temp_dir().join(format!("josa-kiwid-launcher-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let josa_data = root.join("io.github.imartayan.josa");
        let banchan_kiwi = root
            .join(BANCHAN_IDENTIFIER)
            .join("josa")
            .join(KIWI_CACHE_VERSION);

        let shared_lib = banchan_kiwi.join("lib/libkiwi.0.26.0.dylib");
        fs::create_dir_all(shared_lib.parent().unwrap()).unwrap();
        fs::write(&shared_lib, b"lib").unwrap();
        assert_eq!(
            find_cached_lib(&josa_data, "libkiwi.0.26.0.dylib"),
            Some(shared_lib)
        );

        let shared_model = banchan_kiwi.join("kiwi_model");
        fs::create_dir_all(&shared_model).unwrap();
        for f in REQUIRED_MODEL_FILES {
            fs::write(shared_model.join(f), b"x").unwrap();
        }
        assert_eq!(find_cached_model_dir(&josa_data), Some(shared_model));

        let _ = fs::remove_dir_all(&root);
    }
}
