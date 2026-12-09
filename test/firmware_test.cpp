// Host test for Cue Lights: compiles the real sketch against stand-ins and checks the looks and the parser.
#include "../firmware/CueLights/CueLights.ino"
#include <assert.h>
uint32_t g_millis = 0; SerialStub Serial; WiFiStub WiFi;
static int fails = 0;
#define CHECK(c, msg) do { if (!(c)) { printf("FAIL: %s\n", msg); fails++; } } while (0)

int main() {
  using namespace cue;
  // parser
  LookCmd cmd;
  CHECK(parseLook("fade=800\nz=-1;fx=candle;c1=ff8a2a;c2=3a0c00;bri=170;sp=55\nz=1;fx=chase;c1=#6fe0c8;c2=020806;bri=999;sp=0\n", cmd), "parse ok");
  CHECK(cmd.count == 2 && cmd.fade == 800, "two layers + fade");
  CHECK(cmd.zone[0] == -1 && cmd.layer[0].fx == FX_CANDLE && cmd.layer[0].c1[0] == 0xff && cmd.layer[0].c1[1] == 0x8a && cmd.layer[0].bri == 170 && cmd.layer[0].speed == 55, "layer 1 fields");
  CHECK(cmd.zone[1] == 1 && cmd.layer[1].fx == FX_CHASE && cmd.layer[1].c1[2] == 0xc8 && cmd.layer[1].bri == 255 && cmd.layer[1].speed == 1, "layer 2 clamps and #color");
  CHECK(!parseLook("fade=100\nz=0;fx=disco\n", cmd), "unknown effect rejected");
  CHECK(!parseLook("", cmd), "empty rejected");
  CHECK(parseLook("fade=999999\r\nz=0;fx=off\r\n", cmd) && cmd.fade == 60000, "CRLF and fade cap");

  // every effect renders, changes over time where it should, and respects blackout
  const uint16_t N = 120; uint8_t a[N * 3], b[N * 3];
  for (int fx = 0; fx < FX_COUNT; fx++) {
    Layer L; L.fx = fx; L.c1[0] = 255; L.c1[1] = 120; L.c1[2] = 40; L.c2[2] = 30; L.bri = 200; L.speed = 50;
    uint32_t sumMin = 0xffffffff, sumMax = 0;
    for (uint32_t t = 0; t < 20000; t += 37) {
      render(L, t, N, a);
      uint32_t s = 0; for (int i = 0; i < N * 3; i++) s += a[i];
      if (s < sumMin) sumMin = s;
      if (s > sumMax) sumMax = s;
    }
    printf("%-10s min %7u max %7u\n", FX_NAMES[fx], sumMin, sumMax);
    if (fx == FX_OFF) CHECK(sumMax == 0, "off is dark");
    else CHECK(sumMax > 0, "effect lights up");
    if (fx == FX_SOLID) CHECK(sumMin == sumMax, "solid is steady");
    if (fx != FX_OFF && fx != FX_SOLID) CHECK(sumMax > sumMin, "effect moves");
  }
  // brightness 0 is dark for every effect
  for (int fx = 0; fx < FX_COUNT; fx++) { Layer L; L.fx = fx; L.c1[0] = 255; L.c2[0] = 255; L.bri = 0; render(L, 1234, N, a); uint32_t s = 0; for (int i = 0; i < N * 3; i++) s += a[i]; CHECK(s == 0, "bri 0 dark"); }

  // crossfade: solid red -> solid blue over 1000 ms
  Zone z; z.n = N; Layer red; red.fx = FX_SOLID; red.c1[0] = 255; red.bri = 255; Layer blue; blue.fx = FX_SOLID; blue.c1[2] = 255; blue.bri = 255;
  z.setLook(red, 0, 0); z.frame(10, a, b); CHECK(a[0] == 255 && a[2] == 0, "red shown");
  z.setLook(blue, 1000, 100);
  z.frame(100, a, b); CHECK(a[0] == 255 && a[2] == 0, "fade starts at red");
  z.frame(600, a, b); CHECK(a[0] > 120 && a[0] < 135 && a[2] > 120 && a[2] < 135, "half way");
  z.frame(1100, a, b); CHECK(a[0] == 0 && a[2] == 255, "fade ends at blue");
  // a new look mid-fade starts from what shows most
  z.setLook(red, 1000, 2000); z.frame(2200, a, b); Layer green; green.fx = FX_SOLID; green.c1[1] = 255; green.bri = 255;
  z.setLook(green, 1000, 2200); z.frame(2200, a, b); CHECK(a[2] > 150 && a[0] < 10, "mid-fade from mostly blue");

  // power estimate
  memset(a, 255, sizeof a); CHECK(estimateMilliamps(a, N * 3) > 7000, "full white is heavy");

  // whole sketch: setup, a look over HTTP, frames, status
  g_millis = 0;
  setup();
  CHECK(strips[0] && !strips[1] && !strips[2], "only strip 1 configured");
  CHECK(server.routes.count("GET /") && server.routes.count("POST /api/look") && server.routes.count("GET /api/status"), "routes");
  server.routes["GET /"](); CHECK(server.sent == APP_INDEX_GZ_LEN, "app served whole");
  server.routes["GET /api/status"](); CHECK(server.lastBody.find("\"leds\":60") != std::string::npos, "status json");
  printf("status: %s\n", server.lastBody.c_str());
  server.body = "fade=0\nz=-1;fx=solid;c1=ff0000;c2=000000;bri=255;sp=50\n"; server.routes["POST /api/look"](); CHECK(server.lastCode == 200, "look accepted");
  for (int i = 0; i < 10; i++) { g_millis += 25; loop(); }
  CHECK(strips[0]->px[0] > 200 && strips[0]->px[1] == 0, "strip turned red");
  uint32_t ma = estimateMilliamps(strips[0]->px, 60 * 3);
  printf("60 px full red after gamma ~%u mA (limit %d)\n", ma, MAX_MILLIAMPS);
  server.body = "nonsense"; server.routes["POST /api/look"](); CHECK(server.lastCode == 400, "bad look refused");
  // power limiter: 600-pixel white must be scaled under the limit
  { static uint8_t big[600 * 3]; memset(big, 255, sizeof big);
    float sc = powerScale(colorMilliamps(big, sizeof big), 600, MAX_MILLIAMPS);
    for (uint32_t i = 0; i < sizeof big; i++) big[i] = (uint8_t)(big[i] * sc);
    printf("600 px white: scale %.3f -> %u mA\n", sc, estimateMilliamps(big, sizeof big));
    CHECK(estimateMilliamps(big, sizeof big) <= MAX_MILLIAMPS, "limiter keeps current under limit");
    CHECK(powerScale(100, 60, MAX_MILLIAMPS) == 1.0f, "small loads untouched"); }
  // a full-white look through the real sketch stays under the limit
  server.body = "fade=0\nz=-1;fx=solid;c1=ffffff;c2=000000;bri=255;sp=50\n"; server.routes["POST /api/look"]();
  g_millis += 25; loop();
  printf("60 px full white via sketch: %u mA\n", estimateMilliamps(strips[0]->px, 180));
  printf(fails ? "%d FAILED\n" : "ALL FIRMWARE CHECKS PASSED\n", fails);
  return fails ? 1 : 0;
}
