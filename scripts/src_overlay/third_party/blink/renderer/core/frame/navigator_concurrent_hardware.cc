// Copyright 2014 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "third_party/blink/renderer/core/frame/navigator_concurrent_hardware.h"

#include "base/system/sys_info.h"
#include "components/ungoogled/fingerprint_config.h"

namespace blink {

unsigned NavigatorConcurrentHardware::hardwareConcurrency() const {
  const auto& cfg = ungoogled::fingerprint::FingerprintConfig::Get();
  if (cfg.has_hardware_concurrency_override() || cfg.enabled()) {
    return static_cast<unsigned>(cfg.hardware_concurrency());
  }

  return static_cast<unsigned>(base::SysInfo::NumberOfProcessors());
}

}  // namespace blink
