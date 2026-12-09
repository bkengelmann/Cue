/*
  Cue Lights — ESP32 firmware for the Cue show app.

  - Makes its own Wi-Fi network (no internet or venue Wi-Fi needed).
  - Serves the Cue app at http://192.168.4.1 so Safari can talk to the lights.
  - Drives up to 3 NeoPixel (WS2812B) strips with looks the app sends.

  Needs: Arduino IDE 2, "esp32 by Espressif Systems" boards package,
         and the "Adafruit NeoPixel" library (1.12.3 or newer).
  Board: "ESP32 Dev Module". Settings to change are in config.h.
*/
#include <WiFi.h>
#include <WebServer.h>
#include <Adafruit_NeoPixel.h>
#include "config.h"
#include "effects.h"
#include "look_parser.h"
#include "web_app.h"

#define CUE_LIGHTS_VERSION "1.0.0"

WebServer server(80);
Adafruit_NeoPixel* strips[NUM_ZONES];
cue::Zone zones[NUM_ZONES];
uint8_t* bufA[NUM_ZONES];
uint8_t* bufB[NUM_ZONES];
uint32_t lastFrame = 0;

static void sendBlob(const uint8_t* data, size_t len, const char* type, bool gz) {
  if (gz) server.sendHeader("Content-Encoding", "gzip");
  server.sendHeader("Cache-Control", "no-cache");
  server.setContentLength(len);
  server.send(200, type, "");
  server.sendContent((const char*)data, len);
}

static void handleStatus() {
  String j = "{\"ok\":true,\"name\":\"Cue Lights\",\"ver\":\"" CUE_LIGHTS_VERSION "\",\"zones\":[";
  bool first = true;
  for (int z = 0; z < NUM_ZONES; z++) {
    if (ZONE_LEDS[z] <= 0) continue;
    if (!first) j += ",";
    j += "{\"zone\":" + String(z) + ",\"leds\":" + String(ZONE_LEDS[z]) + "}";
    first = false;
  }
  j += "],\"maxmA\":" + String(MAX_MILLIAMPS) + "}";
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", j);
}

static void handleLook() {
  String body = server.arg("plain");
  cue::LookCmd cmd;
  if (!cue::parseLook(body.c_str(), cmd)) { server.send(400, "text/plain", "bad look"); return; }
  uint32_t now = millis();
  for (uint8_t k = 0; k < cmd.count; k++) {
    for (int z = 0; z < NUM_ZONES; z++) {
      if (!strips[z]) continue;
      if (cmd.zone[k] == -1 || cmd.zone[k] == z) zones[z].setLook(cmd.layer[k], cmd.fade, now);
    }
  }
  server.send(200, "text/plain", "ok");
}

static void drawFrame() {
  uint32_t now = millis();
  uint32_t colormA = 0, pixels = 0;
  for (int z = 0; z < NUM_ZONES; z++) {
    if (!strips[z]) continue;
    zones[z].frame(now, bufA[z], bufB[z]);
    uint32_t bytes = (uint32_t)zones[z].n * 3;
    for (uint32_t i = 0; i < bytes; i++) bufA[z][i] = cue::gamma8(bufA[z][i]);  // what the LEDs really get
    colormA += cue::colorMilliamps(bufA[z], bytes);
    pixels += zones[z].n;
  }
  float scale = cue::powerScale(colormA, pixels, MAX_MILLIAMPS);
  for (int z = 0; z < NUM_ZONES; z++) {
    if (!strips[z]) continue;
    uint8_t* p = bufA[z];
    for (uint16_t i = 0; i < zones[z].n; i++) {
      strips[z]->setPixelColor(i, (uint8_t)(p[i * 3] * scale), (uint8_t)(p[i * 3 + 1] * scale), (uint8_t)(p[i * 3 + 2] * scale));
    }
    strips[z]->show();
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\nCue Lights " CUE_LIGHTS_VERSION);

  cue::Layer boot;
  boot.fx = cue::FX_SOLID;
  boot.c1[0] = BOOT_COLOR_R; boot.c1[1] = BOOT_COLOR_G; boot.c1[2] = BOOT_COLOR_B;
  boot.bri = BOOT_BRIGHTNESS;

  for (int z = 0; z < NUM_ZONES; z++) {
    strips[z] = nullptr; bufA[z] = nullptr; bufB[z] = nullptr;
    int n = ZONE_LEDS[z];
    if (n <= 0) continue;
    if (n > 600) n = 600;
    strips[z] = new Adafruit_NeoPixel(n, ZONE_PINS[z], COLOR_ORDER + NEO_KHZ800);
    strips[z]->begin();
    strips[z]->clear();
    strips[z]->show();
    zones[z].n = n;
    bufA[z] = (uint8_t*)calloc(n * 3, 1);
    bufB[z] = (uint8_t*)calloc(n * 3, 1);
    zones[z].setLook(boot, 1500, millis());
  }

  WiFi.mode(WIFI_AP);
  WiFi.softAPConfig(IPAddress(192, 168, 4, 1), IPAddress(192, 168, 4, 1), IPAddress(255, 255, 255, 0));
  WiFi.softAP(AP_SSID, AP_PASSWORD, AP_CHANNEL, 0, 4);
  WiFi.setSleep(false);
  Serial.print("Wi-Fi: "); Serial.print(AP_SSID); Serial.print("  open http://"); Serial.println(WiFi.softAPIP());

  server.on("/", HTTP_GET, []() { sendBlob(APP_INDEX_GZ, APP_INDEX_GZ_LEN, "text/html; charset=utf-8", true); });
  server.on("/index.html", HTTP_GET, []() { sendBlob(APP_INDEX_GZ, APP_INDEX_GZ_LEN, "text/html; charset=utf-8", true); });
  server.on("/manifest.webmanifest", HTTP_GET, []() { sendBlob(APP_MANIFEST_GZ, APP_MANIFEST_GZ_LEN, "application/manifest+json", true); });
  server.on("/icons/apple-touch-icon.png", HTTP_GET, []() { sendBlob(APP_ICON_180, APP_ICON_180_LEN, "image/png", false); });
  server.on("/icons/icon-192.png", HTTP_GET, []() { sendBlob(APP_ICON_192, APP_ICON_192_LEN, "image/png", false); });
  server.on("/api/status", HTTP_GET, handleStatus);
  server.on("/api/look", HTTP_POST, handleLook);
  server.onNotFound([]() { server.sendHeader("Location", "/"); server.send(302, "text/plain", ""); });
  server.begin();
}

void loop() {
  server.handleClient();
  uint32_t now = millis();
  if (now - lastFrame >= FRAME_MS) { lastFrame = now; drawFrame(); }
}
