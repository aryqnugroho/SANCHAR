// UGV side of Phase 1 OTA: courier between the dashboard (USB) and the nodes (Wi-Fi).
//
//   dashboard --USB lines--> UGV SD card (/ota/nodeN.bin) --HTTP :8080--> node pulls
//   UGV --UDP "OTA_CMD {json}"--> node (starts the pull)
//
// The UGV never holds the signing key: it only relays the signed manifest;
// every node verifies the HMAC itself. Included once from main.cpp, after
// computeCrc32() and the SD globals are defined. All commands arrive on the
// USB serial only (never BLE). Text replies are "[OTA] ..." lines, which the
// dashboard backend parses (dashboard/backend/app/ota.py).
#pragma once

#include <SD.h>
#include <WebServer.h>
#include <WiFiUdp.h>
#include <mbedtls/base64.h>
#include <mbedtls/sha256.h>

extern volatile bool sdReady;
extern SemaphoreHandle_t sdBusMutex;
uint32_t computeCrc32(const uint8_t* data, size_t length);

namespace UgvOta {

constexpr uint16_t HTTP_PORT = 8080;
constexpr uint32_t ARM_DEFAULT_MIN = 10;
constexpr uint32_t ARM_MAX_MIN = 60;
constexpr uint32_t MAX_IMAGE_BYTES = 1900000;  // node app slot is 0x1E0000 (1,966,080)
constexpr size_t MAX_CHUNK_BYTES = 768;
constexpr size_t LINE_BUFFER_BYTES = 1400;     // OTA_PUT line: ~1024 base64 + header

struct NodeTarget {
    uint8_t id;
    const char* name;
    uint8_t ip;       // last octet of 192.168.11.x
    uint16_t port;    // node UDP command port
};
constexpr NodeTarget TARGETS[] = {{1, "node1", 11, 4210}, {2, "node2", 12, 4211}, {3, "node3", 13, 4212}};

struct State {
    bool armed = false;
    uint32_t armUntilMs = 0;
    bool serverStarted = false;
    File putFile;
    int putTarget = -1;
    uint32_t putSize = 0;
    uint32_t putOffset = 0;
    uint32_t chunksSinceFlush = 0;
    char lastNodeState[16] = "idle";
    char lastNodeDetail[32] = "";
};

inline State& st() {
    static State s;
    return s;
}
inline WebServer& server() {
    static WebServer s(HTTP_PORT);
    return s;
}
inline WiFiUDP& commandUdp() {
    static WiFiUDP u;
    return u;
}

inline String imagePath(int target) {
    return String("/ota/") + TARGETS[target].name + ".bin";
}

inline int findTarget(const char* name) {
    for (size_t i = 0; i < sizeof(TARGETS) / sizeof(TARGETS[0]); i++) {
        if (strcmp(name, TARGETS[i].name) == 0) {
            return static_cast<int>(i);
        }
    }
    return -1;
}

// Hold the SD bus so the sd_writer task cannot interleave SPI transactions.
struct SdLock {
    bool held = false;
    SdLock() { held = sdBusMutex != nullptr && xSemaphoreTake(sdBusMutex, pdMS_TO_TICKS(2000)) == pdTRUE; }
    ~SdLock() {
        if (held) {
            xSemaphoreGive(sdBusMutex);
        }
    }
};

inline void closePut() {
    State& s = st();
    if (s.putFile) {
        SdLock lock;
        s.putFile.close();
    }
    s.putTarget = -1;
}

// ---- HTTP handlers (run inside server().handleClient()) ----------------------

inline void handleImage(int target) {
    SdLock lock;
    File file = SD.open(imagePath(target).c_str(), FILE_READ);
    if (!file) {
        server().send(404, "text/plain", "no_image");
        return;
    }
    Serial.printf("[OTA] Serving %s (%lu bytes)\n", TARGETS[target].name, static_cast<unsigned long>(file.size()));
    server().streamFile(file, "application/octet-stream");
    file.close();
}

inline void handleStatus() {
    State& s = st();
    const String state = server().arg("state");
    const String detail = server().arg("detail");
    snprintf(s.lastNodeState, sizeof(s.lastNodeState), "%s", state.c_str());
    snprintf(s.lastNodeDetail, sizeof(s.lastNodeDetail), "%s", detail.c_str());
    Serial.printf("[OTA] NODE node=%s state=%s detail=%s\n", server().arg("node").c_str(), s.lastNodeState,
                  s.lastNodeDetail);
    server().send(200, "text/plain", "ok");
}

inline void arm(uint32_t minutes) {
    State& s = st();
    if (minutes == 0 || minutes > ARM_MAX_MIN) {
        minutes = ARM_DEFAULT_MIN;
    }
    if (!s.serverStarted) {
        server().on("/ota/node1.bin", HTTP_GET, []() { handleImage(0); });
        server().on("/ota/node2.bin", HTTP_GET, []() { handleImage(1); });
        server().on("/ota/node3.bin", HTTP_GET, []() { handleImage(2); });
        server().on("/ota/status", HTTP_GET, handleStatus);
        s.serverStarted = true;
    }
    server().begin();
    s.armed = true;
    s.armUntilMs = millis() + minutes * 60000UL;
    Serial.printf("[OTA] ARMED minutes=%lu http_port=%u\n", static_cast<unsigned long>(minutes), HTTP_PORT);
}

inline void disarm(const char* why) {
    State& s = st();
    if (s.armed) {
        server().close();
    }
    s.armed = false;
    closePut();
    Serial.printf("[OTA] DISARMED reason=%s\n", why);
}

// Call from loop(). Serves HTTP while armed and expires the arm window.
inline void tick() {
    State& s = st();
    if (!s.armed) {
        return;
    }
    server().handleClient();
    if (static_cast<int32_t>(millis() - s.armUntilMs) >= 0) {
        disarm("timeout");
    }
}

// ---- USB command handlers ----------------------------------------------------

inline void cmdPutBegin(char* args) {
    State& s = st();
    char* name = strtok(args, " ");
    char* sizeText = strtok(nullptr, " ");
    const int target = name ? findTarget(name) : -1;
    const unsigned long size = sizeText ? strtoul(sizeText, nullptr, 10) : 0;
    if (!sdReady) {
        Serial.println("[OTA] ERR sd_not_ready");
        return;
    }
    if (target < 0 || size == 0 || size > MAX_IMAGE_BYTES) {
        Serial.println("[OTA] ERR bad_target_or_size");
        return;
    }
    closePut();
    SdLock lock;
    if (!SD.exists("/ota")) {
        SD.mkdir("/ota");
    }
    SD.remove(imagePath(target).c_str());
    s.putFile = SD.open(imagePath(target).c_str(), FILE_WRITE);
    if (!s.putFile) {
        Serial.println("[OTA] ERR sd_open");
        return;
    }
    s.putTarget = target;
    s.putSize = size;
    s.putOffset = 0;
    s.chunksSinceFlush = 0;
    Serial.printf("[OTA] PUT_READY target=%s size=%lu\n", TARGETS[target].name, size);
}

// OTA_PUT <offset> <crc32 8 hex> <base64>
inline void cmdPut(char* args) {
    State& s = st();
    char* offsetText = strtok(args, " ");
    char* crcText = strtok(nullptr, " ");
    char* b64 = strtok(nullptr, " ");
    if (s.putTarget < 0 || !offsetText || !crcText || !b64) {
        Serial.println("[OTA] ERR put_state");
        return;
    }
    const uint32_t offset = strtoul(offsetText, nullptr, 10);
    if (offset != s.putOffset) {  // dashboard resends from the offset we expect
        Serial.printf("[OTA] NACK %lu\n", static_cast<unsigned long>(s.putOffset));
        return;
    }
    uint8_t raw[MAX_CHUNK_BYTES + 4];
    size_t rawLen = 0;
    if (mbedtls_base64_decode(raw, sizeof(raw), &rawLen, reinterpret_cast<const uint8_t*>(b64), strlen(b64)) != 0 ||
        rawLen == 0 || rawLen > MAX_CHUNK_BYTES || s.putOffset + rawLen > s.putSize) {
        Serial.printf("[OTA] NACK %lu\n", static_cast<unsigned long>(s.putOffset));
        return;
    }
    if (computeCrc32(raw, rawLen) != strtoul(crcText, nullptr, 16)) {
        Serial.printf("[OTA] NACK %lu\n", static_cast<unsigned long>(s.putOffset));
        return;
    }
    {
        SdLock lock;
        if (s.putFile.write(raw, rawLen) != rawLen) {
            Serial.println("[OTA] ERR sd_write");
            closePut();
            return;
        }
        if (++s.chunksSinceFlush >= 16) {
            s.putFile.flush();
            s.chunksSinceFlush = 0;
        }
    }
    s.putOffset += rawLen;
    Serial.printf("[OTA] ACK %lu\n", static_cast<unsigned long>(s.putOffset));
}

inline void cmdPutEnd() {
    State& s = st();
    if (s.putTarget < 0 || s.putOffset != s.putSize) {
        Serial.println("[OTA] ERR incomplete");
        closePut();
        return;
    }
    const int target = s.putTarget;
    closePut();
    SdLock lock;
    File file = SD.open(imagePath(target).c_str(), FILE_READ);
    if (!file || file.size() != s.putSize) {
        Serial.println("[OTA] ERR reread_size");
        return;
    }
    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    mbedtls_sha256_starts(&sha, 0);
    uint8_t buffer[512];
    while (file.available()) {
        const int got = file.read(buffer, sizeof(buffer));
        if (got <= 0) {
            break;
        }
        mbedtls_sha256_update(&sha, buffer, got);
    }
    file.close();
    uint8_t digest[32];
    mbedtls_sha256_finish(&sha, digest);
    mbedtls_sha256_free(&sha);
    char hex[65];
    for (int i = 0; i < 32; i++) {
        snprintf(hex + 2 * i, 3, "%02x", digest[i]);
    }
    Serial.printf("[OTA] STAGED target=%s size=%lu sha256=%s\n", TARGETS[target].name,
                  static_cast<unsigned long>(s.putSize), hex);
}

// OTA_SEND <nodeN> <version> <mac64hex>: relay the signed manifest to the node.
inline void cmdSend(char* args) {
    State& s = st();
    char* name = strtok(args, " ");
    char* versionText = strtok(nullptr, " ");
    char* mac = strtok(nullptr, " ");
    const int target = name ? findTarget(name) : -1;
    if (!s.armed) {
        Serial.println("[OTA] ERR not_armed");
        return;
    }
    if (target < 0 || !versionText || !mac || strlen(mac) != 64) {
        Serial.println("[OTA] ERR bad_send_args");
        return;
    }
    SdLock lock;
    File file = SD.open(imagePath(target).c_str(), FILE_READ);
    if (!file) {
        Serial.println("[OTA] ERR not_staged");
        return;
    }
    const uint32_t size = file.size();
    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    mbedtls_sha256_starts(&sha, 0);
    uint8_t buffer[512];
    while (file.available()) {
        const int got = file.read(buffer, sizeof(buffer));
        if (got <= 0) {
            break;
        }
        mbedtls_sha256_update(&sha, buffer, got);
    }
    file.close();
    uint8_t digest[32];
    mbedtls_sha256_finish(&sha, digest);
    mbedtls_sha256_free(&sha);
    char hex[65];
    for (int i = 0; i < 32; i++) {
        snprintf(hex + 2 * i, 3, "%02x", digest[i]);
    }
    char payload[300];
    const int n = snprintf(payload, sizeof(payload), "OTA_CMD {\"t\":\"%s\",\"v\":%lu,\"s\":%lu,\"h\":\"%s\",\"m\":\"%s\"}",
                           TARGETS[target].name, strtoul(versionText, nullptr, 10), static_cast<unsigned long>(size),
                           hex, mac);
    snprintf(s.lastNodeState, sizeof(s.lastNodeState), "sent");
    s.lastNodeDetail[0] = '\0';
    commandUdp().beginPacket(IPAddress(192, 168, 11, TARGETS[target].ip), TARGETS[target].port);
    commandUdp().write(reinterpret_cast<const uint8_t*>(payload), n);
    commandUdp().endPacket();
    Serial.printf("[OTA] SENT target=%s size=%lu sha256=%s\n", TARGETS[target].name, static_cast<unsigned long>(size),
                  hex);
}

inline void cmdStatus() {
    const State& s = st();
    Serial.printf("[OTA] STATUS armed=%d sd=%d put_target=%d put_offset=%lu node_state=%s node_detail=%s\n",
                  s.armed ? 1 : 0, sdReady ? 1 : 0, s.putTarget, static_cast<unsigned long>(s.putOffset),
                  s.lastNodeState, s.lastNodeDetail);
}

// Entry point for every USB line starting with "OTA_". `line` is modified.
inline void handleLine(char* line) {
    char* args = strchr(line, ' ');
    if (args != nullptr) {
        *args++ = '\0';
    }
    if (strcmp(line, "OTA_PUT") == 0 && args) {
        cmdPut(args);
    } else if (strcmp(line, "OTA_PUT_BEGIN") == 0 && args) {
        cmdPutBegin(args);
    } else if (strcmp(line, "OTA_PUT_END") == 0) {
        cmdPutEnd();
    } else if (strcmp(line, "OTA_SEND") == 0 && args) {
        cmdSend(args);
    } else if (strcmp(line, "OTA_ARM") == 0) {
        arm(args ? strtoul(args, nullptr, 10) : 0);
    } else if (strcmp(line, "OTA_DISARM") == 0) {
        disarm("command");
    } else if (strcmp(line, "OTA_STATUS") == 0) {
        cmdStatus();
    } else {
        Serial.println("[OTA] ERR unknown_command");
    }
}

}  // namespace UgvOta
