#!/bin/sh
# Fetch Mozilla Firefox Translations Bergamot 4.0 WASM + ko-en 3.0 base & en-ko 3.1 base-memory models (MPL-2.0),
# verify SHA-256 of every decompressed file, and write gzipped web assets into web/public/bergamot.
# Pass --check to query Mozilla Remote Settings for newer Bergamot WASM or ko<->en models.
set -eu

if [ "${1:-}" = "--check" ]; then
  SCRIPT_PATH="$0" python3 - <<'EOF'
import json, os, urllib.request

script = open(os.environ["SCRIPT_PATH"], encoding="utf-8").read()
base = "https://firefox.settings.services.mozilla.com/v1/buckets/main/collections"

def fetch(col):
  with urllib.request.urlopen(f"{base}/{col}/records", timeout=15) as r:
    return json.load(r)["data"]

print("Bergamot WASM (translations-wasm-v2):")
for rec in sorted(fetch("translations-wasm-v2"), key=lambda r: (r.get("name", ""), r.get("version", ""))):
  if rec.get("name") != "bergamot-translator":
    continue
  loc = rec["attachment"]["location"]
  mark = " [pinned]" if loc.split("/", 1)[-1] in script else ""
  print(f"  v{rec.get('version')}  fx={rec.get('fx_release','?')}  {loc}{mark}")

print("\nKorean models (translations-models-v2):")
grouped = {}
for rec in fetch("translations-models-v2"):
  src, trg = rec.get("sourceLanguage", ""), rec.get("targetLanguage", "")
  if "ko" not in (src, trg):
    continue
  key = (f"{src}->{trg}", rec.get("version", ""), rec.get("architecture", ""))
  grouped.setdefault(key, []).append(rec)

for (pair, ver, arch), recs in sorted(grouped.items()):
  mb = sum(r["attachment"]["size"] for r in recs) / 1048576
  pinned = all(r["attachment"]["location"].split("/", 1)[-1] in script for r in recs)
  filt = recs[0].get("filter_expression", "")
  mark = " [pinned]" if pinned else ""
  print(f"  {pair}  v{ver} ({arch})  {mb:.1f} MB ({len(recs)} files)  filter={filt}{mark}")
EOF
  exit 0
fi

OUT_DIR="${1:-$(dirname "$0")/../web/public/bergamot}"
mkdir -p "$OUT_DIR/koen" "$OUT_DIR/enko"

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
fetch_asset enko/model.enko.intgemm.alphas.bin "$CDN/translations-models-v2/bcc59468-c032-43c4-9539-6e14fc2707f3.zst" \
  ffe5ef2ce3f2e944055e35310bab186f6a70d533a0ee4394adf716a0e383afbb 1
fetch_asset enko/lex.50.50.enko.s2t.bin "$CDN/translations-models-v2/81fc59a3-084c-4885-86d3-6636ab74ae79.zst" \
  96efba97d4bb93ab362e5569bea0f115184d2f68d63b67305ee663c18e32fbeb 1
fetch_asset enko/srcvocab.enko.spm "$CDN/translations-models-v2/16b94e20-f11a-49fe-81fd-762d86b5ad69.zst" \
  8d4e3141868efd410eb86c2b60d41aa6bc6b46e4c4b2c0b85e3792493c69d802 1
fetch_asset enko/trgvocab.enko.spm "$CDN/translations-models-v2/727c6d70-15ca-4e86-8310-d6303efbb893.zst" \
  2ece21b28dd7022d36127d17423a74dabf544787dfc1cf614f7b565f93a4a1d3 1
