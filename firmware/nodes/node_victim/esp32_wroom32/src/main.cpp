#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <ArduinoJson.h>
#include <esp_system.h>
#include <stdio.h>

// =====================================================
// NODE 3 - VICTIM DETECTION
// ESP32-WROOM-32
// UDP TELEMETRY SENDER - NODE FIRMWARE UPDATE v0.2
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

    constexpr uint32_t SEND_INTERVAL_MS = 1000;
    constexpr uint32_t WIFI_RECONNECT_INTERVAL_MS = 5000;
    constexpr uint32_t UDP_RETRY_INTERVAL_MS = 1000;
    constexpr size_t MAX_UDP_PAYLOAD = 512;

    // UGV-to-node UTC synchronization is not implemented yet.
    // Keep this value at zero; do not substitute millis() as UTC.
    constexpr uint64_t TX_TIMESTAMP_UTC_MS = 0ULL;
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
// 5. BUILD NODE PAYLOAD
// =====================================================

void buildPayload(
    JsonDocument &doc,
    uint32_t seq,
    uint32_t attemptCount,
    uint32_t failCount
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

    JsonDocument doc;

    buildPayload(
        doc,
        nextSequence,
        txAttemptCount,
        txFailureCount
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

    Serial.printf(
        "[UDP TX] Node=%u | Seq=%lu | Attempt=%lu | Bytes=%u | TX_OK=%lu | TX_FAIL=%lu | RSSI=%d dBm\n",
        Config::NODE_ID,
        static_cast<unsigned long>(sequence),
        static_cast<unsigned long>(txAttemptCount),
        static_cast<unsigned>(serializedBytes),
        static_cast<unsigned long>(sequence),
        static_cast<unsigned long>(txFailureCount),
        WiFi.RSSI()
    );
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
    Serial.println("Firmware version: NODE-FW-0.2");
    Serial.println("========================================");

    generateBootId();

    Serial.printf("[BOOT] Boot ID: %s\n", bootId);
    Serial.printf("[BOOT] Node ID: %u\n", Config::NODE_ID);

    beginWiFi();
}


// =====================================================
// 8. MAIN LOOP
// =====================================================

void loop() {

    handleWiFiState();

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
