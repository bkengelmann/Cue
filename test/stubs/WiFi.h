#pragma once
#include "Arduino.h"
#include "IPAddress.h"
enum { WIFI_AP = 2 };
struct WiFiStub {
  bool mode(int) { return true; }
  bool softAPConfig(IPAddress, IPAddress, IPAddress) { return true; }
  bool softAP(const char*, const char*, int, int, int) { return true; }
  bool setSleep(bool) { return true; }
  const char* softAPIP() { return "192.168.4.1"; }
};
extern WiFiStub WiFi;
