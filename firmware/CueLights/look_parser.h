// Cue Lights: reads a look sent by the app. Plain C++ so it can be tested on a computer too.
// Format (one line per layer):
//   fade=800
//   z=-1;fx=candle;c1=ff8a2a;c2=3a0c00;bri=170;sp=55
// z=-1 means every strip, 0 is strip 1, and so on.
#pragma once
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "effects.h"

namespace cue {

static const int MAX_LAYERS = 8;

struct LookCmd {
  uint32_t fade = 0;
  int8_t zone[MAX_LAYERS];
  Layer layer[MAX_LAYERS];
  uint8_t count = 0;
};

inline int hexNib(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}
inline bool parseHexColor(const char* s, size_t len, uint8_t out[3]) {
  if (len == 7 && s[0] == '#') { s++; len--; }
  if (len != 6) return false;
  for (int i = 0; i < 3; i++) {
    int h = hexNib(s[i * 2]), l = hexNib(s[i * 2 + 1]);
    if (h < 0 || l < 0) return false;
    out[i] = (uint8_t)(h * 16 + l);
  }
  return true;
}
inline long toLong(const char* s, size_t len) {
  char tmp[16]; if (len > 15) len = 15;
  memcpy(tmp, s, len); tmp[len] = 0;
  return strtol(tmp, nullptr, 10);
}
inline uint8_t clampByte(long v, long lo, long hi) { return (uint8_t)(v < lo ? lo : (v > hi ? hi : v)); }

// Parse one "key=value;key=value" layer line. Returns false if it isn't a usable layer.
inline bool parseLayerLine(const char* s, size_t len, int8_t& zone, Layer& L) {
  bool haveFx = false; zone = -1;
  size_t i = 0;
  while (i < len) {
    size_t end = i; while (end < len && s[end] != ';') end++;
    const char* kv = s + i; size_t kvlen = end - i;
    const char* eq = (const char*)memchr(kv, '=', kvlen);
    if (eq) {
      size_t klen = eq - kv; const char* v = eq + 1; size_t vlen = kvlen - klen - 1;
      if (klen == 1 && kv[0] == 'z') { long z = toLong(v, vlen); zone = (int8_t)(z < -1 ? -1 : (z > 7 ? 7 : z)); }
      else if (klen == 2 && !strncmp(kv, "fx", 2)) { int f = fxFromName(v, vlen); if (f >= 0) { L.fx = (uint8_t)f; haveFx = true; } }
      else if (klen == 2 && !strncmp(kv, "c1", 2)) parseHexColor(v, vlen, L.c1);
      else if (klen == 2 && !strncmp(kv, "c2", 2)) parseHexColor(v, vlen, L.c2);
      else if (klen == 3 && !strncmp(kv, "bri", 3)) L.bri = clampByte(toLong(v, vlen), 0, 255);
      else if (klen == 2 && !strncmp(kv, "sp", 2)) L.speed = clampByte(toLong(v, vlen), 1, 100);
    }
    i = end + 1;
  }
  return haveFx;
}

inline bool parseLook(const char* s, LookCmd& out) {
  out.count = 0; out.fade = 0;
  if (!s) return false;
  size_t len = strlen(s), i = 0;
  while (i < len) {
    size_t end = i; while (end < len && s[end] != '\n' && s[end] != '\r') end++;
    const char* line = s + i; size_t ll = end - i;
    if (ll > 5 && !strncmp(line, "fade=", 5)) {
      long f = toLong(line + 5, ll - 5); out.fade = (uint32_t)(f < 0 ? 0 : (f > 60000 ? 60000 : f));
    } else if (ll > 0 && out.count < MAX_LAYERS) {
      Layer L; int8_t z;
      if (parseLayerLine(line, ll, z, L)) { out.zone[out.count] = z; out.layer[out.count] = L; out.count++; }
    }
    i = end + 1;
  }
  return out.count > 0;
}

}  // namespace cue
