// Copyright 2026 Optimized fingerprint-chromium-studio Authors.

#include "components/ungoogled/fingerprint_config.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <vector>

#include "base/command_line.h"
#include "base/no_destructor.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "build/build_config.h"
#include "components/ungoogled/ungoogled_switches.h"

namespace ungoogled {
namespace fingerprint {

namespace {

std::string DetectHostPlatform() {
#if BUILDFLAG(IS_MAC)
  return "macos";
#elif BUILDFLAG(IS_WIN)
  return "windows";
#else
  return "linux";
#endif
}

std::string NormalizePlatform(const std::string& raw,
                              const std::string& fallback) {
  std::string lower = base::ToLowerASCII(raw);
  if (lower == "macos" || lower == "mac" || lower == "darwin") {
    return "macos";
  }
  if (lower == "windows" || lower == "win" || lower == "win32") {
    return "windows";
  }
  if (lower == "linux") {
    return "linux";
  }
  return fallback;
}

uint32_t ParseDisableSpoofingMask(const std::string& raw) {
  uint32_t mask = 0;
  std::vector<std::string_view> tokens = base::SplitStringPiece(
      raw, ",", base::TRIM_WHITESPACE, base::SPLIT_WANT_NONEMPTY);
  for (std::string_view token : tokens) {
    std::string lower = base::ToLowerASCII(token);
    if (lower == "canvas") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kCanvas);
    } else if (lower == "gpu" || lower == "webgl") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kGpu);
    } else if (lower == "webgpu") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kWebGpu);
    } else if (lower == "audio") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kAudio);
    } else if (lower == "font" || lower == "fonts") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kFont);
    } else if (lower == "clientrects") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kClientRects);
    } else if (lower == "screen") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kScreen);
    } else if (lower == "webrtc") {
      mask |= static_cast<uint32_t>(SpoofingFeature::kWebRtc);
    }
  }
  return mask;
}

}  // namespace

// static
const FingerprintConfig& FingerprintConfig::Get() {
  static const base::NoDestructor<FingerprintConfig> instance;
  return *instance;
}

// static
uint64_t FingerprintConfig::SplitMix64(uint64_t x) {
  x += 0x9E3779B97F4A7C15ULL;
  x = (x ^ (x >> 30)) * 0xBF58476D1CE4E5B9ULL;
  x = (x ^ (x >> 27)) * 0x94D049BB133111EBULL;
  return x ^ (x >> 31);
}

// static
uint64_t FingerprintConfig::Hash64String(std::string_view text) {
  uint64_t h = 0xCBF29CE484222325ULL;  // FNV-1a 64-bit offset basis
  for (unsigned char c : text) {
    h ^= static_cast<uint64_t>(c);
    h *= 0x100000001B3ULL;
  }
  return SplitMix64(h);
}

// static
uint64_t FingerprintConfig::Hash64(uint64_t seed, std::string_view domain) {
  return SplitMix64(seed ^ Hash64String(domain));
}

// static
uint64_t FingerprintConfig::Hash64Coords(uint64_t seed,
                                         int32_t x,
                                         int32_t y,
                                         uint32_t tag) {
  uint64_t coords = (static_cast<uint64_t>(static_cast<uint32_t>(x)) << 32) |
                    static_cast<uint64_t>(static_cast<uint32_t>(y));
  uint64_t mixed = seed ^ coords ^
                   (static_cast<uint64_t>(tag) * 0x9E3779B97F4A7C15ULL);
  return SplitMix64(mixed ^ 0x43414E5641535F31ULL);
}

double FingerprintConfig::UnitDouble(std::string_view domain) const {
  // Top 53 bits mapped uniformly to [0.0, 1.0).
  uint64_t h = Hash64(seed_, domain);
  return static_cast<double>(h >> 11) * (1.0 / 9007199254740992.0);
}

double FingerprintConfig::SignedUnitDouble(std::string_view domain) const {
  return UnitDouble(domain) - 0.5;
}

FingerprintConfig::FingerprintConfig() {
  host_platform_ = DetectHostPlatform();
  platform_ = host_platform_;

  const base::CommandLine* cmd = base::CommandLine::ForCurrentProcess();
  if (!cmd) {
    return;
  }

  if (cmd->HasSwitch(switches::kFingerprint)) {
    enabled_ = true;
    raw_seed_ = cmd->GetSwitchValueASCII(switches::kFingerprint);
    uint64_t parsed = 0;
    if (!raw_seed_.empty() && base::StringToUint64(raw_seed_, &parsed)) {
      seed_ = parsed;
    } else if (!raw_seed_.empty()) {
      // Safely handle negative integers or arbitrary string seeds without UB/crash.
      seed_ = Hash64String(raw_seed_);
    } else {
      seed_ = 0;
    }
  }

  if (cmd->HasSwitch(switches::kDisableSpoofing)) {
    disabled_mask_ = ParseDisableSpoofingMask(
        cmd->GetSwitchValueASCII(switches::kDisableSpoofing));
  }

  if (cmd->HasSwitch(switches::kFingerprintPlatform)) {
    std::string raw_plat = cmd->GetSwitchValueASCII(switches::kFingerprintPlatform);
    if (!raw_plat.empty()) {
      std::string normalized = NormalizePlatform(raw_plat, "");
      if (!normalized.empty()) {
        platform_ = std::move(normalized);
        has_platform_override_ = true;
      }
    }
  }

  if (cmd->HasSwitch(switches::kFingerprintPlatformVersion)) {
    platform_version_ =
        cmd->GetSwitchValueASCII(switches::kFingerprintPlatformVersion);
  }

  if (cmd->HasSwitch(switches::kFingerprintBrand)) {
    raw_brand_ = cmd->GetSwitchValueASCII(switches::kFingerprintBrand);
    brand_ = base::ToLowerASCII(raw_brand_);
  }

  if (cmd->HasSwitch(switches::kFingerprintBrandVersion)) {
    brand_version_ =
        cmd->GetSwitchValueASCII(switches::kFingerprintBrandVersion);
  }

  // Hardware concurrency: realistic discrete core counts per platform.
  if (cmd->HasSwitch(switches::kFingerprintHardwareConcurrency)) {
    uint64_t custom_cores = 0;
    if (base::StringToUint64(
            cmd->GetSwitchValueASCII(switches::kFingerprintHardwareConcurrency),
            &custom_cores) &&
        custom_cores >= 1 && custom_cores <= 128) {
      hardware_concurrency_ = static_cast<uint32_t>(custom_cores);
      has_hardware_concurrency_override_ = true;
    }
  }
  if (!has_hardware_concurrency_override_ && enabled_) {
    uint64_t h = Hash64(seed_, "hw_concurrency");
    if (platform_ == "macos") {
      static constexpr uint32_t kMacCores[] = {8, 10, 12, 16};
      hardware_concurrency_ = kMacCores[h % std::size(kMacCores)];
    } else if (platform_ == "windows") {
      static constexpr uint32_t kWinCores[] = {4, 6, 8, 12, 16};
      hardware_concurrency_ = kWinCores[h % std::size(kWinCores)];
    } else {
      static constexpr uint32_t kLinuxCores[] = {4, 8, 12, 16};
      hardware_concurrency_ = kLinuxCores[h % std::size(kLinuxCores)];
    }
  }

  // Device memory: strictly W3C / Chromium spec-compliant (max 8 GB).
  if (enabled_) {
    static constexpr float kDesktopMem[] = {4.0f, 8.0f, 8.0f, 8.0f};
    device_memory_gb_ =
        kDesktopMem[Hash64(seed_, "device_memory") % std::size(kDesktopMem)];
  }

  // Screen width / height / DPR overrides.
  if (cmd->HasSwitch(switches::kFingerprintScreenWidth)) {
    int w = 0;
    if (base::StringToInt(
            cmd->GetSwitchValueASCII(switches::kFingerprintScreenWidth), &w) &&
        w >= 320 && w <= 7680) {
      screen_width_ = w;
    }
  }
  if (cmd->HasSwitch(switches::kFingerprintScreenHeight)) {
    int h = 0;
    if (base::StringToInt(
            cmd->GetSwitchValueASCII(switches::kFingerprintScreenHeight), &h) &&
        h >= 240 && h <= 4320) {
      screen_height_ = h;
    }
  }
  if (cmd->HasSwitch(switches::kFingerprintDeviceScaleFactor)) {
    double dpr = 0.0;
    if (base::StringToDouble(
            cmd->GetSwitchValueASCII(switches::kFingerprintDeviceScaleFactor),
            &dpr) &&
        std::isfinite(dpr) && dpr >= 0.5 && dpr <= 4.0) {
      device_scale_factor_ = static_cast<float>(dpr);
    }
  }

  // Location override: "lat,lon" or "lat,lon,accuracy".
  if (cmd->HasSwitch(switches::kFingerprintLocation)) {
    std::string raw_loc =
        cmd->GetSwitchValueASCII(switches::kFingerprintLocation);
    std::vector<std::string_view> parts = base::SplitStringPiece(
        raw_loc, ",", base::TRIM_WHITESPACE, base::SPLIT_WANT_NONEMPTY);
    if (parts.size() >= 2) {
      double lat = 0.0, lon = 0.0, acc = 50.0;
      if (base::StringToDouble(parts[0], &lat) &&
          base::StringToDouble(parts[1], &lon) &&
          lat >= -90.0 && lat <= 90.0 && lon >= -180.0 && lon <= 180.0) {
        if (parts.size() >= 3) {
          double parsed_acc = 50.0;
          if (base::StringToDouble(parts[2], &parsed_acc) &&
              std::isfinite(parsed_acc) && parsed_acc > 0.0) {
            acc = parsed_acc;
          }
        }
        has_location_ = true;
        latitude_ = lat;
        longitude_ = lon;
        accuracy_ = acc;
      }
    }
  }

  if (cmd->HasSwitch(switches::kFingerprintTimezone)) {
    timezone_ = cmd->GetSwitchValueASCII(switches::kFingerprintTimezone);
  }

  if (cmd->HasSwitch(switches::kFingerprintWebrtcIp)) {
    std::string raw_ip(base::TrimWhitespaceASCII(
        cmd->GetSwitchValueASCII(switches::kFingerprintWebrtcIp),
        base::TRIM_ALL));
    // Accept valid IPv4 or IPv6 literal characters only (no whitespace/control chars).
    bool valid_ip = !raw_ip.empty() && raw_ip.size() <= 45;
    bool has_sep = false;
    for (char ch : raw_ip) {
      if ((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') ||
          (ch >= 'A' && ch <= 'F')) {
        continue;
      }
      if (ch == '.' || ch == ':') {
        has_sep = true;
        continue;
      }
      valid_ip = false;
      break;
    }
    if (valid_ip && has_sep) {
      webrtc_public_ip_ = raw_ip;
    }
  }

  if (cmd->HasSwitch(switches::kFingerprintMaxTouchPoints)) {
    int tp = -1;
    if (base::StringToInt(
            cmd->GetSwitchValueASCII(switches::kFingerprintMaxTouchPoints),
            &tp) &&
        tp >= 0 && tp <= 20) {
      max_touch_points_ = tp;
    }
  }

  // FP_STEALTH_CDP is populated single-threaded in content/renderer/renderer_main.cc
  // before worker/IO threads spawn; never mutate global environ here.
  stealth_cdp_ = cmd->HasSwitch(switches::kStealthCdp);
}

}  // namespace fingerprint
}  // namespace ungoogled
