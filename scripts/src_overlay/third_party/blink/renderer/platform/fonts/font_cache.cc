/*
 * Copyright (C) 2006, 2008 Apple Inc. All rights reserved.
 * Copyright (C) 2007 Nicholas Shanks <webkit@nickshanks.com>
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions
 * are met:
 *
 * 1.  Redistributions of source code must retain the above copyright
 *     notice, this list of conditions and the following disclaimer.
 * 2.  Redistributions in binary form must reproduce the above copyright
 *     notice, this list of conditions and the following disclaimer in the
 *     documentation and/or other materials provided with the distribution.
 * 3.  Neither the name of Apple Computer, Inc. ("Apple") nor the names of
 *     its contributors may be used to endorse or promote products derived
 *     from this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY APPLE AND ITS CONTRIBUTORS "AS IS" AND ANY
 * EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL APPLE OR ITS CONTRIBUTORS BE LIABLE FOR ANY
 * DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
 * THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

#include "third_party/blink/renderer/platform/fonts/font_cache.h"

#include <algorithm>
#include <array>
#include <limits>
#include <memory>
#include <set>
#include <vector>

#include "base/command_line.h"
#include "base/containers/flat_set.h"
#include "base/debug/alias.h"
#include "base/feature_list.h"
#include "base/no_destructor.h"
#include "base/notreached.h"
#include "base/strings/escape.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/system/sys_info.h"
#include "base/timer/elapsed_timer.h"
#include "base/trace_event/process_memory_dump.h"
#include "base/trace_event/trace_event.h"
#include "components/ungoogled/fingerprint_config.h"
#include "components/ungoogled/ungoogled_switches.h"
#include "build/build_config.h"
#include "skia/ext/font_utils.h"
#include "third_party/blink/public/common/features.h"
#include "third_party/blink/public/platform/platform.h"
#include "third_party/blink/renderer/platform/font_family_names.h"
#include "third_party/blink/renderer/platform/fonts/alternate_font_family.h"
#include "third_party/blink/renderer/platform/fonts/font_cache_client.h"
#include "third_party/blink/renderer/platform/fonts/font_data_cache.h"
#include "third_party/blink/renderer/platform/fonts/font_description.h"
#include "third_party/blink/renderer/platform/fonts/font_fallback_map.h"
#include "third_party/blink/renderer/platform/fonts/font_fallback_priority.h"
#include "third_party/blink/renderer/platform/fonts/font_global_context.h"
#include "third_party/blink/renderer/platform/fonts/font_performance.h"
#include "third_party/blink/renderer/platform/fonts/font_platform_data_cache.h"
#include "third_party/blink/renderer/platform/fonts/font_unique_name_lookup.h"
#include "third_party/blink/renderer/platform/fonts/simple_font_data.h"
#include "third_party/blink/renderer/platform/heap/thread_state.h"
#include "third_party/blink/renderer/platform/instrumentation/tracing/web_memory_allocator_dump.h"
#include "third_party/blink/renderer/platform/instrumentation/tracing/web_process_memory_dump.h"
#include "third_party/blink/renderer/platform/json/json_parser.h"
#include "third_party/blink/renderer/platform/json/json_values.h"
#include "third_party/blink/renderer/platform/wtf/text/atomic_string_hash.h"
#include "third_party/blink/renderer/platform/wtf/text/code_point_iterator.h"
#include "third_party/blink/renderer/platform/wtf/text/string_hash.h"
#include "third_party/blink/renderer/platform/wtf/vector.h"
#include "ui/gfx/font_list.h"

#if BUILDFLAG(IS_WIN)
#include "third_party/skia/include/ports/SkTypeface_win.h"
#endif

namespace blink {

const char kColorEmojiLocale[] = "und-Zsye";
const char kMonoEmojiLocale[] = "und-Zsym";

#if BUILDFLAG(IS_ANDROID)
extern const char kNotoColorEmojiCompat[] = "Noto Color Emoji Compat";
#endif

#if BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_CHROMEOS)
float FontCache::device_scale_factor_ = 1.0;
#endif

#if BUILDFLAG(IS_WIN)
bool FontCache::antialiased_text_enabled_ = false;
bool FontCache::lcd_text_enabled_ = false;
#endif  // BUILDFLAG(IS_WIN)

FontCache& FontCache::Get() {
  return FontGlobalContext::GetFontCache();
}

FontCache::FontCache() = default;

FontCache::~FontCache() = default;

void FontCache::Trace(Visitor* visitor) const {
  visitor->Trace(font_cache_clients_);
  visitor->Trace(font_platform_data_cache_);
  visitor->Trace(font_data_cache_);
  visitor->Trace(font_fallback_map_);
#if BUILDFLAG(IS_MAC)
  visitor->Trace(character_fallback_cache_);
#endif
}

#if !BUILDFLAG(IS_MAC)
const FontPlatformData* FontCache::SystemFontPlatformData(
    const FontDescription& font_description) {
  if (!platform_init_) {
    platform_init_ = true;
    PlatformInit();
  }
  const AtomicString& family = FontCache::SystemFontFamily();
#if BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_CHROMEOS) || BUILDFLAG(IS_FUCHSIA) || \
    BUILDFLAG(IS_IOS)
  if (family.empty() || family == font_family_names::kSystemUi)
    return nullptr;
#else
  DCHECK(!family.empty() && family != font_family_names::kSystemUi);
#endif
  // Resolve system-ui directly through the platform cache so cross-OS font
  // isolation on Windows/Linux (e.g. spoofing macOS on Windows) never blocks
  // the host system UI fallback family and breaks CSS `font-family: system-ui`.
  return font_platform_data_cache_.GetOrCreateFontPlatformData(
      this, font_description, FontFaceCreationParams(family),
      AlternateFontName::kNoAlternate);
}
#endif

// Static zero-allocation lowercase platform font sets for hot-path lookups
// (CSS font-family matching is ASCII case-insensitive).
static const base::flat_set<std::string_view>& GetPlatformFontSet(
    const std::string& platform) {
  static const base::NoDestructor<base::flat_set<std::string_view>> kWinFonts({
      "arial", "arial black", "bahnschrift", "calibri", "cambria",
      "cambria math", "candara", "cascadia code", "cascadia mono",
      "comic sans ms", "consolas", "constantia", "corbel", "courier new",
      "ebrima", "fangsong", "franklin gothic medium", "gabriola", "gadugi",
      "georgia", "hololens mdl2 assets", "impact", "ink free", "javanese text",
      "kaiti", "leelawadee ui", "lucida console", "lucida sans unicode",
      "malgun gothic", "marlett", "microsoft himalaya", "microsoft jhenghei",
      "microsoft new tai lue", "microsoft phagspa", "microsoft sans serif",
      "microsoft tai le", "microsoft yahei", "microsoft yi baiti",
      "mingliu-extb", "mongolian baiti", "ms gothic", "ms sans serif",
      "ms serif", "ms ui gothic", "mv boli", "myanmar text", "nirmala ui",
      "nsimsun", "palatino linotype", "segoe fluent icons", "segoe mdl2 assets",
      "segoe print", "segoe script", "segoe ui", "segoe ui emoji",
      "segoe ui historic", "segoe ui symbol", "segoe ui variable", "simhei",
      "simsun", "sitka", "sylfaen", "symbol", "tahoma", "times new roman",
      "trebuchet ms", "verdana", "webdings", "wingdings", "yu gothic",
  });
  static const base::NoDestructor<base::flat_set<std::string_view>> kMacFonts({
      "american typewriter", "andale mono", "apple chancery",
      "apple color emoji", "apple sd gothic neo", "apple symbols",
      "applegothic", "arial", "arial hebrew", "arial narrow",
      "arial rounded mt", "arial unicode ms", "athelas", "avenir",
      "avenir next", "baskerville", "big caslon", "bodoni 72",
      "book antiqua", "bradley hand", "brush script mt", "chalkboard",
      "chalkboard se", "chalkduster", "charter", "cochin", "comic sans ms",
      "copperplate", "courier", "courier new", "didot", "din alternate",
      "din condensed", "futura", "galvji", "garamond", "geeza pro", "geneva",
      "georgia", "gill sans", "heiti sc", "heiti tc", "helvetica",
      "helvetica neue", "helveticaneue", "herculanum", "hiragino kaku gothic pro",
      "hiragino kaku gothic pron", "hiragino maru gothic pron",
      "hiragino mincho pron", "hiragino sans", "hiragino sans gb",
      "hiraginosans-w3", "hiragino sans w3", "hoefler text", "impact",
      "iowan old style", "kaiti sc", "kaiti tc",
      "kefa", "kohinoor bangla", "kohinoor devanagari", "lucida grande",
      "luminari", "marion", "marker felt", "menlo", "menlo-regular",
      "menlo regular", "monaco", "noteworthy",
      "optima", "palatino", "papyrus", "phosphate", "pingfang hk",
      "pingfang sc", "pingfangsc-regular", "pingfang sc regular", "pingfang tc",
      "pt mono", "pt sans", "pt serif",
      "rockwell", "savoye let", "seravek", "skia", "snell roundhand",
      "songti sc", "songti tc", "stfangsong", "stheiti", "stkaiti", "stsong",
      "stxihei", "sukhumvit set", "superclarendon", "symbol", "tahoma",
      "thonburi", "times", "times new roman", "trebuchet ms", "verdana",
      "webdings", "wingdings", "wingdings 2", "wingdings 3", "yugothic",
      "yumincho", "zapf dingbats", "zapfino",
  });
  static const base::NoDestructor<base::flat_set<std::string_view>> kLinFonts({
      "ubuntu", "ubuntu condensed", "ubuntu light", "ubuntu mono",
      "ubuntu sans", "ubuntu sans mono", "dejavu sans",
      "dejavu sans condensed", "dejavu sans light", "dejavu sans mono",
      "dejavu serif", "dejavu serif condensed", "dejavu math tex gyre",
      "liberation sans", "liberation sans narrow", "liberation serif",
      "liberation mono", "noto sans", "noto sans cjk sc", "noto sans display",
      "noto sans mono", "noto serif", "noto serif display", "noto mono",
      "noto color emoji", "nimbus sans", "nimbus sans l",
      "nimbus sans narrow", "nimbus roman", "nimbus roman no9 l",
      "nimbus mono", "nimbus mono l", "nimbus mono ps", "roboto",
      "freesans", "freeserif", "freemono",
  });
  static const base::NoDestructor<base::flat_set<std::string_view>> kEmpty;
  if (platform == "windows") return *kWinFonts;
  if (platform == "macos") return *kMacFonts;
  if (platform == "linux") return *kLinFonts;
  return *kEmpty;
}

struct SemanticHostFontChoice {
  const char* primary;
  const char* fallback;
};

static int CanonicalSlotOffset(std::string_view lower) {
  // Assign deterministic distinct slots to common sibling fonts of each OS so
  // font-enumeration probes never see two core faces collide onto the same host
  // substitute within a profile (still rotated per-seed across profiles).
  // Windows sans
  if (lower == "segoe ui") return 0;
  if (lower == "calibri") return 1;
  if (lower == "candara") return 2;
  if (lower == "corbel") return 3;
  if (lower == "bahnschrift") return 4;
  if (lower == "franklin gothic medium") return 5;
  if (lower == "microsoft sans serif") return 6;
  if (lower == "ebrima") return 7;
  if (lower == "gadugi") return 8;
  // Linux sans
  if (lower == "dejavu sans") return 0;
  if (lower == "ubuntu") return 1;
  if (lower == "liberation sans") return 2;
  if (lower == "noto sans") return 3;
  if (lower == "freesans") return 4;
  if (lower == "roboto") return 5;
  if (lower == "nimbus sans") return 6;
  if (lower == "ubuntu sans") return 7;
  if (lower == "dejavu sans condensed") return 8;
  // macOS sans
  if (lower == "helvetica neue" || lower == "helveticaneue") return 0;
  if (lower == "lucida grande") return 1;
  if (lower == "avenir") return 2;
  if (lower == "avenir next") return 3;
  if (lower == "optima") return 4;
  if (lower == "geneva") return 5;
  if (lower == "futura") return 6;
  if (lower == "gill sans") return 7;
  if (lower == "pt sans") return 8;
  // Serif
  if (lower == "cambria" || lower == "dejavu serif") return 0;
  if (lower == "palatino linotype" || lower == "liberation serif") return 1;
  if (lower == "constantia" || lower == "noto serif") return 2;
  if (lower == "sitka" || lower == "freeserif") return 3;
  if (lower == "sylfaen" || lower == "nimbus roman") return 4;
  // Mono
  if (lower == "menlo" || lower == "menlo-regular" || lower == "menlo regular" ||
      lower == "consolas" || lower == "dejavu sans mono") {
    return 0;
  }
  if (lower == "monaco" || lower == "lucida console" || lower == "ubuntu mono") {
    return 1;
  }
  if (lower == "pt mono" || lower == "cascadia mono" ||
      lower == "liberation mono") {
    return 2;
  }
  if (lower == "andale mono" || lower == "cascadia code" ||
      lower == "noto sans mono" || lower == "noto mono" ||
      lower == "freemono") {
    return 3;
  }
  // CJK
  if (lower == "microsoft yahei" || lower == "pingfang sc" ||
      lower == "pingfangsc-regular" || lower == "pingfang sc regular" ||
      lower == "noto sans cjk sc") {
    return 0;
  }
  if (lower == "simsun" || lower == "songti sc") return 1;
  if (lower == "simhei" || lower == "stheiti") return 2;
  if (lower == "kaiti" || lower == "kaiti sc") return 3;
  if (lower == "fangsong" || lower == "stfangsong") return 4;
  if (lower == "microsoft jhenghei" || lower == "pingfang tc") return 5;
  return -1;
}

static SemanticHostFontChoice PickSemanticHostFont(std::string_view lower,
                                                   uint64_t seed,
                                                   uint64_t hash) {
  const bool is_mono = lower.find("mono") != std::string::npos ||
                       lower.find("menlo") != std::string::npos ||
                       lower.find("monaco") != std::string::npos ||
                       lower.find("console") != std::string::npos ||
                       lower.find("consolas") != std::string::npos ||
                       lower.find("code") != std::string::npos ||
                       lower.find("courier") != std::string::npos;
  const bool is_serif = lower.find("serif") != std::string::npos ||
                        lower.find("times") != std::string::npos ||
                        lower.find("georgia") != std::string::npos ||
                        lower.find("cambria") != std::string::npos ||
                        lower.find("palatino") != std::string::npos ||
                        lower.find("constantia") != std::string::npos ||
                        lower.find("roman") != std::string::npos ||
                        lower.find("sitka") != std::string::npos;
  const bool is_emoji = lower.find("emoji") != std::string::npos;
  const bool is_kr = !is_emoji && (lower.find("malgun") != std::string::npos ||
                                   lower.find("applegothic") != std::string::npos ||
                                   lower.find("apple sd gothic") != std::string::npos);
  const bool is_jp = !is_emoji && !is_kr &&
                     (lower.find("hiragino") != std::string::npos ||
                      lower.find("yugothic") != std::string::npos ||
                      lower.find("yu gothic") != std::string::npos ||
                      lower.find("yumincho") != std::string::npos ||
                      lower.find("ms gothic") != std::string::npos);
  const bool is_cjk = !is_emoji && !is_kr && !is_jp &&
                      (lower.find("yahei") != std::string::npos ||
                       lower.find("simsun") != std::string::npos ||
                       lower.find("simhei") != std::string::npos ||
                       lower.find("fangsong") != std::string::npos ||
                       lower.find("kaiti") != std::string::npos ||
                       lower.find("jhenghei") != std::string::npos ||
                       lower.find("gothic") != std::string::npos ||
                       lower.find("pingfang") != std::string::npos ||
                       lower.find("song") != std::string::npos ||
                       lower.find("heiti") != std::string::npos ||
                       lower.find("mingliu") != std::string::npos ||
                       lower.find("cjk") != std::string::npos);
  const uint64_t ring_rot =
      ungoogled::fingerprint::FingerprintConfig::Hash64(seed, "font_ring");
  const int slot = CanonicalSlotOffset(lower);
  auto pick_from = [&](const auto& arr) -> const char* {
    size_t idx = (slot >= 0)
                     ? static_cast<size_t>((ring_rot + static_cast<uint64_t>(slot)) %
                                           arr.size())
                     : static_cast<size_t>(hash % arr.size());
    return arr[idx];
  };
#if BUILDFLAG(IS_MAC)
  // On macOS, Monaco and Andale Mono have the exact same 0.600em advance width
  // as Courier New (monospace baseline on spoofed Windows). Prefer Menlo and
  // PT Mono (measurably distinct from Courier New) for Windows mono, and keep
  // Linux DejaVu Sans Mono / Ubuntu Mono / Liberation Mono distinct from each
  // other.
  if (is_mono) {
    if (lower == "dejavu sans mono") return {"PT Mono", "Menlo"};
    if (lower == "ubuntu mono" || lower == "consolas") return {"Menlo", "PT Mono"};
    if (lower == "liberation mono" || lower == "freemono") return {"Monaco", "Menlo"};
    if (lower == "lucida console" || lower == "cascadia mono" ||
        lower == "cascadia code") {
      return {"PT Mono", "Menlo"};
    }
    static constexpr std::array<const char*, 2> kMono = {"Menlo", "PT Mono"};
    return {pick_from(kMono), "Menlo"};
  }
  static constexpr std::array<const char*, 10> kSerif = {
      "Palatino", "Baskerville", "Didot", "Hoefler Text", "Charter",
      "Iowan Old Style", "PT Serif", "Cochin", "Athelas", "Marion"};
  static constexpr const char* kSerifFallback = "Palatino";
  static constexpr std::array<const char*, 6> kCjk = {
      "Hiragino Sans GB", "STHeiti", "Songti SC", "Kaiti SC",
      "PingFang SC", "Heiti SC"};
  static constexpr const char* kCjkFallback = "Hiragino Sans GB";
  static constexpr std::array<const char*, 2> kJp = {
      "Hiragino Sans", "Hiragino Kaku Gothic ProN"};
  static constexpr const char* kJpFallback = "Hiragino Sans";
  static constexpr std::array<const char*, 1> kKr = {"Apple SD Gothic Neo"};
  static constexpr const char* kKrFallback = "Apple SD Gothic Neo";
  static constexpr const char* kEmoji = "Apple Color Emoji";
  static constexpr std::array<const char*, 13> kSans = {
      "Avenir", "Avenir Next", "Gill Sans", "Optima", "Geneva",
      "Futura", "Helvetica Neue", "Lucida Grande", "PT Sans",
      "Seravek", "Skia", "Galvji", "DIN Alternate"};
  static constexpr const char* kSansFallback = "Avenir";
#elif BUILDFLAG(IS_WIN)
  // Generic cross-OS families are mapped to universal/Linux faces in
  // font_selector.cc. Exclude IsWinMacSharedWebFont entries from substitute
  // pools so target-OS fonts never collide with Arial/Georgia/Courier New.
  static constexpr std::array<const char*, 4> kMono = {
      "Consolas", "Lucida Console", "Cascadia Mono", "Cascadia Code"};
  static constexpr const char* kMonoFallback = "Lucida Console";
  static constexpr std::array<const char*, 5> kSerif = {
      "Cambria", "Palatino Linotype", "Constantia", "Sitka Text", "Sylfaen"};
  static constexpr const char* kSerifFallback = "Cambria";
  static constexpr std::array<const char*, 6> kCjk = {
      "Microsoft YaHei", "SimSun", "SimHei", "DengXian", "KaiTi", "FangSong"};
  static constexpr const char* kCjkFallback = "Microsoft YaHei";
  static constexpr std::array<const char*, 2> kJp = {
      "Yu Gothic", "Microsoft YaHei"};
  static constexpr const char* kJpFallback = "Microsoft YaHei";
  static constexpr std::array<const char*, 1> kKr = {"Malgun Gothic"};
  static constexpr const char* kKrFallback = "Malgun Gothic";
  static constexpr const char* kEmoji = "Segoe UI Emoji";
  static constexpr std::array<const char*, 9> kSans = {
      "Segoe UI", "Calibri", "Candara", "Corbel", "Bahnschrift",
      "Franklin Gothic Medium", "Ebrima", "Gadugi", "Microsoft Sans Serif"};
  static constexpr const char* kSansFallback = "Segoe UI";
#else
  static constexpr std::array<const char*, 3> kMono = {
      "DejaVu Sans Mono", "Liberation Mono", "Ubuntu Mono"};
  static constexpr const char* kMonoFallback = "DejaVu Sans Mono";
  static constexpr std::array<const char*, 3> kSerif = {
      "DejaVu Serif", "Liberation Serif", "Noto Serif"};
  static constexpr const char* kSerifFallback = "DejaVu Serif";
  static constexpr std::array<const char*, 2> kCjk = {
      "Noto Sans", "DejaVu Sans"};
  static constexpr const char* kCjkFallback = "DejaVu Sans";
  static constexpr std::array<const char*, 2> kJp = {
      "Noto Sans", "DejaVu Sans"};
  static constexpr const char* kJpFallback = "DejaVu Sans";
  static constexpr std::array<const char*, 2> kKr = {
      "Noto Sans", "DejaVu Sans"};
  static constexpr const char* kKrFallback = "DejaVu Sans";
  static constexpr const char* kEmoji = "Noto Color Emoji";
  static constexpr std::array<const char*, 4> kSans = {
      "DejaVu Sans", "Liberation Sans", "Ubuntu", "Noto Sans"};
  static constexpr const char* kSansFallback = "DejaVu Sans";
#endif
  if (is_emoji) return {kEmoji, kEmoji};
#if !BUILDFLAG(IS_MAC)
  if (is_mono) return {pick_from(kMono), kMonoFallback};
#endif
  if (is_kr) return {pick_from(kKr), kKrFallback};
  if (is_jp) return {pick_from(kJp), kJpFallback};
  if (is_cjk) return {pick_from(kCjk), kCjkFallback};
  if (is_serif) return {pick_from(kSerif), kSerifFallback};
  return {pick_from(kSans), kSansFallback};
}

// Pure CSS generic family keywords allowed on all operating systems.
static bool IsCssGenericKeyword(std::string_view lower_font_family) {
  static const base::NoDestructor<base::flat_set<std::string_view>> generic({
      "-webkit-standard",
      "cursive", "fantasy", "monospace", "sans-serif", "serif", "math",
  });
  return generic->contains(lower_font_family);
}

// Core Microsoft/web fonts preinstalled on both Windows and macOS (NOT stock
// Linux, where exposing Arial/Tahoma/Verdana/Comic Sans MS leaks host OS).
static bool IsWinMacSharedWebFont(std::string_view lower_font_family) {
  static const base::NoDestructor<base::flat_set<std::string_view>> shared({
      "arial", "courier new", "georgia", "times new roman",
      "verdana", "impact", "comic sans ms", "tahoma", "trebuchet ms",
  });
  return shared->contains(lower_font_family);
}

// On real macOS, CoreText @font-face src: local(...) matches PostScript or
// Full Font Names (e.g. "PingFangSC-Regular", "Menlo-Regular") and returns
// false for multi-weight family-only names like "PingFang SC" or "Menlo".
static bool IsMacFamilyOnlyNonLocalName(std::string_view lower_font_family) {
  static const base::NoDestructor<base::flat_set<std::string_view>> fam_only({
      "pingfang sc", "pingfang tc", "pingfang hk",
      "menlo", "hiragino sans", "hiragino sans gb",
      "avenir", "avenir next", "gill sans", "futura", "optima",
      "baskerville", "palatino", "charter", "songti sc", "kaiti sc",
  });
  return fam_only->contains(lower_font_family);
}

// Same-OS essential UI & CJK fonts that must never be dropped when not
// emulating a different operating system (stored lowercase).
static bool IsNativeBasicFont(std::string_view lower_font_family) {
  static const base::NoDestructor<base::flat_set<std::string_view>> native_basic({
      "system-ui", "blinkmacsystemfont", "calibri", "helvetica",
      "helvetica neue", "lucida grande", "times", "courier",
      "microsoft sans serif", "ms sans serif", "ms serif", "ms ui gothic",
      "roboto", "sans", "segoe ui", "menlo", "monaco", "consolas",
      "pingfang sc", "pingfang tc", "pingfang hk", "hiragino sans gb",
      "hiragino sans", "stheiti", "songti sc", "microsoft yahei", "simsun",
      "noto sans cjk sc",
  });
  return IsCssGenericKeyword(lower_font_family) ||
         IsWinMacSharedWebFont(lower_font_family) ||
         native_basic->contains(lower_font_family);
}


const FontPlatformData* FontCache::GetFontPlatformData(
    const FontDescription& font_description,
    const FontFaceCreationParams& creation_params,
    AlternateFontName alternate_font_name) {
  TRACE_EVENT0("fonts", "FontCache::GetFontPlatformData");

  if (!platform_init_) {
    platform_init_ = true;
    PlatformInit();
  }

  const auto& cfg = ungoogled::fingerprint::FingerprintConfig::Get();
  const bool cross_os_font_spoof =
      cfg.IsSpoofingEnabled(ungoogled::fingerprint::SpoofingFeature::kFont) &&
      cfg.platform() != cfg.host_platform();

#if !BUILDFLAG(IS_MAC)
  if (creation_params.CreationType() == kCreateFontByFamily) {
    const AtomicString& family = creation_params.Family();
    if (family == font_family_names::kSystemUi) {
      // On native OS or when spoofing macOS on Win/Linux, return platform
      // SystemFontPlatformData (so BlinkMacSystemFont === system-ui on macOS).
      // For cross-OS Win<->Linux, fall through so system-ui maps to the target
      // OS UI face (Segoe UI / Ubuntu) instead of leaking the host UI font.
      if (!cross_os_font_spoof || cfg.platform() == "macos") {
        return SystemFontPlatformData(font_description);
      }
    }
    // When emulating macOS on Windows/Linux, map Chromium's macOS-only alias
    // `BlinkMacSystemFont` to the same platform system-ui face. Do NOT alias
    // `-apple-system`, because real macOS Chrome (Blink) does not alias
    // `-apple-system` to `system-ui` (only Safari/WebKit does).
    if (cfg.IsSpoofingEnabled(ungoogled::fingerprint::SpoofingFeature::kFont) &&
        cfg.platform() == "macos") {
      const std::string family_utf8 = family.Utf8();
      if (base::EqualsCaseInsensitiveASCII(family_utf8, "BlinkMacSystemFont")) {
        return SystemFontPlatformData(font_description);
      }
    }
  }
#endif

  if (cfg.IsSpoofingEnabled(ungoogled::fingerprint::SpoofingFeature::kFont) &&
      creation_params.CreationType() == kCreateFontByFamily &&
      alternate_font_name != AlternateFontName::kLastResort) {
    const std::string requested_family = creation_params.Family().Utf8();
    const std::string lower_family = base::ToLowerASCII(requested_family);
    const uint64_t hash = ungoogled::fingerprint::FingerprintConfig::Hash64(
        cfg.seed(), lower_family);

    if (cross_os_font_spoof) {
      // Cross-OS `system-ui` mapping: on real Windows, `system-ui` resolves to
      // Segoe UI; on real Linux (Ubuntu), it resolves to Ubuntu/DejaVu Sans.
      // Never let macOS CoreText leak Apple San Francisco (.AppleSystemUIFont)
      // when spoofing Windows or Linux!
      if ((creation_params.Family() == font_family_names::kSystemUi ||
           lower_family == "system-ui") &&
          cfg.platform() != "macos") {
        const std::string_view target_ui =
            (cfg.platform() == "windows") ? "segoe ui" : "ubuntu";
        const uint64_t ui_hash =
            ungoogled::fingerprint::FingerprintConfig::Hash64(cfg.seed(),
                                                              target_ui);
        const SemanticHostFontChoice choice =
            PickSemanticHostFont(target_ui, cfg.seed(), ui_hash);
        FontFaceCreationParams ui_params{AtomicString(choice.primary)};
        const FontPlatformData* resolved =
            font_platform_data_cache_.GetOrCreateFontPlatformData(
                this, font_description, ui_params,
                AlternateFontName::kNoAlternate);
        if (!resolved && choice.fallback &&
            std::string_view(choice.fallback) !=
                std::string_view(choice.primary)) {
          FontFaceCreationParams fallback_params{AtomicString(choice.fallback)};
          resolved = font_platform_data_cache_.GetOrCreateFontPlatformData(
              this, font_description, fallback_params,
              AlternateFontName::kNoAlternate);
        }
        return resolved;
      }

      // Cross-OS emulation: allow CSS generic keywords always, allow shared
      // Windows/macOS core web fonts only when targeting Windows or macOS
      // (never stock Linux), semantically map target-OS fonts to collision-free
      // host glyphs, and strictly block 100% of wrong-OS fonts.
      if (IsCssGenericKeyword(lower_family) ||
          (cfg.platform() != "linux" && IsWinMacSharedWebFont(lower_family))) {
        return font_platform_data_cache_.GetOrCreateFontPlatformData(
            this, font_description, creation_params, alternate_font_name);
      }
      const auto& platform_fonts = GetPlatformFontSet(cfg.platform());
      if (platform_fonts.contains(lower_family)) {
        // Mirror real macOS CoreText @font-face local() semantics when spoofing
        // macOS on Windows/Linux: family-only names like "PingFang SC"/"Menlo"
        // do not match local(), while PostScript/Full names ("PingFangSC-Regular",
        // "Menlo-Regular") and single-face families ("Monaco", "Lucida Grande",
        // "Helvetica Neue") do match.
        if (cfg.platform() == "macos" &&
            alternate_font_name == AlternateFontName::kLocalUniqueFace &&
            IsMacFamilyOnlyNonLocalName(lower_family)) {
          return nullptr;
        }
        const SemanticHostFontChoice choice =
            PickSemanticHostFont(lower_family, cfg.seed(), hash);
        // For cross-OS @font-face { src: local(...) } probes, resolve the
        // synthesized host family name via family lookup rather than host
        // unique-face lookup (which fails for family names like Hiragino Sans GB).
        AlternateFontName effective_alt =
            (alternate_font_name == AlternateFontName::kLocalUniqueFace)
                ? AlternateFontName::kNoAlternate
                : alternate_font_name;
        FontFaceCreationParams substitute_params{AtomicString(choice.primary)};
        const FontPlatformData* resolved =
            font_platform_data_cache_.GetOrCreateFontPlatformData(
                this, font_description, substitute_params, effective_alt);
        if (!resolved && choice.fallback &&
            std::string_view(choice.fallback) !=
                std::string_view(choice.primary)) {
          FontFaceCreationParams fallback_params{AtomicString(choice.fallback)};
          resolved = font_platform_data_cache_.GetOrCreateFontPlatformData(
              this, font_description, fallback_params, effective_alt);
        }
        return resolved;
      }
      return nullptr;
    } else {
      if (IsNativeBasicFont(lower_family)) {
        return font_platform_data_cache_.GetOrCreateFontPlatformData(
            this, font_description, creation_params, alternate_font_name);
      }
      const double prob =
          static_cast<double>(hash >> 11) * (1.0 / 9007199254740992.0);
      if (prob < 0.02) {
        return nullptr;
      }
    }
  }


  return font_platform_data_cache_.GetOrCreateFontPlatformData(
      this, font_description, creation_params, alternate_font_name);
}

void FontCache::AcceptLanguagesChanged(const String& accept_languages) {
  LayoutLocale::AcceptLanguagesChanged(accept_languages);
}

const SimpleFontData* FontCache::GetFontData(
    const FontDescription& font_description,
    const AtomicString& family,
    AlternateFontName altername_font_name) {
  if (const FontPlatformData* platform_data = GetFontPlatformData(
          font_description,
          FontFaceCreationParams(
              AdjustFamilyNameToAvoidUnsupportedFonts(family)),
          altername_font_name)) {
    return FontDataFromFontPlatformData(
        platform_data, font_description.SubpixelAscentDescent());
  }

  return nullptr;
}

const SimpleFontData* FontCache::FontDataFromFontPlatformData(
    const FontPlatformData* platform_data,
    bool subpixel_ascent_descent) {
  return font_data_cache_.Get(platform_data, subpixel_ascent_descent);
}

bool FontCache::IsPlatformFamilyMatchAvailable(
    const FontDescription& font_description,
    const AtomicString& family) {
  return GetFontPlatformData(
      font_description,
      FontFaceCreationParams(AdjustFamilyNameToAvoidUnsupportedFonts(family)),
      AlternateFontName::kNoAlternate);
}

bool FontCache::IsPlatformFontUniqueNameMatchAvailable(
    const FontDescription& font_description,
    const AtomicString& unique_font_name) {
  // Return early to avoid attempting fallback.
  if (unique_font_name.empty()) {
    return false;
  }

  return GetFontPlatformData(font_description,
                             FontFaceCreationParams(unique_font_name),
                             AlternateFontName::kLocalUniqueFace);
}

String FontCache::FirstAvailableOrFirst(const String& families) {
  // The conversions involve at least two string copies, and more if non-ASCII.
  // For now we prefer shared code over the cost because a) inputs are
  // only from grd/xtb and all ASCII, and b) at most only a few times per
  // setting change/script.
  return String::FromUtf8(
      gfx::FontList::FirstAvailableOrFirst(families.Utf8()));
}

const SimpleFontData* FontCache::FallbackFontForCharacter(
    const FontDescription& description,
    UChar32 lookup_char,
    const SimpleFontData* font_data_to_substitute,
    FontFallbackPriority fallback_priority) {
  TRACE_EVENT0("fonts", "FontCache::FallbackFontForCharacter");

  // In addition to PUA, do not perform fallback for non-characters either. Some
  // of these are sentinel characters to detect encodings and do appear on
  // websites. More details on
  // http://www.unicode.org/faq/private_use.html#nonchar1 - See also
  // crbug.com/862352 where performing fallback for U+FFFE causes a memory
  // regression.
  if (Character::IsPrivateUse(lookup_char) ||
      Character::IsNonCharacter(lookup_char))
    return nullptr;
  base::ElapsedTimer timer;
  const SimpleFontData* result = PlatformFallbackFontForCharacter(
      description, lookup_char, font_data_to_substitute, fallback_priority);
  FontPerformance::AddSystemFallbackFontTime(timer.Elapsed());
  return result;
}

void FontCache::AddClient(FontCacheClient* client) {
  CHECK(client);
  DCHECK(!font_cache_clients_.Contains(client));
  font_cache_clients_.insert(client);
}

void FontCache::Invalidate() {
  TRACE_EVENT0("fonts,ui", "FontCache::Invalidate");
  font_platform_data_cache_.Clear();
  font_data_cache_.Clear();

  for (const auto& client : font_cache_clients_) {
    client->FontCacheInvalidated();
  }
}

void FontCache::CrashWithFontInfo(const FontDescription* font_description) {
  int num_families = std::numeric_limits<int>::min();

  num_families = skia::DefaultFontMgr()->countFamilies();

  FontDescription font_description_copy = *font_description;
  base::debug::Alias(&font_description_copy);
  base::debug::Alias(&num_families);

  NOTREACHED();
}

sk_sp<SkTypeface> FontCache::CreateTypefaceFromUniqueName(
    const FontFaceCreationParams& creation_params) {
  FontUniqueNameLookup* unique_name_lookup =
      FontGlobalContext::Get().GetFontUniqueNameLookup();
  DCHECK(unique_name_lookup);
  sk_sp<SkTypeface> uniquely_identified_font =
      unique_name_lookup->MatchUniqueName(creation_params.Family());
  if (uniquely_identified_font) {
    return uniquely_identified_font;
  }
  return nullptr;
}

// static
FontCache::Bcp47Vector FontCache::GetBcp47LocaleForRequest(
    const FontDescription& font_description,
    FontFallbackPriority fallback_priority) {
  Bcp47Vector result;

  // Fill in the list of locales in the reverse priority order.
  // Skia expects the highest array index to be the first priority.
  const LayoutLocale* content_locale = font_description.Locale();
  if (const LayoutLocale* han_locale =
          LayoutLocale::LocaleForHan(content_locale)) {
    result.push_back(han_locale->LocaleForHanForSkFontMgr());
  }
  result.push_back(LayoutLocale::GetDefault().LocaleForSkFontMgr());
  if (content_locale)
    result.push_back(content_locale->LocaleForSkFontMgr());

  if (IsEmojiPresentationEmoji(fallback_priority)) {
    result.push_back(kColorEmojiLocale);
  } else if (IsTextPresentationEmoji(fallback_priority)) {
    result.push_back(kMonoEmojiLocale);
  }
  return result;
}

// TODO(crbug/342967843): In WebTest, Fuchsia initializes fonts by calling
// `skia::InitializeSkFontMgrForTest();` expecting that other code doesn't
// initialize SkFontMgr beforehand. But `FontCache::MaybePreloadSystemFonts()`
// breaks this expectation. So we don't provide
// `FontCache::MaybePreloadSystemFonts()` feature for Fuchsia for now.
#if BUILDFLAG(IS_FUCHSIA)
// static
void FontCache::MaybePreloadSystemFonts() {}
#else
// static
void FontCache::MaybePreloadSystemFonts() {
  static bool initialized = false;
  if (initialized) {
    return;
  }

  initialized = true;
  CHECK(IsMainThread());

  if (!base::FeatureList::IsEnabled(features::kPreloadSystemFonts)) {
    return;
  }

  if (base::SysInfo::AmountOfPhysicalMemory().InGiB() <
      features::kPreloadSystemFontsRequiredMemoryGB.Get()) {
    return;
  }

  std::unique_ptr<JSONArray> targets =
      JSONArray::From(ParseJSON(String::FromUtf8(
          base::UnescapeURLComponent(features::kPreloadSystemFontsTargets.Get(),
                                     base::UnescapeRule::SPACES))));

  if (!targets) {
    return;
  }

  const LayoutLocale& locale = LayoutLocale::GetDefault();

  for (wtf_size_t i = 0; i < targets->size(); ++i) {
    JSONObject* target = JSONObject::Cast(targets->at(i));
    bool success = true;
    String family;
    success &= target->GetString("family", &family);
    int weight;
    success &= target->GetInteger("weight", &weight);
    double specified_size;
    success &= target->GetDouble("size", &specified_size);
    double computed_size;
    success &= target->GetDouble("csize", &computed_size);
    String text;
    success &= target->GetString("text", &text);
    if (success) {
      TRACE_EVENT("fonts", "PreloadSystemFonts", "family", family, "weight",
                  weight, "specified_size", specified_size, "computed_size",
                  computed_size, "text", text);
      FontDescription font_description;
      const AtomicString family_atomic_string(family);
      FontFamily font_family(family_atomic_string,
                             FontFamily::Type::kFamilyName);
      font_description.SetFamily(font_family);
      font_description.SetWeight(FontSelectionValue(weight));
      font_description.SetLocale(&locale);
      font_description.SetSpecifiedSize(
          base::saturated_cast<float>(specified_size));
      font_description.SetComputedSize(
          base::saturated_cast<float>(computed_size));
      font_description.SetGenericFamily(FontDescription::kSansSerifFamily);
      const SimpleFontData* simple_font_data =
          FontCache::Get().GetFontData(font_description, AtomicString(family));
      if (simple_font_data) {
        for (UChar32 c : text) {
          Glyph glyph = simple_font_data->GlyphForCharacter(c);
          std::ignore = simple_font_data->BoundsForGlyph(glyph);
        }
      }
    }
  }
}
#endif  // BUILDFLAG(IS_FUCHSIA)

FontFallbackMap& FontCache::GetFontFallbackMap() {
  if (!font_fallback_map_) {
    font_fallback_map_ = MakeGarbageCollected<FontFallbackMap>(nullptr);
    AddClient(font_fallback_map_);
  }
  return *font_fallback_map_;
}

}  // namespace blink
