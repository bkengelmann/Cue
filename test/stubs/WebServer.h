#pragma once
#include "Arduino.h"
#include <map>
enum HTTPMethod { HTTP_GET, HTTP_POST };
class WebServer {
 public:
  typedef std::function<void(void)> THandlerFunction;
  std::map<std::string, THandlerFunction> routes; THandlerFunction nf;
  std::string body, lastType, lastBody; int lastCode = 0; size_t sent = 0;
  WebServer(int) {}
  void on(const char* uri, HTTPMethod m, THandlerFunction f) { routes[std::string(m == HTTP_GET ? "GET " : "POST ") + uri] = f; }
  void onNotFound(THandlerFunction f) { nf = f; }
  void begin() {}
  void handleClient() {}
  String arg(const char* name) { return String(strcmp(name, "plain") == 0 ? body : std::string()); }
  void sendHeader(const char*, const char*) {}
  void setContentLength(size_t) {}
  void send(int code, const char* type, const String& content) { lastCode = code; lastType = type; lastBody = content.s; }
  void sendContent(const char* c, size_t len) { sent += len; (void)c; }
};
