// Copyright 2026 Optimized fingerprint-chromium-studio Authors.
// Unified process-wide fingerprint configuration singleton and deterministic PRNG.

#ifndef COMPONENTS_UNGOOGLED_FINGERPRINT_CONFIG_H_
#define COMPONENTS_UNGOOGLED_FINGERPRINT_CONFIG_H_

#include <cstdint>
#include <string>
#include <string_view>

#include "base/component_export.h"

namespace base {
template <typename T>
class NoDestructor;
}  // namespace base

namespace ungoogled {
namespace fingerprint {

enum class SpoofingFeature : uint32_t {
  kNone        = 0,
  kCanvas      = 1u << 0,
  kGpu         = 1u << 1,
  kWebGpu      = 1u << 2,
  kAudio       = 1u << 3,
  kFont        = 1u << 4,
  kClientRects = 1u << 5,
  kScreen      = 1u << 6,
  kWebRtc      = 1u << 7,
};

class COMPONENT_EXPORT(UNGOOGLED) FingerprintConfig {
 public:
  static const FingerprintConfig& Get();

  FingerprintConfig(const FingerprintConfig&) = delete;
  FingerprintConfig& operator=(const FingerprintConfig&) = delete;

  bool enabled() const { return enabled_; }
  uint64_t seed() const { return seed_; }
  const std::string& raw_seed() const { return raw_seed_; }

  // Always normalized lowercase: "macos", "windows", or "linux".
  // Defaults to the compile-time host OS when --fingerprint-platform is unset.
  const std::string& platform() const { return platform_; }
  const std::string& host_platform() const { return host_platform_; }
  bool has_platform_override() const { return has_platform_override_; }
  const std::string& platform_version() const { return platform_version_; }

  // Normalized lowercase brand ("chrome", "edge", "opera", "vivaldi", etc.) or empty.
  const std::string& brand() const { return brand_; }
  const std::string& raw_brand() const { return raw_brand_; }
  const std::string& brand_version() const { return brand_version_; }

  uint32_t hardware_concurrency() const { return hardware_concurrency_; }
  bool has_hardware_concurrency_override() const {
    return has_hardware_concurrency_override_;
  }

  // W3C-compliant device memory (<= 8 GB).
  float device_memory_gb() const { return device_memory_gb_; }

  // Screen overrides (0 means unset).
  int screen_width() const { return screen_width_; }
  int screen_height() const { return screen_height_; }
  float device_scale_factor() const { return device_scale_factor_; }
  bool has_screen_size_override() const {
    return screen_width_ > 0 && screen_height_ > 0;
  }

  // Location override (--fingerprint-location=lat,lon[,accuracy]).
  bool has_location() const { return has_location_; }
  double latitude() const { return latitude_; }
  double longitude() const { return longitude_; }
  double accuracy() const { return accuracy_; }

  const std::string& timezone() const { return timezone_; }
  const std::string& webrtc_public_ip() const { return webrtc_public_ip_; }
  bool has_webrtc_public_ip() const { return !webrtc_public_ip_.empty(); }

  // Touch capability override (-1 means auto/unset; 0 disables touch; >0 enables touchscreen).
  int max_touch_points() const { return max_touch_points_; }
  bool has_max_touch_points_override() const { return max_touch_points_ >= 0; }

  bool stealth_cdp() const { return stealth_cdp_; }

  bool IsSpoofingDisabled(SpoofingFeature feature) const {
    return (disabled_mask_ & static_cast<uint32_t>(feature)) != 0;
  }
  bool IsSpoofingEnabled(SpoofingFeature feature) const {
    return enabled_ && !IsSpoofingDisabled(feature);
  }

  // Cross-platform deterministic hashing (SplitMix64 + FNV-1a).
  static uint64_t SplitMix64(uint64_t x);
  static uint64_t Hash64String(std::string_view text);
  static uint64_t Hash64(uint64_t seed, std::string_view domain);
  static uint64_t Hash64Coords(uint64_t seed, int32_t x, int32_t y, uint32_t tag);

  // Deterministic [0.0, 1.0) and [-0.5, 0.5) derived from seed_ + domain.
  double UnitDouble(std::string_view domain) const;
  double SignedUnitDouble(std::string_view domain) const;

 private:
  friend class base::NoDestructor<FingerprintConfig>;
  FingerprintConfig();
  ~FingerprintConfig() = default;

  bool enabled_ = false;
  uint64_t seed_ = 0;
  std::string raw_seed_;

  std::string host_platform_;
  std::string platform_;
  bool has_platform_override_ = false;
  std::string platform_version_;

  std::string brand_;
  std::string raw_brand_;
  std::string brand_version_;

  uint32_t hardware_concurrency_ = 8;
  bool has_hardware_concurrency_override_ = false;
  float device_memory_gb_ = 8.0f;

  int screen_width_ = 0;
  int screen_height_ = 0;
  float device_scale_factor_ = 0.0f;

  bool has_location_ = false;
  double latitude_ = 0.0;
  double longitude_ = 0.0;
  double accuracy_ = 50.0;

  std::string timezone_;
  std::string webrtc_public_ip_;
  int max_touch_points_ = -1;
  bool stealth_cdp_ = false;
  uint32_t disabled_mask_ = 0;
};

}  // namespace fingerprint
}  // namespace ungoogled

#endif  // COMPONENTS_UNGOOGLED_FINGERPRINT_CONFIG_H_
