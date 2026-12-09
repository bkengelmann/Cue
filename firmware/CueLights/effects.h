// Cue Lights: the looks. Plain C++ with no Arduino calls, so it can be tested on a computer too.
#pragma once
#include <stdint.h>
#include <math.h>
#include <string.h>

namespace cue {

enum Fx : uint8_t { FX_OFF, FX_SOLID, FX_BREATHE, FX_HEARTBEAT, FX_CANDLE, FX_SMOKE, FX_CHASE, FX_SPARKLE, FX_LIGHTNING, FX_COUNT };

static const char* const FX_NAMES[FX_COUNT] = { "off", "solid", "breathe", "heartbeat", "candle", "smoke", "chase", "sparkle", "lightning" };

struct Layer {
  uint8_t fx = FX_OFF;
  uint8_t c1[3] = {0, 0, 0};
  uint8_t c2[3] = {0, 0, 0};
  uint8_t bri = 0;     // 0..255
  uint8_t speed = 50;  // 1..100
};

inline int fxFromName(const char* s, size_t len) {
  for (int i = 0; i < FX_COUNT; i++) {
    if (strlen(FX_NAMES[i]) == len && strncmp(FX_NAMES[i], s, len) == 0) return i;
  }
  return -1;
}

inline uint32_t hash32(uint32_t x) { x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16; return x; }
inline float rnd01(uint32_t a, uint32_t b) { return (float)(hash32(a * 0x9E3779B1U ^ hash32(b + 0x632BE5ABU)) & 0xFFFFFF) / 16777215.0f; }
inline float smooth(float f) { return f * f * (3.0f - 2.0f * f); }
// smooth 1-D value noise: seed picks the stream, x moves along it
inline float vnoise(uint32_t seed, float x) {
  float fl = floorf(x); int32_t k = (int32_t)fl; float f = smooth(x - fl);
  float a = rnd01(seed, (uint32_t)k), b = rnd01(seed, (uint32_t)(k + 1));
  return a + (b - a) * f;
}
inline float lerpf(float a, float b, float t) { return a + (b - a) * t; }
inline float clamp01(float v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
inline float speed01(const Layer& L) { return (float)((L.speed < 1 ? 1 : (L.speed > 100 ? 100 : L.speed)) - 1) / 99.0f; }

// Write one pixel: mix second color -> main color by k, scaled by brightness.
inline void put(uint8_t* px, const Layer& L, float k) {
  k = clamp01(k);
  float b = L.bri / 255.0f;
  for (int c = 0; c < 3; c++) {
    float v = (L.c2[c] + (L.c1[c] - (float)L.c2[c]) * k) * b;
    px[c] = (uint8_t)(v < 0 ? 0 : (v > 255 ? 255 : v + 0.5f));
  }
}

// Render one look into out (3 bytes per pixel, R G B). t = ms since the look started.
inline void render(const Layer& L, uint32_t t, uint16_t n, uint8_t* out) {
  const float s = speed01(L);
  const float ts = t / 1000.0f;
  switch (L.fx) {
    case FX_OFF:
      memset(out, 0, (size_t)n * 3);
      break;
    case FX_SOLID:
      for (uint16_t i = 0; i < n; i++) put(out + i * 3, L, 1.0f);
      break;
    case FX_BREATHE: {
      float period = lerpf(9.0f, 1.2f, s);
      float k = 0.5f - 0.5f * cosf(6.2831853f * fmodf(ts, period) / period);
      for (uint16_t i = 0; i < n; i++) put(out + i * 3, L, k);
      break;
    }
    case FX_HEARTBEAT: {
      float period = lerpf(1.8f, 0.65f, s);
      float p = fmodf(ts, period) / period;
      auto beat = [](float x, float at) { float d = (x - at) / 0.07f; return expf(-d * d); };
      float k = beat(p, 0.08f) + 0.65f * beat(p, 0.30f);
      for (uint16_t i = 0; i < n; i++) put(out + i * 3, L, k);
      break;
    }
    case FX_CANDLE: {
      float rate = lerpf(3.0f, 16.0f, s);
      float whole = vnoise(4242, ts * rate * 0.35f);
      for (uint16_t i = 0; i < n; i++) {
        float local = vnoise(1000 + i / 3, ts * rate);
        float k = 0.35f + 0.45f * local + 0.20f * whole;
        put(out + i * 3, L, k);
      }
      break;
    }
    case FX_SMOKE: {
      float drift = ts * lerpf(0.15f, 2.2f, s);
      for (uint16_t i = 0; i < n; i++) {
        float x = i * 0.07f + drift;
        float k = 0.65f * vnoise(77, x) + 0.35f * vnoise(78, x * 2.3f - drift * 0.6f);
        put(out + i * 3, L, smooth(clamp01((k - 0.2f) / 0.6f)));
      }
      break;
    }
    case FX_CHASE: {
      const float spacing = 12.0f, tail = 5.0f;
      float head = ts * lerpf(3.0f, 60.0f, s);
      for (uint16_t i = 0; i < n; i++) {
        float d = fmodf(head - (float)i, spacing);
        if (d < 0) d += spacing;
        float k = d < tail ? 1.0f - d / tail : 0.0f;
        put(out + i * 3, L, k * k);
      }
      break;
    }
    case FX_SPARKLE: {
      float slot = lerpf(1.3f, 0.15f, s);
      for (uint16_t i = 0; i < n; i++) {
        float x = ts + rnd01(i, 7) * slot;
        uint32_t k = (uint32_t)floorf(x / slot);
        float f = fmodf(x, slot) / slot;
        float level = rnd01(i * 31 + 5, k) < 0.12f ? (1.0f - f) * (1.0f - f) : 0.0f;
        put(out + i * 3, L, level);
      }
      break;
    }
    case FX_LIGHTNING: {
      float win = lerpf(7.0f, 1.8f, s);
      uint32_t k = (uint32_t)floorf(ts / win);
      float local = ts - k * win;
      float start = rnd01(91, k) * win * 0.5f;
      int flashes = 2 + (int)(rnd01(92, k) * 2.99f);
      float level[8] = {0, 0, 0, 0, 0, 0, 0, 0};  // per-section brightness
      for (int j = 0; j < flashes; j++) {
        float fs = start + j * (0.11f + rnd01(93, k * 4 + j) * 0.09f);
        float dt = local - fs;
        if (dt >= 0 && dt < 0.16f) {
          float v = 1.0f - dt / 0.16f;
          for (int sct = 0; sct < 8; sct++) {
            float w = (0.55f + 0.45f * rnd01(94 + sct, k * 4 + j)) * v;
            if (w > level[sct]) level[sct] = w;
          }
        }
      }
      for (uint16_t i = 0; i < n; i++) put(out + i * 3, L, level[(i * 8) / (n ? n : 1)]);
      break;
    }
    default:
      memset(out, 0, (size_t)n * 3);
  }
}

// One strip: the look now, the look it is fading from, and the fade timing.
struct Zone {
  uint16_t n = 0;
  Layer cur, prev;
  uint32_t curStart = 0, prevStart = 0;
  uint32_t fadeStart = 0, fadeMs = 0;

  float fadeFrac(uint32_t now) const {
    if (fadeMs == 0) return 1.0f;
    uint32_t e = now - fadeStart;
    return e >= fadeMs ? 1.0f : (float)e / (float)fadeMs;
  }
  void setLook(const Layer& L, uint32_t fade, uint32_t now) {
    // If a fade is still under way, start from whichever look is showing most.
    if (fadeFrac(now) >= 0.5f) { prev = cur; prevStart = curStart; }
    cur = L; curStart = now; fadeStart = now; fadeMs = fade;
  }
  // a and b are scratch buffers of n*3 bytes; result goes to a.
  void frame(uint32_t now, uint8_t* a, uint8_t* b) const {
    float f = fadeFrac(now);
    render(cur, now - curStart, n, a);
    if (f >= 1.0f) return;
    render(prev, now - prevStart, n, b);
    for (uint32_t i = 0; i < (uint32_t)n * 3; i++) a[i] = (uint8_t)(b[i] + (a[i] - (float)b[i]) * f + 0.5f);
  }
};

// Gamma so fades look even to the eye.
inline uint8_t gamma8(uint8_t v) {
  static uint8_t table[256];
  static bool ready = false;
  if (!ready) { for (int i = 0; i < 256; i++) table[i] = (uint8_t)(powf(i / 255.0f, 2.2f) * 255.0f + 0.5f); ready = true; }
  return table[v];
}

// Rough current estimate for the color LEDs (about 20 mA per color at full).
// Each pixel also draws about 1 mA just being on; that part can't be dimmed.
inline uint32_t colorMilliamps(const uint8_t* buf, uint32_t bytes) {
  uint32_t sum = 0;
  for (uint32_t i = 0; i < bytes; i++) sum += buf[i];
  return (sum * 20U) / 255U;
}
inline uint32_t estimateMilliamps(const uint8_t* buf, uint32_t bytes) { return colorMilliamps(buf, bytes) + bytes / 3U; }
// How much to scale colors so the whole rig stays under maxmA.
inline float powerScale(uint32_t colormA, uint32_t pixels, uint32_t maxmA) {
  uint32_t idle = pixels;
  if (maxmA <= idle) return 0.0f;
  if (colormA + idle <= maxmA) return 1.0f;
  return (float)(maxmA - idle) / (float)colormA;
}

}  // namespace cue
