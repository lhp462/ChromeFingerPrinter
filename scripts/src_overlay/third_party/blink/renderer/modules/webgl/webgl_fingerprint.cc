// Copyright 2024 The ungoogled-chromium Authors

#include "third_party/blink/renderer/modules/webgl/webgl_fingerprint.h"

#include <array>

#include "base/containers/span.h"
#include "components/ungoogled/fingerprint_config.h"
#include "components/ungoogled/webgl_config_data.h"
#include "third_party/blink/renderer/bindings/modules/v8/webgl_any.h"
#include "third_party/blink/renderer/platform/wtf/text/wtf_string.h"

namespace blink {

namespace {

using ungoogled::fingerprint::FingerprintConfig;
using ungoogled::fingerprint::SelectWebGLConfig;
using ungoogled::fingerprint::SpoofingFeature;
using ungoogled::fingerprint::WebGLConfig;
using ungoogled::fingerprint::WebGLParamSet;

const WebGLConfig* GetActiveWebGLConfig() {
  const auto& cfg = FingerprintConfig::Get();
  if (!cfg.IsSpoofingEnabled(SpoofingFeature::kGpu)) {
    return nullptr;
  }
  return SelectWebGLConfig(cfg.platform(), cfg.seed());
}

const WebGLParamSet& ActiveParamSet(const WebGLConfig& config, bool is_webgl2) {
  return is_webgl2 ? config.gl2 : config.gl1;
}

constexpr unsigned kUnmaskedVendorWebgl = 0x9245;
constexpr unsigned kUnmaskedRendererWebgl = 0x9246;

bool LookupWebGLParameter(ScriptState* script_state,
                          unsigned pname,
                          bool is_webgl2,
                          ScriptValue* out) {
  const WebGLConfig* config = GetActiveWebGLConfig();
  if (!config) {
    return false;
  }
  const WebGLParamSet& params = ActiveParamSet(*config, is_webgl2);

  for (const auto& e : params.i32) {
    if (e.pname == pname) {
      *out = WebGLAny(script_state, static_cast<int>(e.value));
      return true;
    }
  }
  for (const auto& e : params.i64) {
    if (e.pname == pname) {
      *out = WebGLAny(script_state, static_cast<int64_t>(e.value));
      return true;
    }
  }
  for (const auto& e : params.f32) {
    if (e.pname == pname) {
      *out = WebGLAny(script_state, e.value);
      return true;
    }
  }
  for (const auto& e : params.farray) {
    if (e.pname == pname) {
      std::array<float, 2> v = {static_cast<float>(e.v0),
                                static_cast<float>(e.v1)};
      *out = WebGLAny(script_state,
                      DOMFloat32Array::Create(base::span<const float>(v)));
      return true;
    }
  }
  for (const auto& e : params.iarray) {
    if (e.pname == pname) {
      std::array<int32_t, 2> v = {e.v0, e.v1};
      *out = WebGLAny(script_state,
                      DOMInt32Array::Create(base::span<const int32_t>(v)));
      return true;
    }
  }
  for (const auto& e : params.str) {
    if (e.pname == pname) {
      *out = WebGLAny(script_state, String(e.value));
      return true;
    }
  }
  return false;
}

}  // namespace

bool IsWebGLFingerprintEnabled() {
  return GetActiveWebGLConfig() != nullptr;
}

bool TryGetWebGLParameter(ScriptState* script_state,
                          unsigned pname,
                          bool is_webgl2,
                          ScriptValue* out) {
  if (pname == kUnmaskedVendorWebgl || pname == kUnmaskedRendererWebgl) {
    return false;
  }
  return LookupWebGLParameter(script_state, pname, is_webgl2, out);
}

bool TryGetWebGLUnmaskedParameter(ScriptState* script_state,
                                  unsigned pname,
                                  bool is_webgl2,
                                  ScriptValue* out) {
  return LookupWebGLParameter(script_state, pname, is_webgl2, out);
}

bool TryGetWebGLMaxAnisotropy(bool is_webgl2, float* out) {
  const WebGLConfig* config = GetActiveWebGLConfig();
  if (!config) {
    return false;
  }
  const float v = ActiveParamSet(*config, is_webgl2).max_anisotropy;
  if (v <= 0.0f) {
    return false;
  }
  *out = v;
  return true;
}

bool TryGetWebGLMaxDrawBuffersExt(int32_t* out) {
  const WebGLConfig* config = GetActiveWebGLConfig();
  if (!config || config->gl1.max_draw_buffers_ext <= 0) {
    return false;
  }
  *out = config->gl1.max_draw_buffers_ext;
  return true;
}

bool TryGetWebGLShaderPrecision(unsigned shader_type,
                                unsigned precision_type,
                                bool is_webgl2,
                                int* range_min,
                                int* range_max,
                                int* precision) {
  const WebGLConfig* config = GetActiveWebGLConfig();
  if (!config) {
    return false;
  }
  const WebGLParamSet& params = ActiveParamSet(*config, is_webgl2);
  for (const auto& e : params.prec) {
    if (e.shader_type == shader_type && e.precision_type == precision_type) {
      *range_min = e.range_min;
      *range_max = e.range_max;
      *precision = e.precision;
      return true;
    }
  }
  return false;
}

bool TryGetWebGLAntialias(bool is_webgl2, bool* supports_antialias) {
  const WebGLConfig* config = GetActiveWebGLConfig();
  if (!config) {
    return false;
  }
  *supports_antialias = ActiveParamSet(*config, is_webgl2).supports_antialias;
  return true;
}

}  // namespace blink
