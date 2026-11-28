// Copyright 2024 The ungoogled-chromium Authors
// Optimized for self-consistent read-only WebGL capability spoofing with
// proper extension gating and mutable GL state preservation.

#ifndef THIRD_PARTY_BLINK_RENDERER_MODULES_WEBGL_WEBGL_FINGERPRINT_H_
#define THIRD_PARTY_BLINK_RENDERER_MODULES_WEBGL_WEBGL_FINGERPRINT_H_

#include <cstdint>

#include "third_party/blink/renderer/bindings/core/v8/script_value.h"
#include "third_party/blink/renderer/core/typed_arrays/dom_typed_array.h"

namespace blink {

class ScriptState;

bool IsWebGLFingerprintEnabled();

// Overrides read-only core WebGL capability parameters (excludes mutable state
// and extension-gated parameters).
bool TryGetWebGLParameter(ScriptState* script_state,
                          unsigned pname,
                          bool is_webgl2,
                          ScriptValue* out);

// Overrides extension-gated UNMASKED_VENDOR_WEBGL / UNMASKED_RENDERER_WEBGL.
bool TryGetWebGLUnmaskedParameter(ScriptState* script_state,
                                  unsigned pname,
                                  bool is_webgl2,
                                  ScriptValue* out);

// Overrides extension-gated EXT_texture_filter_anisotropic max anisotropy.
bool TryGetWebGLMaxAnisotropy(bool is_webgl2, float* out);

// Overrides extension-gated WebGL1 WEBGL_draw_buffers max draw buffers.
bool TryGetWebGLMaxDrawBuffersExt(int32_t* out);

bool TryGetWebGLShaderPrecision(unsigned shader_type,
                                unsigned precision_type,
                                bool is_webgl2,
                                int* range_min,
                                int* range_max,
                                int* precision);

bool TryGetWebGLAntialias(bool is_webgl2, bool* supports_antialias);

}  // namespace blink

#endif  // THIRD_PARTY_BLINK_RENDERER_MODULES_WEBGL_WEBGL_FINGERPRINT_H_
