#!/usr/bin/env python3
"""
Idempotent Chromium-148 integration helper applied right after copying
scripts/src_overlay/ into a Chromium 148 + ungoogled-chromium source tree.

Supports:
  --platform common   Cross-platform header declarations & BUILD.gn deps
                      required on clean macOS / Linux / Windows source trees.
  --platform windows  (Default) All common patches plus Windows-only hooks
                      (Win11 Fluent scrollbar, DirectWrite kLastResort fallback,
                      dbghelp.dll & EXTRA_ATLMFC_DIR toolchain helpers).
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path


def patch_file(path: Path, transform, label: str, dry_run: bool) -> str:
    if not path.exists():
        print(f"[SKIP] {label}: file not found ({path})")
        return "skip"
    original = path.read_text(encoding="utf-8", errors="replace")
    updated, status = transform(original)
    if status == "already":
        print(f"[OK]   {label}: already patched")
        return "already"
    if status == "no-match":
        print(f"[WARN] {label}: anchor not matched in {path.name} (manual check recommended)")
        return "warn"
    if not dry_run:
        path.write_text(updated, encoding="utf-8", newline="\n")
    print(f"[DONE] {label}: {'would patch' if dry_run else 'patched'} {path.name}")
    return "patched"


def ensure_dep_in_build_gn(text: str, dep: str = '"//components/ungoogled:ungoogled_switches"') -> tuple[str, str]:
    if dep in text or "components/ungoogled:ungoogled_switches" in text:
        return text, "already"
    # Multiline `deps = [\n`
    m = re.search(r"(\bdeps\s*=\s*\[\s*\n)", text)
    if m:
        indent_m = re.search(r"\n([ \t]*)\"", text[m.end() : m.end() + 200])
        indent = indent_m.group(1) if indent_m else "    "
        updated = text[: m.end()] + f"{indent}{dep},\n" + text[m.end() :]
        return updated, "patched"
    # Single-line `deps = [ "..." ]`
    m_single = re.search(r"(\bdeps\s*=\s*\[\s*)([^\]\n]+?)(\s*\])", text)
    if m_single:
        existing = m_single.group(2).strip().rstrip(",")
        updated = (
            text[: m_single.start()]
            + f"{m_single.group(1)}{dep}, {existing}{m_single.group(3)}"
            + text[m_single.end() :]
        )
        return updated, "patched"
    return text, "no-match"


def patch_content_browser_build_gn(text: str) -> tuple[str, str]:
    dep = '"//components/ungoogled:ungoogled_switches"'
    m = re.search(r'(source_set\("browser"\)\s*\{[\s\S]*?\bdeps\s*=\s*\[\s*\n)', text)
    if not m:
        return ensure_dep_in_build_gn(text, dep)
    end_idx = text.find("\n  ]", m.end())
    if end_idx != -1 and "components/ungoogled:ungoogled_switches" in text[m.end() : end_idx]:
        return text, "already"
    updated = text[: m.end()] + f"    {dep},\n" + text[m.end() :]
    return updated, "patched"


def patch_core_build_gn(text: str) -> tuple[str, str]:
    dep = '"//components/ungoogled:ungoogled_switches"'
    m = re.search(r'(source_set\("prerequisites"\)\s*\{\s*\n\s*public_deps\s*=\s*\[\s*\n)', text)
    if not m:
        return ensure_dep_in_build_gn(text, dep)
    # Check only within prerequisites public_deps block
    end_idx = text.find("\n  ]", m.end())
    if end_idx != -1 and "components/ungoogled:ungoogled_switches" in text[m.end() : end_idx]:
        return text, "already"
    updated = text[: m.end()] + f"    {dep},\n" + text[m.end() :]
    return updated, "patched"


def patch_vs_toolchain_py(text: str) -> tuple[str, str]:
    if "App Certification Kit" in text:
        return text, "already"
    anchor = "    full_path = os.path.join(win_sdk_dir, 'Debuggers', target_cpu, debug_file)\n    if not os.path.exists(full_path):"
    if anchor not in text:
        return text, "no-match"
    replacement = (
        "    full_path = os.path.join(win_sdk_dir, 'Debuggers', target_cpu, debug_file)\n"
        "    if not os.path.exists(full_path) and target_cpu == 'x64':\n"
        "      for fallback in (\n"
        "          os.path.join(win_sdk_dir, 'App Certification Kit', debug_file),\n"
        "          os.path.join(os.path.expandvars('%windir%'), 'System32', debug_file),\n"
        "      ):\n"
        "        if os.path.exists(fallback):\n"
        "          full_path = fallback\n"
        "          break\n"
        "    if not os.path.exists(full_path):"
    )
    return text.replace(anchor, replacement, 1), "patched"


def patch_webgl_build_gn(text: str) -> tuple[str, str]:
    changed = False
    if '"webgl_fingerprint.cc"' not in text:
        m = re.search(r'([ \t]*"webgl_debug_shaders\.cc",\s*\n)', text)
        if not m:
            return text, "no-match"
        indent = re.match(r"([ \t]*)", m.group(1)).group(1)
        insert = (
            f'{indent}"webgl_fingerprint.cc",\n'
            f'{indent}"webgl_fingerprint.h",\n'
        )
        text = text[: m.end()] + insert + text[m.end() :]
        changed = True
    text2, dep_status = ensure_dep_in_build_gn(text)
    if dep_status == "no-match":
        return text, "no-match"
    if dep_status == "patched":
        text = text2
        changed = True
    return text, ("patched" if changed else "already")


def patch_element_h(text: str) -> tuple[str, str]:
    changed = False
    if "ShouldSkipClientRectsOffset" not in text:
        m = re.search(r"([ \t]*DOMRectList\*\s+getClientRects\(\)\s*;)", text)
        if not m:
            return text, "no-match"
        indent = re.match(r"([ \t]*)", m.group(1)).group(1)
        text = (
            text[: m.start()]
            + f"{indent}bool ShouldSkipClientRectsOffset() const;\n"
            + text[m.start() :]
        )
        changed = True
    if "FakeShadowRoot" not in text:
        m = re.search(r"([ \t]*ShadowRoot\*\s+OpenShadowRoot\(\)\s+const\s*;\s*\n)", text)
        if not m:
            return text, "no-match"
        indent = re.match(r"([ \t]*)", m.group(1)).group(1)
        text = (
            text[: m.end()]
            + f"{indent}ShadowRoot* FakeShadowRoot() const;\n"
            + text[m.end() :]
        )
        changed = True
    return text, ("patched" if changed else "already")


def patch_document_h(text: str) -> tuple[str, str]:
    if "GetNoiseFactorX" in text and "noise_factor_x_" in text:
        return text, "already"
    changed = False
    if "GetNoiseFactorX" not in text:
        m = re.search(r"([ \t]*void\s+AdjustRectForScrollAndAbsoluteZoom\b)", text)
        if not m:
            return text, "no-match"
        indent = re.match(r"([ \t]*)", m.group(1)).group(1)
        decl = (
            f"{indent}double GetNoiseFactorX();\n"
            f"{indent}double GetNoiseFactorY();\n"
        )
        text = text[: m.start()] + decl + text[m.start() :]
        changed = True
    if "noise_factor_x_" not in text:
        # Insert fields right before the closing brace of class Document.
        m = re.search(r"\n(};\s*\n\s*extern template class CORE_EXTERN_TEMPLATE_EXPORT)", text)
        if not m:
            m = re.search(r"\n(};\s*\n\s*template <>\s*\n\s*struct DowncastTraits<Document>)", text)
        if not m:
            return text, "no-match"
        fields = (
            "\n  double noise_factor_x_ = 0.0;\n"
            "  double noise_factor_y_ = 0.0;\n"
        )
        text = text[: m.start()] + fields + text[m.start() :]
        changed = True
    return text, ("patched" if changed else "already")


def patch_user_agent_metadata_h(text: str) -> tuple[str, str]:
    if "UpdateUserAgentMetadataFingerprint" in text and "GetUserAgentFingerprintBrandInfo" in text:
        return text, "already"
    m = re.search(r"\n(\}\s*//\s*namespace blink)", text)
    if not m:
        return text, "no-match"
    decls = (
        "\nBLINK_COMMON_EXPORT void UpdateUserAgentMetadataFingerprint(\n"
        "    UserAgentMetadata* metadata);\n"
        "BLINK_COMMON_EXPORT std::string GetUserAgentFingerprintBrandInfo();\n"
    )
    updated = text[: m.start()] + decls + text[m.start() :]
    return updated, "patched"


def patch_runtime_enabled_features(text: str) -> tuple[str, str]:
    if '"FingerprintingClientRectsNoise"' in text:
        return text, "already"
    m = re.search(r"\n(\s*\]\s*,?\s*\n\}\s*)$", text)
    if not m:
        return text, "no-match"
    entries = (
        '\n    {\n'
        '      name: "FingerprintingClientRectsNoise",\n'
        '    },\n'
        '    {\n'
        '      name: "FingerprintingCanvasMeasureTextNoise",\n'
        '    },\n'
        '    {\n'
        '      name: "FingerprintingCanvasImageDataNoise",\n'
        '    },'
    )
    updated = text[: m.start()] + entries + text[m.start() :]
    return updated, "patched"


def patch_scrollbar_theme_aura_cc(text: str) -> tuple[str, str]:
    if "components/ungoogled/fingerprint_config.h" in text:
        return text, "already"
    inc_m = re.search(r'(#include "third_party/blink/renderer/core/scroll/scrollbar_theme_aura\.h"\s*\n)', text)
    fn_m = re.search(
        r"(int ScrollbarThemeAura::ScrollbarThickness\([^)]*\)\s*const\s*\{\s*\n)",
        text,
    )
    if not inc_m or not fn_m:
        return text, "no-match"
    # Insert include first, then adjust fn_m offset.
    inc_snippet = '#include "components/ungoogled/fingerprint_config.h"\n'
    text = text[: inc_m.end()] + inc_snippet + text[inc_m.end() :]
    fn_m = re.search(
        r"(int ScrollbarThemeAura::ScrollbarThickness\([^)]*\)\s*const\s*\{\s*\n)",
        text,
    )
    if not fn_m:
        return text, "no-match"
    hook = (
        "  const auto& fp_cfg = ungoogled::fingerprint::FingerprintConfig::Get();\n"
        "  if (!fp_cfg.IsSpoofingDisabled(ungoogled::fingerprint::SpoofingFeature::kScreen) &&\n"
        "      fp_cfg.has_platform_override() && fp_cfg.platform() == \"macos\") {\n"
        "    return 0;\n"
        "  }\n"
    )
    text = text[: fn_m.end()] + hook + text[fn_m.end() :]
    return text, "patched"


def patch_scrollbar_theme_fluent_cc(text: str) -> tuple[str, str]:
    """Windows 11 uses ScrollbarThemeFluent (which overrides ScrollbarThemeAura::ScrollbarThickness).
    Return 0 thickness when spoofing macOS on Windows so offsetWidth - clientWidth == 0px."""
    thumb_anchor = (
        "  const int scrollbar_thickness =\n"
        "      ScrollbarThickness(scale_from_dip, scrollbar_width);\n"
    )
    has_inc = "components/ungoogled/fingerprint_config.h" in text
    has_thumb = "if (scrollbar_thickness == 0) return 0;" in text
    if has_inc and has_thumb:
        return text, "already"
    if not has_inc:
        inc_m = re.search(r'(#include "third_party/blink/renderer/core/scroll/scrollbar_theme_fluent\.h"\s*\n)', text)
        fn_m = re.search(
            r"(int ScrollbarThemeFluent::ScrollbarThickness\([^)]*\)\s*const\s*\{\s*\n)",
            text,
        )
        if not inc_m or not fn_m:
            return text, "no-match"
        text = (
            text[: inc_m.end()]
            + '#include "components/ungoogled/fingerprint_config.h"\n'
            + text[inc_m.end() :]
        )
        fn_m = re.search(
            r"(int ScrollbarThemeFluent::ScrollbarThickness\([^)]*\)\s*const\s*\{\s*\n)",
            text,
        )
        hook = (
            "  const auto& fp_cfg = ungoogled::fingerprint::FingerprintConfig::Get();\n"
            "  if (!fp_cfg.IsSpoofingDisabled(ungoogled::fingerprint::SpoofingFeature::kScreen) &&\n"
            "      fp_cfg.has_platform_override() && fp_cfg.platform() == \"macos\") {\n"
            "    return 0;\n"
            "  }\n"
        )
        text = text[: fn_m.end()] + hook + text[fn_m.end() :]
    if not has_thumb:
        if thumb_anchor not in text:
            return text, "no-match"
        text = text.replace(
            thumb_anchor,
            thumb_anchor + "  if (scrollbar_thickness == 0) return 0;\n",
            1,
        )
    return text, "patched"


def patch_font_selector_cc(text: str) -> tuple[str, str]:
    if "components/ungoogled/fingerprint_config.h" in text:
        return text, "already"
    inc_anchor = '#include "third_party/blink/renderer/platform/fonts/font_cache.h"\n'
    mono_anchor = (
        "  if (generic_family_name == font_family_names::kMonospace)\n"
        "    return settings.Fixed(script);\n"
    )
    if inc_anchor not in text or mono_anchor not in text:
        return text, "no-match"
    text = text.replace(
        inc_anchor,
        inc_anchor + '#include "components/ungoogled/fingerprint_config.h"\n',
        1,
    )
    mono_replacement = (
        "  if (generic_family_name == font_family_names::kMonospace) {\n"
        "#if BUILDFLAG(IS_WIN)\n"
        "    const auto& fp_cfg = ungoogled::fingerprint::FingerprintConfig::Get();\n"
        "    if (fp_cfg.IsSpoofingEnabled(ungoogled::fingerprint::SpoofingFeature::kFont) &&\n"
        "        fp_cfg.platform() != fp_cfg.host_platform()) {\n"
        "      return AtomicString(\"Courier New\");\n"
        "    }\n"
        "#endif\n"
        "    return settings.Fixed(script);\n"
        "  }\n"
    )
    text = text.replace(mono_anchor, mono_replacement, 1)
    return text, "patched"


def patch_font_cache_skia_win_cc(text: str) -> tuple[str, str]:
    """Allow per-character system glyph fallback (CJK/emoji/Unicode) on Windows
    to bypass cross-OS CSS family isolation via AlternateFontName::kLastResort,
    matching macOS CoreText CTFontCreateForString behavior without weakening
    CSS font-family or @font-face local() spoofing checks."""
    targets = [
        (
            "    const FontPlatformData* data =\n"
            "        GetFontPlatformData(font_description, create_by_family);",
            "    const FontPlatformData* data = GetFontPlatformData(\n"
            "        font_description, create_by_family, AlternateFontName::kLastResort);",
        ),
        (
            "  const FontPlatformData* data =\n"
            "      GetFontPlatformData(fallback_updated_font_description, create_by_family);",
            "  const FontPlatformData* data = GetFontPlatformData(\n"
            "      fallback_updated_font_description, create_by_family,\n"
            "      AlternateFontName::kLastResort);",
        ),
    ]
    if all(new in text for _, new in targets):
        return text, "already"
    matched = 0
    for old, new in targets:
        if new in text:
            matched += 1
        elif old in text:
            text = text.replace(old, new)
            matched += 1
    if matched != len(targets):
        return text, "no-match"
    return text, "patched"


def patch_font_cache_mac_mm(text: str) -> tuple[str, str]:
    """Allow macOS emoji-presentation ZWJ fallback (e.g. heart-on-fire) to
    bypass cross-OS CSS family isolation via AlternateFontName::kLastResort
    without exposing 'Apple Color Emoji' to CSS font-family or @font-face local()."""
    old = "GetFontData(font_description, AtomicString(kColorEmojiFontMac))) {"
    new = (
        "GetFontData(font_description, AtomicString(kColorEmojiFontMac),\n"
        "                        AlternateFontName::kLastResort)) {"
    )
    if new in text or "kColorEmojiFontMac),\n                        AlternateFontName::kLastResort" in text:
        return text, "already"
    if old not in text:
        return text, "no-match"
    return text.replace(old, new, 1), "patched"


def patch_setup_toolchain_py(text: str) -> tuple[str, str]:
    if "EXTRA_ATLMFC_DIR" in text:
        return text, "already"
    anchor = "      env = _LoadToolchainEnv(cpu, toolchain_root, win_sdk_path, target_store)\n"
    if anchor not in text:
        return text, "no-match"
    hook = (
        anchor
        + "      extra_atlmfc = os.environ.get('EXTRA_ATLMFC_DIR', '')\n"
        + "      if extra_atlmfc and 'atlmfc' not in env.get('INCLUDE', '').lower():\n"
        + "        atl_inc = os.path.join(extra_atlmfc, 'include')\n"
        + "        atl_lib = os.path.join(extra_atlmfc, 'lib', cpu)\n"
        + "        if os.path.isdir(atl_inc):\n"
        + "          env['INCLUDE'] = env['INCLUDE'].rstrip(';') + ';' + atl_inc\n"
        + "        if os.path.isdir(atl_lib):\n"
        + "          env['LIB'] = env['LIB'].rstrip(';') + ';' + atl_lib\n"
    )
    return text.replace(anchor, hook, 1), "patched"


def main() -> int:
    parser = argparse.ArgumentParser(description="Apply Chromium 148 header/BUILD.gn integration patches.")
    parser.add_argument("src_dir", type=Path, help="Path to Chromium src/ directory")
    parser.add_argument(
        "--platform",
        choices=("common", "windows"),
        default="windows",
        help="Patch scope: 'common' (macOS/Linux/Windows shared headers & BUILD.gn) or 'windows' (all)",
    )
    parser.add_argument("--dry-run", action="store_true", help="Check and report without modifying files")
    args = parser.parse_args()

    src = args.src_dir.resolve()
    if not src.is_dir():
        print(f"Error: Chromium src directory not found: {src}", file=sys.stderr)
        return 1

    print(f"=== Applying Chromium 148 integration patches (platform={args.platform}) to {src} ===")
    results = []

    # 1. Cross-platform header declarations required by scripts/src_overlay/
    results.append(patch_file(
        src / "third_party/blink/renderer/core/dom/element.h",
        patch_element_h,
        "element.h (ShouldSkipClientRectsOffset, FakeShadowRoot)",
        args.dry_run,
    ))
    results.append(patch_file(
        src / "third_party/blink/renderer/core/dom/document.h",
        patch_document_h,
        "document.h (GetNoiseFactorX/Y)",
        args.dry_run,
    ))
    results.append(patch_file(
        src / "third_party/blink/public/common/user_agent/user_agent_metadata.h",
        patch_user_agent_metadata_h,
        "user_agent_metadata.h (UpdateUserAgentMetadataFingerprint)",
        args.dry_run,
    ))
    results.append(patch_file(
        src / "third_party/blink/renderer/platform/runtime_enabled_features.json5",
        patch_runtime_enabled_features,
        "runtime_enabled_features.json5 (Fingerprinting*Noise)",
        args.dry_run,
    ))

    # 2. Cross-platform BUILD.gn dependencies & webgl_fingerprint.cc source entry
    results.append(patch_file(
        src / "third_party/blink/renderer/modules/webgl/BUILD.gn",
        patch_webgl_build_gn,
        "modules/webgl/BUILD.gn (webgl_fingerprint + ungoogled_switches)",
        args.dry_run,
    ))
    results.append(patch_file(
        src / "third_party/blink/renderer/core/BUILD.gn",
        patch_core_build_gn,
        "third_party/blink/renderer/core/BUILD.gn (prerequisites public_deps)",
        args.dry_run,
    ))
    results.append(patch_file(
        src / "content/browser/BUILD.gn",
        patch_content_browser_build_gn,
        "content/browser/BUILD.gn (source_set browser ungoogled_switches dep)",
        args.dry_run,
    ))
    for gn_rel in [
        "third_party/blink/renderer/modules/battery/BUILD.gn",
        "third_party/blink/renderer/modules/canvas/BUILD.gn",
        "third_party/blink/renderer/modules/font_access/BUILD.gn",
        "third_party/blink/renderer/modules/mediastream/BUILD.gn",
        "third_party/blink/renderer/modules/peerconnection/BUILD.gn",
        "third_party/blink/renderer/modules/speech/BUILD.gn",
        "third_party/blink/renderer/modules/webaudio/BUILD.gn",
        "third_party/blink/renderer/modules/webgpu/BUILD.gn",
    ]:
        results.append(patch_file(
            src / gn_rel,
            ensure_dep_in_build_gn,
            f"{gn_rel} (ungoogled_switches dep)",
            args.dry_run,
        ))

    # Cross-platform macOS emoji ZWJ fallback hook (harmless on Win/Linux trees).
    results.append(patch_file(
        src / "third_party/blink/renderer/platform/fonts/mac/font_cache_mac.mm",
        patch_font_cache_mac_mm,
        "font_cache_mac.mm (kLastResort bypass for macOS Emoji ZWJ fallback)",
        args.dry_run,
    ))

    if args.platform == "windows":
        # 3. Windows Fluent scrollbar & DirectWrite per-character fallback
        results.append(patch_file(
            src / "third_party/blink/renderer/core/scroll/scrollbar_theme_aura.cc",
            patch_scrollbar_theme_aura_cc,
            "scrollbar_theme_aura.cc (macOS 0px overlay scrollbar when spoofing macOS on Windows)",
            args.dry_run,
        ))
        results.append(patch_file(
            src / "third_party/blink/renderer/core/scroll/scrollbar_theme_fluent.cc",
            patch_scrollbar_theme_fluent_cc,
            "scrollbar_theme_fluent.cc (Win11 Fluent 0px scrollbar when spoofing macOS on Windows)",
            args.dry_run,
        ))
        results.append(patch_file(
            src / "third_party/blink/renderer/platform/fonts/win/font_cache_skia_win.cc",
            patch_font_cache_skia_win_cc,
            "font_cache_skia_win.cc (kLastResort bypass for per-character CJK/Unicode fallback)",
            args.dry_run,
        ))

        # 4. Windows SDK dbghelp.dll & EXTRA_ATLMFC_DIR fallbacks
        results.append(patch_file(
            src / "build/vs_toolchain.py",
            patch_vs_toolchain_py,
            "build/vs_toolchain.py (dbghelp.dll fallback)",
            args.dry_run,
        ))
        results.append(patch_file(
            src / "build/toolchain/win/setup_toolchain.py",
            patch_setup_toolchain_py,
            "build/toolchain/win/setup_toolchain.py (EXTRA_ATLMFC_DIR fallback)",
            args.dry_run,
        ))

    warns = sum(1 for r in results if r == "warn")
    skips = sum(1 for r in results if r == "skip")
    patched = sum(1 for r in results if r == "patched")
    already = sum(1 for r in results if r == "already")
    print(f"Summary: patched={patched}, already={already}, warn={warns}, skip={skips}")
    return 1 if (warns > 0 or skips > 0) else 0


if __name__ == "__main__":
    raise SystemExit(main())
