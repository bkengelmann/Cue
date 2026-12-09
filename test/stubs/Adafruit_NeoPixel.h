#pragma once
#include "Arduino.h"
#define NEO_GRB ((1 << 6) | (1 << 4) | (0 << 2) | (2))
#define NEO_RGB ((0 << 6) | (0 << 4) | (1 << 2) | (2))
#define NEO_KHZ800 0x0000
class Adafruit_NeoPixel {
 public:
  uint16_t n; uint8_t* px; int shows = 0;
  Adafruit_NeoPixel(uint16_t n_, int16_t pin, uint16_t type) : n(n_) { px = (uint8_t*)calloc(n * 3, 1); (void)pin; (void)type; }
  void begin() {}
  void clear() { memset(px, 0, n * 3); }
  void show() { shows++; }
  void setPixelColor(uint16_t i, uint8_t r, uint8_t g, uint8_t b) { if (i < n) { px[i * 3] = r; px[i * 3 + 1] = g; px[i * 3 + 2] = b; } }
};
