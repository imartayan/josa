#!/bin/sh
# Fetch Mozilla Firefox Translations Bergamot 4.0 WASM + ko-en 3.0 base model (MPL-2.0),
# verify SHA-256 of every decompressed file, and write gzipped web assets into web/public/bergamot.
set -eu

OUT_DIR="${1:-$(dirname "$0")/../web/public/bergamot}"
mkdir -p "$OUT_DIR/koen"

CDN=https://firefox-settings-attachments.cdn.mozilla.net/main-workspace
GLUE=https://raw.githubusercontent.com/mozilla-firefox/firefox/48d55cf7ec80093903e2ef7f58b61a84a22ef716/toolkit/components/translations/bergamot-translator

verify_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum "$2" | awk '{print $1}')
  else
    actual=$(shasum -a 256 "$2" | awk '{print $1}')
  fi
  [ "$actual" = "$1" ]
}

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

# fetch_raw <rel_path> <url> <sha256> <gzip: 0|1>
fetch_asset() {
  rel="$1"
  url="$2"
  sha="$3"
  do_gz="$4"
  if [ "$do_gz" = "1" ]; then
    dest="$OUT_DIR/${rel}.gz"
  else
    dest="$OUT_DIR/$rel"
  fi
  if [ -f "$dest" ]; then
    if [ "$do_gz" = "1" ]; then
      gzip -dc "$dest" > "$TMP_DIR/check" && verify_sha256 "$sha" "$TMP_DIR/check" && return 0
    else
      verify_sha256 "$sha" "$dest" && return 0
    fi
  fi

  raw="$TMP_DIR/raw"
  if [ -n "${BERGAMOT_SRC:-}" ] && [ -f "$BERGAMOT_SRC/$rel" ]; then
    cp "$BERGAMOT_SRC/$rel" "$raw"
  else
    case "$url" in
      *.zst) curl -fSL "$url" | zstd -dq -o "$raw" -f ;;
      *) curl -fSL -o "$raw" "$url" ;;
    esac
  fi

  if ! verify_sha256 "$sha" "$raw"; then
    echo "SHA-256 mismatch for $rel" >&2
    exit 1
  fi

  if [ "$do_gz" = "1" ]; then
    gzip -c "$raw" > "$dest"
  else
    cp "$raw" "$dest"
  fi
  echo "OK $dest"
}

fetch_asset bergamot-translator.js "$GLUE/bergamot-translator.js" \
  faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d 0
fetch_asset LICENSE "$GLUE/LICENSE" \
  1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5 0
fetch_asset bergamot-translator.wasm "$CDN/translations-wasm-v2/a76f9efe-b185-4a7f-9c3b-5f5d216d12e6.zst" \
  f38ef807636a7c994afedaab7ff8ffe0d590d21897f05139f747b80fd7bbe926 1
fetch_asset koen/model.koen.intgemm.alphas.bin "$CDN/translations-models-v2/1c6279db-79f9-40cc-a5b8-419e1a3ff9d8.zst" \
  1c902d6f7a8d7e3efe6ff4f7d4960a369957bca4ce2ce4a6e8572c231d525090 1
fetch_asset koen/lex.50.50.koen.s2t.bin "$CDN/translations-models-v2/074637f4-565e-4d6a-a0e7-e771851e0a80.zst" \
  471cd980c4ba08c240246f9361f64eb5d627848a135b5731d665f9efaa1e26ae 1
fetch_asset koen/vocab.koen.spm "$CDN/translations-models-v2/eb596ffb-63d3-4519-870e-6d5bb5328be9.zst" \
  1c72b740ab793cdc3a8f16913dd6b4e806c77421077dd2d85edeb7be38418598 1
