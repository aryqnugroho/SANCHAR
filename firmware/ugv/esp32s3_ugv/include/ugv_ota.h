// UGV side of Phase 1 OTA: courier between the dashboard (USB) and the nodes (Wi-Fi).
//
//   dashboard --USB lines--> UGV LittleFS (/ota/staging.tmp -> /ota/nodeN.bin) --HTTP :8080--> node pulls
//   UGV --UDP "OTA_CMD {json}"--> node (starts the pull)
//
// The UGV never holds the signing key: it only relays the signed manifest;
// every node verifies the HMAC itself. Included once from main.cpp, after
// computeCrc32() is defined. All commands arrive on the USB serial only
// (never BLE). Text replies are "[OTA] ..." lines, which the dashboard backend
// parses (dashboard/backend/app/ota.py).
#pragma once

#include <LittleFS.h>
#include <WebServer.h>
#include <WiFiUdp.h>
#include <mbedtls/base64.h>
#include <mbedtls/sha256.h>

uint32_t computeCrc32(const uint8_t* data, size_t length);

namespace UgvOta {

constexpr uint16_t HTTP_PORT = 8080;
constexpr uint32_t ARM_DEFAULT_MIN = 10;
constexpr uint32_t ARM_MAX_MIN = 60;
constexpr uint32_t MAX_IMAGE_BYTES = 1900000;  // node app slot is 0x1E0000 (1,966,080)
constexpr size_t MAX_CHUNK_BYTES = 768;
constexpr size_t LINE_BUFFER_BYTES = 1400;     // OTA_PUT line: ~1024 base64 + header
constexpr size_t FS_HEADROOM_BYTES = 65536;    // 64 KiB reserve for LittleFS CoW metadata
constexpr uint32_t FLUSH_EVERY_CHUNKS = 32;    // ~24 KiB per metadata flush to limit flash wear
constexpr const char* STAGING_DIR = "/ota";
constexpr const char* STAGING_TMP_PATH = "/ota/staging.tmp";

struct NodeTarget {
    uint8_t id;
    const char* name;
    uint8_t ip;       // last octet of 192.168.11.x
    uint16_t port;    // node UDP command port
};
constexpr NodeTarget TARGETS[] = {{1, "node1", 11, 4210}, {2, "node2", 12, 4211}, {3, "node3", 13, 4212}};

struct State {
    bool fsReady = false;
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

// Remove any prior OTA image so the 3.375 MiB partition always has room for one release.
inline void clearStagedFiles() {
    if (LittleFS.exists(STAGING_TMP_PATH)) {
        LittleFS.remove(STAGING_TMP_PATH);
    }
    for (size_t i = 0; i < sizeof(TARGETS) / sizeof(TARGETS[0]); i++) {
        const String path = imagePath(static_cast<int>(i));
        if (LittleFS.exists(path.c_str())) {
            LittleFS.remove(path.c_str());
        }
    }
}

// Mounts only the "spiffs" partition (default_16MB.csv). Formats it if blank/corrupt;
// app0, app1, otadata, and nvs are isolated by esp_partition.
inline bool begin() {
    State& s = st();
    s.fsReady = LittleFS.begin(true);
    if (!s.fsReady) {
        Serial.println("[OTA] LittleFS mount failed");
        return false;
    }
    if (!LittleFS.exists(STAGING_DIR)) {
        LittleFS.mkdir(STAGING_DIR);
    }
    if (LittleFS.exists(STAGING_TMP_PATH)) {
        LittleFS.remove(STAGING_TMP_PATH);
    }
    Serial.printf("[OTA] LittleFS ready total=%lu used=%lu\n",
                  static_cast<unsigned long>(LittleFS.totalBytes()),
                  static_cast<unsigned long>(LittleFS.usedBytes()));
    return true;
}

inline void hashFileSha256(File& file, char hex[65]) {
    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    mbedtls_sha256_starts(&sha, 0);
    uint8_t buffer[1024];
    while (file.available()) {
        const int got = file.read(buffer, sizeof(buffer));
        if (got <= 0) {
            break;
        }
        mbedtls_sha256_update(&sha, buffer, got);
        yield();
    }
    uint8_t digest[32];
    mbedtls_sha256_finish(&sha, digest);
    mbedtls_sha256_free(&sha);
    for (int i = 0; i < 32; i++) {
        snprintf(hex + 2 * i, 3, "%02x", digest[i]);
    }
}

inline void closePut(bool removeTmp = false) {
    State& s = st();
    if (s.putFile) {
        s.putFile.close();
    }
    s.putTarget = -1;
    s.putSize = 0;
    s.putOffset = 0;
    s.chunksSinceFlush = 0;
    if (removeTmp && s.fsReady && LittleFS.exists(STAGING_TMP_PATH)) {
        LittleFS.remove(STAGING_TMP_PATH);
    }
}

// ---- HTTP handlers (run inside server().handleClient()) ----------------------

inline void handleImage(int target) {
    if (!st().fsReady) {
        server().send(503, "text/plain", "fs_not_ready");
        return;
    }
    File file = LittleFS.open(imagePath(target).c_str(), FILE_READ);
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
    closePut(true);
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
    if (!s.fsReady && !begin()) {
        Serial.println("[OTA] ERR fs_not_ready");
        return;
    }
    if (target < 0 || size == 0 || size > MAX_IMAGE_BYTES) {
        Serial.println("[OTA] ERR bad_target_or_size");
        return;
    }
    closePut(true);
    clearStagedFiles();
    if (!LittleFS.exists(STAGING_DIR) && !LittleFS.mkdir(STAGING_DIR)) {
        Serial.println("[OTA] ERR fs_open");
        return;
    }
    const size_t total = LittleFS.totalBytes();
    const size_t used = LittleFS.usedBytes();
    const size_t freeBytes = total > used ? total - used : 0;
    if (freeBytes < static_cast<size_t>(size) + FS_HEADROOM_BYTES) {
        Serial.println("[OTA] ERR fs_no_space");
        return;
    }
    s.putFile = LittleFS.open(STAGING_TMP_PATH, FILE_WRITE);
    if (!s.putFile) {
        Serial.println("[OTA] ERR fs_open");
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
    if (s.putFile.write(raw, rawLen) != rawLen) {
        Serial.println("[OTA] ERR fs_write");
        closePut(true);
        return;
    }
    if (++s.chunksSinceFlush >= FLUSH_EVERY_CHUNKS) {
        s.putFile.flush();
        s.chunksSinceFlush = 0;
    }
    s.putOffset += rawLen;
    Serial.printf("[OTA] ACK %lu\n", static_cast<unsigned long>(s.putOffset));
}

inline void cmdPutEnd() {
    State& s = st();
    if (s.putTarget < 0 || s.putOffset != s.putSize) {
        Serial.println("[OTA] ERR incomplete");
        closePut(true);
        return;
    }
    const int target = s.putTarget;
    const uint32_t expectedSize = s.putSize;
    closePut(false);
    File file = LittleFS.open(STAGING_TMP_PATH, FILE_READ);
    if (!file || file.size() != expectedSize) {
        if (file) {
            file.close();
        }
        LittleFS.remove(STAGING_TMP_PATH);
        Serial.println("[OTA] ERR reread_size");
        return;
    }
    char hex[65];
    hashFileSha256(file, hex);
    file.close();
    const String finalPath = imagePath(target);
    if (LittleFS.exists(finalPath.c_str())) {
        LittleFS.remove(finalPath.c_str());
    }
    if (!LittleFS.rename(STAGING_TMP_PATH, finalPath.c_str())) {
        LittleFS.remove(STAGING_TMP_PATH);
        Serial.println("[OTA] ERR fs_rename");
        return;
    }
    Serial.printf("[OTA] STAGED target=%s size=%lu sha256=%s\n", TARGETS[target].name,
                  static_cast<unsigned long>(expectedSize), hex);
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
    if (!s.fsReady) {
        Serial.println("[OTA] ERR fs_not_ready");
        return;
    }
    File file = LittleFS.open(imagePath(target).c_str(), FILE_READ);
    if (!file) {
        Serial.println("[OTA] ERR not_staged");
        return;
    }
    const uint32_t size = file.size();
    char hex[65];
    hashFileSha256(file, hex);
    file.close();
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
    size_t freeBytes = 0;
    if (s.fsReady) {
        const size_t total = LittleFS.totalBytes();
        const size_t used = LittleFS.usedBytes();
        freeBytes = total > used ? total - used : 0;
    }
    Serial.printf("[OTA] STATUS armed=%d fs=%d fs_free=%lu put_target=%d put_offset=%lu node_state=%s node_detail=%s\n",
                  s.armed ? 1 : 0, s.fsReady ? 1 : 0, static_cast<unsigned long>(freeBytes), s.putTarget,
                  static_cast<unsigned long>(s.putOffset), s.lastNodeState, s.lastNodeDetail);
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
