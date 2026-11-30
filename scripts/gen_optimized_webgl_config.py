#!/usr/bin/env python3
"""
Generates components/ungoogled/webgl_config_data.h with:
  - Self-consistent, deduplicated WebGL1 + WebGL2 read-only capability sets
  - NO mutable GL state params (stencil masks / derivative hint removed)
  - Separate extension-gated fields (anisotropy / draw_buffers_webgl1)
  - Complete shader precision tables (including LOW_INT / MEDIUM_INT)
  - Expanded Apple Silicon macOS GPU pool (M1..M4 + Pro variants = 7 configs)
  - Deduplicated Windows GPU pool (Intel / NVIDIA / AMD = 8 configs)
  - Linux GPU pool (Mesa Intel / AMD / NVIDIA = 4 configs)
  - Paired WebGPU adapter info (vendor, architecture, device, description)
"""
from pathlib import Path


def make_prec():
    return [
        (0x8B31, 0x8DF0, 127, 127, 23, "VERTEX_SHADER.LOW_FLOAT"),
        (0x8B31, 0x8DF1, 127, 127, 23, "VERTEX_SHADER.MEDIUM_FLOAT"),
        (0x8B31, 0x8DF2, 127, 127, 23, "VERTEX_SHADER.HIGH_FLOAT"),
        (0x8B31, 0x8DF3, 31, 30, 0, "VERTEX_SHADER.LOW_INT"),
        (0x8B31, 0x8DF4, 31, 30, 0, "VERTEX_SHADER.MEDIUM_INT"),
        (0x8B31, 0x8DF5, 31, 30, 0, "VERTEX_SHADER.HIGH_INT"),
        (0x8B30, 0x8DF0, 127, 127, 23, "FRAGMENT_SHADER.LOW_FLOAT"),
        (0x8B30, 0x8DF1, 127, 127, 23, "FRAGMENT_SHADER.MEDIUM_FLOAT"),
        (0x8B30, 0x8DF2, 127, 127, 23, "FRAGMENT_SHADER.HIGH_FLOAT"),
        (0x8B30, 0x8DF3, 31, 30, 0, "FRAGMENT_SHADER.LOW_INT"),
        (0x8B30, 0x8DF4, 31, 30, 0, "FRAGMENT_SHADER.MEDIUM_INT"),
        (0x8B30, 0x8DF5, 31, 30, 0, "FRAGMENT_SHADER.HIGH_INT"),
    ]


def win_profile(vendor_short, renderer, max_v_uni_vec=4096, max_samples=8,
                wgpu_vendor="", wgpu_arch="", wgpu_device="", wgpu_desc=""):
    max_v_uni_comp = max_v_uni_vec * 4
    max_comb_v_uni = max_v_uni_comp + 196608
    return {
        "unmasked_vendor": f"Google Inc. ({vendor_short})",
        "unmasked_renderer": renderer,
        "wgpu": (wgpu_vendor, wgpu_arch, wgpu_device, wgpu_desc),
        "max_anisotropy": 16.0,
        "max_draw_buffers_webgl1": 8,
        "gl1_i32": [
            (0x8B4D, 32),      # MAX_COMBINED_TEXTURE_IMAGE_UNITS
            (0x851C, 16384),   # MAX_CUBE_MAP_TEXTURE_SIZE
            (0x8DFD, 1024),    # MAX_FRAGMENT_UNIFORM_VECTORS
            (0x84E8, 16384),   # MAX_RENDERBUFFER_SIZE
            (0x8872, 16),      # MAX_TEXTURE_IMAGE_UNITS
            (0x0D33, 16384),   # MAX_TEXTURE_SIZE
            (0x8DFC, 30),      # MAX_VARYING_VECTORS
            (0x8869, 16),      # MAX_VERTEX_ATTRIBS
            (0x8B4C, 16),      # MAX_VERTEX_TEXTURE_IMAGE_UNITS
            (0x8DFB, max_v_uni_vec),
            (0x0D50, 4),       # SUBPIXEL_BITS
        ],
        "gl2_i32": [
            (0x8073, 2048), (0x88FF, 2048), (0x8CDF, 8), (0x8B4D, 32),
            (0x8A2E, 24), (0x851C, 16384), (0x8824, 8), (0x80E9, 2147483647),
            (0x80E8, 2147483647), (0x9125, 120), (0x8A2D, 12), (0x8B49, 4096),
            (0x8DFD, 1024), (0x8905, 7), (0x84E8, 16384), (0x8D57, max_samples),
            (0x8872, 16), (0x0D33, 16384), (0x8C8A, 120), (0x8C8B, 4),
            (0x8C80, 4), (0x8A2F, 24), (0x8B4B, 120), (0x8DFC, 30),
            (0x8869, 16), (0x9122, 120), (0x8B4C, 16), (0x8A2B, 12),
            (0x8B4A, max_v_uni_comp), (0x8DFB, max_v_uni_vec), (0x0D50, 4),
        ],
        "gl2_i64": [
            (0x9247, 0), (0x8A33, 200704), (0x8A31, max_comb_v_uni),
            (0x8D6B, 4294967294), (0x9111, 0), (0x8A30, 65536),
        ],
        "gl2_f32": [(0x84FD, 2.0)],
        "farray": [(0x846E, 1, 1), (0x846D, 1, 1024)],
        "iarray": [(0x0D3A, 32767, 32767)],
    }


def mac_profile(chip_name, wgpu_arch="metal-3"):
    renderer = f"ANGLE (Apple, ANGLE Metal Renderer: {chip_name}, Unspecified Version)"
    return {
        "unmasked_vendor": "Google Inc. (Apple)",
        "unmasked_renderer": renderer,
        "wgpu": ("apple", wgpu_arch, "", chip_name),
        "max_anisotropy": 16.0,
        "max_draw_buffers_webgl1": 8,
        "gl1_i32": [
            (0x8B4D, 32), (0x851C, 16384), (0x8DFD, 1024), (0x84E8, 16384),
            (0x8872, 16), (0x0D33, 16384), (0x8DFC, 30), (0x8869, 16),
            (0x8B4C, 16), (0x8DFB, 1024), (0x0D50, 4),
        ],
        "gl2_i32": [
            (0x8073, 2048), (0x88FF, 2048), (0x8CDF, 8), (0x8B4D, 32),
            (0x8A2E, 32), (0x851C, 16384), (0x8824, 8), (0x80E9, 2147483647),
            (0x80E8, 2147483647), (0x9125, 120), (0x8A2D, 16), (0x8B49, 4096),
            (0x8DFD, 1024), (0x8905, 7), (0x84E8, 16384), (0x8D57, 4),
            (0x8872, 16), (0x0D33, 16384), (0x8C8A, 128), (0x8C8B, 4),
            (0x8C80, 4), (0x8A2F, 32), (0x8B4B, 120), (0x8DFC, 30),
            (0x8869, 16), (0x9122, 120), (0x8B4C, 16), (0x8A2B, 16),
            (0x8B4A, 4096), (0x8DFB, 1024), (0x0D50, 4),
        ],
        "gl2_i64": [
            (0x9247, 0), (0x8A33, 69632), (0x8A31, 69632),
            (0x8D6B, 4294967294), (0x9111, 0), (0x8A30, 16384),
        ],
        "gl2_f32": [(0x84FD, 15.0)],
        "farray": [(0x846E, 1, 1), (0x846D, 1, 511)],
        "iarray": [(0x0D3A, 16384, 16384)],
    }


def linux_profile(vendor_short, renderer, wgpu_vendor, wgpu_arch, wgpu_desc):
    return {
        "unmasked_vendor": f"Google Inc. ({vendor_short})",
        "unmasked_renderer": renderer,
        "wgpu": (wgpu_vendor, wgpu_arch, "", wgpu_desc),
        "max_anisotropy": 16.0,
        "max_draw_buffers_webgl1": 8,
        "gl1_i32": [
            (0x8B4D, 32), (0x851C, 16384), (0x8DFD, 1024), (0x84E8, 16384),
            (0x8872, 16), (0x0D33, 16384), (0x8DFC, 30), (0x8869, 16),
            (0x8B4C, 16), (0x8DFB, 4096), (0x0D50, 4),
        ],
        "gl2_i32": [
            (0x8073, 2048), (0x88FF, 2048), (0x8CDF, 8), (0x8B4D, 32),
            (0x8A2E, 24), (0x851C, 16384), (0x8824, 8), (0x80E9, 2147483647),
            (0x80E8, 2147483647), (0x9125, 120), (0x8A2D, 12), (0x8B49, 4096),
            (0x8DFD, 1024), (0x8905, 7), (0x84E8, 16384), (0x8D57, 8),
            (0x8872, 16), (0x0D33, 16384), (0x8C8A, 120), (0x8C8B, 4),
            (0x8C80, 4), (0x8A2F, 24), (0x8B4B, 120), (0x8DFC, 30),
            (0x8869, 16), (0x9122, 120), (0x8B4C, 16), (0x8A2B, 12),
            (0x8B4A, 16384), (0x8DFB, 4096), (0x0D50, 4),
        ],
        "gl2_i64": [
            (0x9247, 0), (0x8A33, 200704), (0x8A31, 212992),
            (0x8D6B, 4294967294), (0x9111, 0), (0x8A30, 65536),
        ],
        "gl2_f32": [(0x84FD, 15.0)],
        "farray": [(0x846E, 1, 1), (0x846D, 1, 1024)],
        "iarray": [(0x0D3A, 16384, 16384)],
    }


WINDOWS_PROFILES = [
    win_profile("Intel", "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4096, 8, "intel", "gen-12lp", "0x9a49", "Intel(R) Iris(R) Xe Graphics"),
    win_profile("Intel", "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4096, 16, "intel", "gen-12lp", "0x46a6", "Intel(R) Iris(R) Xe Graphics"),
    win_profile("Intel", "ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4096, 8, "intel", "xe-lpg", "0x7d55", "Intel(R) Arc(TM) Graphics"),
    win_profile("Intel", "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A78B) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4096, 8, "intel", "gen-12lp", "0xa78b", "Intel(R) UHD Graphics"),
    win_profile("NVIDIA", "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002560) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4095, 8, "nvidia", "ampere", "0x2560", "NVIDIA GeForce RTX 3060 Laptop GPU"),
    win_profile("NVIDIA", "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4095, 8, "nvidia", "ada-lovelace", "0x28e0", "NVIDIA GeForce RTX 4060 Laptop GPU"),
    win_profile("NVIDIA", "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4095, 8, "nvidia", "ada-lovelace", "0x2786", "NVIDIA GeForce RTX 4070"),
    win_profile("AMD", "ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)", 4096, 8, "amd", "gcn-5", "0x1638", "AMD Radeon(TM) Graphics"),
]

MACOS_PROFILES = [
    mac_profile("Apple M1", "metal-3"),
    mac_profile("Apple M1 Pro", "metal-3"),
    mac_profile("Apple M2", "metal-3"),
    mac_profile("Apple M2 Pro", "metal-3"),
    mac_profile("Apple M3", "metal-3"),
    mac_profile("Apple M3 Pro", "metal-3"),
    mac_profile("Apple M4", "metal-3"),
]

LINUX_PROFILES = [
    linux_profile("Intel", "ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL 4.6)", "intel", "gen-12lp", "Mesa Intel(R) Iris(R) Xe Graphics"),
    linux_profile("AMD", "ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 18.1.3), OpenGL 4.6)", "amd", "gcn-5", "AMD Radeon Graphics"),
    linux_profile("NVIDIA", "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5)", "nvidia", "ampere", "NVIDIA GeForce RTX 3060"),
    linux_profile("Intel", "ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL 4.6)", "intel", "gen-12lp", "Mesa Intel(R) UHD Graphics 770"),
]


def emit_profile_arrays(prefix, idx, p):
    lines = []
    name = f"{prefix}{idx}"
    lines.append(f"// ---- {name}: {p['unmasked_renderer']} ----")
    lines.append(f"inline constexpr WebGLI32Param {name}_gl1_i32[] = {{")
    for k, v in p["gl1_i32"]:
        lines.append(f"    {{0x{k:04X}, {v}}},")
    lines.append("};")
    lines.append(f"inline constexpr WebGLI32Param {name}_gl2_i32[] = {{")
    for k, v in p["gl2_i32"]:
        lines.append(f"    {{0x{k:04X}, {v}}},")
    lines.append("};")
    lines.append(f"inline constexpr WebGLI64Param {name}_gl2_i64[] = {{")
    for k, v in p["gl2_i64"]:
        lines.append(f"    {{0x{k:04X}, INT64_C({v})}},")
    lines.append("};")
    lines.append(f"inline constexpr WebGLF32Param {name}_gl2_f32[] = {{")
    for k, v in p["gl2_f32"]:
        lines.append(f"    {{0x{k:04X}, {v:.1f}f}},")
    lines.append("};")
    lines.append(f"inline constexpr WebGLVec2Param {name}_farray[] = {{")
    for k, v0, v1 in p["farray"]:
        lines.append(f"    {{0x{k:04X}, {v0}, {v1}}},")
    lines.append("};")
    lines.append(f"inline constexpr WebGLVec2Param {name}_iarray[] = {{")
    for k, v0, v1 in p["iarray"]:
        lines.append(f"    {{0x{k:04X}, {v0}, {v1}}},")
    lines.append("};")
    lines.append(f"inline constexpr WebGLStrParam {name}_gl1_str[] = {{")
    lines.append('    {0x1F01, "WebKit WebGL"},')
    lines.append('    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},')
    lines.append('    {0x1F00, "WebKit"},')
    lines.append('    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},')
    lines.append(f'    {{0x9245, "{p["unmasked_vendor"]}"}},')
    lines.append(f'    {{0x9246, "{p["unmasked_renderer"]}"}},')
    lines.append("};")
    lines.append(f"inline constexpr WebGLStrParam {name}_gl2_str[] = {{")
    lines.append('    {0x1F01, "WebKit WebGL"},')
    lines.append('    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},')
    lines.append('    {0x1F00, "WebKit"},')
    lines.append('    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},')
    lines.append(f'    {{0x9245, "{p["unmasked_vendor"]}"}},')
    lines.append(f'    {{0x9246, "{p["unmasked_renderer"]}"}},')
    lines.append("};")
    return "\n".join(lines)


def generate_header() -> str:
    out = ["""// Copyright 2026 Optimized fingerprint-chromium-studio Authors.
// Self-consistent WebGL1/WebGL2 read-only capability sets + paired WebGPU metadata.
// Mutable GL state enums (stencil masks, derivative hint) are intentionally excluded.

#ifndef COMPONENTS_UNGOOGLED_WEBGL_CONFIG_DATA_H_
#define COMPONENTS_UNGOOGLED_WEBGL_CONFIG_DATA_H_

#include <cstdint>
#include <string_view>

#include "base/containers/span.h"

namespace ungoogled {
namespace fingerprint {

struct WebGLI32Param  { uint32_t pname; int32_t value; };
struct WebGLI64Param  { uint32_t pname; int64_t value; };
struct WebGLF32Param  { uint32_t pname; float value; };
struct WebGLVec2Param { uint32_t pname; int32_t v0; int32_t v1; };
struct WebGLStrParam  { uint32_t pname; const char* value; };
struct WebGLPrecParam {
  uint32_t shader_type;
  uint32_t precision_type;
  int32_t range_min;
  int32_t range_max;
  int32_t precision;
};

struct WebGPUAdapterProfile {
  const char* vendor;
  const char* architecture;
  const char* device;
  const char* description;
};

struct WebGLParamSet {
  base::span<const WebGLI32Param> i32;
  base::span<const WebGLI64Param> i64;
  base::span<const WebGLF32Param> f32;
  base::span<const WebGLVec2Param> farray;
  base::span<const WebGLVec2Param> iarray;
  base::span<const WebGLStrParam> str;
  base::span<const WebGLPrecParam> prec;
  float max_anisotropy;           // Extension-gated: EXT_texture_filter_anisotropic
  int32_t max_draw_buffers_ext;   // Extension-gated (WebGL1): WEBGL_draw_buffers
  bool supports_antialias;
};

struct WebGLConfig {
  WebGLParamSet gl1;
  WebGLParamSet gl2;
  WebGPUAdapterProfile webgpu;
};

inline constexpr WebGLPrecParam kCommonShaderPrec[] = {"""]
    for st, pt, r0, r1, pr, comment in make_prec():
        out.append(f"    {{0x{st:04X}, 0x{pt:04X}, {r0}, {r1}, {pr}}},  // {comment}")
    out.append("};\n")

    for prefix, plist in [("kWin", WINDOWS_PROFILES), ("kMac", MACOS_PROFILES), ("kLin", LINUX_PROFILES)]:
        for i, p in enumerate(plist):
            out.append(emit_profile_arrays(prefix, i, p))
            out.append("")

    def emit_table(table_name, prefix, plist):
        lines = [f"inline constexpr WebGLConfig {table_name}[] = {{"]
        for i, p in enumerate(plist):
            n = f"{prefix}{i}"
            wv, wa, wd, wdesc = p["wgpu"]
            lines.append(f"  // [{i}] {p['unmasked_renderer']}")
            lines.append("  {")
            lines.append(f"    {{{n}_gl1_i32, {{}}, {{}}, {n}_farray, {n}_iarray, {n}_gl1_str, kCommonShaderPrec, {p['max_anisotropy']:.1f}f, {p['max_draw_buffers_webgl1']}, true}},")
            lines.append(f"    {{{n}_gl2_i32, {n}_gl2_i64, {n}_gl2_f32, {n}_farray, {n}_iarray, {n}_gl2_str, kCommonShaderPrec, {p['max_anisotropy']:.1f}f, 0, true}},")
            lines.append(f'    {{"{wv}", "{wa}", "{wd}", "{wdesc}"}}')
            lines.append("  },")
        lines.append("};")
        return "\n".join(lines)

    out.append(emit_table("kWindowsWebGLConfigs", "kWin", WINDOWS_PROFILES))
    out.append("")
    out.append(emit_table("kMacOSWebGLConfigs", "kMac", MACOS_PROFILES))
    out.append("")
    out.append(emit_table("kLinuxWebGLConfigs", "kLin", LINUX_PROFILES))
    out.append("""
inline const WebGLConfig* SelectWebGLConfig(std::string_view platform,
                                            uint64_t seed) {
  base::span<const WebGLConfig> configs;
  if (platform == "macos") {
    configs = base::span(kMacOSWebGLConfigs);
  } else if (platform == "windows") {
    configs = base::span(kWindowsWebGLConfigs);
  } else if (platform == "linux") {
    configs = base::span(kLinuxWebGLConfigs);
  } else {
    return nullptr;
  }
  if (configs.empty()) {
    return nullptr;
  }
  return &configs[static_cast<size_t>(seed % configs.size())];
}

}  // namespace fingerprint
}  // namespace ungoogled

#endif  // COMPONENTS_UNGOOGLED_WEBGL_CONFIG_DATA_H_
""")
    return "\n".join(out)


if __name__ == "__main__":
    import sys
    text = generate_header()
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(text, encoding="utf-8")
        print(f"Wrote {len(text)} bytes to {sys.argv[1]}")
    else:
        print(f"Generated {len(text)} bytes ({len(text.splitlines())} lines)")
