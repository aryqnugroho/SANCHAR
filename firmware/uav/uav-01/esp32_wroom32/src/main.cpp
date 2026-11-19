#include <Arduino.h>
#include <ArduinoJson.h>
#include <esp_system.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

// =====================================================
// UAV-01 - SIK RADIO TELEMETRY RECEIVER (RX-ONLY, NO WIFI)
// ESP32 DEVKIT V1 (esp32dev)
// Stage 2: UGV -> UAV Communication Link & QoS Monitor
// =====================================================

// =====================================================
// 1. CONFIGURATION
// =====================================================

namespace Config {

    const char* UAV_ID = "UAV-01";
    constexpr uint32_t USB_SERIAL_BAUD = 115200;

    // UART2 connected to Holybro SiK Telemetry Radio 433 MHz
    // Cross-wiring: ESP GPIO17 (TX) -> SiK RX | ESP GPIO18 (RX) -> SiK TX
    constexpr uint32_t SIK_UART_BAUD = 57600;
    constexpr int SIK_TX_PIN = 17;
    constexpr int SIK_RX_PIN = 18;
    constexpr int SIK_ALT_RX_PIN = 16; // ESP32 DevKit V1 silkscreen RX2 (next to TX2/GPIO17)
    constexpr uint32_t SIK_RX_AUTOSWITCH_MS = 3500;
    constexpr size_t SIK_RX_BUFFER_BYTES = 4096;
    constexpr size_t SIK_TX_BUFFER_BYTES = 512;
    constexpr size_t SIK_MAX_FRAME_LEN = 832;

    constexpr uint32_t SEQUENCE_WINDOW = 32;
    // Allow brief ATI7 RF-RSSI poll pauses on UGV (~2.6 s) without false link loss.
    constexpr uint32_t LINK_DEGRADED_MS = 4500;
    constexpr uint32_t LINK_LOST_MS = 9000;
    constexpr uint32_t STATUS_INTERVAL_MS = 2000;

    constexpr size_t NODE_COUNT = 3;

    // Holybro SiK Telemetry Radio 433 MHz (S0..S15 profile)
    constexpr uint8_t FORMAT_VER = 26;
    constexpr uint8_t SERIAL_SPEED_PARAM = 57;
    constexpr uint16_t AIR_SPEED_KBPS = 64;
    constexpr uint8_t NET_ID = 80;
    constexpr uint8_t TX_POWER_DBM = 20;
    constexpr bool ECC_ENABLED = true;
    constexpr uint8_t MAVLINK_MODE = 0;
    constexpr bool OPPRESEND_ENABLED = true;
    constexpr uint32_t MIN_FREQ_KHZ = 433050;
    constexpr uint32_t MAX_FREQ_KHZ = 434800;
    constexpr uint8_t NUM_CHANNELS = 20;
    constexpr uint8_t DUTY_CYCLE_PCT = 100;
    constexpr uint8_t LBT_RSSI = 0;
    constexpr bool MANCHESTER_ENABLED = false;
    constexpr bool RTSCTS_ENABLED = false;
    constexpr uint8_t MAX_WINDOW_MS = 131;
}


// =====================================================
// 2. SEQUENCE TRACKER (SLIDING 32-BIT WINDOW)
// =====================================================

class SequenceTracker {

public:

    enum class Result {
        FIRST,
        IN_ORDER,
        OUT_OF_ORDER_NEW,
        DUPLICATE,
        OUTSIDE_WINDOW
    };

private:

    bool initialized = false;
    uint32_t firstSeq = 0;
    uint32_t highestSeqValue = 0;
    uint32_t bitmap = 0;

    uint64_t uniqueCount = 0;
    uint64_t duplicateCount = 0;
    uint64_t outOfOrderCount = 0;
    uint64_t outsideWindowCount = 0;

public:

    void reset() {
        initialized = false;
        firstSeq = 0;
        highestSeqValue = 0;
        bitmap = 0;
        uniqueCount = 0;
        duplicateCount = 0;
        outOfOrderCount = 0;
        outsideWindowCount = 0;
    }

    Result observe(uint32_t seq) {
        if (!initialized) {
            initialized = true;
            firstSeq = seq;
            highestSeqValue = seq;
            bitmap = 1U;
            uniqueCount++;
            return Result::FIRST;
        }

        if (seq > highestSeqValue) {
            const uint32_t delta = seq - highestSeqValue;
            if (delta >= Config::SEQUENCE_WINDOW) {
                bitmap = 1U;
            } else {
                bitmap = (bitmap << delta) | 1U;
            }
            highestSeqValue = seq;
            uniqueCount++;
            return Result::IN_ORDER;
        }

        const uint32_t age = highestSeqValue - seq;
        if (age >= Config::SEQUENCE_WINDOW) {
            outsideWindowCount++;
            return Result::OUTSIDE_WINDOW;
        }

        const uint32_t mask = (1UL << age);
        if ((bitmap & mask) != 0U) {
            duplicateCount++;
            return Result::DUPLICATE;
        }

        bitmap |= mask;
        if (seq < firstSeq) {
            firstSeq = seq;
        }
        uniqueCount++;
        outOfOrderCount++;
        return Result::OUT_OF_ORDER_NEW;
    }

    uint32_t firstSequence() const { return firstSeq; }
    uint32_t highestSeq() const { return highestSeqValue; }

    uint64_t expectedPackets() const {
        if (!initialized) {
            return 0;
        }
        return static_cast<uint64_t>(highestSeqValue - firstSeq) + 1ULL;
    }

    uint64_t uniqueRx() const { return uniqueCount; }
    uint64_t duplicates() const { return duplicateCount; }
    uint64_t outOfOrder() const { return outOfOrderCount; }
    uint64_t outsideWindow() const { return outsideWindowCount; }

    uint64_t missing() const {
        const uint64_t expected = expectedPackets();
        return (expected >= uniqueCount) ? (expected - uniqueCount) : 0ULL;
    }
};


// =====================================================
// 3. STATE & QOS STRUCTURES
// =====================================================

struct QosSnapshot {
    float pdrPct = 0.0f;
    float plrPct = 0.0f;
    float throughputBps = 0.0f;
    float iatMs = 0.0f;
    float iatJitterMs = 0.0f;
    bool iatValid = false;
    bool iatJitterValid = false;
};

struct SiKSessionState {
    SequenceTracker sequence;
    bool hasUgvBootId = false;
    char ugvBootId[17] = {0};
    char ugvId[24] = "UGV-01";
    uint32_t sessionIndex = 0;

    uint64_t totalValidFrames = 0;
    uint64_t uniqueFrameBytes = 0;
    uint64_t uniquePayloadBytes = 0;

    bool hasFirstValid = false;
    uint32_t firstValidRxMs = 0;
    bool hasLastUnique = false;
    uint32_t lastUniqueRxMs = 0;
    bool hasPreviousIat = false;
    float previousIatMs = 0.0f;

    void startNewSession(const char* newUgvBootId, const char* newUgvId) {
        strncpy(ugvBootId, newUgvBootId, sizeof(ugvBootId) - 1);
        ugvBootId[sizeof(ugvBootId) - 1] = '\0';
        if (newUgvId != nullptr && newUgvId[0] != '\0') {
            strncpy(ugvId, newUgvId, sizeof(ugvId) - 1);
            ugvId[sizeof(ugvId) - 1] = '\0';
        }
        hasUgvBootId = true;
        sessionIndex++;
        sequence.reset();
        totalValidFrames = 0;
        uniqueFrameBytes = 0;
        uniquePayloadBytes = 0;
        hasFirstValid = false;
        firstValidRxMs = 0;
        hasLastUnique = false;
        lastUniqueRxMs = 0;
        hasPreviousIat = false;
        previousIatMs = 0.0f;
    }
};

struct NodeMirrorState {
    uint8_t nodeId = 0;
    const char* defaultName = "";
    bool hasData = false;
    char bootId[17] = {0};
    uint32_t latestNodeSeq = 0;
    uint32_t stateVersion = 0;
    uint32_t lastUavRxMs = 0;
    uint32_t nodeAgeAtUgvMs = 0;
    char linkState[20] = "UNKNOWN";
    char dataState[20] = "UNAVAILABLE";
    bool rssiValid = false;
    int rssiDbm = -127;
    float nodePdrPct = 0.0f;
    float nodeThroughputBps = 0.0f;
    char decisionClass[32] = {0};
    float decisionScore = 0.0f;
};

char uavBootId[17] = {0};
SiKSessionState sikSession;
NodeMirrorState nodeMirrors[Config::NODE_COUNT] = {
    {1, "SHM"},
    {2, "STABILITY"},
    {3, "VICTIM"}
};

bool hasEverReceivedValid = false;
uint32_t lastValidRxMs = 0;
uint32_t lastStatusEmitMs = 0;
int activeSikRxPin = Config::SIK_RX_PIN;
uint32_t lastRxPinSwitchMs = 0;

uint64_t totalRxLines = 0;
uint64_t totalRxBytes = 0;
uint32_t lastAnyByteRxMs = 0;
uint64_t totalCrcErrors = 0;
uint64_t totalFramingErrors = 0;
uint64_t totalJsonErrors = 0;
uint64_t totalSchemaErrors = 0;

int lastZoneId = -1;
int lastConnectedMask = -1;
int lastUsableMask = -1;
int lastBufMask = -1;
bool lastSdReadyValid = false;
bool lastSdReady = false;

bool lastSikRssiValid = false;
bool lastSikUgvRssiValid = false;
float lastSikUavRssiDbm = 0.0f;
float lastSikUgvRssiDbm = 0.0f;
bool lastSikUavNoiseValid = false;
bool lastSikUgvNoiseValid = false;
float lastSikUavNoiseDbm = 0.0f;
float lastSikUgvNoiseDbm = 0.0f;
bool lastSikSnrValid = false;
float lastSikSnrDb = 0.0f;

char rxLineBuffer[Config::SIK_MAX_FRAME_LEN + 1];
size_t rxLineLen = 0;
bool rxLineOverflowed = false;


// =====================================================
// 4. BOOT ID, CRC-32 & VALIDATION HELPERS
// =====================================================

void generateUavBootId() {
    const uint32_t high = esp_random();
    const uint32_t low = esp_random();
    snprintf(
        uavBootId,
        sizeof(uavBootId),
        "%08lX%08lX",
        static_cast<unsigned long>(high),
        static_cast<unsigned long>(low)
    );
    uavBootId[16] = '\0';
}


uint32_t computeCrc32(const uint8_t* data, size_t length) {
    uint32_t crc = 0xFFFFFFFFUL;
    for (size_t i = 0; i < length; i++) {
        crc ^= static_cast<uint32_t>(data[i]);
        for (int bit = 0; bit < 8; bit++) {
            const uint32_t mask = -(crc & 1UL);
            crc = (crc >> 1) ^ (0xEDB88320UL & mask);
        }
    }
    return ~crc;
}


bool isValidHexBootId(const char* value) {
    if (value == nullptr || strlen(value) != 16) {
        return false;
    }
    for (int i = 0; i < 16; i++) {
        const char c = value[i];
        const bool ok =
            (c >= '0' && c <= '9') ||
            (c >= 'A' && c <= 'F') ||
            (c >= 'a' && c <= 'f');
        if (!ok) {
            return false;
        }
    }
    return true;
}


bool parseHexUint32(const char* text, size_t len, uint32_t& outValue) {
    if (text == nullptr || len != 8) {
        return false;
    }
    uint32_t val = 0;
    for (size_t i = 0; i < 8; i++) {
        const char c = text[i];
        uint32_t nibble = 0;
        if (c >= '0' && c <= '9') {
            nibble = static_cast<uint32_t>(c - '0');
        } else if (c >= 'A' && c <= 'F') {
            nibble = static_cast<uint32_t>(c - 'A' + 10);
        } else if (c >= 'a' && c <= 'f') {
            nibble = static_cast<uint32_t>(c - 'a' + 10);
        } else {
            return false;
        }
        val = (val << 4) | nibble;
    }
    outValue = val;
    return true;
}


const char* getLinkState(uint32_t nowMs) {
    if (!hasEverReceivedValid) {
        return "WAITING";
    }
    const uint32_t ageMs = static_cast<uint32_t>(nowMs - lastValidRxMs);
    if (ageMs < Config::LINK_DEGRADED_MS) {
        return "CONNECTED";
    }
    if (ageMs < Config::LINK_LOST_MS) {
        return "DEGRADED";
    }
    return "DISCONNECTED";
}


uint8_t getReceivedNodesMask() {
    uint8_t mask = 0;
    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        if (nodeMirrors[i].hasData) {
            mask |= static_cast<uint8_t>(1U << i);
        }
    }
    return mask;
}


int findNodeIndexById(int nodeId) {
    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        if (nodeMirrors[i].nodeId == nodeId) {
            return static_cast<int>(i);
        }
    }
    return -1;
}


// =====================================================
// 5. QOS CALCULATION ENGINE
// =====================================================

QosSnapshot calculateSiKQos(
    SiKSessionState& session,
    uint32_t nowMs,
    bool isUniqueFrame
) {
    QosSnapshot qos;

    const uint64_t expected = session.sequence.expectedPackets();
    const uint64_t unique = session.sequence.uniqueRx();

    if (expected > 0) {
        qos.pdrPct = (static_cast<float>(unique) / static_cast<float>(expected)) * 100.0f;
        if (qos.pdrPct > 100.0f) {
            qos.pdrPct = 100.0f;
        }
        qos.plrPct = 100.0f - qos.pdrPct;
    }

    if (session.hasFirstValid) {
        const uint32_t elapsedMs = static_cast<uint32_t>(nowMs - session.firstValidRxMs);
        if (elapsedMs > 0) {
            qos.throughputBps =
                (static_cast<float>(session.uniqueFrameBytes) * 8.0f * 1000.0f) /
                static_cast<float>(elapsedMs);
        }
    }

    if (isUniqueFrame) {
        if (session.hasLastUnique) {
            qos.iatMs = static_cast<float>(static_cast<uint32_t>(nowMs - session.lastUniqueRxMs));
            qos.iatValid = true;

            if (session.hasPreviousIat) {
                qos.iatJitterMs = fabsf(qos.iatMs - session.previousIatMs);
                qos.iatJitterValid = true;
            }

            session.previousIatMs = qos.iatMs;
            session.hasPreviousIat = true;
        }

        session.lastUniqueRxMs = nowMs;
        session.hasLastUnique = true;
    }

    return qos;
}


QosSnapshot getCurrentSiKQos(uint32_t nowMs) {
    return calculateSiKQos(sikSession, nowMs, false);
}


// =====================================================
// 6. SERIAL JSON EMITTERS (USB UART 115200)
// =====================================================

// Attach cached SiK RF RSSI, noise, and SNR fields to a UAV JSON record.
void appendSikRssiFields(JsonDocument& target) {
    target["sik_rssi_valid"] = lastSikRssiValid || lastSikUgvRssiValid;
    if (lastSikRssiValid) {
        target["sik_rssi_dbm"] = roundf(lastSikUavRssiDbm * 10.0f) / 10.0f;
    } else {
        target["sik_rssi_dbm"] = nullptr;
    }
    if (lastSikUgvRssiValid) {
        target["sik_ugv_rssi_dbm"] = roundf(lastSikUgvRssiDbm * 10.0f) / 10.0f;
    } else {
        target["sik_ugv_rssi_dbm"] = nullptr;
    }
    if (lastSikUavNoiseValid) {
        target["sik_noise_dbm"] = roundf(lastSikUavNoiseDbm * 10.0f) / 10.0f;
    } else {
        target["sik_noise_dbm"] = nullptr;
    }
    if (lastSikUgvNoiseValid) {
        target["sik_ugv_noise_dbm"] = roundf(lastSikUgvNoiseDbm * 10.0f) / 10.0f;
    } else {
        target["sik_ugv_noise_dbm"] = nullptr;
    }
    if (lastSikSnrValid) {
        target["sik_snr_db"] = roundf(lastSikSnrDb * 10.0f) / 10.0f;
    } else {
        target["sik_snr_db"] = nullptr;
    }
}


void emitUavRecord(JsonDocument& record) {
    String json;
    json.reserve(1024);
    serializeJson(record, json);
    Serial.print("UAV_JSON:");
    Serial.println(json);
}


void emitUavReady() {
    JsonDocument record;
    record["record_type"] = "uav_ready";
    record["uav_id"] = Config::UAV_ID;
    record["uav_boot_id"] = uavBootId;
    record["rx_uptime_ms"] = millis();
    record["mode"] = "RX_ONLY";
    record["wifi_enabled"] = false;
    record["sik_baud"] = Config::SIK_UART_BAUD;
    record["sik_tx_gpio"] = Config::SIK_TX_PIN;
    record["sik_rx_gpio"] = activeSikRxPin;
    record["sik_netid"] = Config::NET_ID;
    record["sik_air_speed_kbps"] = Config::AIR_SPEED_KBPS;
    record["sik_tx_power_dbm"] = Config::TX_POWER_DBM;
    record["sik_ecc"] = Config::ECC_ENABLED;
    record["sik_mavlink"] = Config::MAVLINK_MODE;
    record["sik_oppresend"] = Config::OPPRESEND_ENABLED;
    record["sik_rtscts"] = Config::RTSCTS_ENABLED;
    record["sik_min_freq_khz"] = Config::MIN_FREQ_KHZ;
    record["sik_max_freq_khz"] = Config::MAX_FREQ_KHZ;
    record["sik_num_channels"] = Config::NUM_CHANNELS;
    record["sik_max_window_ms"] = Config::MAX_WINDOW_MS;
    record["link_state"] = "WAITING";
    emitUavRecord(record);
}


void emitErrorFrameRecord(
    const char* status,
    const char* crcHex,
    int frameBytes,
    int payloadBytes,
    uint32_t nowMs
) {
    const QosSnapshot qos = getCurrentSiKQos(nowMs);
    JsonDocument record;
    record["record_type"] = "sik_rx";
    record["uav_id"] = Config::UAV_ID;
    record["uav_boot_id"] = uavBootId;
    record["rx_uptime_ms"] = nowMs;
    record["ugv_id"] = sikSession.hasUgvBootId ? sikSession.ugvId : nullptr;
    record["ugv_boot_id"] = sikSession.hasUgvBootId ? sikSession.ugvBootId : nullptr;
    record["sik_seq"] = 0;
    record["frame_type"] = "UNKNOWN";
    record["status"] = status;
    record["crc_ok"] = false;
    record["crc32_hex"] = (crcHex != nullptr) ? crcHex : "";
    record["frame_bytes"] = frameBytes;
    record["payload_bytes"] = payloadBytes;
    record["link_state"] = getLinkState(nowMs);
    record["session_index"] = sikSession.sessionIndex;
    record["session_changed"] = false;
    record["first_seq"] = sikSession.sequence.firstSequence();
    record["highest_seq"] = sikSession.sequence.highestSeq();
    record["expected_rx_window"] = sikSession.sequence.expectedPackets();
    record["unique_rx"] = sikSession.sequence.uniqueRx();
    record["duplicate_rx"] = sikSession.sequence.duplicates();
    record["out_of_order_rx"] = sikSession.sequence.outOfOrder();
    record["outside_window_rx"] = sikSession.sequence.outsideWindow();
    record["missing_est"] = sikSession.sequence.missing();
    record["crc_errors"] = totalCrcErrors;
    record["framing_errors"] = totalFramingErrors;
    record["json_errors"] = totalJsonErrors;
    record["schema_errors"] = totalSchemaErrors;
    record["pdr_est_pct"] = qos.pdrPct;
    record["plr_est_pct"] = qos.plrPct;
    record["throughput_bps"] = qos.throughputBps;
    record["iat_ms"] = nullptr;
    record["iat_jitter_ms"] = nullptr;
    record["owd_ms"] = nullptr;
    emitUavRecord(record);
}


void emitUavStatus(uint32_t nowMs) {
    const QosSnapshot qos = getCurrentSiKQos(nowMs);
    const char* linkState = getLinkState(nowMs);

    JsonDocument record;
    record["record_type"] = "uav_status";
    record["uav_id"] = Config::UAV_ID;
    record["uav_boot_id"] = uavBootId;
    record["rx_uptime_ms"] = nowMs;
    record["mode"] = "RX_ONLY";
    record["wifi_enabled"] = false;
    record["link_state"] = linkState;
    if (hasEverReceivedValid) {
        record["last_rx_age_ms"] = static_cast<uint32_t>(nowMs - lastValidRxMs);
    } else {
        record["last_rx_age_ms"] = nullptr;
    }

    record["ugv_id"] = sikSession.hasUgvBootId ? sikSession.ugvId : nullptr;
    record["ugv_boot_id"] = sikSession.hasUgvBootId ? sikSession.ugvBootId : nullptr;
    record["session_index"] = sikSession.sessionIndex;

    record["sik_baud"] = Config::SIK_UART_BAUD;
    record["sik_tx_gpio"] = Config::SIK_TX_PIN;
    record["sik_rx_gpio"] = activeSikRxPin;
    record["sik_netid"] = Config::NET_ID;
    record["sik_air_speed_kbps"] = Config::AIR_SPEED_KBPS;
    record["sik_tx_power_dbm"] = Config::TX_POWER_DBM;
    record["sik_ecc"] = Config::ECC_ENABLED;
    record["sik_mavlink"] = Config::MAVLINK_MODE;
    record["sik_oppresend"] = Config::OPPRESEND_ENABLED;
    record["sik_rtscts"] = Config::RTSCTS_ENABLED;

    record["first_seq"] = sikSession.sequence.firstSequence();
    record["highest_seq"] = sikSession.sequence.highestSeq();
    record["expected_rx_window"] = sikSession.sequence.expectedPackets();
    record["unique_rx"] = sikSession.sequence.uniqueRx();
    record["duplicate_rx"] = sikSession.sequence.duplicates();
    record["out_of_order_rx"] = sikSession.sequence.outOfOrder();
    record["outside_window_rx"] = sikSession.sequence.outsideWindow();
    record["missing_est"] = sikSession.sequence.missing();
    record["pdr_est_pct"] = qos.pdrPct;
    record["plr_est_pct"] = qos.plrPct;
    record["throughput_bps"] = qos.throughputBps;

    record["crc_errors"] = totalCrcErrors;
    record["framing_errors"] = totalFramingErrors;
    record["json_errors"] = totalJsonErrors;
    record["schema_errors"] = totalSchemaErrors;
    record["raw_rx_bytes"] = totalRxBytes;
    record["rx_buf_pending"] = rxLineLen;
    record["rx_overflow_active"] = rxLineOverflowed;

    record["zone_id"] = lastZoneId;
    record["connected_mask"] = lastConnectedMask;
    record["usable_mask"] = lastUsableMask;
    record["buf_mask"] = lastBufMask;
    if (lastSdReadyValid) {
        record["sd_ready"] = lastSdReady;
    } else {
        record["sd_ready"] = nullptr;
    }
    appendSikRssiFields(record);
    record["received_nodes_mask"] = getReceivedNodesMask();

    JsonArray nodes = record["nodes"].to<JsonArray>();
    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        const NodeMirrorState& m = nodeMirrors[i];
        JsonObject n = nodes.add<JsonObject>();
        n["node_id"] = m.nodeId;
        n["node_name"] = m.defaultName;
        n["has_data"] = m.hasData;
        if (m.hasData) {
            n["boot_id"] = m.bootId;
            n["latest_seq"] = m.latestNodeSeq;
            n["state_version"] = m.stateVersion;
            n["link_state"] = m.linkState;
            n["data_state"] = m.dataState;
            n["uav_rx_age_ms"] = static_cast<uint32_t>(nowMs - m.lastUavRxMs);
            if (m.rssiValid) {
                n["rssi_dbm"] = m.rssiDbm;
            } else {
                n["rssi_dbm"] = nullptr;
            }
            n["node_pdr_pct"] = m.nodePdrPct;
            n["node_thr_bps"] = m.nodeThroughputBps;
            n["decision_class"] = m.decisionClass;
            n["decision_score"] = m.decisionScore;
        } else {
            n["boot_id"] = nullptr;
            n["latest_seq"] = 0;
            n["state_version"] = 0;
            n["link_state"] = "UNKNOWN";
            n["data_state"] = "UNAVAILABLE";
            n["uav_rx_age_ms"] = nullptr;
            n["rssi_dbm"] = nullptr;
        }
    }

    emitUavRecord(record);
}


// =====================================================
// 7. FRAME DECODER & PROCESSOR
// =====================================================

void processSiKLine(const char* rawLine, size_t lineLen) {
    if (lineLen == 0) {
        return;
    }

    // Ignore stray AT probe tokens if an escape guard was interrupted on the RF peer.
    if (strcmp(rawLine, "+++") == 0 ||
        strcmp(rawLine, "ATO") == 0 ||
        strcmp(rawLine, "ATI7") == 0 ||
        strcmp(rawLine, "OK") == 0) {
        return;
    }

    totalRxLines++;
    const uint32_t nowMs = millis();

    const char* start = strstr(rawLine, "@SIK|");
    if (start == nullptr) {
        totalFramingErrors++;
        Serial.printf("[SIK][FRAMING_ERROR] Missing @SIK| sentinel (%lu bytes)\n",
            static_cast<unsigned long>(lineLen));
        emitErrorFrameRecord("FRAMING_ERROR", "", static_cast<int>(lineLen), 0, nowMs);
        return;
    }

    const char* crcStart = start + 5;
    if (strlen(crcStart) < 10 || crcStart[8] != '|') {
        totalFramingErrors++;
        Serial.println("[SIK][FRAMING_ERROR] Malformed CRC delimiter");
        emitErrorFrameRecord("FRAMING_ERROR", "", static_cast<int>(lineLen), 0, nowMs);
        return;
    }

    char crcHex[9];
    memcpy(crcHex, crcStart, 8);
    crcHex[8] = '\0';

    uint32_t expectedCrc = 0;
    if (!parseHexUint32(crcStart, 8, expectedCrc)) {
        totalFramingErrors++;
        Serial.println("[SIK][FRAMING_ERROR] Invalid CRC hex");
        emitErrorFrameRecord("FRAMING_ERROR", crcHex, static_cast<int>(lineLen), 0, nowMs);
        return;
    }

    const char* jsonPtr = crcStart + 9;
    const size_t jsonLen = strlen(jsonPtr);
    if (jsonLen == 0) {
        totalFramingErrors++;
        Serial.println("[SIK][FRAMING_ERROR] Empty JSON payload");
        emitErrorFrameRecord("FRAMING_ERROR", crcHex, static_cast<int>(lineLen), 0, nowMs);
        return;
    }

    const uint32_t actualCrc = computeCrc32(
        reinterpret_cast<const uint8_t*>(jsonPtr),
        jsonLen
    );

    if (actualCrc != expectedCrc) {
        totalCrcErrors++;
        Serial.printf("[SIK][CRC_ERROR] expected=%s actual=%08lX len=%lu\n",
            crcHex,
            static_cast<unsigned long>(actualCrc),
            static_cast<unsigned long>(jsonLen));
        emitErrorFrameRecord("CRC_ERROR", crcHex, static_cast<int>(lineLen), static_cast<int>(jsonLen), nowMs);
        return;
    }

    JsonDocument doc;
    const DeserializationError jsonErr = deserializeJson(doc, jsonPtr, jsonLen);
    if (jsonErr || !doc.is<JsonObject>()) {
        totalJsonErrors++;
        Serial.printf("[SIK][INVALID_JSON] %s\n", jsonErr ? jsonErr.c_str() : "not object");
        emitErrorFrameRecord("INVALID_JSON", crcHex, static_cast<int>(lineLen), static_cast<int>(jsonLen), nowMs);
        return;
    }

    const int version = doc["v"].is<int>() ? doc["v"].as<int>() : 0;
    const char* frameType = doc["type"].is<const char*>() ? doc["type"].as<const char*>() : "";
    const char* ugvId = doc["ugv_id"].is<const char*>() ? doc["ugv_id"].as<const char*>() : "UGV-01";
    const char* ugvBoot = doc["ugv_boot_id"].is<const char*>() ? doc["ugv_boot_id"].as<const char*>() : "";
    const uint32_t sikSeq = doc["sik_seq"].is<uint32_t>() ? doc["sik_seq"].as<uint32_t>() : 0;

    const bool validType =
        (strcmp(frameType, "sik_node") == 0) ||
        (strcmp(frameType, "sik_hb") == 0);

    if (version != 1 || !validType || !isValidHexBootId(ugvBoot) || sikSeq == 0) {
        totalSchemaErrors++;
        Serial.println("[SIK][INVALID_SCHEMA] Missing or invalid envelope fields");
        emitErrorFrameRecord("INVALID_SCHEMA", crcHex, static_cast<int>(lineLen), static_cast<int>(jsonLen), nowMs);
        return;
    }

    bool sessionChanged = false;
    if (!sikSession.hasUgvBootId || strcmp(sikSession.ugvBootId, ugvBoot) != 0) {
        sikSession.startNewSession(ugvBoot, ugvId);
        sessionChanged = true;
        Serial.printf("[SIK][NEW SESSION] UGV=%s Boot=%s Session=%lu\n",
            ugvId,
            ugvBoot,
            static_cast<unsigned long>(sikSession.sessionIndex));
    }

    hasEverReceivedValid = true;
    lastValidRxMs = nowMs;
    sikSession.totalValidFrames++;

    const SequenceTracker::Result seqResult = sikSession.sequence.observe(sikSeq);
    const bool isUnique =
        (seqResult == SequenceTracker::Result::FIRST) ||
        (seqResult == SequenceTracker::Result::IN_ORDER) ||
        (seqResult == SequenceTracker::Result::OUT_OF_ORDER_NEW);

    if (isUnique) {
        if (!sikSession.hasFirstValid) {
            sikSession.hasFirstValid = true;
            sikSession.firstValidRxMs = nowMs;
        }
        sikSession.uniqueFrameBytes += static_cast<uint64_t>(lineLen);
        sikSession.uniquePayloadBytes += static_cast<uint64_t>(jsonLen);
    }

    const QosSnapshot qos = calculateSiKQos(sikSession, nowMs, isUnique);

    const char* seqStatus = "ACCEPTED";
    switch (seqResult) {
        case SequenceTracker::Result::DUPLICATE:
            seqStatus = "DUPLICATE";
            break;
        case SequenceTracker::Result::OUTSIDE_WINDOW:
            seqStatus = "OUTSIDE_WINDOW";
            break;
        case SequenceTracker::Result::OUT_OF_ORDER_NEW:
            seqStatus = "OUT_OF_ORDER";
            break;
        default:
            seqStatus = "ACCEPTED";
            break;
    }

    if (doc["zone_id"].is<int>()) {
        lastZoneId = doc["zone_id"].as<int>();
    }
    if (doc["connected_mask"].is<int>()) {
        lastConnectedMask = doc["connected_mask"].as<int>();
    }
    if (doc["usable_mask"].is<int>()) {
        lastUsableMask = doc["usable_mask"].as<int>();
    }
    if (doc["buf_mask"].is<int>()) {
        lastBufMask = doc["buf_mask"].as<int>();
    }
    if (doc["sd_ready"].is<bool>()) {
        lastSdReadyValid = true;
        lastSdReady = doc["sd_ready"].as<bool>();
    }
    if (doc["sik_rem_rssi"].is<float>()) {
        lastSikRssiValid = true;
        lastSikUavRssiDbm = doc["sik_rem_rssi"].as<float>();
    }
    if (doc["sik_rssi"].is<float>()) {
        lastSikUgvRssiValid = true;
        lastSikUgvRssiDbm = doc["sik_rssi"].as<float>();
    }
    if (doc["sik_rem_noise"].is<float>()) {
        lastSikUavNoiseValid = true;
        lastSikUavNoiseDbm = doc["sik_rem_noise"].as<float>();
    }
    if (doc["sik_noise"].is<float>()) {
        lastSikUgvNoiseValid = true;
        lastSikUgvNoiseDbm = doc["sik_noise"].as<float>();
    }
    if (lastSikRssiValid && lastSikUavNoiseValid) {
        lastSikSnrValid = true;
        lastSikSnrDb = lastSikUavRssiDbm - lastSikUavNoiseDbm;
    } else if (lastSikUgvRssiValid && lastSikUgvNoiseValid) {
        lastSikSnrValid = true;
        lastSikSnrDb = lastSikUgvRssiDbm - lastSikUgvNoiseDbm;
    }

    JsonDocument out;
    out["record_type"] = "sik_rx";
    out["uav_id"] = Config::UAV_ID;
    out["uav_boot_id"] = uavBootId;
    out["rx_uptime_ms"] = nowMs;
    out["ugv_id"] = ugvId;
    out["ugv_boot_id"] = ugvBoot;
    out["sik_seq"] = sikSeq;
    out["frame_type"] = frameType;
    out["status"] = seqStatus;
    out["crc_ok"] = true;
    out["crc32_hex"] = crcHex;
    out["frame_bytes"] = static_cast<int>(lineLen);
    out["payload_bytes"] = static_cast<int>(jsonLen);
    out["link_state"] = getLinkState(nowMs);
    out["session_index"] = sikSession.sessionIndex;
    out["session_changed"] = sessionChanged;

    out["first_seq"] = sikSession.sequence.firstSequence();
    out["highest_seq"] = sikSession.sequence.highestSeq();
    out["expected_rx_window"] = sikSession.sequence.expectedPackets();
    out["unique_rx"] = sikSession.sequence.uniqueRx();
    out["duplicate_rx"] = sikSession.sequence.duplicates();
    out["out_of_order_rx"] = sikSession.sequence.outOfOrder();
    out["outside_window_rx"] = sikSession.sequence.outsideWindow();
    out["missing_est"] = sikSession.sequence.missing();
    out["crc_errors"] = totalCrcErrors;
    out["framing_errors"] = totalFramingErrors;
    out["json_errors"] = totalJsonErrors;
    out["schema_errors"] = totalSchemaErrors;

    out["pdr_est_pct"] = qos.pdrPct;
    out["plr_est_pct"] = qos.plrPct;
    out["throughput_bps"] = qos.throughputBps;
    if (qos.iatValid) {
        out["iat_ms"] = qos.iatMs;
    } else {
        out["iat_ms"] = nullptr;
    }
    if (qos.iatJitterValid) {
        out["iat_jitter_ms"] = qos.iatJitterMs;
    } else {
        out["iat_jitter_ms"] = nullptr;
    }
    out["owd_ms"] = nullptr;

    if (doc["ugv_tx_ms"].is<uint32_t>()) {
        out["ugv_tx_ms"] = doc["ugv_tx_ms"].as<uint32_t>();
    }
    out["zone_id"] = lastZoneId;
    out["connected_mask"] = lastConnectedMask;
    out["usable_mask"] = lastUsableMask;
    if (lastSdReadyValid) {
        out["sd_ready"] = lastSdReady;
    } else {
        out["sd_ready"] = nullptr;
    }
    appendSikRssiFields(out);

    if (strcmp(frameType, "sik_node") == 0) {
        const int nodeId = doc["node_id"].is<int>() ? doc["node_id"].as<int>() : -1;
        const char* nodeName = doc["node_name"].is<const char*>() ? doc["node_name"].as<const char*>() : "UNKNOWN";
        const char* nodeBoot = doc["boot_id"].is<const char*>() ? doc["boot_id"].as<const char*>() : "";
        const uint32_t nodeSeq = doc["seq"].is<uint32_t>() ? doc["seq"].as<uint32_t>() : 0;
        const uint32_t stateVersion = doc["state_version"].is<uint32_t>() ? doc["state_version"].as<uint32_t>() : 0;
        const uint32_t nodeAgeMs = doc["age_ms"].is<uint32_t>() ? doc["age_ms"].as<uint32_t>() : 0;
        const char* nodeLink = doc["link_state"].is<const char*>() ? doc["link_state"].as<const char*>() : "UNKNOWN";
        const char* nodeData = doc["data_state"].is<const char*>() ? doc["data_state"].as<const char*>() : "UNKNOWN";
        const float nodePdr = doc["node_pdr_pct"].is<float>() ? doc["node_pdr_pct"].as<float>() : 0.0f;
        const float nodeThr = doc["node_thr_bps"].is<float>() ? doc["node_thr_bps"].as<float>() : 0.0f;
        const char* decClass = doc["decision_class"].is<const char*>() ? doc["decision_class"].as<const char*>() : "";
        const float decScore = doc["decision_score"].is<float>() ? doc["decision_score"].as<float>() : 0.0f;

        out["node_id"] = nodeId;
        out["node_name"] = nodeName;
        out["boot_id"] = nodeBoot;
        out["node_seq"] = nodeSeq;
        out["state_version"] = stateVersion;
        out["node_age_ms"] = nodeAgeMs;
        out["node_link_state"] = nodeLink;
        out["node_data_state"] = nodeData;
        if (doc["rssi_dbm"].is<int>()) {
            out["rssi_dbm"] = doc["rssi_dbm"].as<int>();
        } else {
            out["rssi_dbm"] = nullptr;
        }
        out["node_pdr_pct"] = nodePdr;
        out["node_thr_bps"] = nodeThr;
        out["decision_class"] = decClass;
        out["decision_score"] = decScore;
        if (doc["features"].is<JsonObject>()) {
            out["features"] = doc["features"];
        }

        const int idx = findNodeIndexById(nodeId);
        if (idx >= 0 && isUnique) {
            NodeMirrorState& mirror = nodeMirrors[idx];
            mirror.hasData = true;
            strncpy(mirror.bootId, nodeBoot, sizeof(mirror.bootId) - 1);
            mirror.bootId[sizeof(mirror.bootId) - 1] = '\0';
            mirror.latestNodeSeq = nodeSeq;
            mirror.stateVersion = stateVersion;
            mirror.lastUavRxMs = nowMs;
            mirror.nodeAgeAtUgvMs = nodeAgeMs;
            strncpy(mirror.linkState, nodeLink, sizeof(mirror.linkState) - 1);
            mirror.linkState[sizeof(mirror.linkState) - 1] = '\0';
            strncpy(mirror.dataState, nodeData, sizeof(mirror.dataState) - 1);
            mirror.dataState[sizeof(mirror.dataState) - 1] = '\0';
            mirror.rssiValid = doc["rssi_dbm"].is<int>();
            mirror.rssiDbm = mirror.rssiValid ? doc["rssi_dbm"].as<int>() : -127;
            mirror.nodePdrPct = nodePdr;
            mirror.nodeThroughputBps = nodeThr;
            strncpy(mirror.decisionClass, decClass, sizeof(mirror.decisionClass) - 1);
            mirror.decisionClass[sizeof(mirror.decisionClass) - 1] = '\0';
            mirror.decisionScore = decScore;
        }

        Serial.printf("[SIK RX] seq=%lu status=%s node=N%d(%s) nseq=%lu dec=%s pdr=%.2f%% thr=%.1f bps\n",
            static_cast<unsigned long>(sikSeq),
            seqStatus,
            nodeId,
            nodeName,
            static_cast<unsigned long>(nodeSeq),
            decClass,
            qos.pdrPct,
            qos.throughputBps);
    } else {
        Serial.printf("[SIK HB] seq=%lu status=%s zone=%d buf_mask=%d pdr=%.2f%% thr=%.1f bps\n",
            static_cast<unsigned long>(sikSeq),
            seqStatus,
            lastZoneId,
            lastBufMask,
            qos.pdrPct,
            qos.throughputBps);
    }

    emitUavRecord(out);
}


void pollSiKRadio() {
    while (Serial2.available() > 0) {
        const int byteRead = Serial2.read();
        if (byteRead < 0) {
            break;
        }
        totalRxBytes++;
        lastAnyByteRxMs = millis();
        const char ch = static_cast<char>(byteRead);

        if (ch == '\n') {
            if (rxLineOverflowed) {
                totalFramingErrors++;
                Serial.println("[SIK][FRAME_OVERFLOW] Dropped oversized line");
                emitErrorFrameRecord("FRAME_OVERFLOW", "", static_cast<int>(Config::SIK_MAX_FRAME_LEN), 0, millis());
                rxLineLen = 0;
                rxLineOverflowed = false;
                continue;
            }
            rxLineBuffer[rxLineLen] = '\0';
            processSiKLine(rxLineBuffer, rxLineLen);
            rxLineLen = 0;
            continue;
        }

        if (ch == '\r') {
            continue;
        }

        // '@' only occurs at the start of "@SIK|". Resynchronize immediately if a newline was lost.
        if (ch == '@' && rxLineLen > 0) {
            if (!rxLineOverflowed && rxLineLen >= 16) {
                rxLineBuffer[rxLineLen] = '\0';
                processSiKLine(rxLineBuffer, rxLineLen);
            }
            rxLineBuffer[0] = '@';
            rxLineLen = 1;
            rxLineOverflowed = false;
            continue;
        }

        if (rxLineOverflowed) {
            continue;
        }

        if (rxLineLen < Config::SIK_MAX_FRAME_LEN) {
            rxLineBuffer[rxLineLen++] = ch;
        } else {
            rxLineOverflowed = true;
        }
    }
}


// =====================================================
// 7B. READ-ONLY SIK AT DIAGNOSTIC PROBE
// =====================================================

// Read buffered Serial2 bytes during AT probing while yielding to FreeRTOS.
String readSiKDiagResponse(uint32_t waitMs) {
    String response;
    response.reserve(512);
    const uint32_t startMs = millis();
    while (static_cast<uint32_t>(millis() - startMs) < waitMs) {
        while (Serial2.available() > 0) {
            const int ch = Serial2.read();
            if (ch >= 0) {
                response += static_cast<char>(ch);
            }
        }
        delay(2);
    }
    return response;
}


// Print trimmed non-empty lines from an AT command reply under [SIK_DIAG].
void printSiKDiagLines(const char* cmd, const String& response) {
    Serial.printf("[SIK_DIAG][%s]\n", cmd);
    int startIdx = 0;
    const int len = static_cast<int>(response.length());
    while (startIdx <= len) {
        int lineEnd = response.indexOf('\n', startIdx);
        if (lineEnd < 0) {
            lineEnd = len;
        }
        String line = response.substring(startIdx, lineEnd);
        line.trim();
        if (line.length() > 0) {
            Serial.printf("[SIK_DIAG]   %s\n", line.c_str());
        }
        startIdx = lineEnd + 1;
        if (lineEnd == len) {
            break;
        }
    }
}


// Enter read-only AT mode at `baud`, dump ATI/ATI2/ATI5/ATI7, and exit via ATO.
bool probeSiKAtBaud(uint32_t baud) {
    Serial2.flush();
    Serial2.updateBaudRate(baud);
    // SiK AT guard interval requires >=1 s silence before sending "+++".
    delay(1250);

    while (Serial2.available() > 0) {
        Serial2.read();
    }

    Serial2.print("+++");
    Serial2.flush();
    String resp = readSiKDiagResponse(1350);
    size_t rxBytes = resp.length();

    if (resp.indexOf("OK") < 0) {
        Serial2.print("\r\nAT\r\n");
        Serial2.flush();
        String atResp = readSiKDiagResponse(450);
        rxBytes += atResp.length();
        resp = atResp;
    }

    if (resp.indexOf("OK") < 0) {
        Serial.printf("[SIK_DIAG] baud=%lu -> NO_AT_REPLY (rx_bytes=%lu)\n",
            static_cast<unsigned long>(baud),
            static_cast<unsigned long>(rxBytes));
        return false;
    }

    Serial.printf("[SIK_DIAG] baud=%lu -> AT_MODE_OK\n",
        static_cast<unsigned long>(baud));

    const char* cmds[] = {"ATI", "ATI2", "ATI5", "ATI7"};
    for (size_t i = 0; i < sizeof(cmds) / sizeof(cmds[0]); i++) {
        while (Serial2.available() > 0) {
            Serial2.read();
        }
        Serial2.print(cmds[i]);
        Serial2.print("\r\n");
        Serial2.flush();
        const uint32_t waitMs = (strcmp(cmds[i], "ATI5") == 0) ? 750UL : 450UL;
        const String cmdResp = readSiKDiagResponse(waitMs);
        printSiKDiagLines(cmds[i], cmdResp);
    }

    Serial2.print("ATO\r\n");
    Serial2.flush();
    readSiKDiagResponse(300);
    return true;
}


// Probe common SiK UART baud rates without changing radio EEPROM settings.
void runSiKDiagnosticProbe() {
    Serial.printf("[SIK_DIAG] BEGIN UAV (UART2 TX=GPIO%d RX=GPIO%d)\n",
        Config::SIK_TX_PIN,
        activeSikRxPin);

    const uint32_t bauds[] = {57600, 115200, 38400, 19200, 9600};
    bool found = false;
    for (size_t i = 0; i < sizeof(bauds) / sizeof(bauds[0]); i++) {
        if (probeSiKAtBaud(bauds[i])) {
            found = true;
            break;
        }
    }

    Serial2.updateBaudRate(Config::SIK_UART_BAUD);
    while (Serial2.available() > 0) {
        Serial2.read();
    }
    rxLineLen = 0;
    rxLineOverflowed = false;

    Serial.printf("[SIK_DIAG] END UAV found=%s\n", found ? "true" : "false");
}


// Passively sample safe GPIOs in INPUT mode to locate any active UART TX wire from SiK.
void runSiKPinScan() {
    Serial.println("[PINSCAN] BEGIN UAV (sampling safe GPIOs in INPUT mode for 1500 ms)");

    // Release UART2 so GPIO17 is not driven during pin edge detection.
    Serial2.end();

    const int pins[] = {4, 5, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35};
    constexpr size_t PIN_COUNT = sizeof(pins) / sizeof(pins[0]);
    int lastState[PIN_COUNT];
    uint32_t edges[PIN_COUNT];
    uint32_t highCount[PIN_COUNT];

    for (size_t i = 0; i < PIN_COUNT; i++) {
        pinMode(pins[i], INPUT);
        lastState[i] = digitalRead(pins[i]);
        edges[i] = 0;
        highCount[i] = 0;
    }

    uint32_t samples = 0;
    const uint32_t startMs = millis();
    while (static_cast<uint32_t>(millis() - startMs) < 1500UL) {
        for (size_t i = 0; i < PIN_COUNT; i++) {
            const int st = digitalRead(pins[i]);
            if (st != lastState[i]) {
                edges[i]++;
                lastState[i] = st;
            }
            if (st != 0) {
                highCount[i]++;
            }
        }
        samples++;
        delayMicroseconds(100);
        if ((samples % 100U) == 0U) {
            delay(1);
        }
    }

    for (size_t i = 0; i < PIN_COUNT; i++) {
        const int pin = pins[i];
        const bool isTargetPin = (pin == 16 || pin == 17 || pin == 18);
        if (edges[i] > 0 || isTargetPin) {
            const unsigned int highPct = (samples > 0)
                ? static_cast<unsigned int>((highCount[i] * 100UL) / samples)
                : 0U;
            Serial.printf("[PINSCAN] GPIO%d edges=%lu high_pct=%u%%\n",
                pin,
                static_cast<unsigned long>(edges[i]),
                highPct);
        }
    }

    // Test RX-only UART capture (txPin=-1) on up to top 3 pins with >=10 transitions.
    bool tested[PIN_COUNT] = {false};
    for (int rank = 0; rank < 3; rank++) {
        int bestIdx = -1;
        uint32_t bestEdges = 9;
        for (size_t i = 0; i < PIN_COUNT; i++) {
            if (!tested[i] && edges[i] > bestEdges) {
                bestEdges = edges[i];
                bestIdx = static_cast<int>(i);
            }
        }
        if (bestIdx < 0) {
            break;
        }
        tested[bestIdx] = true;
        const int rxPin = pins[bestIdx];

        Serial2.setRxBufferSize(Config::SIK_RX_BUFFER_BYTES);
        Serial2.begin(Config::SIK_UART_BAUD, SERIAL_8N1, rxPin, -1);

        uint32_t byteCount = 0;
        char sampleBuf[141];
        size_t sampleLen = 0;
        const uint32_t sniffStart = millis();
        while (static_cast<uint32_t>(millis() - sniffStart) < 2200UL) {
            while (Serial2.available() > 0) {
                const int b = Serial2.read();
                if (b >= 0) {
                    byteCount++;
                    if (sampleLen < sizeof(sampleBuf) - 1) {
                        sampleBuf[sampleLen++] = (b >= 32 && b <= 126) ? static_cast<char>(b) : '.';
                    }
                }
            }
            delay(2);
        }
        sampleBuf[sampleLen] = '\0';
        Serial.printf("[PINSCAN][RX_SNIFF GPIO%d] bytes=%lu sample=%s\n",
            rxPin,
            static_cast<unsigned long>(byteCount),
            sampleBuf);
        Serial2.end();
    }

    // Restore active RX / TX=GPIO17 UART2 configuration.
    Serial2.setRxBufferSize(Config::SIK_RX_BUFFER_BYTES);
    Serial2.setTxBufferSize(Config::SIK_TX_BUFFER_BYTES);
    Serial2.begin(
        Config::SIK_UART_BAUD,
        SERIAL_8N1,
        activeSikRxPin,
        Config::SIK_TX_PIN
    );
    rxLineLen = 0;
    rxLineOverflowed = false;

    Serial.println("[PINSCAN] END UAV");
}


void stepSiKRxPinAutoDetect(uint32_t nowMs) {
    if (hasEverReceivedValid) {
        return;
    }
    if (static_cast<uint32_t>(nowMs - lastRxPinSwitchMs) < Config::SIK_RX_AUTOSWITCH_MS) {
        return;
    }
    // If valid frames still haven't arrived and no active line is mid-receive, alternate GPIO18 (D18) <-> GPIO16 (RX2).
    if (rxLineLen > 0 && static_cast<uint32_t>(nowMs - lastAnyByteRxMs) < 500UL) {
        return;
    }
    lastRxPinSwitchMs = nowMs;
    activeSikRxPin = (activeSikRxPin == Config::SIK_RX_PIN)
        ? Config::SIK_ALT_RX_PIN
        : Config::SIK_RX_PIN;
    Serial2.end();
    Serial2.setRxBufferSize(Config::SIK_RX_BUFFER_BYTES);
    Serial2.setTxBufferSize(Config::SIK_TX_BUFFER_BYTES);
    Serial2.begin(
        Config::SIK_UART_BAUD,
        SERIAL_8N1,
        activeSikRxPin,
        Config::SIK_TX_PIN
    );
    rxLineLen = 0;
    rxLineOverflowed = false;
}


// Poll USB Serial for non-blocking manual diagnostic commands.
void pollUsbDiagCommand() {
    static char cmdBuffer[48];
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
            if (strcmp(cmdBuffer, "SIK_DIAG") == 0) {
                runSiKDiagnosticProbe();
            } else if (strcmp(cmdBuffer, "SIK_PINSCAN") == 0) {
                runSiKPinScan();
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
// 8. SETUP & MAIN LOOP
// =====================================================

void setup() {
    Serial.begin(Config::USB_SERIAL_BAUD);
    delay(400);

    // Explicitly disable Bluetooth; Wi-Fi is omitted completely on UAV-01.
    btStop();

    generateUavBootId();

    pinMode(Config::SIK_RX_PIN, INPUT);
    pinMode(Config::SIK_ALT_RX_PIN, INPUT);
    delay(5);
    const int d18Idle = digitalRead(Config::SIK_RX_PIN);
    const int rx2Idle = digitalRead(Config::SIK_ALT_RX_PIN);
    activeSikRxPin = (d18Idle == LOW && rx2Idle == HIGH)
        ? Config::SIK_ALT_RX_PIN
        : Config::SIK_RX_PIN;

    Serial2.setRxBufferSize(Config::SIK_RX_BUFFER_BYTES);
    Serial2.setTxBufferSize(Config::SIK_TX_BUFFER_BYTES);
    // ESP32 HardwareSerial::begin signature: (baud, config, rxPin, txPin)
    Serial2.begin(
        Config::SIK_UART_BAUD,
        SERIAL_8N1,
        activeSikRxPin,
        Config::SIK_TX_PIN
    );

    lastStatusEmitMs = millis();
    lastRxPinSwitchMs = lastStatusEmitMs;

    Serial.println();
    Serial.println("========================================");
    Serial.println("UAV-01 SIK RADIO RECEIVER (RX-ONLY)");
    Serial.printf("UAV Boot ID : %s\n", uavBootId);
    Serial.println("Wi-Fi / BT  : DISABLED");
    Serial.printf("SiK UART2   : %lu baud | TX=GPIO%d | RX=GPIO%d (auto 18/16)\n",
        static_cast<unsigned long>(Config::SIK_UART_BAUD),
        Config::SIK_TX_PIN,
        activeSikRxPin);
    Serial.printf("Radio Prof  : NetID=%u | Air=%u kbps | Power=%u dBm | ECC=%u | RTSCTS=%u\n",
        Config::NET_ID,
        Config::AIR_SPEED_KBPS,
        Config::TX_POWER_DBM,
        Config::ECC_ENABLED ? 1 : 0,
        Config::RTSCTS_ENABLED ? 1 : 0);
    Serial.printf("Band / Ch   : %lu-%lu kHz (%u ch) | MaxWin=%u ms\n",
        static_cast<unsigned long>(Config::MIN_FREQ_KHZ),
        static_cast<unsigned long>(Config::MAX_FREQ_KHZ),
        Config::NUM_CHANNELS,
        Config::MAX_WINDOW_MS);
    Serial.println("========================================");

    emitUavReady();
}


void loop() {
    pollUsbDiagCommand();
    pollSiKRadio();

    const uint32_t nowMs = millis();
    stepSiKRxPinAutoDetect(nowMs);
    if (static_cast<uint32_t>(nowMs - lastStatusEmitMs) >= Config::STATUS_INTERVAL_MS) {
        lastStatusEmitMs = nowMs;
        emitUavStatus(nowMs);
    }

    delay(1);
}
