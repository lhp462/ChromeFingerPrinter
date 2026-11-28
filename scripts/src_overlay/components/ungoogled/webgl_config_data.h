// Copyright 2026 Optimized fingerprint-chromium-studio Authors.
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

inline constexpr WebGLPrecParam kCommonShaderPrec[] = {
    {0x8B31, 0x8DF0, 127, 127, 23},  // VERTEX_SHADER.LOW_FLOAT
    {0x8B31, 0x8DF1, 127, 127, 23},  // VERTEX_SHADER.MEDIUM_FLOAT
    {0x8B31, 0x8DF2, 127, 127, 23},  // VERTEX_SHADER.HIGH_FLOAT
    {0x8B31, 0x8DF3, 31, 30, 0},  // VERTEX_SHADER.LOW_INT
    {0x8B31, 0x8DF4, 31, 30, 0},  // VERTEX_SHADER.MEDIUM_INT
    {0x8B31, 0x8DF5, 31, 30, 0},  // VERTEX_SHADER.HIGH_INT
    {0x8B30, 0x8DF0, 127, 127, 23},  // FRAGMENT_SHADER.LOW_FLOAT
    {0x8B30, 0x8DF1, 127, 127, 23},  // FRAGMENT_SHADER.MEDIUM_FLOAT
    {0x8B30, 0x8DF2, 127, 127, 23},  // FRAGMENT_SHADER.HIGH_FLOAT
    {0x8B30, 0x8DF3, 31, 30, 0},  // FRAGMENT_SHADER.LOW_INT
    {0x8B30, 0x8DF4, 31, 30, 0},  // FRAGMENT_SHADER.MEDIUM_INT
    {0x8B30, 0x8DF5, 31, 30, 0},  // FRAGMENT_SHADER.HIGH_INT
};

// ---- kWin0: ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin0_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin0_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin0_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin0_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin0_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin0_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin0_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin0_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kWin1: ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin1_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin1_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 16},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin1_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin1_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin1_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin1_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin1_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin1_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kWin2: ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin2_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin2_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin2_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin2_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin2_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin2_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin2_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin2_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kWin3: ANGLE (Intel, Intel(R) UHD Graphics (0x0000A78B) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin3_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin3_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin3_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin3_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin3_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin3_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin3_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A78B) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin3_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A78B) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kWin4: ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002560) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin4_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4095},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin4_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16380},
    {0x8DFB, 4095},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin4_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212988)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin4_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin4_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin4_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin4_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002560) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin4_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002560) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kWin5: ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin5_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4095},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin5_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16380},
    {0x8DFB, 4095},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin5_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212988)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin5_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin5_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin5_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin5_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin5_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kWin6: ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin6_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4095},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin6_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16380},
    {0x8DFB, 4095},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin6_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212988)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin6_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin6_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin6_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin6_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin6_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kWin7: ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11) ----
inline constexpr WebGLI32Param kWin7_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kWin7_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kWin7_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kWin7_gl2_f32[] = {
    {0x84FD, 2.0f},
};
inline constexpr WebGLVec2Param kWin7_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kWin7_iarray[] = {
    {0x0D3A, 32767, 32767},
};
inline constexpr WebGLStrParam kWin7_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (AMD)"},
    {0x9246, "ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};
inline constexpr WebGLStrParam kWin7_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (AMD)"},
    {0x9246, "ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)"},
};

// ---- kMac0: ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version) ----
inline constexpr WebGLI32Param kMac0_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kMac0_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 32},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 16},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 4},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 128},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 32},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 16},
    {0x8B4A, 4096},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kMac0_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(69632)},
    {0x8A31, INT64_C(69632)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(16384)},
};
inline constexpr WebGLF32Param kMac0_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kMac0_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 511},
};
inline constexpr WebGLVec2Param kMac0_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kMac0_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)"},
};
inline constexpr WebGLStrParam kMac0_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)"},
};

// ---- kMac1: ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version) ----
inline constexpr WebGLI32Param kMac1_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kMac1_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 32},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 16},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 4},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 128},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 32},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 16},
    {0x8B4A, 4096},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kMac1_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(69632)},
    {0x8A31, INT64_C(69632)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(16384)},
};
inline constexpr WebGLF32Param kMac1_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kMac1_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 511},
};
inline constexpr WebGLVec2Param kMac1_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kMac1_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)"},
};
inline constexpr WebGLStrParam kMac1_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)"},
};

// ---- kMac2: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version) ----
inline constexpr WebGLI32Param kMac2_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kMac2_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 32},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 16},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 4},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 128},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 32},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 16},
    {0x8B4A, 4096},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kMac2_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(69632)},
    {0x8A31, INT64_C(69632)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(16384)},
};
inline constexpr WebGLF32Param kMac2_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kMac2_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 511},
};
inline constexpr WebGLVec2Param kMac2_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kMac2_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)"},
};
inline constexpr WebGLStrParam kMac2_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)"},
};

// ---- kMac3: ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version) ----
inline constexpr WebGLI32Param kMac3_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kMac3_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 32},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 16},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 4},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 128},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 32},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 16},
    {0x8B4A, 4096},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kMac3_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(69632)},
    {0x8A31, INT64_C(69632)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(16384)},
};
inline constexpr WebGLF32Param kMac3_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kMac3_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 511},
};
inline constexpr WebGLVec2Param kMac3_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kMac3_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)"},
};
inline constexpr WebGLStrParam kMac3_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)"},
};

// ---- kMac4: ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version) ----
inline constexpr WebGLI32Param kMac4_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kMac4_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 32},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 16},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 4},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 128},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 32},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 16},
    {0x8B4A, 4096},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kMac4_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(69632)},
    {0x8A31, INT64_C(69632)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(16384)},
};
inline constexpr WebGLF32Param kMac4_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kMac4_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 511},
};
inline constexpr WebGLVec2Param kMac4_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kMac4_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)"},
};
inline constexpr WebGLStrParam kMac4_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)"},
};

// ---- kMac5: ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version) ----
inline constexpr WebGLI32Param kMac5_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kMac5_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 32},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 16},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 4},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 128},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 32},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 16},
    {0x8B4A, 4096},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kMac5_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(69632)},
    {0x8A31, INT64_C(69632)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(16384)},
};
inline constexpr WebGLF32Param kMac5_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kMac5_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 511},
};
inline constexpr WebGLVec2Param kMac5_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kMac5_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)"},
};
inline constexpr WebGLStrParam kMac5_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)"},
};

// ---- kMac6: ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version) ----
inline constexpr WebGLI32Param kMac6_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kMac6_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 32},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 16},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 4},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 128},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 32},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 16},
    {0x8B4A, 4096},
    {0x8DFB, 1024},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kMac6_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(69632)},
    {0x8A31, INT64_C(69632)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(16384)},
};
inline constexpr WebGLF32Param kMac6_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kMac6_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 511},
};
inline constexpr WebGLVec2Param kMac6_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kMac6_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)"},
};
inline constexpr WebGLStrParam kMac6_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Apple)"},
    {0x9246, "ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)"},
};

// ---- kLin0: ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL 4.6) ----
inline constexpr WebGLI32Param kLin0_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kLin0_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kLin0_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kLin0_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kLin0_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kLin0_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kLin0_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL 4.6)"},
};
inline constexpr WebGLStrParam kLin0_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL 4.6)"},
};

// ---- kLin1: ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 18.1.3), OpenGL 4.6) ----
inline constexpr WebGLI32Param kLin1_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kLin1_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kLin1_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kLin1_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kLin1_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kLin1_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kLin1_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (AMD)"},
    {0x9246, "ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 18.1.3), OpenGL 4.6)"},
};
inline constexpr WebGLStrParam kLin1_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (AMD)"},
    {0x9246, "ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 18.1.3), OpenGL 4.6)"},
};

// ---- kLin2: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5) ----
inline constexpr WebGLI32Param kLin2_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kLin2_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kLin2_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kLin2_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kLin2_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kLin2_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kLin2_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5)"},
};
inline constexpr WebGLStrParam kLin2_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (NVIDIA)"},
    {0x9246, "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5)"},
};

// ---- kLin3: ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL 4.6) ----
inline constexpr WebGLI32Param kLin3_gl1_i32[] = {
    {0x8B4D, 32},
    {0x851C, 16384},
    {0x8DFD, 1024},
    {0x84E8, 16384},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x8B4C, 16},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI32Param kLin3_gl2_i32[] = {
    {0x8073, 2048},
    {0x88FF, 2048},
    {0x8CDF, 8},
    {0x8B4D, 32},
    {0x8A2E, 24},
    {0x851C, 16384},
    {0x8824, 8},
    {0x80E9, 2147483647},
    {0x80E8, 2147483647},
    {0x9125, 120},
    {0x8A2D, 12},
    {0x8B49, 4096},
    {0x8DFD, 1024},
    {0x8905, 7},
    {0x84E8, 16384},
    {0x8D57, 8},
    {0x8872, 16},
    {0x0D33, 16384},
    {0x8C8A, 120},
    {0x8C8B, 4},
    {0x8C80, 4},
    {0x8A2F, 24},
    {0x8B4B, 120},
    {0x8DFC, 30},
    {0x8869, 16},
    {0x9122, 120},
    {0x8B4C, 16},
    {0x8A2B, 12},
    {0x8B4A, 16384},
    {0x8DFB, 4096},
    {0x0D50, 4},
};
inline constexpr WebGLI64Param kLin3_gl2_i64[] = {
    {0x9247, INT64_C(0)},
    {0x8A33, INT64_C(200704)},
    {0x8A31, INT64_C(212992)},
    {0x8D6B, INT64_C(4294967294)},
    {0x9111, INT64_C(0)},
    {0x8A30, INT64_C(65536)},
};
inline constexpr WebGLF32Param kLin3_gl2_f32[] = {
    {0x84FD, 15.0f},
};
inline constexpr WebGLVec2Param kLin3_farray[] = {
    {0x846E, 1, 1},
    {0x846D, 1, 1024},
};
inline constexpr WebGLVec2Param kLin3_iarray[] = {
    {0x0D3A, 16384, 16384},
};
inline constexpr WebGLStrParam kLin3_gl1_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 1.0 (OpenGL ES 2.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL 4.6)"},
};
inline constexpr WebGLStrParam kLin3_gl2_str[] = {
    {0x1F01, "WebKit WebGL"},
    {0x8B8C, "WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)"},
    {0x1F00, "WebKit"},
    {0x1F02, "WebGL 2.0 (OpenGL ES 3.0 Chromium)"},
    {0x9245, "Google Inc. (Intel)"},
    {0x9246, "ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL 4.6)"},
};

inline constexpr WebGLConfig kWindowsWebGLConfigs[] = {
  // [0] ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin0_gl1_i32, {}, {}, kWin0_farray, kWin0_iarray, kWin0_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin0_gl2_i32, kWin0_gl2_i64, kWin0_gl2_f32, kWin0_farray, kWin0_iarray, kWin0_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"intel", "gen-12lp", "0x9a49", "Intel(R) Iris(R) Xe Graphics"}
  },
  // [1] ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin1_gl1_i32, {}, {}, kWin1_farray, kWin1_iarray, kWin1_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin1_gl2_i32, kWin1_gl2_i64, kWin1_gl2_f32, kWin1_farray, kWin1_iarray, kWin1_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"intel", "gen-12lp", "0x46a6", "Intel(R) Iris(R) Xe Graphics"}
  },
  // [2] ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin2_gl1_i32, {}, {}, kWin2_farray, kWin2_iarray, kWin2_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin2_gl2_i32, kWin2_gl2_i64, kWin2_gl2_f32, kWin2_farray, kWin2_iarray, kWin2_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"intel", "xe-lpg", "0x7d55", "Intel(R) Arc(TM) Graphics"}
  },
  // [3] ANGLE (Intel, Intel(R) UHD Graphics (0x0000A78B) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin3_gl1_i32, {}, {}, kWin3_farray, kWin3_iarray, kWin3_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin3_gl2_i32, kWin3_gl2_i64, kWin3_gl2_f32, kWin3_farray, kWin3_iarray, kWin3_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"intel", "gen-12lp", "0xa78b", "Intel(R) UHD Graphics"}
  },
  // [4] ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002560) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin4_gl1_i32, {}, {}, kWin4_farray, kWin4_iarray, kWin4_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin4_gl2_i32, kWin4_gl2_i64, kWin4_gl2_f32, kWin4_farray, kWin4_iarray, kWin4_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"nvidia", "ampere", "0x2560", "NVIDIA GeForce RTX 3060 Laptop GPU"}
  },
  // [5] ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin5_gl1_i32, {}, {}, kWin5_farray, kWin5_iarray, kWin5_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin5_gl2_i32, kWin5_gl2_i64, kWin5_gl2_f32, kWin5_farray, kWin5_iarray, kWin5_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"nvidia", "ada-lovelace", "0x28e0", "NVIDIA GeForce RTX 4060 Laptop GPU"}
  },
  // [6] ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin6_gl1_i32, {}, {}, kWin6_farray, kWin6_iarray, kWin6_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin6_gl2_i32, kWin6_gl2_i64, kWin6_gl2_f32, kWin6_farray, kWin6_iarray, kWin6_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"nvidia", "ada-lovelace", "0x2786", "NVIDIA GeForce RTX 4070"}
  },
  // [7] ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)
  {
    {kWin7_gl1_i32, {}, {}, kWin7_farray, kWin7_iarray, kWin7_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kWin7_gl2_i32, kWin7_gl2_i64, kWin7_gl2_f32, kWin7_farray, kWin7_iarray, kWin7_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"amd", "gcn-5", "0x1638", "AMD Radeon(TM) Graphics"}
  },
};

inline constexpr WebGLConfig kMacOSWebGLConfigs[] = {
  // [0] ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)
  {
    {kMac0_gl1_i32, {}, {}, kMac0_farray, kMac0_iarray, kMac0_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kMac0_gl2_i32, kMac0_gl2_i64, kMac0_gl2_f32, kMac0_farray, kMac0_iarray, kMac0_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"apple", "metal-3", "", "Apple M1"}
  },
  // [1] ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)
  {
    {kMac1_gl1_i32, {}, {}, kMac1_farray, kMac1_iarray, kMac1_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kMac1_gl2_i32, kMac1_gl2_i64, kMac1_gl2_f32, kMac1_farray, kMac1_iarray, kMac1_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"apple", "metal-3", "", "Apple M1 Pro"}
  },
  // [2] ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)
  {
    {kMac2_gl1_i32, {}, {}, kMac2_farray, kMac2_iarray, kMac2_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kMac2_gl2_i32, kMac2_gl2_i64, kMac2_gl2_f32, kMac2_farray, kMac2_iarray, kMac2_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"apple", "metal-3", "", "Apple M2"}
  },
  // [3] ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)
  {
    {kMac3_gl1_i32, {}, {}, kMac3_farray, kMac3_iarray, kMac3_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kMac3_gl2_i32, kMac3_gl2_i64, kMac3_gl2_f32, kMac3_farray, kMac3_iarray, kMac3_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"apple", "metal-3", "", "Apple M2 Pro"}
  },
  // [4] ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)
  {
    {kMac4_gl1_i32, {}, {}, kMac4_farray, kMac4_iarray, kMac4_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kMac4_gl2_i32, kMac4_gl2_i64, kMac4_gl2_f32, kMac4_farray, kMac4_iarray, kMac4_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"apple", "metal-3", "", "Apple M3"}
  },
  // [5] ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)
  {
    {kMac5_gl1_i32, {}, {}, kMac5_farray, kMac5_iarray, kMac5_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kMac5_gl2_i32, kMac5_gl2_i64, kMac5_gl2_f32, kMac5_farray, kMac5_iarray, kMac5_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"apple", "metal-3", "", "Apple M3 Pro"}
  },
  // [6] ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)
  {
    {kMac6_gl1_i32, {}, {}, kMac6_farray, kMac6_iarray, kMac6_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kMac6_gl2_i32, kMac6_gl2_i64, kMac6_gl2_f32, kMac6_farray, kMac6_iarray, kMac6_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"apple", "metal-3", "", "Apple M4"}
  },
};

inline constexpr WebGLConfig kLinuxWebGLConfigs[] = {
  // [0] ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2), OpenGL 4.6)
  {
    {kLin0_gl1_i32, {}, {}, kLin0_farray, kLin0_iarray, kLin0_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kLin0_gl2_i32, kLin0_gl2_i64, kLin0_gl2_f32, kLin0_farray, kLin0_iarray, kLin0_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"intel", "gen-12lp", "", "Mesa Intel(R) Iris(R) Xe Graphics"}
  },
  // [1] ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 18.1.3), OpenGL 4.6)
  {
    {kLin1_gl1_i32, {}, {}, kLin1_farray, kLin1_iarray, kLin1_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kLin1_gl2_i32, kLin1_gl2_i64, kLin1_gl2_f32, kLin1_farray, kLin1_iarray, kLin1_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"amd", "gcn-5", "", "AMD Radeon Graphics"}
  },
  // [2] ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5)
  {
    {kLin2_gl1_i32, {}, {}, kLin2_farray, kLin2_iarray, kLin2_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kLin2_gl2_i32, kLin2_gl2_i64, kLin2_gl2_f32, kLin2_farray, kLin2_iarray, kLin2_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"nvidia", "ampere", "", "NVIDIA GeForce RTX 3060"}
  },
  // [3] ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL 4.6)
  {
    {kLin3_gl1_i32, {}, {}, kLin3_farray, kLin3_iarray, kLin3_gl1_str, kCommonShaderPrec, 16.0f, 8, true},
    {kLin3_gl2_i32, kLin3_gl2_i64, kLin3_gl2_f32, kLin3_farray, kLin3_iarray, kLin3_gl2_str, kCommonShaderPrec, 16.0f, 0, true},
    {"intel", "gen-12lp", "", "Mesa Intel(R) UHD Graphics 770"}
  },
};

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
