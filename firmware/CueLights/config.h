// ===== Cue Lights settings: change these to match your build, then upload. =====
#pragma once

// The Wi-Fi network the box makes. Your phone joins this, then opens http://192.168.4.1
#define AP_SSID      "Cue-Stage"
#define AP_PASSWORD  "ghostlight13"   // 8 characters or more. Change it before your first show.
#define AP_CHANNEL   6

// Strips. Up to 3. Set LEDs to 0 for a strip you don't have.
#define NUM_ZONES 3
static const int ZONE_PINS[NUM_ZONES] = { 16, 17, 18 };   // ESP32 GPIO data pins
static const int ZONE_LEDS[NUM_ZONES] = { 60, 0, 0 };     // pixels on each strip (max 600 each)

// Most WS2812B strips are GRB. If red and green look swapped, try NEO_RGB.
#define COLOR_ORDER NEO_GRB

// Power safety: the box dims everything to stay under this many milliamps.
// Use about 80% of your 5 V supply's rating. 5 V 4 A supply -> 3200.
#define MAX_MILLIAMPS 3200

// What the strips do when the box powers on: a dim warm ghost light, so you can tell it's alive.
#define BOOT_COLOR_R 255
#define BOOT_COLOR_G 150
#define BOOT_COLOR_B 70
#define BOOT_BRIGHTNESS 25

#define FRAME_MS 20   // 50 frames a second
