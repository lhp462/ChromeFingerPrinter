// Copyright (c) 2020 The ungoogled-chromium Authors. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "components/ungoogled/ungoogled_switches.h"

namespace switches {

// Enable fingerprinting deception for getClientRects and getBoundingClientRect
const char kFingerprintingClientRectsNoise[] = "fingerprinting-client-rects-noise";

// Enable fingerprinting deception for measureText
const char kFingerprintingCanvasMeasureTextNoise[] = "fingerprinting-canvas-measuretext-noise";

// Enable fingerprinting deception for Canvas image data
const char kFingerprintingCanvasImageDataNoise[] = "fingerprinting-canvas-image-data-noise";

// Specify the fingerprint seed
const char kFingerprint[] = "fingerprint";

// Specify the browser brand
const char kFingerprintBrand[] = "fingerprint-brand";

// Specify the browser version
const char kFingerprintBrandVersion[] = "fingerprint-brand-version";

// Disable fingerprint spoofing
const char kDisableSpoofing[] = "disable-spoofing";

// Specify the screen width
const char kFingerprintScreenWidth[] = "fingerprint-screen-width";

// Specify the screen height
const char kFingerprintScreenHeight[] = "fingerprint-screen-height";

// Specify the device scale factor
const char kFingerprintDeviceScaleFactor[] = "fingerprint-device-scale-factor";

// Specify the number of CPU cores
const char kFingerprintHardwareConcurrency[] = "fingerprint-hardware-concurrency";

// Specify the operating system type
const char kFingerprintPlatform[] = "fingerprint-platform";

// Specify the operating system version
const char kFingerprintPlatformVersion[] = "fingerprint-platform-version";

// Specify the location
const char kFingerprintLocation[] = "fingerprint-location";

// Specify the timezone
const char kFingerprintTimezone[] = "timezone";

// Specify the spoofed WebRTC public IP (e.g., matching the active proxy exit IP)
const char kFingerprintWebrtcIp[] = "fingerprint-webrtc-ip";

// Specify navigator.maxTouchPoints and touchscreen pointer capability (0..20)
const char kFingerprintMaxTouchPoints[] = "fingerprint-max-touch-points";

// Opt-in strict stealth mode for CDP Runtime agent
const char kStealthCdp[] = "stealth-cdp";

}  // namespace switches
