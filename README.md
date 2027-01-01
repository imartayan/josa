# <img src="web/public/icon.svg" alt="Josa" width="42" align="absmiddle"> Josa

<a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22com.josa.app%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2Fimartayan%2Fjosa%22%2C%22author%22%3A%22imartayan%22%2C%22name%22%3A%22Josa%22%7D"><img src="https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png" alt="Get it on Obtainium" height="54"></a>

Offline Korean sentence breakdown app for Android, desktop, and the web, powered by [Kiwi](https://github.com/bab2min/Kiwi) and [한국어기초사전 (KRDict)](https://krdict.korean.go.kr). *조사* means both "particle" (은/는, 이/가, 을/를) and "investigation".

- **Web:** [imartayan.github.io/josa](https://imartayan.github.io/josa/) (installable PWA, supports `?q=...` URL queries)
- **Desktop:** macOS, Linux, and Windows installers on [GitHub Releases](https://github.com/imartayan/josa/releases) (supports `josa://?q=...` deep links, `Cmd/Ctrl+Shift+J` clipboard shortcut, and macOS Services for selected text)
- **Android:** `full` and zero-permission `foss` APKs on [GitHub Releases](https://github.com/imartayan/josa/releases) (arm64, works with [Obtainium](https://github.com/ImranR98/Obtainium))

Paste, speak or share Korean text to get:

- color-coded underlines for nouns, verbs, adjectives, particles and endings (`만들어 줬는데` → `만들다`, `-어`, `주다`, `-었-`, `-는데`), with striped underlines on fused syllables like `줬`
- word-by-word breakdown with short grammar glosses, contextual multi-word patterns (`-어 주다`, `-고 싶다`, `-을 수 있다`...), homonym switching (`+N` badge), and tap-through to full KRDict entries (definitions, Hanja, pronunciation, level stars, examples and conjugation tables)
- sentence-by-sentence navigation for longer texts
- system offline text-to-speech pronunciation for sentences (normal and 0.7x speed), words and dictionary entries
- sentence history with stars, filtering and JSON export/import (compatible across Android, desktop, and web)
- on the web and desktop: installable PWA or [Tauri 2](https://v2.tauri.app/) desktop app with local caching and optional spoiler-free offline Korean-to-English sentence translation via [Firefox Translations / Bergamot](https://github.com/mozilla/translations) WASM (~48 MB downloaded on demand)
- on Android: share or select text in any app ("Break down"), open `josa://?q=...` or web `?q=` links offline, Korean/English voice input via system speech recognition, and optional spoiler-free offline sentence translation via [Google ML Kit](https://developers.google.com/ml-kit/language/translation/android)

## Build

The dictionary database and Kiwi binaries are not in git.

### Get the data

Sparse-clone the KRDict XML dump from [korean-dict-nikl](https://github.com/spellcheck-ko/korean-dict-nikl) and build the SQLite database (English by default, add `--with-fr` for French):

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/spellcheck-ko/korean-dict-nikl.git
git -C korean-dict-nikl sparse-checkout set krdict

python3 build_db.py --xml-dir korean-dict-nikl/krdict \
  --out app/src/main/assets/krdict.db \
  --gzip web/public/data/krdict.db.gz
```

Download `kiwi_model_*_base.tgz` and `kiwi-android-*.aar` from [Kiwi Releases](https://github.com/bab2min/Kiwi/releases). Put the AAR in `app/libs/` and extract the model files into `app/src/main/assets/kiwi_model/` (and `web/public/kiwi_model/` for the web app).

### Web

Requires JDK 21 (for the shared [Kotlin Multiplatform](https://kotlinlang.org/docs/multiplatform.html) core) and Node.js. Uses [kiwi-nlp](https://www.npmjs.com/package/kiwi-nlp), [sql.js](https://github.com/sql-js/sql.js) and [Vite](https://vite.dev/).

```bash
./gradlew :core:jsBrowserProductionLibraryDistribution

cd web
npm install
mkdir -p public/wasm
cp node_modules/kiwi-nlp/dist/kiwi-wasm.wasm node_modules/sql.js/dist/sql-wasm.wasm public/wasm/
npm run dev
```

`npm run build` outputs a static site in `web/dist/` for GitHub Pages. To bundle the optional offline Korean-to-English translation model locally, run `sh scripts/fetch-bergamot.sh web/public/bergamot` (requires `zstd`).

### Desktop

Requires [Rust](https://www.rust-lang.org/) and the web build prerequisites above. Built with [Tauri 2](https://v2.tauri.app/).

```bash
./gradlew :core:jsBrowserProductionLibraryDistribution
cd desktop && npx --yes @tauri-apps/cli@2 build --bundles app
```

### Android

Requires JDK 21 and the Android SDK (`minSdk 26`, `arm64-v8a`, [Jetpack Compose](https://developer.android.com/compose)).

```bash
./gradlew :core:jvmTest :app:testFullDebugUnitTest :app:testFossDebugUnitTest :app:assembleFullDebug :app:assembleFossDebug
adb install -r app/build/outputs/apk/full/debug/app-full-debug.apk
```

## License

Dictionary data is provided by the National Institute of Korean Language (국립국어원) under [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/). [Kiwi](https://github.com/bab2min/Kiwi) is licensed under Apache 2.0, the optional [Firefox Translations / Bergamot](https://github.com/mozilla/translations) WASM and model files are under MPL-2.0, and the code in this repository is under the [MIT license](LICENSE).
