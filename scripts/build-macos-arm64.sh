#!/usr/bin/env bash
set -euo pipefail

export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
export PATH="/opt/homebrew/bin:$PATH"

STUDIO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MACOS_BUILD="$STUDIO_ROOT/macos-build"
SRC_DIR="$MACOS_BUILD/build/src"
MAIN_REPO="$MACOS_BUILD/ungoogled-chromium"
OVERLAY_DIR="$STUDIO_ROOT/scripts/src_overlay"
BUILD_LOG="$MACOS_BUILD/build.log"
# Default to 3 parallel jobs to avoid OOM/swap thrashing on 16-18GB Apple Silicon Macs
JOBS="${JOBS:-3}"

PHASE="${1:-all}"

log() {
  mkdir -p "$(dirname "$BUILD_LOG")"
  echo "[$(date '+%H:%M:%S')] $*" | tee -a "$BUILD_LOG"
}

run_prepare() {
  log "=== Phase 1: Prune binaries, apply patches, domain substitution ==="
  if [[ ! -d "$SRC_DIR" ]]; then
    echo "Error: Chromium source directory not found at $SRC_DIR" >&2
    exit 1
  fi
  if [[ ! -d "$MAIN_REPO" ]]; then
    echo "Error: ungoogled-chromium repo not found at $MAIN_REPO" >&2
    exit 1
  fi
  mkdir -p "$SRC_DIR/out/Default"
  python3 "$MAIN_REPO/utils/prune_binaries.py" "$SRC_DIR" "$MAIN_REPO/pruning.list"
  python3 "$MAIN_REPO/utils/patches.py" apply "$SRC_DIR" "$MAIN_REPO/patches" "$MACOS_BUILD/patches"
  python3 "$MAIN_REPO/utils/domain_substitution.py" apply \
    -r "$MAIN_REPO/domain_regex.list" \
    -f "$MAIN_REPO/domain_substitution.list" \
    "$SRC_DIR"

  cat "$MAIN_REPO/flags.gn" "$MACOS_BUILD/flags.macos.gn" > "$SRC_DIR/out/Default/args.gn"
  cat >> "$SRC_DIR/out/Default/args.gn" <<'EOF'

# Local Apple Silicon (arm64) build optimizations
target_cpu = "arm64"
is_debug = false
is_official_build = false
dcheck_always_on = false
symbol_level = 0
blink_symbol_level = 0
v8_symbol_level = 0
use_thin_lto = false
devtools_skip_typecheck = false
EOF
  log "Generated $SRC_DIR/out/Default/args.gn"
}

run_overlay() {
  log "=== Phase 1.5: Apply changed C++ fingerprint kernel overlay from $OVERLAY_DIR ==="
  if [[ ! -d "$SRC_DIR" ]]; then
    echo "Error: Chromium source directory not found at $SRC_DIR" >&2
    exit 1
  fi
  local copied=0
  while IFS= read -r rel; do
    if ! cmp -s "$OVERLAY_DIR/$rel" "$SRC_DIR/$rel"; then
      mkdir -p "$SRC_DIR/$(dirname "$rel")"
      cp "$OVERLAY_DIR/$rel" "$SRC_DIR/$rel"
      copied=$((copied + 1))
    fi
  done < <(cd "$OVERLAY_DIR" && find . -type f | sed 's|^\./||' | sort)
  log "Applied $copied changed overlay file(s) into $SRC_DIR (unchanged files preserved for fast incremental builds)"
  python3 "$STUDIO_ROOT/scripts/apply-windows-patches.py" --platform common "$SRC_DIR"
}

run_gn() {
  log "=== Phase 2: Bootstrap GN, build bindgen, and run gn gen ==="
  cd "$SRC_DIR"
  if [[ ! -x out/Default/gn ]]; then
    ./tools/gn/bootstrap/bootstrap.py -o out/Default/gn --skip-generate-buildfiles
  fi
  if [[ ! -x third_party/rust-toolchain/bin/bindgen ]]; then
    local clt_dir="${CL_TOOLS_DIR:-/Library/Developer/CommandLineTools}"
    if [[ ! -d "$clt_dir" ]]; then clt_dir="$DEVELOPER_DIR"; fi
    DEVELOPER_DIR="$clt_dir" ./tools/rust/build_bindgen.py --skip-test
  fi
  ./out/Default/gn gen out/Default --fail-on-unused-args
  log "gn gen completed successfully"
}

run_compile() {
  log "=== Phase 3: Compile chrome with nice -n 15 ninja -j$JOBS ==="
  cd "$SRC_DIR"
  touch out/Default/.metadata_never_index || true
  nice -n 15 ninja -C out/Default -j"$JOBS" chrome 2>&1 | tee -a "$BUILD_LOG"
  log "=== Phase 4: Clear extended attributes and ad-hoc sign Chromium.app ==="
  xattr -crs out/Default/Chromium.app || true
  codesign --force --deep --sign - out/Default/Chromium.app
  log "Build complete: $SRC_DIR/out/Default/Chromium.app"
}

run_package() {
  log "=== Phase 5: Package portable macOS arm64 prebuilt ZIP ==="
  local app_src="$SRC_DIR/out/Default/Chromium.app"
  if [[ ! -d "$app_src" ]]; then
    echo "Error: Chromium.app not found at $app_src" >&2
    exit 1
  fi
  local ver
  ver="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app_src/Contents/Info.plist" 2>/dev/null || echo '148.0.7778.215')"
  local dist_dir="$STUDIO_ROOT/dist"
  local stage_root
  stage_root="$(mktemp -d "${TMPDIR:-/tmp}/cfp-macos-stage.XXXXXX")"
  (
    trap 'rm -rf "$stage_root"' EXIT INT TERM
    mkdir -p "$dist_dir" "$stage_root/chrome-macos-arm64"
    # Use ditto to preserve macOS bundle symlinks, permissions, and ad-hoc code signatures
    ditto "$app_src" "$stage_root/chrome-macos-arm64/Chromium.app"
    xattr -crs "$stage_root/chrome-macos-arm64/Chromium.app" || true
    codesign --force --deep --sign - "$stage_root/chrome-macos-arm64/Chromium.app"
    local zip_out="$dist_dir/ChromeFingerPrinter-${ver}-macos-arm64.zip"
    rm -f "$zip_out"
    (cd "$stage_root" && zip -qry -9 "$zip_out" chrome-macos-arm64)
    local sha256
    sha256="$(shasum -a 256 "$zip_out" | awk '{print $1}')"
    log "Packaged: $zip_out ($(du -h "$zip_out" | awk '{print $1}'))"
    log "SHA-256:  $sha256"
    echo "$sha256  $(basename "$zip_out")" > "${zip_out}.sha256"
  )
}

case "$PHASE" in
  prepare) run_prepare ;;
  overlay) run_overlay ;;
  gn)      run_gn ;;
  compile) run_compile ;;
  package) run_package ;;
  all)
    run_prepare
    run_overlay
    run_gn
    run_compile
    run_package
    ;;
  *)
    echo "Usage: $0 [prepare|overlay|gn|compile|package|all]"
    exit 1
    ;;
esac
