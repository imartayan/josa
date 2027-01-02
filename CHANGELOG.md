# Changelog

All notable changes to Josa are documented in this file.

## [Unreleased]

### Added
- Web & desktop: `한국어 | English` input mode using Mozilla's offline `en -> ko` (`3.1 base-memory`, ~38 MB on demand) Bergamot model, with auto-detection of English input and model unload.
- Desktop: store preferences (`settings.json`, versioned with backward-compatible defaults) and history (`history.json`) in the OS app-data directory so they survive upgrades and WebKit storage resets, with automatic one-time migration from `localStorage`.
- Desktop: manual "Check for updates" button and opt-in daily GitHub Releases check (off by default to stay offline) in a dedicated Settings dialog, plus a dismissible topbar update pill.
- Linux: publish `.rpm` packages alongside `.deb` and `.AppImage`.

### Changed
- Web & desktop: upgrade offline `ko -> en` Bergamot model from `3.0 base` to `3.1 base-memory` (~37 MB vs ~48 MB).
- Web & desktop: refresh the Help dialog copy and keep desktop-only settings separate from Help.

## [1.2.0] - 2027-01-01

### Added
- Desktop app for macOS, Linux, and Windows built with [Tauri 2](https://v2.tauri.app/): thin local wrapper around the web UI with on-disk caching of Kiwi, KRDict, and Bergamot models (sharing [Banchan](https://github.com/imartayan/banchan)'s cache when present), a shared native `josa-kiwid` Kiwi daemon (`127.0.0.1:41839`, downloading `libkiwi` on demand with WASM fallback), native macOS `AVSpeechSynthesizer` TTS and voice picker, `josa://?q=...` deep links with single-instance focus, `Cmd/Ctrl+Shift+J` clipboard shortcut, and macOS Services ("Break down in Josa") for selected text.
- Optional offline Korean-to-English sentence translation in the web app, desktop app, and `josa-engine` using [Firefox Translations / Bergamot](https://github.com/mozilla/translations) WASM (~48 MB downloaded on demand, collapsed by default, with an unload button to free memory).
- Homonym picker across web, desktop, and Android: words with same-POS KRDict homonyms show a `+N` badge and clickable chips in the entry detail view.
- Android: support `josa://?q=...` deep links alongside `imartayan.github.io/josa/?q=...`.
- `josa-engine`: optional `cache: false` and `kiwiUrl` options in `InitOptions` (skips Cache API for local origins and uses a shared native `josa-kiwid` daemon with automatic WASM fallback).

### Changed
- `core`: 2-pass KRDict-backed compound merges for split nouns, stems, and verbal compounds (fewer split-compound misses on the 20k-sentence KRDict benchmark).
- Android and web: note that offline sentence translations are approximate, and replace the default example sentence so offline translation matches cleanly.

## [1.1.4] - 2026-12-31

### Added
- Android: open web app links (`imartayan.github.io/josa/?q=...`) offline in the app. Enable them once in Settings > Apps > Josa > Open by default > Add link.

## [1.1.3] - 2026-12-15

### Changed
- Update [Kiwi](https://github.com/bab2min/Kiwi) to v0.26.0: better proper nouns and compound words, fixes `어제` read as `어 저의`, keeps trailing emojis in their sentence. The model is about 17 MB larger and loads a bit slower.

### Fixed
- Android: re-extract the dictionary when the extracted copy is empty, instead of failing at startup with "no such table: meta".
- Web: clear the stale morpheme focus border when clicking a sentence or closing the detail view.

## [1.1.2] - 2026-12-07

### Added
- English-to-Korean input mode (`한국어 | English` toggle, English voice input, auto-detection of English text, and borderless offline pack download icon) in the Android `full` flavor.

## [1.1.0] - 2026-12-06

### Added
- Reusable `josa-engine` and `josa-inspector` web library artifacts (`josa-engine.mjs`, `josa-engine.d.ts`, `josa-inspector.mjs`, `josa-inspector.d.ts`, `josa-inspector.css`) with shared same-origin Cache API keys, batch analysis helpers, and a framework-free sentence inspector widget.
- Related word chips (synonyms, antonyms, honorific/humble forms, and related entries from KRDict `SenseRelation`) and clickable Hanja character families with detail back navigation on both web and Android.
- Zero-permission `foss` Android build variant (`Josa-*-foss-arm64.apk`) with no ML Kit, Play Services, or external translation links.

### Changed
- Open clicked KRDict example sentences in a popup breakdown instead of replacing the current query (web and Android).
- Fold KRDict example sentences by default per sense (`Examples (N)`) on web and Android.
- Unified web keyboard shortcuts (`←/→` words, `↑/↓` sentences, `Shift+↑/↓` or `Enter` entries, `Esc` close detail).

### Fixed
- Merge same-word `NNG + VV` compound verbs present in KRDict (e.g. `걱정돼` → `걱정되다`).

## [1.0.0] - 2026-12-05

### Added
- Offline Korean sentence breakdown for Android and the web using Kiwi (`cong` model) and KRDict.
- Color-coded underlined sentence view (with striped underlines for fused syllables), word-by-word inspector, and secondary KRDict entry details (definitions, Hanja, pronunciation, level stars, clickable examples, and 4-form beginner conjugation tables).
- Curated short glosses for common particles, endings, and auxiliary verbs.
- Data-driven multi-word KRDict grammar pattern detection (`-어 주다`, `-고 싶다`, `-을 수 있다`, ...) shown inline per word.
- Multi-sentence splitting and sentence-by-sentence navigation.
- Sentence history with stars, starred filter, clear unstarred, whitespace-insensitive deduplication, and shared JSON export/import across Android and web.
- Offline OS text-to-speech pronunciation (normal and 0.7x speed) for sentences, words, and dictionary entries, plus a Help dialog with voice and PWA setup links.
- Installable Web PWA with offline service worker caching and `?q=` URL query support.
- Android text share and "Break down" text-selection integration, Korean (`ko-KR`) system voice input, and optional collapsed offline sentence translation via ML Kit.
