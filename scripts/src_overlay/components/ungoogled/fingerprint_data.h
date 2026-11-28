// Copyright (c) 2020 The ungoogled-chromium Authors. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

// Fingerprint data constants for browser/platform spoofing.

#ifndef COMPONENTS_UNGOOGLED_FINGERPRINT_DATA_H_
#define COMPONENTS_UNGOOGLED_FINGERPRINT_DATA_H_

namespace ungoogled {
namespace fingerprint {

// =============================================================================
// Browser Display Names
// =============================================================================

constexpr const char* kChromeDisplayName = "Google Chrome";
constexpr const char* kEdgeDisplayName = "Microsoft Edge";
constexpr const char* kOperaDisplayName = "Opera";
constexpr const char* kVivaldiDisplayName = "Vivaldi";

// =============================================================================
// Browser Default Versions
// =============================================================================

// Chromium version list (for seed-based selection)
constexpr const char* kChromiumVersions[] = {
    "148.0.7778.217",
    "148.0.7778.179",
    "148.0.7778.168",
    "148.0.7778.97"
};

// Edge full version list (Client Hints, for seed-based selection)
constexpr const char* kEdgeVersions[] = {
    "148.0.3967.54",
    "148.0.3967.96",
    "148.0.3967.83",
    "148.0.3967.70"
};

// Default version for User-Agent string suffix (reduced)
constexpr const char* kEdgeUAVersion = "148.0.0.0";

// User-Agent string suffixes
constexpr const char* kEdgeUASuffix = " Edg/";
// Opera / Vivaldi only get a UA suffix when an explicit version is supplied via
// --fingerprint-brand-version (no default version is maintained for them).
constexpr const char* kOperaUASuffix = " OPR/";
constexpr const char* kVivaldiUASuffix = " Vivaldi/";

// =============================================================================
// Platform Constants
// =============================================================================

// Platform names
constexpr const char* kWindowsPlatform = "Windows";
constexpr const char* kLinuxPlatform = "Linux";
constexpr const char* kMacOSPlatform = "macOS";

// Platform version arrays (for seed-based selection)
constexpr const char* kWindowsVersions[] = {"10.0.0", "15.0.0", "19.0.0"};
constexpr const char* kLinuxVersions[] = {"6.8.0", "6.14.0"};
constexpr const char* kMacOSVersions[] = {
    "15.0.0", "15.0.1", "15.1.0", "15.1.1", "15.2.0",
    "15.3.0", "15.3.1", "15.3.2", "15.4.0", "15.4.1",
    "15.5.0", "15.6.0", "15.6.1", "15.7.0", "15.7.1", "15.7.2",
    "26.0.0", "26.0.1", "26.1.0", "26.2.0",
    "26.3.0", "26.3.1", "26.3.2", "26.4.0", "26.4.1",
    "27.0.0"
};

// Default architectures
constexpr const char* kX86Architecture = "x86";
constexpr const char* kArmArchitecture = "arm";

}  // namespace fingerprint
}  // namespace ungoogled

#endif  // COMPONENTS_UNGOOGLED_FINGERPRINT_DATA_H_
