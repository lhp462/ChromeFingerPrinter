// Copyright 2021 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "third_party/blink/renderer/core/css/css_pending_system_font_value.h"

#include "components/ungoogled/fingerprint_config.h"
#include "third_party/blink/renderer/core/css/font_size_functions.h"
#include "third_party/blink/renderer/core/css/parser/css_parser_fast_paths.h"
#include "third_party/blink/renderer/core/dom/document.h"
#include "third_party/blink/renderer/core/frame/settings.h"
#include "third_party/blink/renderer/core/layout/layout_theme_font_provider.h"
#include "third_party/blink/renderer/platform/wtf/std_lib_extras.h"
#include "third_party/blink/renderer/platform/wtf/text/wtf_string.h"

namespace blink {
namespace cssvalue {

namespace {

float ResolveDefaultSystemFontSize(const Document* document) {
  const Settings* settings = document ? document->GetSettings() : nullptr;
  if (!settings || !settings->GetDefaultFontSize()) {
    return 16.0f;
  }
  static const unsigned kKeyword = FontSizeFunctions::InitialKeywordSize();
  return FontSizeFunctions::FontSizeForKeyword(document, kKeyword,
                                               /*is_monospace=*/false);
}

}  // namespace

CSSPendingSystemFontValue::CSSPendingSystemFontValue(CSSValueID system_font_id)
    : CSSValue(kPendingSystemFontValueClass), system_font_id_(system_font_id) {
  DCHECK(CSSParserFastPaths::IsValidSystemFont(system_font_id));
}

// static
CSSPendingSystemFontValue* CSSPendingSystemFontValue::Create(
    CSSValueID system_font_id) {
  return MakeGarbageCollected<CSSPendingSystemFontValue>(system_font_id);
}

const AtomicString& CSSPendingSystemFontValue::ResolveFontFamily() const {
  const auto& cfg = ungoogled::fingerprint::FingerprintConfig::Get();
  if (cfg.IsSpoofingEnabled(ungoogled::fingerprint::SpoofingFeature::kFont) &&
      cfg.platform() != cfg.host_platform()) {
    // Match target OS LayoutThemeFontProvider::SystemFontFamily() semantics
    // across Windows (layout_theme_font_provider_win.cc) and macOS/Linux
    // (layout_theme_font_provider_default.cc) so CreepJS/BrowserLeaks CSS
    // `font: menu / caption / status-bar / small-caption` probes never leak
    // the host OS.
    if (cfg.platform() == "windows") {
      switch (system_font_id_) {
        case CSSValueID::kSmallCaption:
        case CSSValueID::kMenu:
        case CSSValueID::kStatusBar: {
          DEFINE_THREAD_SAFE_STATIC_LOCAL(const AtomicString, kSegoeUi,
                                          ("Segoe UI"));
          return kSegoeUi;
        }
        default: {
          DEFINE_THREAD_SAFE_STATIC_LOCAL(const AtomicString, kArial,
                                          ("Arial"));
          return kArial;
        }
      }
    }
    if (cfg.platform() == "linux") {
      DEFINE_THREAD_SAFE_STATIC_LOCAL(const AtomicString, kDejaVuSans,
                                      ("DejaVu Sans"));
      return kDejaVuSans;
    }
    // macOS uses LayoutThemeFontProvider::DefaultGUIFont() ("Arial").
    DEFINE_THREAD_SAFE_STATIC_LOCAL(const AtomicString, kMacDefaultGui,
                                    ("Arial"));
    return kMacDefaultGui;
  }
  return LayoutThemeFontProvider::SystemFontFamily(system_font_id_);
}

float CSSPendingSystemFontValue::ResolveFontSize(
    const Document* document) const {
  const auto& cfg = ungoogled::fingerprint::FingerprintConfig::Get();
  if (cfg.IsSpoofingEnabled(ungoogled::fingerprint::SpoofingFeature::kFont) &&
      cfg.platform() != cfg.host_platform()) {
    if (cfg.platform() == "windows") {
      switch (system_font_id_) {
        case CSSValueID::kSmallCaption:
        case CSSValueID::kMenu:
        case CSSValueID::kStatusBar:
          return 12.0f;  // Windows 9pt UI font at 96dpi (Segoe UI 12px)
        case CSSValueID::kWebkitMiniControl:
        case CSSValueID::kWebkitSmallControl:
        case CSSValueID::kWebkitControl:
          return ResolveDefaultSystemFontSize(document) -
                 (2.0f / 72.0f) * 96.0f;
        default:
          return ResolveDefaultSystemFontSize(document);
      }
    }
    // macOS / Linux (layout_theme_font_provider_default.cc):
    switch (system_font_id_) {
      case CSSValueID::kWebkitMiniControl:
      case CSSValueID::kWebkitSmallControl:
      case CSSValueID::kWebkitControl:
        return ResolveDefaultSystemFontSize(document) -
               (2.0f / 72.0f) * 96.0f;
      default:
        return ResolveDefaultSystemFontSize(document);
    }
  }
  return LayoutThemeFontProvider::SystemFontSize(system_font_id_, document);
}

String CSSPendingSystemFontValue::CustomCSSText() const {
  return "";
}

void CSSPendingSystemFontValue::TraceAfterDispatch(
    blink::Visitor* visitor) const {
  CSSValue::TraceAfterDispatch(visitor);
}

}  // namespace cssvalue
}  // namespace blink
