// Copyright 2014 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "third_party/blink/renderer/platform/graphics/static_bitmap_image.h"

#include <unordered_set>
#include <vector>
#include "base/command_line.h"
#include "base/compiler_specific.h"
#include "base/containers/span.h"
#include "base/rand_util.h"
#include "base/logging.h"
#include "base/numerics/checked_math.h"
#include "components/ungoogled/fingerprint_config.h"
#include "components/ungoogled/ungoogled_switches.h"
#include "gpu/command_buffer/client/gles2_interface.h"
#include "third_party/blink/renderer/platform/graphics/accelerated_static_bitmap_image.h"
#include "third_party/blink/renderer/platform/graphics/graphics_context.h"
#include "third_party/blink/renderer/platform/graphics/image_observer.h"
#include "third_party/blink/renderer/platform/graphics/paint/paint_image.h"
#include "third_party/blink/renderer/platform/graphics/unaccelerated_static_bitmap_image.h"
#include "third_party/blink/renderer/platform/runtime_enabled_features.h"
#include "third_party/blink/renderer/platform/transforms/affine_transform.h"
#include "third_party/skia/include/core/SkCanvas.h"
#include "third_party/skia/include/core/SkImage.h"
#include "third_party/skia/include/core/SkPaint.h"
#include "third_party/skia/include/core/SkSurface.h"
#include "third_party/skia/src/core/SkColorData.h"
#include "ui/gfx/geometry/skia_conversions.h"
#include "v8/include/v8.h"

namespace blink {

scoped_refptr<StaticBitmapImage> StaticBitmapImage::Create(
    PaintImage image,
    ImageOrientation orientation) {
  DCHECK(!image.IsTextureBacked());
  return UnacceleratedStaticBitmapImage::Create(std::move(image), orientation);
}

scoped_refptr<StaticBitmapImage> StaticBitmapImage::Create(
    sk_sp<SkData> data,
    const SkImageInfo& info,
    ImageOrientation orientation) {
  return UnacceleratedStaticBitmapImage::Create(
      SkImages::RasterFromData(info, std::move(data), info.minRowBytes()),
      orientation);
}

gfx::Size StaticBitmapImage::SizeWithConfig(SizeConfig config) const {
  gfx::Size size = GetSize();
  if (config.apply_orientation && orientation_.UsesWidthAsHeight())
    size.Transpose();
  return size;
}

Vector<uint8_t> StaticBitmapImage::CopyImageData(const SkImageInfo& info,
                                                 bool apply_orientation) {
  if (info.isEmpty())
    return {};
  PaintImage paint_image = PaintImageForCurrentFrame();
  if (paint_image.GetSkImageInfo().isEmpty())
    return {};

  wtf_size_t byte_length =
      base::checked_cast<wtf_size_t>(info.computeMinByteSize());
  if (byte_length > partition_alloc::MaxDirectMapped())
    return {};
  Vector<uint8_t> dst_buffer(byte_length);

  bool read_pixels_successful =
      paint_image.readPixels(info, dst_buffer.data(), info.minRowBytes(), 0, 0);
  DCHECK(read_pixels_successful);
  if (!read_pixels_successful)
    return {};

  // Orient the data, and re-read the pixels.
  if (apply_orientation && !HasDefaultOrientation()) {
    paint_image = Image::ResizeAndOrientImage(paint_image, Orientation(),
                                              gfx::Vector2dF(1, 1), 1,
                                              kInterpolationNone);
    read_pixels_successful = paint_image.readPixels(info, dst_buffer.data(),
                                                    info.minRowBytes(), 0, 0);
    DCHECK(read_pixels_successful);
    if (!read_pixels_successful)
      return {};
  }

  return dst_buffer;
}

void StaticBitmapImage::DrawHelper(cc::PaintCanvas* canvas,
                                   const cc::PaintFlags& flags,
                                   const gfx::RectF& dst_rect,
                                   const gfx::RectF& src_rect,
                                   const ImageDrawOptions& draw_options,
                                   const PaintImage& image) {
  gfx::RectF adjusted_src_rect = src_rect;
  adjusted_src_rect.Intersect(gfx::RectF(image.width(), image.height()));

  if (dst_rect.IsEmpty() || adjusted_src_rect.IsEmpty())
    return;  // Nothing to draw.

  cc::PaintCanvasAutoRestore auto_restore(canvas, false);
  gfx::RectF adjusted_dst_rect = dst_rect;
  if (draw_options.respect_orientation &&
      orientation_ != ImageOrientationEnum::kDefault) {
    canvas->save();

    // ImageOrientation expects the origin to be at (0, 0)
    canvas->translate(adjusted_dst_rect.x(), adjusted_dst_rect.y());
    adjusted_dst_rect.set_origin(gfx::PointF());

    canvas->concat(
        orientation_.TransformFromDefault(adjusted_dst_rect.size()).ToSkM44());

    if (orientation_.UsesWidthAsHeight())
      adjusted_dst_rect.set_size(gfx::TransposeSize(adjusted_dst_rect.size()));
  }

  canvas->drawImageRect(image, gfx::RectFToSkRect(adjusted_src_rect),
                        gfx::RectFToSkRect(adjusted_dst_rect),
                        draw_options.sampling_options, &flags,
                        ToSkiaRectConstraint(draw_options.clamping_mode));
}

void StaticBitmapImage::ShuffleSubchannelColorData(const void* addr,
                                                   const SkImageInfo& info,
                                                   int srcX,
                                                   int srcY) {
  ShuffleSubchannelColorDataWithStride(addr, info, info.minRowBytes(), srcX,
                                       srcY, info.width(), info.height(),
                                       /*flip_y=*/false, nullptr, nullptr);
}

void StaticBitmapImage::ShuffleSubchannelColorDataWithStride(
    const void* addr,
    const SkImageInfo& info,
    size_t row_bytes,
    int src_x,
    int src_y,
    int full_width,
    int full_height,
    bool flip_y,
    const void* right_strip,
    const void* bottom_strip) {
  if (!addr) {
    return;
  }
  const int w = info.width();
  const int h = info.height();
  if (w <= 0 || h <= 0 || row_bytes < info.minRowBytes()) {
    return;
  }

  const auto& cfg = ungoogled::fingerprint::FingerprintConfig::Get();
  if (!cfg.IsSpoofingEnabled(ungoogled::fingerprint::SpoofingFeature::kCanvas)) {
    return;
  }

  const auto color_type = info.colorType();
  int r_idx = 0, g_idx = 1, b_idx = 2, a_idx = 3;
  if (color_type == kRGBA_8888_SkColorType) {
    r_idx = 0; g_idx = 1; b_idx = 2; a_idx = 3;
  } else if (color_type == kBGRA_8888_SkColorType) {
    r_idx = 2; g_idx = 1; b_idx = 0; a_idx = 3;
  } else {
    // Only perturb 32-bit RGBA/BGRA buffers cleanly; skip narrow/packed formats.
    return;
  }

  const uint64_t seed = cfg.seed();
  const size_t total_bytes =
      row_bytes * static_cast<size_t>(h - 1) + static_cast<size_t>(w) * 4u;
  // SAFETY: Caller guarantees |addr| holds |h| rows of stride |row_bytes|
  // with at least |w * 4| bytes in the final row.
  base::span<uint8_t> buf = UNSAFE_BUFFERS(base::span<uint8_t>(
      static_cast<uint8_t*>(const_cast<void*>(addr)), total_bytes));
  base::span<const uint8_t> right_span;
  if (right_strip != nullptr) {
    // SAFETY: Caller guarantees |right_strip| holds |h| RGBA/BGRA pixels.
    right_span = UNSAFE_BUFFERS(base::span<const uint8_t>(
        static_cast<const uint8_t*>(right_strip), static_cast<size_t>(h) * 4u));
  }
  base::span<const uint8_t> bottom_span;
  if (bottom_strip != nullptr) {
    // SAFETY: Caller guarantees |bottom_strip| holds |w| RGBA/BGRA pixels.
    bottom_span = UNSAFE_BUFFERS(base::span<const uint8_t>(
        static_cast<const uint8_t*>(bottom_strip), static_cast<size_t>(w) * 4u));
  }

  auto pixels_differ_upper7 = [&](base::span<const uint8_t> p1,
                                  base::span<const uint8_t> p2) -> bool {
    return ((((p1[r_idx] ^ p2[r_idx]) | (p1[g_idx] ^ p2[g_idx]) |
              (p1[b_idx] ^ p2[b_idx])) &
             0xFEu) != 0u) ||
           (p1[a_idx] != p2[a_idx]);
  };

  for (int y = 0; y < h; ++y) {
    const size_t row_off = static_cast<size_t>(y) * row_bytes;
    base::span<uint8_t> row =
        buf.subspan(row_off, static_cast<size_t>(w) * 4u);
    const int abs_y = flip_y ? (src_y + (h - 1 - y)) : (src_y + y);
    for (int x = 0; x < w; ++x) {
      const int abs_x = src_x + x;
      const uint64_t hval = ungoogled::fingerprint::FingerprintConfig::Hash64Coords(
          seed, abs_x, abs_y, 0u);
      // Sparse deterministic candidate mask (~1.5% of coordinates).
      if ((hval & 0x3Fu) != 0u) {
        continue;
      }

      base::span<uint8_t> cur = row.subspan(static_cast<size_t>(x) * 4u, 4u);
      const uint8_t r = cur[r_idx];
      const uint8_t g = cur[g_idx];
      const uint8_t b = cur[b_idx];
      const uint8_t a = cur[a_idx];

      if (a == 0u || (r == 0u && g == 0u && b == 0u) ||
          (r == 255u && g == 255u && b == 255u)) {
        continue;
      }

      bool is_edge = (a < 255u);
      if (!is_edge && abs_x + 1 < full_width) {
        base::span<const uint8_t> right_px;
        if (x + 1 < w) {
          right_px = row.subspan(static_cast<size_t>(x + 1) * 4u, 4u);
        } else if (!right_span.empty()) {
          right_px = right_span.subspan(static_cast<size_t>(y) * 4u, 4u);
        }
        if (!right_px.empty() && pixels_differ_upper7(cur, right_px)) {
          is_edge = true;
        }
      }
      if (!is_edge && abs_y + 1 < full_height) {
        base::span<const uint8_t> bottom_px;
        if (!flip_y) {
          if (y + 1 < h) {
            bottom_px = buf.subspan(
                row_off + row_bytes + static_cast<size_t>(x) * 4u, 4u);
          } else if (!bottom_span.empty()) {
            bottom_px = bottom_span.subspan(static_cast<size_t>(x) * 4u, 4u);
          }
        } else {
          if (y > 0) {
            bottom_px = buf.subspan(
                row_off - row_bytes + static_cast<size_t>(x) * 4u, 4u);
          }
        }
        if (!bottom_px.empty() && pixels_differ_upper7(cur, bottom_px)) {
          is_edge = true;
        }
      }

      if (!is_edge) {
        continue;
      }

      if (r >= 2u && r <= 253u) {
        cur[r_idx] = (r & 0xFEu) | static_cast<uint8_t>((hval >> 8) & 1u);
      }
      if (g >= 2u && g <= 253u) {
        cur[g_idx] = (g & 0xFEu) | static_cast<uint8_t>((hval >> 9) & 1u);
      }
      if (b >= 2u && b <= 253u) {
        cur[b_idx] = (b & 0xFEu) | static_cast<uint8_t>((hval >> 10) & 1u);
      }
    }
  }
}

}  // namespace blink
