#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <ArduinoJson.h>
#include <esp_system.h>
#include <stdio.h>
#include <string.h>
#include "gnss_nmea.h"
// Framework libs used by sanchar_ota.h; listed here so PlatformIO LDF links them.
#include <HTTPClient.h>
#include <Preferences.h>
#include <Update.h>
#include "sanchar_ota.h"

// =====================================================
// NODE 3 - VICTIM DETECTION
// ESP32-WROOM-32
// UDP TELEMETRY SENDER - NODE FIRMWARE UPDATE v0.3 (GNSS)
// =====================================================

namespace Config {

    const char* WIFI_SSID = "UGV_CLUSTER_01";
    const char* WIFI_PASSWORD = "change-me-local";

    const IPAddress LOCAL_IP(192, 168, 11, 13);
    const IPAddress GATEWAY(192, 168, 11, 1);
    const IPAddress SUBNET(255, 255, 255, 0);

    const IPAddress UGV_IP(192, 168, 11, 1);

    constexpr uint8_t NODE_ID = 3;

    constexpr uint16_t LOCAL_UDP_PORT = 4212;
    constexpr uint16_t UGV_UDP_PORT = 5005;
    constexpr uint16_t UGV_OTA_PORT = 8080;

    // OTA release number. Bump on EVERY firmware release; an OTA image
    // is accepted only if its version is greater than this value.
    constexpr uint32_t FW_VERSION = 1;

    constexpr uint32_t SEND_INTERVAL_MS = 1000;
    constexpr uint32_t WIFI_RECONNECT_INTERVAL_MS = 5000;
    constexpr uint32_t UDP_RETRY_INTERVAL_MS = 1000;
    constexpr size_t MAX_UDP_PAYLOAD = 1024;

    // UGV-to-node UTC synchronization is not implemented yet.
    // Keep this value at zero; do not substitute millis() as UTC.
    constexpr uint64_t TX_TIMESTAMP_UTC_MS = 0ULL;
}

namespace GpsConfig {

    constexpr uint32_t UART_BAUD = 9600;
    constexpr int RX_PIN = 16;   // ESP32 RX2 <- NEO-6M TX
    constexpr int TX_PIN = 17;   // ESP32 TX2 -> NEO-6M RX
    constexpr size_t RX_BUFFER_BYTES = 1024;
    constexpr uint32_t FIX_TIMEOUT_MS = 5000;
    constexpr size_t MAX_BYTES_PER_POLL = 128;
    const char* POSITION_SOURCE = "NEO-6M";
}


// =====================================================
// GLOBAL STATE
// =====================================================

WiFiUDP udp;

bool udpReady = false;
bool wifiWasConnected = false;
bool wifiOutageActive = false;

uint32_t sequence = 0;

// tx_attempt: number of local UDP send attempts.
// tx_ok: sequence number, incremented only after local UDP API success.
// tx_fail: local beginPacket/serialize/endPacket failures.
// These counters do NOT prove end-to-end reception by the UGV.
uint32_t txAttemptCount = 0;
uint32_t txFailureCount = 0;

uint32_t wifiDisconnectCount = 0;
uint64_t totalWifiOutageMs = 0;
uint32_t wifiOutageStartMs = 0;

uint32_t lastSendMs = 0;
uint32_t lastReconnectAttemptMs = 0;
uint32_t lastUdpAttemptMs = 0;

char bootId[17] = {0};
char txBuffer[Config::MAX_UDP_PAYLOAD + 1];

GnssNmeaParser gnssParser(GpsConfig::FIX_TIMEOUT_MS);


// =====================================================
// 1. BOOT ID GENERATOR
// =====================================================

void generateBootId() {

    const uint32_t randomHigh = esp_random();
    const uint32_t randomLow = esp_random();

    snprintf(
        bootId,
        sizeof(bootId),
        "%08lX%08lX",
        static_cast<unsigned long>(randomHigh),
        static_cast<unsigned long>(randomLow)
    );

    bootId[16] = '\0';
}


// =====================================================
// 2. DUMMY DATA GENERATOR
// =====================================================

float randomFloat(float minValue, float maxValue) {

    const float normalized =
        static_cast<float>(esp_random()) / 4294967295.0f;

    return minValue + normalized * (maxValue - minValue);
}


// =====================================================
// 3. WIFI INITIALIZATION AND STATE MANAGEMENT
// =====================================================

void beginWiFi() {

    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.setAutoReconnect(true);

    Serial.println();
    Serial.println("[WIFI] Configuring static IP...");

    if (!WiFi.config(
        Config::LOCAL_IP,
        Config::GATEWAY,
        Config::SUBNET
    )) {
        Serial.println("[WIFI][WARNING] Static IP configuration failed");
    }

    Serial.printf(
        "[WIFI] Starting connection to SSID: %s\n",
        Config::WIFI_SSID
    );

    WiFi.begin(
        Config::WIFI_SSID,
        Config::WIFI_PASSWORD
    );

    lastReconnectAttemptMs = millis();
}


void printWiFiConnected() {

    Serial.println();
    Serial.println("[WIFI] Connected to UGV SoftAP");

    Serial.print("[WIFI] Local IP : ");
    Serial.println(WiFi.localIP());

    Serial.print("[WIFI] Gateway  : ");
    Serial.println(WiFi.gatewayIP());

    Serial.print("[WIFI] MAC      : ");
    Serial.println(WiFi.macAddress());

    Serial.printf(
        "[WIFI] RSSI     : %d dBm\n",
        WiFi.RSSI()
    );
}


void handleWiFiState() {

    const uint32_t nowMs = millis();
    const bool connected = (WiFi.status() == WL_CONNECTED);

    if (connected) {

        if (!wifiWasConnected) {

            wifiWasConnected = true;
            lastUdpAttemptMs =
                nowMs - Config::UDP_RETRY_INTERVAL_MS;

            if (wifiOutageActive) {
                totalWifiOutageMs +=
                    static_cast<uint32_t>(nowMs - wifiOutageStartMs);

                wifiOutageActive = false;
            }

            printWiFiConnected();
        }

        return;
    }

    // Detect only the transition from connected to disconnected.
    if (wifiWasConnected) {

        wifiWasConnected = false;
        wifiDisconnectCount++;

        wifiOutageActive = true;
        wifiOutageStartMs = nowMs;

        if (udpReady) {
            udp.stop();
            udpReady = false;
        }

        Serial.printf(
            "[WIFI] Disconnected. Disconnect count: %lu\n",
            static_cast<unsigned long>(wifiDisconnectCount)
        );
    }

    if (udpReady) {
        udp.stop();
        udpReady = false;
    }

    if (
        static_cast<uint32_t>(nowMs - lastReconnectAttemptMs) >=
        Config::WIFI_RECONNECT_INTERVAL_MS
    ) {

        lastReconnectAttemptMs = nowMs;

        Serial.println("[WIFI] Reconnection attempt...");
        WiFi.reconnect();
    }
}


// =====================================================
// 4. UDP INITIALIZATION
// =====================================================

bool startUDP() {

    if (udp.begin(Config::LOCAL_UDP_PORT) != 1) {

        Serial.println("[UDP][ERROR] Local UDP socket initialization failed");
        return false;
    }

    udpReady = true;
    lastSendMs = millis();

    Serial.println("[UDP] Local socket ready");

    Serial.printf(
        "[UDP] Local port : %u\n",
        Config::LOCAL_UDP_PORT
    );

    Serial.printf(
        "[UDP] UGV target : 192.168.11.1:%u\n",
        Config::UGV_UDP_PORT
    );

    return true;
}


// =====================================================
// 4B. GNSS INITIALIZATION, POLLING & DIAGNOSTICS
// =====================================================

void setupGnss() {

    Serial2.setRxBufferSize(GpsConfig::RX_BUFFER_BYTES);
    // ESP32 HardwareSerial::begin signature: (baud, config, rxPin, txPin)
    Serial2.begin(
        GpsConfig::UART_BAUD,
        SERIAL_8N1,
        GpsConfig::RX_PIN,
        GpsConfig::TX_PIN
    );

    Serial.printf(
        "[GPS] UART2 ready: source=%s baud=%lu RX=GPIO%d TX=GPIO%d\n",
        GpsConfig::POSITION_SOURCE,
        static_cast<unsigned long>(GpsConfig::UART_BAUD),
        GpsConfig::RX_PIN,
        GpsConfig::TX_PIN
    );
}


void pollGnss() {

    const uint32_t nowMs = millis();
    size_t readCount = 0;

    while (Serial2.available() > 0 && readCount < GpsConfig::MAX_BYTES_PER_POLL) {
        const int byteRead = Serial2.read();
        if (byteRead < 0) {
            break;
        }
        gnssParser.feed(static_cast<char>(byteRead), nowMs);
        readCount++;
    }
}


void printGnssDiag() {

    const uint32_t nowMs = millis();
    const GnssSnapshot snap = gnssParser.snapshot(nowMs);

    Serial.println("[GPS_DIAG] BEGIN NODE");
    Serial.printf(
        "[GPS_DIAG] source=%s uart2_baud=%lu rx_gpio=%d tx_gpio=%d\n",
        GpsConfig::POSITION_SOURCE,
        static_cast<unsigned long>(GpsConfig::UART_BAUD),
        GpsConfig::RX_PIN,
        GpsConfig::TX_PIN
    );
    Serial.printf(
        "[GPS_DIAG] rx_bytes=%llu nmea_ok=%lu checksum_err=%lu last_sentence_age_ms=%lu\n",
        static_cast<unsigned long long>(snap.rxBytes),
        static_cast<unsigned long>(snap.sentencesOk),
        static_cast<unsigned long>(snap.checksumErrors),
        static_cast<unsigned long>(gnssParser.lastSentenceAgeMs(nowMs))
    );
    Serial.printf(
        "[GPS_DIAG] fix_valid=%s fix_type=%s sats=%d\n",
        snap.fixValid ? "true" : "false",
        snap.fixType,
        snap.satellitesUsed
    );
    if (snap.fixValid) {
        Serial.printf(
            "[GPS_DIAG] lat=%.6f lon=%.6f alt_m=%.1f hdop=%.2f speed_m_s=%.2f course_deg=%.1f utc=%s\n",
            snap.latitudeDeg,
            snap.longitudeDeg,
            snap.altitudeValid ? snap.altitudeM : -1.0f,
            snap.hdopValid ? snap.hdop : -1.0f,
            snap.speedValid ? snap.speedMS : -1.0f,
            snap.courseValid ? snap.courseDeg : -1.0f,
            snap.timestampValid ? snap.positionTimestamp : "N/A"
        );
    }
    if (gnssParser.hasSentence()) {
        Serial.printf("[GPS_DIAG] last_nmea=%s\n", gnssParser.lastRawSentence());
    } else {
        Serial.println("[GPS_DIAG] last_nmea=NONE");
    }
    Serial.println("[GPS_DIAG] END NODE");
}


void pollUsbDiagCommand() {

    static char cmdBuffer[32];
    static size_t cmdLen = 0;

    while (Serial.available() > 0) {
        const int byteRead = Serial.read();
        if (byteRead < 0) {
            break;
        }
        const char ch = static_cast<char>(byteRead);
        if (ch == '\r') {
            continue;
        }
        if (ch == '\n') {
            cmdBuffer[cmdLen] = '\0';
            if (strcmp(cmdBuffer, "GPS_DIAG") == 0) {
                printGnssDiag();
            }
            cmdLen = 0;
            continue;
        }
        if (cmdLen < sizeof(cmdBuffer) - 1) {
            cmdBuffer[cmdLen++] = ch;
        }
    }
}


// =====================================================
// 5. BUILD NODE PAYLOAD
// =====================================================

void buildPayload(
    JsonDocument &doc,
    uint32_t seq,
    uint32_t attemptCount,
    uint32_t failCount,
    const GnssSnapshot &gnssSnap
) {

    doc["v"] = 1;
    doc["node_id"] = Config::NODE_ID;
    doc["boot_id"] = bootId;

    doc["seq"] = seq;
    doc["tx_attempt"] = attemptCount;
    doc["tx_ok"] = seq;
    doc["tx_fail"] = failCount;

    // UTC remains explicitly invalid until a coordinated UGV time-sync
    // protocol is implemented. tx_uptime_ms is monotonic node uptime only.
    doc["tx_ts_utc_ms"] = Config::TX_TIMESTAMP_UTC_MS;
    doc["tx_uptime_ms"] = millis();
    doc["time_sync_valid"] = false;

    // STA-side RSSI is complementary to UGV AP-side RSSI.
    doc["wifi_rssi_dbm"] =
        (WiFi.status() == WL_CONNECTED) ? WiFi.RSSI() : -127;

    // Diagnostic counters help distinguish Wi-Fi outages from UDP loss.
    doc["wifi_disconnect_count"] = wifiDisconnectCount;
    doc["wifi_outage_s_total"] =
        static_cast<uint32_t>(totalWifiOutageMs / 1000ULL);

    JsonObject data = doc["data"].to<JsonObject>();
    JsonObject features = data["features"].to<JsonObject>();
    JsonObject decision = data["decision"].to<JsonObject>();

    // Acoustic and vibration features: retain the existing payload schema and value ranges.
    features["acoustic_rms"] = randomFloat(0.10f, 0.80f);
    features["acoustic_centroid_hz"] = randomFloat(500.0f, 3000.0f);
    features["vibration_rms"] = randomFloat(0.05f, 0.70f);
    features["vibration_dominant_hz"] = randomFloat(15.0f, 80.0f);

    decision["event_class"] = "SCREAM";
    decision["score"] = randomFloat(0.70f, 0.95f);

    JsonObject gnss = data["gnss"].to<JsonObject>();
    GnssNmeaParser::writeJsonFields(
        gnss,
        gnssSnap,
        GpsConfig::POSITION_SOURCE
    );
}


// =====================================================
// 6. SEND UDP TELEMETRY
// =====================================================

void sendTelemetry() {

    if (WiFi.status() != WL_CONNECTED || !udpReady) {
        return;
    }

    txAttemptCount++;

    const uint32_t nextSequence = sequence + 1;
    const GnssSnapshot gnssSnap = gnssParser.snapshot(millis());

    JsonDocument doc;

    buildPayload(
        doc,
        nextSequence,
        txAttemptCount,
        txFailureCount,
        gnssSnap
    );

    // Enforce the same maximum UDP payload size as the UGV receiver.
    const size_t requiredBytes = measureJson(doc);

    if (
        requiredBytes == 0 ||
        requiredBytes > Config::MAX_UDP_PAYLOAD
    ) {
        txFailureCount++;

        Serial.printf(
            "[UDP TX][ERROR] Payload too large/empty: %u bytes (limit=%u)\n",
            static_cast<unsigned>(requiredBytes),
            static_cast<unsigned>(Config::MAX_UDP_PAYLOAD)
        );

        return;
    }

    const size_t serializedBytes =
        serializeJson(doc, txBuffer, sizeof(txBuffer));

    if (serializedBytes != requiredBytes) {
        txFailureCount++;

        Serial.println(
            "[UDP TX][ERROR] JSON serialization length mismatch"
        );

        return;
    }

    if (
        udp.beginPacket(
            Config::UGV_IP,
            Config::UGV_UDP_PORT
        ) != 1
    ) {
        txFailureCount++;

        Serial.println("[UDP TX][ERROR] beginPacket failed");
        return;
    }

    const size_t writtenBytes =
        udp.write(
            reinterpret_cast<const uint8_t*>(txBuffer),
            serializedBytes
        );

    const int result = udp.endPacket();

    if (
        writtenBytes != serializedBytes ||
        result != 1
    ) {
        txFailureCount++;

        Serial.printf(
            "[UDP TX][ERROR] Send failed. written=%u expected=%u result=%d failures=%lu\n",
            static_cast<unsigned>(writtenBytes),
            static_cast<unsigned>(serializedBytes),
            result,
            static_cast<unsigned long>(txFailureCount)
        );

        return;
    }

    // Sequence advances only after local UDP API success.
    // This is not an application-level ACK from the UGV.
    sequence = nextSequence;

    if (gnssSnap.fixValid) {
        Serial.printf(
            "[UDP TX] Node=%u | Seq=%lu | Attempt=%lu | Bytes=%u | TX_OK=%lu | TX_FAIL=%lu | RSSI=%d dBm | GPS=%s(%dsat,%.6f,%.6f)\n",
            Config::NODE_ID,
            static_cast<unsigned long>(sequence),
            static_cast<unsigned long>(txAttemptCount),
            static_cast<unsigned>(serializedBytes),
            static_cast<unsigned long>(sequence),
            static_cast<unsigned long>(txFailureCount),
            WiFi.RSSI(),
            gnssSnap.fixType,
            gnssSnap.satellitesUsed,
            gnssSnap.latitudeDeg,
            gnssSnap.longitudeDeg
        );
    } else {
        Serial.printf(
            "[UDP TX] Node=%u | Seq=%lu | Attempt=%lu | Bytes=%u | TX_OK=%lu | TX_FAIL=%lu | RSSI=%d dBm | GPS=NO_FIX(sat=%d,rx=%lluB)\n",
            Config::NODE_ID,
            static_cast<unsigned long>(sequence),
            static_cast<unsigned long>(txAttemptCount),
            static_cast<unsigned>(serializedBytes),
            static_cast<unsigned long>(sequence),
            static_cast<unsigned long>(txFailureCount),
            WiFi.RSSI(),
            gnssSnap.satellitesUsed,
            static_cast<unsigned long long>(gnssSnap.rxBytes)
        );
    }
}


// =====================================================
// 6b. OTA FIRMWARE UPDATE (UGV-triggered, HTTP pull)
// =====================================================
// UGV sends "OTA_CMD {json}" to this node's UDP port. The node verifies the
// HMAC manifest, downloads the signed image from the UGV and reboots into it.
// Compiled out when firmware/common/ota/ota_key.h is missing.
// See OTA_PLAN.md and the dashboard Referensi tab.

void otaReport(const char* state, const char* detail) {
#if SANCHAR_OTA_ENABLED
    SanchOta::reportStatus("192.168.11.1", Config::UGV_OTA_PORT, Config::NODE_ID, state, detail);
#else
    (void)state;
    (void)detail;
#endif
}

void pollOtaCommand() {
#if SANCHAR_OTA_ENABLED
    if (!udpReady || udp.parsePacket() <= 0) {
        return;
    }
    char buffer[384];
    const int bytesRead = udp.read(buffer, sizeof(buffer) - 1);
    if (bytesRead <= 8) {
        return;
    }
    buffer[bytesRead] = '\0';
    if (strncmp(buffer, "OTA_CMD ", 8) != 0) {
        return;
    }
    if (udp.remoteIP() != Config::UGV_IP) {
        Serial.println("[OTA] Rejected: sender is not the UGV");
        return;
    }

    JsonDocument doc;
    if (deserializeJson(doc, buffer + 8) != DeserializationError::Ok) {
        otaReport("reject", "bad_json");
        return;
    }
    const char* target = doc["t"] | "";
    const uint32_t version = doc["v"] | 0U;
    const uint32_t size = doc["s"] | 0U;
    const char* sha256Hex = doc["h"] | "";
    const char* macHex = doc["m"] | "";

    char expectedTarget[8];
    snprintf(expectedTarget, sizeof(expectedTarget), "node%u", Config::NODE_ID);

    const char* rejection = nullptr;
    if (strcmp(target, expectedTarget) != 0) {
        rejection = "wrong_target";
    } else if (version <= Config::FW_VERSION) {
        rejection = "not_newer";
    } else if (size == 0U || strlen(sha256Hex) != 64U || strlen(macHex) != 64U) {
        rejection = "bad_manifest";
    } else if (!SanchOta::verifyManifest(target, version, size, sha256Hex, macHex)) {
        rejection = "bad_signature";
    }
    if (rejection != nullptr) {
        Serial.printf("[OTA] Rejected: %s\n", rejection);
        otaReport("reject", rejection);
        return;
    }

    Serial.printf("[OTA] Accepted v%lu (%lu bytes), downloading\n",
                  static_cast<unsigned long>(version), static_cast<unsigned long>(size));
    otaReport("start", "download");

    char url[96];
    snprintf(url, sizeof(url), "http://192.168.11.1:%u/ota/%s.bin", Config::UGV_OTA_PORT, expectedTarget);
    char error[32];
    if (!SanchOta::pullFirmware(url, size, sha256Hex, error, sizeof(error))) {
        Serial.printf("[OTA] FAILED: %s (old firmware kept)\n", error);
        otaReport("fail", error);
        return;
    }
    SanchOta::markPending();
    Serial.println("[OTA] Image written and verified. Rebooting.");
    otaReport("ok", "rebooting");
    delay(300);
    ESP.restart();
#endif
}


// =====================================================
// 7. SETUP
// =====================================================

void setup() {

    Serial.begin(115200);
    delay(500);

    Serial.println();
    Serial.println("========================================");
    Serial.println("NODE 3 - VICTIM DETECTION UDP TELEMETRY SENDER");
    Serial.println("Firmware version: NODE-FW-0.3-GNSS");
    Serial.println("========================================");

    SanchOta::bootCheck();
    generateBootId();

    Serial.printf("[BOOT] Boot ID: %s\n", bootId);
    Serial.printf("[BOOT] Node ID: %u\n", Config::NODE_ID);
    Serial.printf("[BOOT] OTA fw_version=%lu enabled=%d\n",
                  static_cast<unsigned long>(Config::FW_VERSION), SANCHAR_OTA_ENABLED);

    setupGnss();
    beginWiFi();
}


// =====================================================
// 8. MAIN LOOP
// =====================================================

void loop() {

    pollGnss();
    pollUsbDiagCommand();
    handleWiFiState();
    pollOtaCommand();
    SanchOta::tick(WiFi.status() == WL_CONNECTED && sequence >= 5);

    const uint32_t nowMs = millis();

    // Start or restore the UDP socket after Wi-Fi association.
    if (
        WiFi.status() == WL_CONNECTED &&
        !udpReady &&
        static_cast<uint32_t>(nowMs - lastUdpAttemptMs) >=
            Config::UDP_RETRY_INTERVAL_MS
    ) {

        lastUdpAttemptMs = nowMs;
        startUDP();
    }

    // Periodic telemetry.
    if (
        udpReady &&
        WiFi.status() == WL_CONNECTED &&
        static_cast<uint32_t>(nowMs - lastSendMs) >=
            Config::SEND_INTERVAL_MS
    ) {

        lastSendMs = nowMs;
        sendTelemetry();
    }

    delay(1);
}
