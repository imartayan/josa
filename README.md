# <img src="web/public/icon.svg" alt="Josa" width="40" align="absmiddle"> Josa

Offline Korean sentence breakdown using [Kiwi](https://github.com/bab2min/Kiwi) and [KRDict](https://krdict.korean.go.kr). *조사* means both "particle" (은/는, 이/가, 을/를) and "investigation".

## Install

| Platform | Where | Extras |
| --- | --- | --- |
| **Web** | [imartayan.github.io/josa](https://imartayan.github.io/josa/) | Installable offline PWA, `?q=...` links |
| **Desktop** | [GitHub Releases](https://github.com/imartayan/josa/releases) (`.dmg`, `.deb`, `.rpm`, `.AppImage`, `.exe`) | [Tauri 2](https://v2.tauri.app/) app, `josa://?q=...`, `Cmd/Ctrl+Shift+J` clipboard shortcut, macOS Services |
| **Android** | [GitHub Releases](https://github.com/imartayan/josa/releases) (`full` / zero-permission `foss`, arm64) | Share & text-selection menu, `josa://` & web links, voice input, EN->KO input (`full`) |

<a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22com.josa.app%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2Fimartayan%2Fjosa%22%2C%22author%22%3A%22imartayan%22%2C%22name%22%3A%22Josa%22%7D"><img src="https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png" alt="Get it on Obtainium" height="48"></a>

## What it does

- Splits Korean text into color-coded words, particles, and endings (`만들어 줬는데` -> `만들다`, `-어`, `주다`, `-었-`, `-는데`).
- Maps each piece to KRDict with short grammar glosses, multi-word patterns (`-어 주다`, `-고 싶다`, `-을 수 있다`), homonym switching (`+N`), Hanja lookup, examples, and conjugation tables.
- Splits paragraphs for sentence-by-sentence navigation.
- Speaks sentences, words, and dictionary entries offline via system TTS (1x and 0.7x speed).
- Saves starred history with JSON export/import shared across web, desktop, and Android.
- Optional offline translation via [Firefox Translations / Bergamot](https://github.com/mozilla/translations) on web/desktop and [Google ML Kit](https://developers.google.com/ml-kit/language/translation/android) on Android `full`.

## Build from source

<details>
<summary>Data, web, desktop, and Android build commands</summary>

The dictionary database and Kiwi binaries are not tracked in git.

### 1. Data

Sparse-clone KRDict from [korean-dict-nikl](https://github.com/spellcheck-ko/korean-dict-nikl) and build the SQLite DB (add `--with-fr` for French):

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/spellcheck-ko/korean-dict-nikl.git
git -C korean-dict-nikl sparse-checkout set krdict

python3 build_db.py --xml-dir korean-dict-nikl/krdict \
  --out app/src/main/assets/krdict.db \
  --gzip web/public/data/krdict.db.gz
```

Download `kiwi_model_*_base.tgz` and `kiwi-android-*.aar` from [Kiwi Releases](https://github.com/bab2min/Kiwi/releases). Put the AAR in `app/libs/` and extract the model into `app/src/main/assets/kiwi_model/` (and `web/public/kiwi_model/` for web).

### 2. Web

Requires JDK 21 ([Kotlin Multiplatform](https://kotlinlang.org/docs/multiplatform.html) core) and Node.js. Uses [kiwi-nlp](https://www.npmjs.com/package/kiwi-nlp), [sql.js](https://github.com/sql-js/sql.js), and [Vite](https://vite.dev/).

```bash
./gradlew :core:jsBrowserProductionLibraryDistribution
cd web && npm install
mkdir -p public/wasm
cp node_modules/kiwi-nlp/dist/kiwi-wasm.wasm node_modules/sql.js/dist/sql-wasm.wasm public/wasm/
npm run dev
```

`npm run build` writes the static site to `web/dist/`. Optional local Bergamot assets: `sh scripts/fetch-bergamot.sh web/public/bergamot` (requires `zstd`).

### 3. Desktop

Requires [Rust](https://www.rust-lang.org/) and the web prerequisites above ([Tauri 2](https://v2.tauri.app/)):

```bash
./gradlew :core:jsBrowserProductionLibraryDistribution
cd desktop && npx --yes @tauri-apps/cli@2 build --bundles app
```

### 4. Android

Requires JDK 21 and the Android SDK (`minSdk 26`, `arm64-v8a`, [Jetpack Compose](https://developer.android.com/compose)):

```bash
./gradlew :core:jvmTest :app:testFullDebugUnitTest :app:testFossDebugUnitTest :app:assembleFullDebug :app:assembleFossDebug
adb install -r app/build/outputs/apk/full/debug/app-full-debug.apk
```

</details>

## License

Dictionary data from the National Institute of Korean Language (국립국어원), [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/). [Kiwi](https://github.com/bab2min/Kiwi) is Apache 2.0, optional [Firefox Translations / Bergamot](https://github.com/mozilla/translations) assets are MPL-2.0, and this repository is [MIT](LICENSE).
