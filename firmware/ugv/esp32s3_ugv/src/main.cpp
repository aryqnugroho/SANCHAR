
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <ArduinoJson.h>
#include <esp_wifi.h>
#include <esp_idf_version.h>
#include <math.h>
#include <string.h>
#include <SPI.h>
#include <SD.h>
#include <Preferences.h>
#include <esp_system.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
    #include <esp_wifi_ap_get_sta_list.h>
#else
    #include <esp_netif_sta_list.h>
#endif

#include <lwip/ip4_addr.h>
#include "gnss_nmea.h"
#include "ble_telemetry.h"


// =====================================================
// 1. CONFIGURATION
// =====================================================

namespace Config {

    const char* AP_SSID = "UGV_CLUSTER_01";
    const char* AP_PASSWORD = "change-me-local";

    const IPAddress AP_IP(192, 168, 11, 1);
    const IPAddress GATEWAY(192, 168, 11, 1);
    const IPAddress SUBNET(255, 255, 255, 0);

    constexpr uint8_t AP_CHANNEL = 6;
    constexpr uint8_t MAX_STATIONS = 4;

    constexpr uint16_t UDP_PORT = 5005;

    constexpr size_t MAX_UDP_PAYLOAD = 1024;

    constexpr uint32_t SEQUENCE_WINDOW = 32;

    struct NodeConfig {
        uint8_t nodeId;
        const char* name;
        IPAddress ip;
        uint16_t sourcePort;
    };

    const NodeConfig NODES[] = {

        {
            1,
            "SHM",
            IPAddress(192, 168, 11, 11),
            4210
        },

        {
            2,
            "STABILITY",
            IPAddress(192, 168, 11, 12),
            4211
        },

        {
            3,
            "VICTIM",
            IPAddress(192, 168, 11, 13),
            4212
        }

    };

    constexpr size_t NODE_COUNT = 3;

    // Periodic AP-side station monitoring and cached telemetry freshness.
    constexpr uint32_t WIFI_MONITOR_INTERVAL_MS = 1000;
    constexpr uint32_t DATA_STALE_TIMEOUT_MS = 3000;
    constexpr uint8_t ZONE_CONFIRM_POLLS = 2;
    constexpr float RSSI_EMA_ALPHA = 0.25f;
    constexpr int MIN_USABLE_RSSI_DBM = -80;
}


// =====================================================
// 2. GLOBAL VARIABLES
// =====================================================

WiFiUDP udp;

char rxBuffer[Config::MAX_UDP_PAYLOAD + 1];

bool softAPReady = false;
bool udpReady = false;

uint64_t totalRxDatagrams = 0;
uint64_t totalInvalidDatagrams = 0;


// =====================================================
// 3. SEQUENCE TRACKER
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

            const uint32_t delta =
                seq - highestSeqValue;

            if (delta >= Config::SEQUENCE_WINDOW) {

                bitmap = 1U;

            } else {

                bitmap = (bitmap << delta) | 1U;
            }

            highestSeqValue = seq;

            uniqueCount++;

            return Result::IN_ORDER;
        }


        const uint32_t age =
            highestSeqValue - seq;


        if (age >= Config::SEQUENCE_WINDOW) {

            outsideWindowCount++;

            return Result::OUTSIDE_WINDOW;
        }


        const uint32_t mask =
            (1UL << age);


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


    uint32_t firstSequence() const {

        return firstSeq;
    }


    uint32_t highestSeq() const {

        return highestSeqValue;
    }


    uint64_t expectedPackets() const {

        if (!initialized) {
            return 0;
        }

        return
            static_cast<uint64_t>(
                highestSeqValue - firstSeq
            ) + 1ULL;
    }


    uint64_t uniqueRx() const {

        return uniqueCount;
    }


    uint64_t duplicates() const {

        return duplicateCount;
    }


    uint64_t outOfOrder() const {

        return outOfOrderCount;
    }


    uint64_t outsideWindow() const {

        return outsideWindowCount;
    }


    uint64_t missing() const {

        const uint64_t expected =
            expectedPackets();

        if (expected >= uniqueCount) {
            return expected - uniqueCount;
        }

        return 0;
    }
};


// =====================================================
// 4. PER-NODE STATE
// =====================================================

struct NodeState {

    SequenceTracker sequence;

    uint64_t rxDatagrams = 0;
    uint64_t invalidDatagrams = 0;

    bool hasBootId = false;

    char bootId[17] = {0};

    uint32_t sessionIndex = 0;

    uint64_t uniquePayloadBytes = 0;

    bool hasFirstValidPacket = false;

    uint32_t firstValidRxMs = 0;

    bool hasLastUniqueRx = false;

    uint32_t lastUniqueRxMs = 0;

    bool hasPreviousIat = false;

    float previousIatMs = 0.0f;


    void startNewSession(const char* newBootId) {

        strncpy(
            bootId,
            newBootId,
            sizeof(bootId) - 1
        );

        bootId[16] = '\0';

        hasBootId = true;

        sessionIndex++;

        sequence.reset();

        uniquePayloadBytes = 0;

        hasFirstValidPacket = false;

        firstValidRxMs = 0;

        hasLastUniqueRx = false;

        lastUniqueRxMs = 0;

        hasPreviousIat = false;

        previousIatMs = 0.0f;
    }
};


NodeState nodeStates[Config::NODE_COUNT];

enum class NodeDataState : uint8_t {
    UNAVAILABLE = 0,
    AVAILABLE = 1,
    STALE = 2
};

struct LatestNodeState {
    bool hasData = false;
    char bootId[17] = {0};
    uint32_t latestSeq = 0;
    uint32_t stateVersion = 0;
    uint32_t lastRxUptimeMs = 0;
    uint16_t payloadLength = 0;
    char payloadJson[Config::MAX_UDP_PAYLOAD + 1] = {0};
    char decisionLabel[64] = {0};
    float decisionScore = 0.0f;
};

struct WifiNodeMonitorState {
    bool associated = false;
    bool rssiValid = false;
    int rssiDbm = -127;
    bool rssiEmaInitialized = false;
    float rssiEmaDbm = 0.0f;
};

LatestNodeState latestNodeStates[Config::NODE_COUNT];
WifiNodeMonitorState wifiNodeMonitorStates[Config::NODE_COUNT];

bool wifiMonitorOk = false;
uint32_t wifiMonitorStationCount = 0;
uint32_t lastWifiMonitorMs = 0;

constexpr uint8_t UNKNOWN_ZONE_ID = 255;
uint8_t currentZoneId = UNKNOWN_ZONE_ID;
uint8_t candidateZoneId = UNKNOWN_ZONE_ID;
uint8_t candidateZonePolls = 0;

NodeDataState lastReportedDataState[Config::NODE_COUNT] = {
    NodeDataState::UNAVAILABLE,
    NodeDataState::UNAVAILABLE,
    NodeDataState::UNAVAILABLE
};


// =====================================================
// 5. MICROSD CONFIGURATION
// =====================================================

namespace SDConfig {

    constexpr int CS_PIN   = 10;
    constexpr int SCK_PIN  = 12;
    constexpr int MISO_PIN = 13;
    constexpr int MOSI_PIN = 11;

    constexpr uint32_t SPI_FREQUENCY_HZ = 4000000;

    constexpr size_t MAX_RECORD_SIZE = 4096;

    constexpr UBaseType_t QUEUE_LENGTH = 12;

    constexpr uint32_t MAX_TELEMETRY_FILE_BYTES =
        5UL * 1024UL * 1024UL;

    constexpr uint32_t MAX_SYSTEM_FILE_BYTES =
        5UL * 1024UL * 1024UL;

    constexpr uint32_t SD_RETRY_INTERVAL_MS = 5000;

    constexpr uint32_t SD_STATUS_INTERVAL_MS = 10000;
}


// =====================================================
// 5B. SIK RADIO TELEMETRY CONFIGURATION (UART1)
// =====================================================

namespace SiKConfig {

    const char* UGV_ID = "UGV-01";

    // Holybro SiK Telemetry Radio 433 MHz (S0..S15 profile)
    // S0:FORMAT=26, S1:SERIAL_SPEED=57, S2:AIR_SPEED=64, S3:NETID=80,
    // S4:TXPOWER=20, S5:ECC=1, S6:MAVLINK=0, S7:OPPRESEND=1,
    // S8:MIN_FREQ=433050, S9:MAX_FREQ=434800, S10:NUM_CHANNELS=20,
    // S11:DUTY_CYCLE=100, S12:LBT_RSSI=0, S13:MANCHESTER=0,
    // S14:RTSCTS=0, S15:MAX_WINDOW=131
    constexpr uint32_t UART_BAUD = 57600;
    constexpr int TX_PIN = 17;
    constexpr int RX_PIN = 18;
    constexpr size_t TX_BUFFER_BYTES = 2048;
    constexpr size_t RX_BUFFER_BYTES = 1024;

    constexpr size_t MAX_JSON_PAYLOAD = 760;
    constexpr size_t MAX_FRAME_BYTES = 820;

    // Pacing prevents overflowing SiK HM-TRP 512-byte XRAM serial buffer under S5:ECC=1 and S14:RTSCTS=0.
    constexpr size_t TX_CHUNK_BYTES = 120;
    constexpr uint32_t TX_CHUNK_INTERVAL_MS = 65;
    constexpr uint32_t MIN_TX_INTERVAL_MS = 700;
    constexpr uint32_t HEARTBEAT_INTERVAL_MS = 2000;
    constexpr uint32_t FORCED_HB_INTERVAL_MS = 5000;
    constexpr uint32_t STATUS_EMIT_INTERVAL_MS = 5000;
    constexpr size_t RX_LINE_MAX_BYTES = 512;
    constexpr uint32_t UAV_ACK_STALE_MS = 10000;

    // Non-blocking periodic ATI7 link/RSSI state-machine timing.
    constexpr uint32_t LINK_POLL_FIRST_DELAY_MS = 4000;
    constexpr uint32_t LINK_POLL_INTERVAL_MS = 15000;
    constexpr uint32_t LINK_POLL_PRE_GUARD_MS = 1300;
    constexpr uint32_t LINK_POLL_OK_TIMEOUT_MS = 1600;
    constexpr uint32_t LINK_POLL_ATI7_TIMEOUT_MS = 500;
    constexpr uint32_t LINK_POLL_ATO_SETTLE_MS = 150;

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


enum class SiKLinkPollPhase : uint8_t {
    IDLE = 0,
    WAIT_PRE_GUARD = 1,
    WAIT_OK = 2,
    WAIT_ATI7 = 3,
    WAIT_ATO = 4
};


struct SiKForwarderState {
    bool ready = false;
    uint32_t seq = 0;
    uint64_t txOkCount = 0;
    uint64_t txDeferredCount = 0;
    uint64_t txErrorCount = 0;
    uint64_t txBytesTotal = 0;
    bool hasFirstTx = false;
    uint32_t firstTxMs = 0;
    uint32_t lastTxMs = 0;
    uint32_t lastStatusEmitMs = 0;
    uint32_t lastForwardedVersion[Config::NODE_COUNT] = {0, 0, 0};
    size_t roundRobinCursor = 0;
    uint32_t txPauseUntilMs = 0;

    char activeFrameBuf[SiKConfig::MAX_FRAME_BYTES] = {0};
    size_t activeFrameLen = 0;
    size_t activeFrameSent = 0;
    uint32_t lastChunkTxMs = 0;

    SiKLinkPollPhase pollPhase = SiKLinkPollPhase::IDLE;
    uint32_t pollPhaseMs = 0;
    uint32_t lastLinkPollMs = 0;
    bool hasPolledLink = false;
    char pollRxBuf[384] = {0};
    size_t pollRxLen = 0;
    uint32_t lastHbTxMs = 0;

    char rxLineBuf[SiKConfig::RX_LINE_MAX_BYTES + 1] = {0};
    size_t rxLineLen = 0;
    bool rxLineOverflowed = false;
    uint32_t lastRxByteMs = 0;

    bool hasUavAck = false;
    uint32_t lastUavAckRxMs = 0;
    uint64_t uavAckRxCount = 0;
    uint64_t uavAckCrcErrors = 0;
    uint64_t uavAckFramingErrors = 0;
    uint32_t uavAckSeq = 0;
    char uavId[24] = "UAV-01";
    char uavBootId[17] = {0};
    char uavLinkState[16] = "UNKNOWN";
    uint32_t uavLastSikSeq = 0;
    uint64_t uavUniqueRx = 0;
    uint64_t uavExpectedRx = 0;
    float uavPdrPct = 0.0f;
    float uavPlrPct = 0.0f;
    float uavThroughputBps = 0.0f;
    uint64_t uavCrcErrors = 0;
    uint64_t uavFramingErrors = 0;
    int uavReceivedNodesMask = 0;
    bool uavGpsFixValid = false;
    char uavGpsFixType[16] = "NO_FIX";
    int uavGpsSats = 0;
    double uavLatDeg = 0.0;
    double uavLonDeg = 0.0;
    bool uavAltValid = false;
    float uavAltM = 0.0f;
    bool uavRelAltValid = false;
    float uavRelAltM = 0.0f;
    bool uavDistance2dValid = false;
    float uavDistance2dM = 0.0f;
    bool uavDistance3dValid = false;
    float uavDistance3dM = 0.0f;
    bool uavOwdValid = false;
    float uavOwdMs = 0.0f;
    bool uavOwdMeanValid = false;
    float uavOwdMeanMs = 0.0f;

    bool rfPollValid = false;
    bool rfConnected = false;
    char rfLinkState[16] = "UNKNOWN";
    int localRssiRaw = 0;
    int remoteRssiRaw = 0;
    int localNoiseRaw = 0;
    int remoteNoiseRaw = 0;
    float localRssiDbm = 0.0f;
    float remoteRssiDbm = 0.0f;
    float localNoiseDbm = 0.0f;
    float remoteNoiseDbm = 0.0f;
    float localSnrDb = 0.0f;
    float remoteSnrDb = 0.0f;
    bool localRssiValid = false;
    bool remoteRssiValid = false;
    uint32_t rfPkts = 0;
    uint32_t rfTxe = 0;
    uint32_t rfRxe = 0;
    int rfTempC = 0;
};

SiKForwarderState sikState;


// =====================================================
// 5C. UGV GNSS MODULE CONFIGURATION (UART2 - NEO-M8N)
// =====================================================

#ifndef GPS_UART_BAUD
#define GPS_UART_BAUD 9600UL
#endif
#ifndef GPS_AUTO_BAUD_DEFAULT
#define GPS_AUTO_BAUD_DEFAULT true
#endif

namespace GpsConfig {

    constexpr uint32_t UART_BAUD = GPS_UART_BAUD;
    constexpr bool AUTO_BAUD_DEFAULT = GPS_AUTO_BAUD_DEFAULT;
    constexpr uint32_t BAUD_CANDIDATES[] = {9600UL, 38400UL, 57600UL, 115200UL, 19200UL, 4800UL, 230400UL};
    constexpr size_t BAUD_CANDIDATE_COUNT = sizeof(BAUD_CANDIDATES) / sizeof(BAUD_CANDIDATES[0]);
    constexpr uint32_t AUTO_BAUD_DWELL_MS = 2500UL;
    constexpr uint32_t AUTO_BAUD_REUNLOCK_MS = 15000UL;
    constexpr const char* NVS_NAMESPACE = "sanchar_gps";
    constexpr int RX_PIN = 16;   // ESP32-S3 GPIO16 <- GNSS TX
    constexpr int TX_PIN = 15;   // ESP32-S3 GPIO15 -> GNSS RX
    constexpr size_t RX_BUFFER_BYTES = 1024;
    constexpr uint32_t FIX_TIMEOUT_MS = 5000;
    constexpr size_t MAX_BYTES_PER_POLL = 128;
    constexpr uint32_t EMIT_INTERVAL_FIX_MS = 1000;
    constexpr uint32_t EMIT_INTERVAL_NOFIX_MS = 2000;
    const char* POSITION_SOURCE = "AUTO";
}

GnssNmeaParser ugvGnssParser(GpsConfig::FIX_TIMEOUT_MS);
bool ugvGpsReady = false;
uint32_t lastUgvGpsEmitMs = 0;
uint32_t ugvGpsProbeMs = 0;
bool ugvGpsProbeRetried = false;
uint32_t ugvGpsActiveBaud = GpsConfig::UART_BAUD;
uint32_t ugvGpsPreferredBaud = GpsConfig::UART_BAUD;
bool ugvGpsAutoBaud = GpsConfig::AUTO_BAUD_DEFAULT;
bool ugvGpsBaudLocked = false;
bool ugvGpsBaudScanning = false;
size_t ugvGpsScanIndex = 0;
size_t ugvGpsScanStepsDone = 0;
bool ugvGpsScanSawBytes = false;
uint32_t ugvGpsBaudSwitchMs = 0;
uint32_t ugvGpsSavedNvsBaud = 0;
int ugvGpsRxPin = GpsConfig::RX_PIN;
int ugvGpsTxPin = GpsConfig::TX_PIN;
bool ugvGpsPinsSwapped = false;


enum class SDRecordType : uint8_t {

    TELEMETRY = 1,

    SYSTEM = 2

};


struct SDQueueRecord {

    SDRecordType type;

    char json[SDConfig::MAX_RECORD_SIZE];

};


QueueHandle_t sdQueue = nullptr;

volatile bool sdReady = false;

// Serializes SPI access between sd_writer task and OTA staging (ugv_ota.h).
SemaphoreHandle_t sdBusMutex = xSemaphoreCreateMutex();

volatile bool sdWriterTaskStarted = false;

uint32_t sdQueueDropped = 0;

uint32_t sdWriteErrors = 0;

char ugvBootId[17] = {0};

String currentRunDirectory;

uint32_t telemetryFileIndex = 1;
uint32_t systemFileIndex = 1;

uint32_t lastSDStatusMs = 0;

portMUX_TYPE sdCounterMux = portMUX_INITIALIZER_UNLOCKED;


// =====================================================
// 6. MICROSD COUNTER HELPERS
// =====================================================

void incrementSDQueueDropped() {

    portENTER_CRITICAL(&sdCounterMux);

    sdQueueDropped++;

    portEXIT_CRITICAL(&sdCounterMux);
}


void incrementSDWriteErrors() {

    portENTER_CRITICAL(&sdCounterMux);

    sdWriteErrors++;

    portEXIT_CRITICAL(&sdCounterMux);
}


uint32_t getSDQueueDropped() {

    uint32_t value;

    portENTER_CRITICAL(&sdCounterMux);

    value = sdQueueDropped;

    portEXIT_CRITICAL(&sdCounterMux);

    return value;
}


uint32_t getSDWriteErrors() {

    uint32_t value;

    portENTER_CRITICAL(&sdCounterMux);

    value = sdWriteErrors;

    portEXIT_CRITICAL(&sdCounterMux);

    return value;
}


// =====================================================
// 7. UGV BOOT ID
// =====================================================

void generateUGVBootId() {

    const uint32_t randomHigh = esp_random();

    const uint32_t randomLow = esp_random();

    snprintf(
        ugvBootId,
        sizeof(ugvBootId),
        "%08lX%08lX",
        static_cast<unsigned long>(randomHigh),
        static_cast<unsigned long>(randomLow)
    );

    currentRunDirectory =
        String("/UGV/runs/run_") + ugvBootId;
}


// =====================================================
// 8. STORAGE DIRECTORY
// =====================================================

bool ensureDirectory(const char* path) {

    if (SD.exists(path)) {
        return true;
    }

    return SD.mkdir(path);
}


bool createStorageDirectories() {

    if (!ensureDirectory("/UGV")) {
        return false;
    }

    if (!ensureDirectory("/UGV/runs")) {
        return false;
    }

    if (!SD.exists(currentRunDirectory.c_str())) {

        if (!SD.mkdir(currentRunDirectory.c_str())) {
            return false;
        }
    }

    return true;
}


// =====================================================
// 9. RUN MANIFEST
// =====================================================

bool createRunManifest() {

    const String path =
        currentRunDirectory + "/manifest.json";

    if (SD.exists(path.c_str())) {
        return true;
    }

    JsonDocument manifest;

    manifest["schema_version"] = 1;

    manifest["record_type"] = "run_manifest";

    manifest["run_id"] =
        String("run_") + ugvBootId;

    manifest["ugv_boot_id"] = ugvBootId;

    manifest["storage_mode"] = "FULL_LOG";

    manifest["udp_port"] = Config::UDP_PORT;

    manifest["ap_ssid"] = Config::AP_SSID;

    manifest["ap_ip"] = Config::AP_IP.toString();

    manifest["started_uptime_ms"] = millis();

    manifest["sd_cs_gpio"] = SDConfig::CS_PIN;

    manifest["sd_sck_gpio"] = SDConfig::SCK_PIN;

    manifest["sd_miso_gpio"] = SDConfig::MISO_PIN;

    manifest["sd_mosi_gpio"] = SDConfig::MOSI_PIN;

    manifest["wifi_monitor_interval_ms"] =
        Config::WIFI_MONITOR_INTERVAL_MS;
    manifest["data_stale_timeout_ms"] =
        Config::DATA_STALE_TIMEOUT_MS;
    manifest["zone_confirm_polls"] =
        Config::ZONE_CONFIRM_POLLS;
    manifest["rssi_ema_alpha"] =
        Config::RSSI_EMA_ALPHA;
    manifest["min_usable_rssi_dbm"] =
        Config::MIN_USABLE_RSSI_DBM;
    manifest["qos_basis"] = "TX_OK_SEQUENCE_WINDOW";
    manifest["sik_ugv_id"] = SiKConfig::UGV_ID;
    manifest["sik_baud"] = SiKConfig::UART_BAUD;
    manifest["sik_tx_gpio"] = SiKConfig::TX_PIN;
    manifest["sik_rx_gpio"] = SiKConfig::RX_PIN;
    manifest["sik_netid"] = SiKConfig::NET_ID;
    manifest["sik_air_speed_kbps"] = SiKConfig::AIR_SPEED_KBPS;
    manifest["sik_tx_power_dbm"] = SiKConfig::TX_POWER_DBM;
    manifest["sik_ecc"] = SiKConfig::ECC_ENABLED;
    manifest["sik_mavlink"] = SiKConfig::MAVLINK_MODE;
    manifest["sik_oppresend"] = SiKConfig::OPPRESEND_ENABLED;
    manifest["sik_rtscts"] = SiKConfig::RTSCTS_ENABLED;
    manifest["sik_min_freq_khz"] = SiKConfig::MIN_FREQ_KHZ;
    manifest["sik_max_freq_khz"] = SiKConfig::MAX_FREQ_KHZ;
    manifest["sik_num_channels"] = SiKConfig::NUM_CHANNELS;
    manifest["sik_max_window_ms"] = SiKConfig::MAX_WINDOW_MS;

    String json;

    serializeJson(manifest, json);

    File file = SD.open(
        path.c_str(),
        FILE_WRITE
    );

    if (!file) {
        return false;
    }

    const size_t written = file.println(json);

    file.flush();

    file.close();

    return written > 0;
}


// =====================================================
// 10. MICROSD MOUNT
// =====================================================

bool mountStorageCard() {

    if (!SD.begin(
        SDConfig::CS_PIN,
        SPI,
        SDConfig::SPI_FREQUENCY_HZ
    )) {

        return false;
    }

    if (!createStorageDirectories()) {

        SD.end();

        return false;
    }

    if (!createRunManifest()) {

        SD.end();

        return false;
    }

    return true;
}


// =====================================================
// 11. JSONL APPEND
// =====================================================

bool appendJSONL(
    const String &path,
    const char* json
) {

    if (json == nullptr) {
        return false;
    }

    File file = SD.open(
        path.c_str(),
        FILE_APPEND
    );

    if (!file) {
        return false;
    }

    const size_t written = file.println(json);

    file.flush();

    file.close();

    return written > 0;
}


// =====================================================
// 12. TELEMETRY FILE ROTATION
// =====================================================

String getTelemetryFilePath() {

    char filename[40];

    snprintf(
        filename,
        sizeof(filename),
        "/telemetry_%04lu.jsonl",
        static_cast<unsigned long>(telemetryFileIndex)
    );

    String path = currentRunDirectory + filename;

    if (SD.exists(path.c_str())) {

        File file = SD.open(
            path.c_str(),
            FILE_READ
        );

        if (!file) {
            return path;
        }

        const uint32_t currentSize = file.size();

        file.close();

        if (
            currentSize >=
            SDConfig::MAX_TELEMETRY_FILE_BYTES
        ) {

            telemetryFileIndex++;

            snprintf(
                filename,
                sizeof(filename),
                "/telemetry_%04lu.jsonl",
                static_cast<unsigned long>(telemetryFileIndex)
            );

            path = currentRunDirectory + filename;
        }
    }

    return path;
}


String getSystemFilePath() {
    char filename[40];

    if (systemFileIndex == 1) {
        snprintf(filename, sizeof(filename), "/system.jsonl");
    } else {
        snprintf(
            filename,
            sizeof(filename),
            "/system_%04lu.jsonl",
            static_cast<unsigned long>(systemFileIndex)
        );
    }

    String path = currentRunDirectory + filename;

    if (SD.exists(path.c_str())) {
        File file = SD.open(path.c_str(), FILE_READ);
        if (!file) {
            return path;
        }

        const uint32_t currentSize = file.size();
        file.close();

        if (currentSize >= SDConfig::MAX_SYSTEM_FILE_BYTES) {
            systemFileIndex++;

            if (systemFileIndex == 1) {
                snprintf(filename, sizeof(filename), "/system.jsonl");
            } else {
                snprintf(
                    filename,
                    sizeof(filename),
                    "/system_%04lu.jsonl",
                    static_cast<unsigned long>(systemFileIndex)
                );
            }

            path = currentRunDirectory + filename;
        }
    }

    return path;
}


// =====================================================
// 13. STORAGE QUEUE
// =====================================================

void queueSDRecord(
    SDRecordType type,
    const char* json
) {

    if (json == nullptr || sdQueue == nullptr) {

        incrementSDQueueDropped();

        return;
    }

    if (!sdReady) {

        incrementSDQueueDropped();

        return;
    }

    const size_t length = strlen(json);

    if (length >= SDConfig::MAX_RECORD_SIZE) {

        incrementSDQueueDropped();

        return;
    }

    // queueSDRecord() is currently called only from the Arduino loop/setup
    // task. Static storage avoids placing a 4 KB queue item on that task's
    // stack; xQueueSend() copies the item before this buffer is reused.
    static SDQueueRecord record{};

    record.type = type;

    memcpy(
        record.json,
        json,
        length + 1
    );

    if (
        xQueueSend(
            sdQueue,
            &record,
            0
        ) != pdTRUE
    ) {

        incrementSDQueueDropped();
    }
}


// =====================================================
// 14. STORAGE RECORD WRITER
// =====================================================

bool writeSDRecord(const SDQueueRecord &record) {

    String path;

    if (record.type == SDRecordType::TELEMETRY) {

        path = getTelemetryFilePath();

    } else {

        path = getSystemFilePath();
    }

    return appendJSONL(
        path,
        record.json
    );
}


// =====================================================
// 15. BACKGROUND SD WRITER TASK
// =====================================================

void sdWriterTask(void *parameter) {

    (void)parameter;

    uint32_t lastRetryMs = millis();

    for (;;) {

        if (!sdReady) {

            const uint32_t nowMs = millis();

            if (
                static_cast<uint32_t>(nowMs - lastRetryMs) >=
                SDConfig::SD_RETRY_INTERVAL_MS
            ) {

                lastRetryMs = nowMs;

                if (mountStorageCard()) {

                    sdReady = true;

                }
            }

            vTaskDelay(pdMS_TO_TICKS(100));

            continue;
        }


        SDQueueRecord record{};

        if (
            xQueueReceive(
                sdQueue,
                &record,
                pdMS_TO_TICKS(100)
            ) != pdTRUE
        ) {

            continue;
        }


        if (sdBusMutex != nullptr) {
            xSemaphoreTake(sdBusMutex, portMAX_DELAY);
        }
        const bool recordWritten = writeSDRecord(record);
        if (sdBusMutex != nullptr) {
            xSemaphoreGive(sdBusMutex);
        }

        if (!recordWritten) {

            incrementSDWriteErrors();

            sdReady = false;

            SD.end();

            if (
                xQueueSendToFront(
                    sdQueue,
                    &record,
                    0
                ) != pdTRUE
            ) {

                incrementSDQueueDropped();
            }

            lastRetryMs = millis();
        }
    }
}


// =====================================================
// 16. MICROSD INITIALIZATION
// =====================================================

void setupSDStorage() {

    generateUGVBootId();

    Serial.println();

    Serial.println(
        "===== MICROSD INITIALIZATION ====="
    );

    Serial.printf(
        "UGV Boot ID : %s\n",
        ugvBootId
    );

    Serial.printf(
        "CS          : GPIO%d\n",
        SDConfig::CS_PIN
    );

    Serial.printf(
        "SCK         : GPIO%d\n",
        SDConfig::SCK_PIN
    );

    Serial.printf(
        "MISO        : GPIO%d\n",
        SDConfig::MISO_PIN
    );

    Serial.printf(
        "MOSI        : GPIO%d\n",
        SDConfig::MOSI_PIN
    );


    sdQueue = xQueueCreate(
        SDConfig::QUEUE_LENGTH,
        sizeof(SDQueueRecord)
    );

    if (sdQueue == nullptr) {

        Serial.println(
            "[SD] ERROR: Queue allocation failed"
        );

        return;
    }


    SPI.begin(
        SDConfig::SCK_PIN,
        SDConfig::MISO_PIN,
        SDConfig::MOSI_PIN,
        SDConfig::CS_PIN
    );


    if (mountStorageCard()) {

        sdReady = true;

        Serial.println(
            "[SD] MicroSD initialized successfully"
        );

        Serial.print(
            "[SD] Run directory: "
        );

        Serial.println(currentRunDirectory);

    } else {

        sdReady = false;

        Serial.println(
            "[SD] WARNING: MicroSD unavailable"
        );

        Serial.println(
            "[SD] Wi-Fi and UDP will continue"
        );
    }


    const BaseType_t taskResult = xTaskCreate(
        sdWriterTask,
        "sd_writer",
        10240,
        nullptr,
        1,
        nullptr
    );

    if (taskResult == pdPASS) {

        sdWriterTaskStarted = true;

    } else {

        sdWriterTaskStarted = false;

        sdReady = false;

        if (SD.cardType() != CARD_NONE) {

            SD.end();
        }

        Serial.println(
            "[SD] ERROR: Writer task creation failed"
        );
    }

    Serial.println(
        "=================================="
    );
}


// =====================================================
namespace BleConfig {
    constexpr const char* DEVICE_NAME = "SANCHAR-UGV-01";
    constexpr bool AUTO_START = true;
}

BleTelemetryServer ugvBleTelemetry;


// =====================================================
// 17. SYSTEM JSON OUTPUT
// =====================================================

void emitSystemRecord(JsonDocument &record) {

    if (!record["ugv_id"].is<const char*>()) {
        record["ugv_id"] = SiKConfig::UGV_ID;
    }

    record["ugv_boot_id"] = ugvBootId;

    record["rx_uptime_ms"] = millis();

    String json;

    serializeJson(record, json);

    Serial.print("SYSTEM_JSON:");

    Serial.println(json);

    ugvBleTelemetry.enqueueLine("SYSTEM_JSON:", json.c_str());

    queueSDRecord(
        SDRecordType::SYSTEM,
        json.c_str()
    );
}


// =====================================================
// 18. PERIODIC SD STATUS
// =====================================================

void emitSDStatus() {

    JsonDocument record;

    record["record_type"] = "sd_status";

    record["sd_ready"] = sdReady;

    record["storage_mode"] = "FULL_LOG";

    record["sd_queue_dropped"] =
        getSDQueueDropped();

    record["sd_write_errors"] =
        getSDWriteErrors();

    record["sd_writer_task_started"] =
        sdWriterTaskStarted;

    record["queue_free_slots"] =
        (sdQueue != nullptr)
        ? uxQueueSpacesAvailable(sdQueue)
        : 0;

    emitSystemRecord(record);
}


// =====================================================
// 19. QOS SNAPSHOT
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


// =====================================================
// 20. NODE IDENTIFICATION
// =====================================================

int findNodeIndexByIP(const IPAddress &senderIP) {

    for (size_t i = 0; i < Config::NODE_COUNT; i++) {

        if (senderIP == Config::NODES[i].ip) {

            return static_cast<int>(i);
        }
    }

    return -1;
}


// =====================================================
// 21. WIFI STATION RSSI
// =====================================================

int getStationRssiByIP(
    const IPAddress &senderIP,
    bool &valid,
    int &stationCount
) {

    valid = false;

    stationCount = 0;

    wifi_sta_list_t wifiStaList = {};

    if (
        esp_wifi_ap_get_sta_list(&wifiStaList)
        != ESP_OK
    ) {

        return -127;
    }

    stationCount = wifiStaList.num;


#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)

    wifi_sta_mac_ip_list_t ipMacList = {};

    if (
        esp_wifi_ap_get_sta_list_with_ip(
            &wifiStaList,
            &ipMacList
        ) != ESP_OK
    ) {

        return -127;
    }

    const int count =
        (wifiStaList.num < ipMacList.num)
        ? wifiStaList.num
        : ipMacList.num;


    for (int i = 0; i < count; i++) {

        const esp_ip4_addr_t &ip =
            ipMacList.sta[i].ip;

        IPAddress stationIP(
            ip4_addr1(&ip),
            ip4_addr2(&ip),
            ip4_addr3(&ip),
            ip4_addr4(&ip)
        );

        if (stationIP == senderIP) {

            valid = true;

            return static_cast<int>(
                wifiStaList.sta[i].rssi
            );
        }
    }


#else

    esp_netif_sta_list_t netifList = {};

    if (
        esp_netif_get_sta_list(
            &wifiStaList,
            &netifList
        ) != ESP_OK
    ) {

        return -127;
    }

    const int count =
        (wifiStaList.num < netifList.num)
        ? wifiStaList.num
        : netifList.num;


    for (int i = 0; i < count; i++) {

        const esp_ip4_addr_t &ip =
            netifList.sta[i].ip;

        IPAddress stationIP(
            ip4_addr1(&ip),
            ip4_addr2(&ip),
            ip4_addr3(&ip),
            ip4_addr4(&ip)
        );

        if (stationIP == senderIP) {

            valid = true;

            return static_cast<int>(
                wifiStaList.sta[i].rssi
            );
        }
    }

#endif

    return -127;
}


bool collectWifiStationSnapshot(uint32_t &stationCount) {
    stationCount = 0;

    wifi_sta_list_t wifiStaList = {};

    if (esp_wifi_ap_get_sta_list(&wifiStaList) != ESP_OK) {
        return false;
    }

    stationCount = wifiStaList.num;

    bool wasAssociated[Config::NODE_COUNT] = {false};

    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        wasAssociated[i] = wifiNodeMonitorStates[i].associated;
        wifiNodeMonitorStates[i].associated = false;
        wifiNodeMonitorStates[i].rssiValid = false;
        wifiNodeMonitorStates[i].rssiDbm = -127;
    }

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)

    wifi_sta_mac_ip_list_t ipMacList = {};

    if (
        esp_wifi_ap_get_sta_list_with_ip(
            &wifiStaList,
            &ipMacList
        ) != ESP_OK
    ) {
        return false;
    }

    const int count =
        (wifiStaList.num < ipMacList.num)
        ? wifiStaList.num
        : ipMacList.num;

    for (int i = 0; i < count; i++) {
        const esp_ip4_addr_t &ip = ipMacList.sta[i].ip;

        IPAddress stationIP(
            ip4_addr1(&ip),
            ip4_addr2(&ip),
            ip4_addr3(&ip),
            ip4_addr4(&ip)
        );

        const int nodeIndex = findNodeIndexByIP(stationIP);

        if (nodeIndex >= 0) {
            wifiNodeMonitorStates[nodeIndex].associated = true;
            wifiNodeMonitorStates[nodeIndex].rssiValid = true;
            wifiNodeMonitorStates[nodeIndex].rssiDbm =
                static_cast<int>(wifiStaList.sta[i].rssi);
        }
    }

#else

    esp_netif_sta_list_t netifList = {};

    if (
        esp_netif_get_sta_list(
            &wifiStaList,
            &netifList
        ) != ESP_OK
    ) {
        return false;
    }

    const int count =
        (wifiStaList.num < netifList.num)
        ? wifiStaList.num
        : netifList.num;

    for (int i = 0; i < count; i++) {
        const esp_ip4_addr_t &ip = netifList.sta[i].ip;

        IPAddress stationIP(
            ip4_addr1(&ip),
            ip4_addr2(&ip),
            ip4_addr3(&ip),
            ip4_addr4(&ip)
        );

        const int nodeIndex = findNodeIndexByIP(stationIP);

        if (nodeIndex >= 0) {
            wifiNodeMonitorStates[nodeIndex].associated = true;
            wifiNodeMonitorStates[nodeIndex].rssiValid = true;
            wifiNodeMonitorStates[nodeIndex].rssiDbm =
                static_cast<int>(wifiStaList.sta[i].rssi);
        }
    }

#endif

    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        WifiNodeMonitorState &state = wifiNodeMonitorStates[i];

        if (state.associated && state.rssiValid) {
            if (!wasAssociated[i] || !state.rssiEmaInitialized) {
                state.rssiEmaDbm = static_cast<float>(state.rssiDbm);
                state.rssiEmaInitialized = true;
            } else {
                state.rssiEmaDbm =
                    (Config::RSSI_EMA_ALPHA * static_cast<float>(state.rssiDbm)) +
                    ((1.0f - Config::RSSI_EMA_ALPHA) * state.rssiEmaDbm);
            }
        }
    }

    return true;
}


// =====================================================
// 22. JSON VALIDATION HELPERS
// =====================================================

bool isJsonNumber(JsonVariant value) {

    return
        value.is<int>() ||
        value.is<unsigned int>() ||
        value.is<int64_t>() ||
        value.is<uint64_t>() ||
        value.is<float>();
}


bool isValidBootId(const char* value) {

    if (value == nullptr) {
        return false;
    }

    if (strlen(value) != 16) {
        return false;
    }

    for (int i = 0; i < 16; i++) {

        const char c = value[i];

        const bool validCharacter =
            (c >= '0' && c <= '9') ||
            (c >= 'A' && c <= 'F') ||
            (c >= 'a' && c <= 'f');

        if (!validCharacter) {
            return false;
        }
    }

    return true;
}


// =====================================================
// 23. NODE-SPECIFIC PACKET VALIDATION
// =====================================================

const char* validatePacket(
    JsonDocument &doc,
    uint8_t expectedNodeId
) {

    if (!doc.is<JsonObject>()) {

        return "ROOT_NOT_OBJECT";
    }


    if (
        !doc["v"].is<int>() ||
        doc["v"].as<int>() != 1
    ) {

        return "INVALID_VERSION";
    }


    if (
        !doc["node_id"].is<int>() ||
        doc["node_id"].as<int>() != expectedNodeId
    ) {

        return "NODE_ID_MISMATCH";
    }


    if (
        !doc["boot_id"].is<const char*>() ||
        !isValidBootId(
            doc["boot_id"].as<const char*>()
        )
    ) {

        return "INVALID_BOOT_ID";
    }


    if (
        !doc["seq"].is<uint32_t>() ||
        doc["seq"].as<uint32_t>() == 0
    ) {

        return "INVALID_SEQUENCE";
    }


    if (
        !doc["tx_attempt"].is<uint32_t>() ||
        !doc["tx_ok"].is<uint32_t>() ||
        !doc["tx_fail"].is<uint32_t>()
    ) {

        return "INVALID_TX_COUNTERS";
    }


    const uint32_t seq =
        doc["seq"].as<uint32_t>();

    const uint32_t txAttempt =
        doc["tx_attempt"].as<uint32_t>();

    const uint32_t txOk =
        doc["tx_ok"].as<uint32_t>();

    const uint32_t txFail =
        doc["tx_fail"].as<uint32_t>();


    if (
        txOk != seq ||
        txAttempt < txOk ||
        (txAttempt - txOk) != txFail
    ) {

        return "INCONSISTENT_TX_COUNTERS";
    }


    if (!doc["tx_ts_utc_ms"].is<uint64_t>()) {

        return "INVALID_TIMESTAMP_FIELD";
    }


    if (!doc["data"].is<JsonObject>()) {

        return "MISSING_DATA_OBJECT";
    }


    JsonObject data =
        doc["data"].as<JsonObject>();


    if (!data["features"].is<JsonObject>()) {

        return "MISSING_FEATURES";
    }


    JsonObject features =
        data["features"].as<JsonObject>();


    switch (expectedNodeId) {

        case 1:

            if (
                !isJsonNumber(features["strain_ue"]) ||
                !isJsonNumber(features["pressure_kpa"]) ||
                !isJsonNumber(features["accel_rms_x_m_s2"]) ||
                !isJsonNumber(features["accel_rms_y_m_s2"]) ||
                !isJsonNumber(features["accel_rms_z_m_s2"])
            ) {

                return "INVALID_SHM_FEATURES";
            }

            break;


        case 2:

            if (
                !isJsonNumber(features["rainfall_mm_h"]) ||
                !isJsonNumber(features["slope_deg"]) ||
                !isJsonNumber(features["soil_moisture_pct"])
            ) {

                return "INVALID_STABILITY_FEATURES";
            }

            break;


        case 3:

            if (
                !isJsonNumber(features["acoustic_rms"]) ||
                !isJsonNumber(features["acoustic_centroid_hz"]) ||
                !isJsonNumber(features["vibration_rms"]) ||
                !isJsonNumber(features["vibration_dominant_hz"])
            ) {

                return "INVALID_VICTIM_FEATURES";
            }

            break;


        default:

            return "UNSUPPORTED_NODE";
    }


    if (!data["decision"].is<JsonObject>()) {

        return "MISSING_DECISION";
    }


    JsonObject decision =
        data["decision"].as<JsonObject>();


    const char* labelKey =
        (expectedNodeId == 3)
        ? "event_class"
        : "class";


    if (!decision[labelKey].is<const char*>()) {

        return "INVALID_DECISION_LABEL";
    }


    const char* label =
        decision[labelKey].as<const char*>();

    if (
        label == nullptr ||
        label[0] == '\0'
    ) {

        return "INVALID_DECISION_LABEL";
    }


    if (!isJsonNumber(decision["score"])) {

        return "INVALID_DECISION_SCORE";
    }


    if (!data["gnss"].isNull() && !data["gnss"].is<JsonObject>()) {

        return "INVALID_GNSS_OBJECT";
    }


    return "VALID";
}


// =====================================================
// 24. DECISION EXTRACTION
// =====================================================

const char* getDecisionLabel(
    JsonDocument &doc,
    uint8_t nodeId
) {

    const char* key =
        (nodeId == 3)
        ? "event_class"
        : "class";

    const char* label =
        doc["data"]["decision"][key].as<const char*>();

    return (label != nullptr) ? label : "";
}


float getDecisionScore(JsonDocument &doc) {

    return doc["data"]["decision"]["score"].as<float>();
}


// =====================================================
// 25. LATEST-STATE BUFFER
// =====================================================

const char* dataStateName(NodeDataState state) {
    switch (state) {
        case NodeDataState::AVAILABLE:
            return "AVAILABLE";

        case NodeDataState::STALE:
            return "STALE";

        default:
            return "UNAVAILABLE";
    }
}


NodeDataState getNodeDataState(size_t nodeIndex, uint32_t nowMs) {
    const LatestNodeState &latest = latestNodeStates[nodeIndex];

    if (!latest.hasData) {
        return NodeDataState::UNAVAILABLE;
    }

    const uint32_t ageMs =
        static_cast<uint32_t>(nowMs - latest.lastRxUptimeMs);

    if (ageMs >= Config::DATA_STALE_TIMEOUT_MS) {
        return NodeDataState::STALE;
    }

    return NodeDataState::AVAILABLE;
}


const char* getNodeLinkState(size_t nodeIndex) {
    if (!wifiMonitorOk) {
        return "UNKNOWN";
    }

    return wifiNodeMonitorStates[nodeIndex].associated
        ? "CONNECTED"
        : "DISCONNECTED";
}


void updateLatestState(
    int nodeIndex,
    JsonDocument &doc,
    const char* bootId,
    uint32_t seq,
    const char* payloadJson
) {
    if (
        nodeIndex < 0 ||
        nodeIndex >= static_cast<int>(Config::NODE_COUNT) ||
        bootId == nullptr ||
        payloadJson == nullptr
    ) {
        return;
    }

    LatestNodeState &latest = latestNodeStates[nodeIndex];

    strncpy(
        latest.bootId,
        bootId,
        sizeof(latest.bootId) - 1
    );
    latest.bootId[sizeof(latest.bootId) - 1] = '\0';

    latest.latestSeq = seq;
    latest.stateVersion++;
    latest.lastRxUptimeMs = millis();

    const size_t payloadLength = strlen(payloadJson);
    const size_t copyLength =
        (payloadLength > Config::MAX_UDP_PAYLOAD)
        ? Config::MAX_UDP_PAYLOAD
        : payloadLength;

    memcpy(
        latest.payloadJson,
        payloadJson,
        copyLength
    );
    latest.payloadJson[copyLength] = '\0';
    latest.payloadLength = static_cast<uint16_t>(copyLength);

    const char* decisionLabel = getDecisionLabel(
        doc,
        Config::NODES[nodeIndex].nodeId
    );

    strncpy(
        latest.decisionLabel,
        decisionLabel,
        sizeof(latest.decisionLabel) - 1
    );
    latest.decisionLabel[sizeof(latest.decisionLabel) - 1] = '\0';

    latest.decisionScore = getDecisionScore(doc);
    latest.hasData = true;
}


// =====================================================
// 26. WIFI ZONE MONITOR
// =====================================================

uint8_t getConnectedMask() {
    uint8_t mask = 0;

    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        if (wifiNodeMonitorStates[i].associated) {
            mask |= static_cast<uint8_t>(1U << i);
        }
    }

    return mask;
}


uint8_t getUsableMask(uint32_t nowMs) {
    if (!wifiMonitorOk) {
        return 0;
    }

    uint8_t mask = 0;

    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        const WifiNodeMonitorState &wifiState =
            wifiNodeMonitorStates[i];

        const bool dataAvailable =
            getNodeDataState(i, nowMs) == NodeDataState::AVAILABLE;

        const bool rssiAcceptable =
            wifiState.rssiValid &&
            wifiState.rssiEmaInitialized &&
            wifiState.rssiEmaDbm >=
                static_cast<float>(Config::MIN_USABLE_RSSI_DBM);

        if (
            wifiState.associated &&
            dataAvailable &&
            rssiAcceptable
        ) {
            mask |= static_cast<uint8_t>(1U << i);
        }
    }

    return mask;
}


const char* zoneLabel(uint8_t zoneId) {
    switch (zoneId) {
        case 0:
            return "NO_NODE";

        case 1:
            return "NODE1_ONLY";

        case 2:
            return "NODE2_ONLY";

        case 3:
            return "NODE1_NODE2";

        case 4:
            return "NODE3_ONLY";

        case 5:
            return "NODE1_NODE3";

        case 6:
            return "NODE2_NODE3";

        case 7:
            return "ALL_NODES";

        default:
            return "UNKNOWN";
    }
}


void emitClusterSnapshot(const char* reason) {
    JsonDocument record;

    const uint32_t nowMs = millis();

    record["record_type"] = "cluster_snapshot";
    record["event_type"] = "LATEST_STATE_SNAPSHOT";
    record["reason"] = (reason != nullptr) ? reason : "UNSPECIFIED";

    record["wifi_monitor_ok"] = wifiMonitorOk;
    record["station_count"] = wifiMonitorStationCount;

    record["connected_mask"] =
        wifiMonitorOk ? getConnectedMask() : -1;

    record["usable_mask"] =
        wifiMonitorOk ? getUsableMask(nowMs) : -1;

    record["zone_id"] =
        (currentZoneId == UNKNOWN_ZONE_ID)
        ? -1
        : static_cast<int>(currentZoneId);

    record["zone_label"] =
        (currentZoneId == UNKNOWN_ZONE_ID)
        ? "UNKNOWN"
        : zoneLabel(currentZoneId);

    JsonArray nodes = record["nodes"].to<JsonArray>();

    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        const Config::NodeConfig &config = Config::NODES[i];
        const LatestNodeState &latest = latestNodeStates[i];

        JsonObject node = nodes.add<JsonObject>();

        node["node_id"] = config.nodeId;
        node["node_name"] = config.name;
        node["link_state"] = getNodeLinkState(i);
        node["data_state"] = dataStateName(
            getNodeDataState(i, nowMs)
        );

        node["has_data"] = latest.hasData;
        node["latest_seq"] = latest.hasData ? latest.latestSeq : 0;
        node["state_version"] = latest.stateVersion;

        if (latest.hasData) {
            node["boot_id"] = latest.bootId;
            node["age_ms"] =
                static_cast<uint32_t>(nowMs - latest.lastRxUptimeMs);
            node["decision_class"] = latest.decisionLabel;
            node["decision_score"] = latest.decisionScore;
            node["payload_bytes"] = latest.payloadLength;
            node["payload_json"] = latest.payloadJson;
        } else {
            node["boot_id"] = nullptr;
            node["age_ms"] = nullptr;
            node["decision_class"] = nullptr;
            node["decision_score"] = nullptr;
            node["payload_bytes"] = 0;
            node["payload_json"] = nullptr;
        }

        const WifiNodeMonitorState &wifiState =
            wifiNodeMonitorStates[i];

        node["rssi_valid"] =
            wifiMonitorOk && wifiState.rssiValid;

        if (wifiMonitorOk && wifiState.rssiValid) {
            node["rssi_dbm"] = wifiState.rssiDbm;
        } else {
            node["rssi_dbm"] = nullptr;
        }

        node["rssi_ema_valid"] =
            wifiMonitorOk &&
            wifiState.associated &&
            wifiState.rssiEmaInitialized;

        if (
            wifiMonitorOk &&
            wifiState.associated &&
            wifiState.rssiEmaInitialized
        ) {
            node["rssi_ema_dbm"] = wifiState.rssiEmaDbm;
        } else {
            node["rssi_ema_dbm"] = nullptr;
        }
    }

    emitSystemRecord(record);
}


void emitNodeDataStateTransition(
    size_t nodeIndex,
    NodeDataState oldState,
    NodeDataState newState,
    uint32_t nowMs
) {
    JsonDocument record;

    const Config::NodeConfig &node = Config::NODES[nodeIndex];
    const LatestNodeState &latest = latestNodeStates[nodeIndex];

    record["record_type"] = "node_state_transition";
    record["event_type"] = "DATA_STATE_CHANGE";
    record["node_id"] = node.nodeId;
    record["node_name"] = node.name;
    record["old_data_state"] = dataStateName(oldState);
    record["new_data_state"] = dataStateName(newState);
    record["link_state"] = getNodeLinkState(nodeIndex);
    record["has_data"] = latest.hasData;
    record["latest_seq"] = latest.hasData ? latest.latestSeq : 0;
    record["state_version"] = latest.stateVersion;

    if (latest.hasData) {
        record["age_ms"] =
            static_cast<uint32_t>(nowMs - latest.lastRxUptimeMs);
    } else {
        record["age_ms"] = nullptr;
    }

    emitSystemRecord(record);
}


void emitDataStateTransitions(uint32_t nowMs) {
    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        const NodeDataState currentState =
            getNodeDataState(i, nowMs);

        if (currentState == lastReportedDataState[i]) {
            continue;
        }

        const NodeDataState previousState =
            lastReportedDataState[i];

        lastReportedDataState[i] = currentState;

        emitNodeDataStateTransition(
            i,
            previousState,
            currentState,
            nowMs
        );

        // Emit a snapshot when a node first provides fresh data, becomes stale,
        // or returns with fresh data after a stale interval. The cached payload
        // remains available in all three cases.
        if (currentState == NodeDataState::AVAILABLE) {
            emitClusterSnapshot("NODE_DATA_AVAILABLE");
        } else if (currentState == NodeDataState::STALE) {
            emitClusterSnapshot("NODE_BECAME_STALE");
        }
    }
}


void emitZoneTransition(uint8_t oldZone, uint8_t newZone) {
    JsonDocument record;

    record["record_type"] = "zone_transition";
    record["event_type"] = "ZONE_CHANGE";

    record["old_zone_id"] =
        (oldZone == UNKNOWN_ZONE_ID)
        ? -1
        : static_cast<int>(oldZone);

    record["new_zone_id"] = static_cast<int>(newZone);
    record["zone_id"] = static_cast<int>(newZone);
    record["zone_label"] = zoneLabel(newZone);
    record["connected_mask"] = getConnectedMask();
    record["usable_mask"] = getUsableMask(millis());

    emitSystemRecord(record);

    // Include the retained payload of nodes that are no longer connected.
    emitClusterSnapshot("ZONE_TRANSITION");
}


void updateZoneDebounce(uint8_t observedMask) {
    if (observedMask == currentZoneId) {
        candidateZoneId = observedMask;
        candidateZonePolls = 0;
        return;
    }

    if (candidateZoneId != observedMask) {
        candidateZoneId = observedMask;
        candidateZonePolls = 1;
        return;
    }

    if (candidateZonePolls < Config::ZONE_CONFIRM_POLLS) {
        candidateZonePolls++;
    }

    if (
        candidateZonePolls >= Config::ZONE_CONFIRM_POLLS &&
        currentZoneId != candidateZoneId
    ) {
        const uint8_t oldZone = currentZoneId;
        currentZoneId = candidateZoneId;
        candidateZonePolls = 0;

        emitZoneTransition(oldZone, currentZoneId);
    }
}


void emitWifiStatus(uint8_t observedMask) {
    JsonDocument record;

    const uint32_t nowMs = millis();

    record["record_type"] = "wifi_status";
    record["wifi_monitor_ok"] = wifiMonitorOk;
    record["station_count"] = wifiMonitorStationCount;

    record["connected_mask"] =
        wifiMonitorOk ? observedMask : -1;

    record["usable_mask"] =
        wifiMonitorOk ? getUsableMask(nowMs) : -1;

    record["raw_zone_id"] =
        wifiMonitorOk ? observedMask : -1;

    record["zone_id"] =
        (currentZoneId == UNKNOWN_ZONE_ID)
        ? -1
        : static_cast<int>(currentZoneId);

    record["zone_label"] =
        (currentZoneId == UNKNOWN_ZONE_ID)
        ? "UNKNOWN"
        : zoneLabel(currentZoneId);

    JsonArray nodes = record["nodes"].to<JsonArray>();

    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        const Config::NodeConfig &config = Config::NODES[i];
        const LatestNodeState &latest = latestNodeStates[i];
        const WifiNodeMonitorState &wifiState =
            wifiNodeMonitorStates[i];

        JsonObject node = nodes.add<JsonObject>();

        node["node_id"] = config.nodeId;
        node["node_name"] = config.name;
        node["link_state"] = getNodeLinkState(i);
        node["data_state"] = dataStateName(
            getNodeDataState(i, nowMs)
        );

        node["has_data"] = latest.hasData;
        node["latest_seq"] = latest.hasData ? latest.latestSeq : 0;
        node["state_version"] = latest.stateVersion;

        if (latest.hasData) {
            node["age_ms"] =
                static_cast<uint32_t>(nowMs - latest.lastRxUptimeMs);
        } else {
            node["age_ms"] = nullptr;
        }

        node["rssi_valid"] =
            wifiMonitorOk && wifiState.rssiValid;

        if (wifiMonitorOk && wifiState.rssiValid) {
            node["rssi_dbm"] = wifiState.rssiDbm;
        } else {
            node["rssi_dbm"] = nullptr;
        }

        node["rssi_ema_valid"] =
            wifiMonitorOk &&
            wifiState.associated &&
            wifiState.rssiEmaInitialized;

        if (
            wifiMonitorOk &&
            wifiState.associated &&
            wifiState.rssiEmaInitialized
        ) {
            node["rssi_ema_dbm"] = wifiState.rssiEmaDbm;
        } else {
            node["rssi_ema_dbm"] = nullptr;
        }
    }

    emitSystemRecord(record);
}


void runWifiZoneMonitor() {
    const uint32_t nowMs = millis();

    if (
        static_cast<uint32_t>(nowMs - lastWifiMonitorMs) <
        Config::WIFI_MONITOR_INTERVAL_MS
    ) {
        return;
    }

    lastWifiMonitorMs = nowMs;

    uint32_t stationCount = 0;

    if (!collectWifiStationSnapshot(stationCount)) {
        wifiMonitorOk = false;
        wifiMonitorStationCount = 0;

        // Data freshness is independent of the AP station-list API. Continue
        // evaluating AVAILABLE/STALE transitions even when link monitoring
        // temporarily fails.
        emitDataStateTransitions(nowMs);
        emitWifiStatus(0);
        return;
    }

    wifiMonitorOk = true;
    wifiMonitorStationCount = stationCount;

    const uint8_t observedMask = getConnectedMask();

    updateZoneDebounce(observedMask);
    emitDataStateTransitions(nowMs);
    emitWifiStatus(observedMask);
}


// =====================================================
// 27. QOS CALCULATION
// =====================================================

QosSnapshot calculateQos(
    NodeState &state,
    uint32_t nowMs,
    bool isUniquePacket
) {

    QosSnapshot qos;

    // PDR/PLR are evaluated over the observed TX_OK sequence interval:
    // [first observed tx_ok, highest observed tx_ok]. validatePacket()
    // enforces tx_ok == seq, so sequence gaps represent missing successful
    // transmissions within the measured UGV reception window.
    const uint64_t expected =
        state.sequence.expectedPackets();

    const uint64_t unique =
        state.sequence.uniqueRx();


    if (expected > 0) {

        qos.pdrPct =
            (
                static_cast<float>(unique) /
                static_cast<float>(expected)
            ) * 100.0f;

        if (qos.pdrPct > 100.0f) {

            qos.pdrPct = 100.0f;
        }

        qos.plrPct = 100.0f - qos.pdrPct;
    }


    if (state.hasFirstValidPacket) {

        const uint32_t elapsed =
            nowMs - state.firstValidRxMs;

        if (elapsed > 0) {

            qos.throughputBps =
                (
                    static_cast<float>(
                        state.uniquePayloadBytes
                    ) * 8.0f * 1000.0f
                ) / static_cast<float>(elapsed);
        }
    }


    if (isUniquePacket) {

        if (state.hasLastUniqueRx) {

            qos.iatMs = static_cast<float>(
                nowMs - state.lastUniqueRxMs
            );

            qos.iatValid = true;


            if (state.hasPreviousIat) {

                qos.iatJitterMs = fabsf(
                    qos.iatMs - state.previousIatMs
                );

                qos.iatJitterValid = true;
            }


            state.previousIatMs = qos.iatMs;

            state.hasPreviousIat = true;
        }


        state.lastUniqueRxMs = nowMs;

        state.hasLastUniqueRx = true;
    }


    return qos;
}


QosSnapshot getCurrentQos(int nodeIndex) {

    if (nodeIndex < 0) {

        return QosSnapshot{};
    }

    return calculateQos(
        nodeStates[nodeIndex],
        millis(),
        false
    );
}


// =====================================================
// 28. INVALID PACKET COUNTERS
// =====================================================

void markInvalidPacket(int nodeIndex) {

    totalInvalidDatagrams++;

    if (nodeIndex >= 0) {

        nodeStates[nodeIndex].invalidDatagrams++;
    }
}


// =====================================================
// 29. TELEMETRY METADATA
// =====================================================

struct PacketMeta {

    const char* status = "UNKNOWN";

    IPAddress senderIP;

    uint16_t senderPort = 0;

    int packetBytes = 0;

    int nodeIndex = -1;

    int payloadNodeId = -1;

    const char* bootId = "";

    uint32_t seq = 0;

    uint32_t txAttempt = 0;

    uint32_t txOk = 0;

    uint32_t txFail = 0;

    uint64_t txTimestamp = 0;

    int rssiDbm = -127;

    bool rssiValid = false;

    int stationCount = 0;

    const char* decisionLabel = "";

    float decisionScore = 0.0f;

    const char* payloadJson = "";

    bool sessionChanged = false;
};


// =====================================================
// 30. SERIAL TELEMETRY + MICROSD LOGGING
// =====================================================

void emitTelemetryRecord(
    const PacketMeta &p,
    const QosSnapshot &qos
) {

    JsonDocument record;


    record["record_type"] = "udp_rx";

    record["rx_uptime_ms"] = millis();

    record["src_ip"] = p.senderIP.toString();

    record["src_port"] = p.senderPort;

    record["packet_bytes"] = p.packetBytes;

    record["status"] = p.status;


    if (p.nodeIndex >= 0) {

        const Config::NodeConfig &node =
            Config::NODES[p.nodeIndex];

        NodeState &state =
            nodeStates[p.nodeIndex];


        record["node_id"] = node.nodeId;

        record["node_name"] = node.name;

        record["expected_src_port"] =
            node.sourcePort;

        record["session_index"] =
            state.sessionIndex;

        record["first_seq"] =
            state.sequence.firstSequence();

        record["expected_rx_window"] =
            state.sequence.expectedPackets();

        // tx_ok is validated to equal seq in validatePacket(), so the
        // sequence interval is the observed successful-transmission window.
        record["qos_basis"] = "TX_OK_SEQUENCE_WINDOW";
        record["qos_window_first_tx_ok"] =
            state.sequence.firstSequence();
        record["qos_window_last_tx_ok"] =
            state.sequence.highestSeq();
        record["qos_expected_tx_ok"] =
            state.sequence.expectedPackets();
        record["qos_unique_rx"] =
            state.sequence.uniqueRx();

    } else {

        record["node_id"] = -1;

        record["node_name"] = "UNKNOWN";

        record["expected_src_port"] = 0;

        record["session_index"] = 0;

        record["first_seq"] = 0;

        record["expected_rx_window"] = 0;
    }


    record["payload_node_id"] = p.payloadNodeId;

    if (p.bootId != nullptr && p.bootId[0] != '\0') {

        record["boot_id"] = p.bootId;

    } else {

        record["boot_id"] = nullptr;
    }


    record["session_changed"] = p.sessionChanged;

    record["seq"] = p.seq;

    record["tx_attempt"] = p.txAttempt;

    record["tx_ok"] = p.txOk;

    record["tx_fail"] = p.txFail;

    record["tx_ts_utc_ms"] = p.txTimestamp;


    record["rssi_dbm"] = p.rssiDbm;

    record["rssi_valid"] = p.rssiValid;

    record["station_count"] = p.stationCount;


    if (p.nodeIndex >= 0) {

        record["rx_datagrams"] =
            nodeStates[p.nodeIndex].rxDatagrams;

        record["invalid_rx"] =
            nodeStates[p.nodeIndex].invalidDatagrams;

    } else {

        record["rx_datagrams"] = 0;

        record["invalid_rx"] = 0;
    }


    record["rx_datagrams_total"] =
        totalRxDatagrams;

    record["invalid_rx_total"] =
        totalInvalidDatagrams;


    if (p.nodeIndex >= 0) {

        NodeState &state =
            nodeStates[p.nodeIndex];

        record["unique_rx"] =
            state.sequence.uniqueRx();

        record["duplicate_rx"] =
            state.sequence.duplicates();

        record["out_of_order_rx"] =
            state.sequence.outOfOrder();

        record["outside_window_rx"] =
            state.sequence.outsideWindow();

        record["highest_seq"] =
            state.sequence.highestSeq();

        record["missing_est"] =
            state.sequence.missing();

    } else {

        record["unique_rx"] = 0;

        record["duplicate_rx"] = 0;

        record["out_of_order_rx"] = 0;

        record["outside_window_rx"] = 0;

        record["highest_seq"] = 0;

        record["missing_est"] = 0;
    }


    record["pdr_est_pct"] = qos.pdrPct;

    record["plr_est_pct"] = qos.plrPct;

    record["throughput_bps"] = qos.throughputBps;


    if (qos.iatValid) {

        record["iat_ms"] = qos.iatMs;

    } else {

        record["iat_ms"] = nullptr;
    }


    if (qos.iatJitterValid) {

        record["iat_jitter_ms"] =
            qos.iatJitterMs;

    } else {

        record["iat_jitter_ms"] = nullptr;
    }


    record["owd_ms"] = nullptr;


    record["decision_class"] =
        (p.decisionLabel != nullptr)
        ? p.decisionLabel
        : "";

    record["decision_score"] =
        p.decisionScore;

    record["payload_json"] =
        (p.payloadJson != nullptr)
        ? p.payloadJson
        : "";


    record["ugv_boot_id"] = ugvBootId;

    record["run_id"] =
        String("run_") + ugvBootId;


    String telemetryJson;

    telemetryJson.reserve(
        SDConfig::MAX_RECORD_SIZE
    );

    serializeJson(record, telemetryJson);


    Serial.print("TELEMETRY_JSON:");

    Serial.println(telemetryJson);

    ugvBleTelemetry.enqueueLine("TELEMETRY_JSON:", telemetryJson.c_str());

    queueSDRecord(
        SDRecordType::TELEMETRY,
        telemetryJson.c_str()
    );
}


// =====================================================
// 31. SERIAL DEBUG OUTPUT
// =====================================================

void printAcceptedPacket(
    JsonDocument &doc,
    int nodeIndex,
    int packetBytes,
    int rssiDbm,
    bool rssiValid,
    const QosSnapshot &qos
) {

    NodeState &state =
        nodeStates[nodeIndex];

    const Config::NodeConfig &node =
        Config::NODES[nodeIndex];


    Serial.println();

    Serial.printf(
        "========== %s UDP RX ==========\n",
        node.name
    );


    Serial.printf(
        "Node ID       : %u\n",
        node.nodeId
    );

    Serial.printf(
        "Boot ID       : %s\n",
        doc["boot_id"].as<const char*>()
    );

    Serial.printf(
        "Sequence      : %lu\n",
        static_cast<unsigned long>(
            doc["seq"].as<uint32_t>()
        )
    );

    Serial.printf(
        "Payload Size  : %d bytes\n",
        packetBytes
    );


    Serial.print("Features      : ");

    serializeJson(
        doc["data"]["features"],
        Serial
    );

    Serial.println();


    Serial.print("Decision      : ");

    serializeJson(
        doc["data"]["decision"],
        Serial
    );

    Serial.println();

    if (doc["data"]["gnss"].is<JsonObject>()) {
        JsonObject gnss = doc["data"]["gnss"].as<JsonObject>();
        const bool fixValid = gnss["fix_valid"].as<bool>();
        const char* fixType = gnss["fix_type"].is<const char*>() ? gnss["fix_type"].as<const char*>() : "NO_FIX";
        const int sats = gnss["satellites_used"].is<int>() ? gnss["satellites_used"].as<int>() : 0;
        if (fixValid && isJsonNumber(gnss["latitude_deg"]) && isJsonNumber(gnss["longitude_deg"])) {
            Serial.printf(
                "GNSS          : FIX %s (%.6f, %.6f) | sat=%d\n",
                fixType,
                gnss["latitude_deg"].as<double>(),
                gnss["longitude_deg"].as<double>(),
                sats
            );
        } else {
            Serial.printf(
                "GNSS          : NO_FIX (sat=%d)\n",
                sats
            );
        }
    }


    if (rssiValid) {

        Serial.printf(
            "RSSI AP-side  : %d dBm\n",
            rssiDbm
        );

    } else {

        Serial.println("RSSI AP-side  : N/A");
    }


    Serial.println("---------- NODE QOS ----------");


    Serial.printf(
        "Unique RX     : %llu\n",
        static_cast<unsigned long long>(
            state.sequence.uniqueRx()
        )
    );

    Serial.printf(
        "Duplicate RX  : %llu\n",
        static_cast<unsigned long long>(
            state.sequence.duplicates()
        )
    );

    Serial.printf(
        "Out of order  : %llu\n",
        static_cast<unsigned long long>(
            state.sequence.outOfOrder()
        )
    );

    Serial.printf(
        "Missing est.  : %llu\n",
        static_cast<unsigned long long>(
            state.sequence.missing()
        )
    );


    Serial.printf(
        "PDR           : %.2f %%\n",
        qos.pdrPct
    );

    Serial.printf(
        "PLR           : %.2f %%\n",
        qos.plrPct
    );

    Serial.printf(
        "Throughput    : %.2f bit/s\n",
        qos.throughputBps
    );


    if (qos.iatValid) {

        Serial.printf(
            "IAT           : %.2f ms\n",
            qos.iatMs
        );

    } else {

        Serial.println("IAT           : N/A");
    }


    if (qos.iatJitterValid) {

        Serial.printf(
            "IAT variation : %.2f ms\n",
            qos.iatJitterMs
        );

    } else {

        Serial.println("IAT variation : N/A");
    }


    Serial.println(
        "One-way delay : N/A (UTC not synchronized)"
    );

    Serial.println("==============================");
}


// =====================================================
// 32. UDP BUFFER MANAGEMENT
// =====================================================

void discardCurrentDatagram() {

    uint8_t discardBuffer[64];

    while (udp.available() > 0) {

        const int availableBytes =
            udp.available();

        const size_t chunk =
            (availableBytes > static_cast<int>(
                sizeof(discardBuffer)
            ))
            ? sizeof(discardBuffer)
            : static_cast<size_t>(availableBytes);


        const int readBytes =
            udp.read(discardBuffer, chunk);

        if (readBytes <= 0) {
            break;
        }
    }
}


// =====================================================
// 33. MAIN UDP RECEIVER
// =====================================================

void handleUDP() {

    const int packetSize =
        udp.parsePacket();

    if (packetSize <= 0) {
        return;
    }


    totalRxDatagrams++;


    PacketMeta meta;

    meta.senderIP = udp.remoteIP();

    meta.senderPort = udp.remotePort();

    meta.packetBytes = packetSize;

    meta.nodeIndex =
        findNodeIndexByIP(meta.senderIP);


    if (meta.nodeIndex >= 0) {

        nodeStates[meta.nodeIndex].rxDatagrams++;
    }


    meta.rssiDbm = getStationRssiByIP(
        meta.senderIP,
        meta.rssiValid,
        meta.stationCount
    );


    if (
        packetSize >
        static_cast<int>(Config::MAX_UDP_PAYLOAD)
    ) {

        discardCurrentDatagram();

        markInvalidPacket(meta.nodeIndex);

        meta.status = "PAYLOAD_TOO_LARGE";

        emitTelemetryRecord(
            meta,
            getCurrentQos(meta.nodeIndex)
        );

        return;
    }


    const int bytesRead =
        udp.read(rxBuffer, packetSize);


    if (
        bytesRead != packetSize ||
        bytesRead <= 0
    ) {

        discardCurrentDatagram();

        markInvalidPacket(meta.nodeIndex);

        meta.status = "READ_ERROR";

        emitTelemetryRecord(
            meta,
            getCurrentQos(meta.nodeIndex)
        );

        return;
    }


    rxBuffer[bytesRead] = '\0';


    if (meta.nodeIndex < 0) {

        markInvalidPacket(-1);

        meta.status = "UNKNOWN_SOURCE_IP";

        meta.payloadJson = rxBuffer;

        emitTelemetryRecord(
            meta,
            QosSnapshot{}
        );

        return;
    }


    const Config::NodeConfig &node =
        Config::NODES[meta.nodeIndex];


    if (meta.senderPort != node.sourcePort) {

        markInvalidPacket(meta.nodeIndex);

        meta.status = "UNEXPECTED_SOURCE_PORT";

        meta.payloadJson = rxBuffer;

        emitTelemetryRecord(
            meta,
            getCurrentQos(meta.nodeIndex)
        );

        return;
    }


    JsonDocument doc;

    const DeserializationError jsonError =
        deserializeJson(
            doc,
            static_cast<const char*>(rxBuffer),
            static_cast<size_t>(bytesRead)
        );


    if (jsonError) {

        markInvalidPacket(meta.nodeIndex);

        meta.status = "INVALID_JSON";

        meta.payloadJson = rxBuffer;

        Serial.print("[JSON ERROR] ");

        Serial.println(jsonError.c_str());

        emitTelemetryRecord(
            meta,
            getCurrentQos(meta.nodeIndex)
        );

        return;
    }


    meta.payloadNodeId =
        doc["node_id"].is<int>()
        ? doc["node_id"].as<int>()
        : -1;


    meta.bootId =
        doc["boot_id"].is<const char*>()
        ? doc["boot_id"].as<const char*>()
        : "";


    meta.seq =
        doc["seq"].as<uint32_t>();

    meta.txAttempt =
        doc["tx_attempt"].as<uint32_t>();

    meta.txOk =
        doc["tx_ok"].as<uint32_t>();

    meta.txFail =
        doc["tx_fail"].as<uint32_t>();

    meta.txTimestamp =
        doc["tx_ts_utc_ms"].as<uint64_t>();

    meta.payloadJson = rxBuffer;


    const char* validation =
        validatePacket(
            doc,
            node.nodeId
        );


    if (strcmp(validation, "VALID") != 0) {

        markInvalidPacket(meta.nodeIndex);

        meta.status = validation;

        Serial.print("[REJECTED] ");

        Serial.println(validation);

        emitTelemetryRecord(
            meta,
            getCurrentQos(meta.nodeIndex)
        );

        return;
    }


    NodeState &state =
        nodeStates[meta.nodeIndex];


    if (
        !state.hasBootId ||
        strcmp(state.bootId, meta.bootId) != 0
    ) {

        state.startNewSession(meta.bootId);

        meta.sessionChanged = true;

        Serial.printf(
            "[NEW SESSION] Node %u | Boot ID: %s | Session: %lu\n",
            node.nodeId,
            meta.bootId,
            static_cast<unsigned long>(
                state.sessionIndex
            )
        );
    }


    const SequenceTracker::Result seqResult =
        state.sequence.observe(meta.seq);


    const bool isUnique =

        seqResult == SequenceTracker::Result::FIRST ||

        seqResult == SequenceTracker::Result::IN_ORDER ||

        seqResult == SequenceTracker::Result::OUT_OF_ORDER_NEW;


    const uint32_t nowMs = millis();


    if (isUnique) {

        if (!state.hasFirstValidPacket) {

            state.hasFirstValidPacket = true;

            state.firstValidRxMs = nowMs;
        }

        state.uniquePayloadBytes +=
            static_cast<uint64_t>(packetSize);
    }


    QosSnapshot qos = calculateQos(
        state,
        nowMs,
        isUnique
    );

    // The latest-state cache only accepts a new highest sequence. A delayed
    // out-of-order packet is logged for QoS but must not replace newer data.
    if (
        seqResult == SequenceTracker::Result::FIRST ||
        seqResult == SequenceTracker::Result::IN_ORDER
    ) {
        updateLatestState(
            meta.nodeIndex,
            doc,
            meta.bootId,
            meta.seq,
            rxBuffer
        );
    }


    switch (seqResult) {

        case SequenceTracker::Result::DUPLICATE:

            meta.status = "DUPLICATE";

            Serial.println(
                "[WARNING] Duplicate sequence"
            );

            break;


        case SequenceTracker::Result::OUTSIDE_WINDOW:

            meta.status = "OUTSIDE_WINDOW";

            Serial.println(
                "[WARNING] Sequence outside tracking window"
            );

            break;


        case SequenceTracker::Result::OUT_OF_ORDER_NEW:

            meta.status = "OUT_OF_ORDER";

            Serial.println(
                "[WARNING] Out-of-order packet"
            );

            break;


        default:

            meta.status = "ACCEPTED";

            break;
    }


    if (isUnique) {

        printAcceptedPacket(
            doc,
            meta.nodeIndex,
            packetSize,
            meta.rssiDbm,
            meta.rssiValid,
            qos
        );
    }


    emitTelemetryRecord(
        meta,
        qos
    );
}


// =====================================================
// 34. WIFI STATION EVENTS
// =====================================================

struct WifiEventLogItem {
    bool connected = false;
    uint8_t mac[6] = {0};
    uint8_t aid = 0;
};

constexpr size_t WIFI_EVENT_LOG_CAPACITY = 8;
WifiEventLogItem wifiEventLogQueue[WIFI_EVENT_LOG_CAPACITY];
size_t wifiEventLogHead = 0;
size_t wifiEventLogTail = 0;
size_t wifiEventLogCount = 0;
portMUX_TYPE wifiEventLogMux = portMUX_INITIALIZER_UNLOCKED;

void enqueueWifiEventLog(bool connected, const uint8_t mac[6], uint8_t aid) {
    portENTER_CRITICAL(&wifiEventLogMux);
    if (wifiEventLogCount < WIFI_EVENT_LOG_CAPACITY) {
        WifiEventLogItem &slot = wifiEventLogQueue[wifiEventLogTail];
        slot.connected = connected;
        memcpy(slot.mac, mac, sizeof(slot.mac));
        slot.aid = aid;
        wifiEventLogTail = (wifiEventLogTail + 1U) % WIFI_EVENT_LOG_CAPACITY;
        wifiEventLogCount++;
    }
    portEXIT_CRITICAL(&wifiEventLogMux);
}

void flushWifiEventLogs() {
    for (;;) {
        WifiEventLogItem item{};
        bool hasItem = false;

        portENTER_CRITICAL(&wifiEventLogMux);
        if (wifiEventLogCount > 0U) {
            item = wifiEventLogQueue[wifiEventLogHead];
            wifiEventLogHead = (wifiEventLogHead + 1U) % WIFI_EVENT_LOG_CAPACITY;
            wifiEventLogCount--;
            hasItem = true;
        }
        portEXIT_CRITICAL(&wifiEventLogMux);

        if (!hasItem) {
            break;
        }

        Serial.printf(
            "%s MAC: %02X:%02X:%02X:%02X:%02X:%02X | AID: %u\n",
            item.connected ? "[STA CONNECTED]" : "[STA DISCONNECTED]",
            item.mac[0],
            item.mac[1],
            item.mac[2],
            item.mac[3],
            item.mac[4],
            item.mac[5],
            static_cast<unsigned>(item.aid)
        );
    }
}


void onWiFiEvent(
    WiFiEvent_t event,
    WiFiEventInfo_t info
) {

    switch (event) {

        case ARDUINO_EVENT_WIFI_AP_STACONNECTED:

            enqueueWifiEventLog(
                true,
                info.wifi_ap_staconnected.mac,
                info.wifi_ap_staconnected.aid
            );

            break;


        case ARDUINO_EVENT_WIFI_AP_STADISCONNECTED:

            enqueueWifiEventLog(
                false,
                info.wifi_ap_stadisconnected.mac,
                info.wifi_ap_stadisconnected.aid
            );

            break;


        default:

            break;
    }
}


// =====================================================
// 35. SOFTAP INITIALIZATION
// =====================================================

bool setupSoftAP() {

    WiFi.onEvent(onWiFiEvent);

    WiFi.mode(WIFI_AP);


    if (
        !WiFi.softAPConfig(
            Config::AP_IP,
            Config::GATEWAY,
            Config::SUBNET
        )
    ) {

        Serial.println(
            "[ERROR] SoftAP IP configuration failed"
        );

        return false;
    }


    if (
        !WiFi.softAP(
            Config::AP_SSID,
            Config::AP_PASSWORD,
            Config::AP_CHANNEL,
            false,
            Config::MAX_STATIONS
        )
    ) {

        Serial.println(
            "[ERROR] SoftAP initialization failed"
        );

        return false;
    }


    Serial.println();

    Serial.println("===== UGV MULTI-NODE SOFTAP =====");

    Serial.print("SSID    : ");
    Serial.println(Config::AP_SSID);

    Serial.print("IP      : ");
    Serial.println(WiFi.softAPIP());

    Serial.print("Channel : ");
    Serial.println(Config::AP_CHANNEL);

    Serial.printf(
        "Max STA  : %u\n",
        Config::MAX_STATIONS
    );

    Serial.println("Nodes    : SHM / STABILITY / VICTIM");

    Serial.println("=================================");

    return true;
}


// =====================================================
// 36. UDP INITIALIZATION
// =====================================================

bool setupUDP() {

    if (udp.begin(Config::UDP_PORT) != 1) {

        Serial.println("[ERROR] UDP begin failed");

        return false;
    }


    Serial.printf(
        "[UDP] Receiver listening on port %u\n",
        Config::UDP_PORT
    );

    return true;
}


// =====================================================
// 36B. SIK RADIO CRC-32, SETUP & PACED BUFFER FORWARDER
// =====================================================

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


bool parseSiKHexUint32(const char* text, size_t len, uint32_t& outValue) {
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


float computeHaversineMeters(double lat1, double lon1, double lat2, double lon2) {
    constexpr double kEarthRadiusM = 6371000.0;
    const double p1 = lat1 * (M_PI / 180.0);
    const double p2 = lat2 * (M_PI / 180.0);
    const double dp = (lat2 - lat1) * (M_PI / 180.0);
    const double dl = (lon2 - lon1) * (M_PI / 180.0);
    const double sdp = sin(dp * 0.5);
    const double sdl = sin(dl * 0.5);
    double h = (sdp * sdp) + (cos(p1) * cos(p2) * sdl * sdl);
    if (h > 1.0) {
        h = 1.0;
    } else if (h < 0.0) {
        h = 0.0;
    }
    return static_cast<float>(2.0 * kEarthRadiusM * asin(sqrt(h)));
}


uint8_t getBufferedNodeMask() {
    uint8_t mask = 0;
    for (size_t i = 0; i < Config::NODE_COUNT; i++) {
        if (latestNodeStates[i].hasData) {
            mask |= static_cast<uint8_t>(1U << i);
        }
    }
    return mask;
}


float getSiKTxThroughputBps(uint32_t nowMs) {
    if (!sikState.hasFirstTx) {
        return 0.0f;
    }
    const uint32_t elapsedMs = static_cast<uint32_t>(nowMs - sikState.firstTxMs);
    if (elapsedMs == 0) {
        return 0.0f;
    }
    return (static_cast<float>(sikState.txBytesTotal) * 8.0f * 1000.0f) / static_cast<float>(elapsedMs);
}


void setupSiKRadio() {
    Serial1.setTxBufferSize(SiKConfig::TX_BUFFER_BYTES);
    Serial1.setRxBufferSize(SiKConfig::RX_BUFFER_BYTES);
    // ESP32 HardwareSerial::begin signature: (baud, config, rxPin, txPin)
    Serial1.begin(
        SiKConfig::UART_BAUD,
        SERIAL_8N1,
        SiKConfig::RX_PIN,
        SiKConfig::TX_PIN
    );

    sikState.ready = true;
    sikState.lastStatusEmitMs = millis();

    Serial.println();
    Serial.println("===== SIK RADIO TELEMETRY (UART1) =====");
    Serial.printf("Baud / Pins : %lu baud | TX=GPIO%d | RX=GPIO%d\n",
        static_cast<unsigned long>(SiKConfig::UART_BAUD),
        SiKConfig::TX_PIN,
        SiKConfig::RX_PIN);
    Serial.printf("Radio Prof  : NetID=%u | Air=%u kbps | Power=%u dBm | ECC=%u | RTSCTS=%u\n",
        SiKConfig::NET_ID,
        SiKConfig::AIR_SPEED_KBPS,
        SiKConfig::TX_POWER_DBM,
        SiKConfig::ECC_ENABLED ? 1 : 0,
        SiKConfig::RTSCTS_ENABLED ? 1 : 0);
    Serial.printf("Band / Ch   : %lu-%lu kHz (%u ch) | MaxWin=%u ms | Pacing>=%lu ms\n",
        static_cast<unsigned long>(SiKConfig::MIN_FREQ_KHZ),
        static_cast<unsigned long>(SiKConfig::MAX_FREQ_KHZ),
        SiKConfig::NUM_CHANNELS,
        SiKConfig::MAX_WINDOW_MS,
        static_cast<unsigned long>(SiKConfig::MIN_TX_INTERVAL_MS));
    Serial.println("=======================================");
}


bool transmitSiKFrame(
    const char* frameType,
    int nodeIndex,
    uint32_t nodeSeq,
    uint32_t stateVersion,
    uint32_t sikSeq,
    uint32_t nowMs,
    const String& jsonPayload,
    uint64_t ugvTxUtcMs = 0
) {
    if (!sikState.ready) {
        return false;
    }

    const size_t payloadLen = jsonPayload.length();
    if (payloadLen == 0 || payloadLen > SiKConfig::MAX_JSON_PAYLOAD) {
        sikState.txErrorCount++;
        Serial.printf("[SIK][ERROR] Frame payload size %lu exceeds limit %lu\n",
            static_cast<unsigned long>(payloadLen),
            static_cast<unsigned long>(SiKConfig::MAX_JSON_PAYLOAD));
        return false;
    }

    const uint32_t crc = computeCrc32(
        reinterpret_cast<const uint8_t*>(jsonPayload.c_str()),
        payloadLen
    );

    const int frameLen = snprintf(
        sikState.activeFrameBuf,
        sizeof(sikState.activeFrameBuf),
        "@SIK|%08lX|%s\n",
        static_cast<unsigned long>(crc),
        jsonPayload.c_str()
    );

    if (frameLen <= 0 || frameLen >= static_cast<int>(sizeof(sikState.activeFrameBuf))) {
        sikState.txErrorCount++;
        return false;
    }

    const size_t totalLen = static_cast<size_t>(frameLen);
    const size_t firstChunk = (totalLen < SiKConfig::TX_CHUNK_BYTES)
        ? totalLen
        : SiKConfig::TX_CHUNK_BYTES;

    // Non-blocking guard: never stall UDP RX or SoftAP monitoring when UART TX fills.
    if (Serial1.availableForWrite() < static_cast<int>(firstChunk)) {
        sikState.txDeferredCount++;
        return false;
    }

    const size_t written = Serial1.write(
        reinterpret_cast<const uint8_t*>(sikState.activeFrameBuf),
        firstChunk
    );

    if (written != firstChunk) {
        sikState.txErrorCount++;
        return false;
    }

    sikState.activeFrameLen = totalLen;
    sikState.activeFrameSent = written;
    sikState.lastChunkTxMs = nowMs;

    if (!sikState.hasFirstTx) {
        sikState.hasFirstTx = true;
        sikState.firstTxMs = nowMs;
    }

    sikState.txOkCount++;
    sikState.txBytesTotal += static_cast<uint64_t>(totalLen);
    sikState.lastTxMs = nowMs;

    char crcHex[9];
    snprintf(crcHex, sizeof(crcHex), "%08lX", static_cast<unsigned long>(crc));

    JsonDocument txRecord;
    txRecord["record_type"] = "sik_tx";
    txRecord["ugv_id"] = SiKConfig::UGV_ID;
    txRecord["sik_seq"] = sikSeq;
    txRecord["frame_type"] = frameType;
    if (nodeIndex >= 0 && nodeIndex < static_cast<int>(Config::NODE_COUNT)) {
        txRecord["node_id"] = Config::NODES[nodeIndex].nodeId;
        txRecord["node_name"] = Config::NODES[nodeIndex].name;
        txRecord["node_seq"] = nodeSeq;
        txRecord["state_version"] = stateVersion;
    } else {
        txRecord["node_id"] = -1;
        txRecord["node_name"] = "CLUSTER";
        txRecord["node_seq"] = 0;
        txRecord["state_version"] = 0;
    }
    txRecord["frame_bytes"] = frameLen;
    txRecord["payload_bytes"] = static_cast<int>(payloadLen);
    txRecord["crc32_hex"] = crcHex;
    txRecord["ugv_tx_ms"] = nowMs;
    if (ugvTxUtcMs >= 1577836800000ULL) {
        txRecord["ugv_tx_utc_ms"] = ugvTxUtcMs;
    } else {
        txRecord["ugv_tx_utc_ms"] = nullptr;
    }
    txRecord["sik_tx_ok"] = sikState.txOkCount;
    txRecord["sik_tx_deferred"] = sikState.txDeferredCount;
    txRecord["sik_tx_errors"] = sikState.txErrorCount;
    txRecord["throughput_bps"] = getSiKTxThroughputBps(nowMs);
    txRecord["sik_rf_state"] = sikState.rfLinkState;
    txRecord["sik_rssi_valid"] = sikState.localRssiValid || sikState.remoteRssiValid;
    if (sikState.localRssiValid) {
        txRecord["sik_rssi_dbm"] = roundf(sikState.localRssiDbm * 10.0f) / 10.0f;
    } else {
        txRecord["sik_rssi_dbm"] = nullptr;
    }
    if (sikState.remoteRssiValid) {
        txRecord["sik_rem_rssi_dbm"] = roundf(sikState.remoteRssiDbm * 10.0f) / 10.0f;
    } else {
        txRecord["sik_rem_rssi_dbm"] = nullptr;
    }
    if (sikState.localNoiseRaw > 0) {
        txRecord["sik_noise_dbm"] = roundf(sikState.localNoiseDbm * 10.0f) / 10.0f;
    } else {
        txRecord["sik_noise_dbm"] = nullptr;
    }
    if (sikState.localRssiValid && sikState.localNoiseRaw > 0) {
        txRecord["sik_snr_db"] = roundf(sikState.localSnrDb * 10.0f) / 10.0f;
    } else {
        txRecord["sik_snr_db"] = nullptr;
    }
    if (nodeIndex >= 0 && nodeIndex < static_cast<int>(Config::NODE_COUNT)) {
        txRecord["decision_class"] = latestNodeStates[nodeIndex].decisionLabel;
    }
    emitSystemRecord(txRecord);

    return true;
}


// Convert raw SiK RSSI/noise ADC value into approximate dBm.
float sikRawToDbm(int raw) {
    return (static_cast<float>(raw) / 1.9f) - 127.0f;
}


// Round float to 1 decimal place cleanly for compact JSON telemetry.
float roundOneDecimal(float value) {
    return roundf(value * 10.0f) / 10.0f;
}


// Parse `ATI7` output (`L/R RSSI: l/r  L/R noise: ln/rn pkts: p ...`) into sikState.
bool parseSiKAti7Line(const char* text) {
    if (text == nullptr) {
        return false;
    }
    const char* rssiPtr = strstr(text, "L/R RSSI:");
    if (rssiPtr == nullptr) {
        return false;
    }

    int lRssi = 0;
    int rRssi = 0;
    if (sscanf(rssiPtr, "L/R RSSI: %d/%d", &lRssi, &rRssi) != 2) {
        return false;
    }

    int lNoise = 0;
    int rNoise = 0;
    const char* noisePtr = strstr(rssiPtr, "L/R noise:");
    if (noisePtr != nullptr) {
        sscanf(noisePtr, "L/R noise: %d/%d", &lNoise, &rNoise);
    }

    unsigned long pkts = 0;
    const char* pktsPtr = strstr(rssiPtr, "pkts:");
    if (pktsPtr != nullptr) {
        sscanf(pktsPtr, "pkts: %lu", &pkts);
    }

    unsigned long txe = 0;
    const char* txePtr = strstr(rssiPtr, "txe=");
    if (txePtr != nullptr) {
        sscanf(txePtr, "txe=%lu", &txe);
    }

    unsigned long rxe = 0;
    const char* rxePtr = strstr(rssiPtr, "rxe=");
    if (rxePtr != nullptr) {
        sscanf(rxePtr, "rxe=%lu", &rxe);
    }

    int tempC = 0;
    const char* tempPtr = strstr(rssiPtr, "temp=");
    if (tempPtr != nullptr) {
        sscanf(tempPtr, "temp=%d", &tempC);
    }

    sikState.rfPollValid = true;
    sikState.localRssiRaw = lRssi;
    sikState.remoteRssiRaw = rRssi;
    sikState.localNoiseRaw = lNoise;
    sikState.remoteNoiseRaw = rNoise;
    sikState.rfPkts = static_cast<uint32_t>(pkts);
    sikState.rfTxe = static_cast<uint32_t>(txe);
    sikState.rfRxe = static_cast<uint32_t>(rxe);
    sikState.rfTempC = tempC;

    sikState.localRssiValid = (lRssi > 0);
    sikState.remoteRssiValid = (rRssi > 0);
    sikState.localRssiDbm = sikState.localRssiValid ? sikRawToDbm(lRssi) : 0.0f;
    sikState.remoteRssiDbm = sikState.remoteRssiValid ? sikRawToDbm(rRssi) : 0.0f;
    sikState.localNoiseDbm = (lNoise > 0) ? sikRawToDbm(lNoise) : 0.0f;
    sikState.remoteNoiseDbm = (rNoise > 0) ? sikRawToDbm(rNoise) : 0.0f;
    sikState.localSnrDb = (sikState.localRssiValid && lNoise > 0) ? (sikState.localRssiDbm - sikState.localNoiseDbm) : 0.0f;
    sikState.remoteSnrDb = (sikState.remoteRssiValid && rNoise > 0) ? (sikState.remoteRssiDbm - sikState.remoteNoiseDbm) : 0.0f;

    sikState.rfConnected = (rRssi > 0) && (pkts > 0 || rRssi > rNoise);
    strncpy(sikState.rfLinkState, sikState.rfConnected ? "CONNECTED" : "DISCONNECTED", sizeof(sikState.rfLinkState) - 1);
    sikState.rfLinkState[sizeof(sikState.rfLinkState) - 1] = '\0';
    return true;
}


bool forwardBufferedNodeToSiK(size_t nodeIndex, uint32_t nowMs) {
    const LatestNodeState& latest = latestNodeStates[nodeIndex];
    if (!latest.hasData) {
        return false;
    }

    const Config::NodeConfig& node = Config::NODES[nodeIndex];
    const WifiNodeMonitorState& wifiState = wifiNodeMonitorStates[nodeIndex];
    const QosSnapshot nodeQos = getCurrentQos(static_cast<int>(nodeIndex));
    const uint32_t nextSeq = sikState.seq + 1;

    JsonDocument outDoc;
    outDoc["v"] = 1;
    outDoc["type"] = "sik_node";
    outDoc["ugv_id"] = SiKConfig::UGV_ID;
    outDoc["ugv_boot_id"] = ugvBootId;
    outDoc["sik_seq"] = nextSeq;
    outDoc["ugv_tx_ms"] = nowMs;
    uint64_t txUtcMs = 0;
    const bool hasUtc = ugvGnssParser.estimateUtcMs(nowMs, txUtcMs);
    if (hasUtc) {
        outDoc["tx_utc"] = txUtcMs;
    }
    outDoc["zone_id"] = (currentZoneId == UNKNOWN_ZONE_ID) ? -1 : static_cast<int>(currentZoneId);
    outDoc["connected_mask"] = wifiMonitorOk ? getConnectedMask() : -1;
    outDoc["usable_mask"] = wifiMonitorOk ? getUsableMask(nowMs) : -1;
    outDoc["sd_ready"] = sdReady;

    outDoc["node_id"] = node.nodeId;
    outDoc["node_name"] = node.name;
    outDoc["boot_id"] = latest.bootId;
    outDoc["seq"] = latest.latestSeq;
    outDoc["state_version"] = latest.stateVersion;
    outDoc["age_ms"] = static_cast<uint32_t>(nowMs - latest.lastRxUptimeMs);
    outDoc["link_state"] = getNodeLinkState(nodeIndex);
    outDoc["data_state"] = dataStateName(getNodeDataState(nodeIndex, nowMs));

    if (wifiMonitorOk && wifiState.rssiValid) {
        outDoc["rssi_dbm"] = wifiState.rssiDbm;
    } else {
        outDoc["rssi_dbm"] = nullptr;
    }

    if (sikState.rfPollValid) {
        if (sikState.localRssiValid) {
            outDoc["sik_rssi"] = roundOneDecimal(sikState.localRssiDbm);
        }
        if (sikState.remoteRssiValid) {
            outDoc["sik_rem_rssi"] = roundOneDecimal(sikState.remoteRssiDbm);
        }
        if (sikState.localNoiseRaw > 0) {
            outDoc["sik_noise"] = roundOneDecimal(sikState.localNoiseDbm);
        }
        if (sikState.remoteNoiseRaw > 0) {
            outDoc["sik_rem_noise"] = roundOneDecimal(sikState.remoteNoiseDbm);
        }
    }

    outDoc["node_pdr_pct"] = roundf(nodeQos.pdrPct * 100.0f) / 100.0f;
    outDoc["node_thr_bps"] = roundf(nodeQos.throughputBps * 10.0f) / 10.0f;
    outDoc["decision_class"] = latest.decisionLabel;
    outDoc["decision_score"] = roundf(latest.decisionScore * 10000.0f) / 10000.0f;

    JsonDocument srcDoc;
    if (deserializeJson(srcDoc, latest.payloadJson) == DeserializationError::Ok &&
        srcDoc["data"]["features"].is<JsonObject>()) {
        outDoc["features"] = srcDoc["data"]["features"];
    } else {
        outDoc["features"].to<JsonObject>();
    }

    String jsonPayload;
    jsonPayload.reserve(SiKConfig::MAX_JSON_PAYLOAD);
    serializeJson(outDoc, jsonPayload);

    if (transmitSiKFrame(
            "sik_node",
            static_cast<int>(nodeIndex),
            latest.latestSeq,
            latest.stateVersion,
            nextSeq,
            nowMs,
            jsonPayload,
            hasUtc ? txUtcMs : 0ULL)) {
        sikState.seq = nextSeq;
        sikState.lastForwardedVersion[nodeIndex] = latest.stateVersion;
        return true;
    }

    return false;
}


bool sendSiKHeartbeat(uint32_t nowMs) {
    const uint32_t nextSeq = sikState.seq + 1;
    const GnssSnapshot ugvSnap = ugvGnssParser.snapshot(nowMs);

    JsonDocument outDoc;
    outDoc["v"] = 1;
    outDoc["type"] = "sik_hb";
    outDoc["ugv_id"] = SiKConfig::UGV_ID;
    outDoc["ugv_boot_id"] = ugvBootId;
    outDoc["sik_seq"] = nextSeq;
    outDoc["ugv_tx_ms"] = nowMs;
    uint64_t txUtcMs = 0;
    const bool hasUtc = ugvGnssParser.estimateUtcMs(nowMs, txUtcMs);
    if (hasUtc) {
        outDoc["tx_utc"] = txUtcMs;
    }
    outDoc["zone_id"] = (currentZoneId == UNKNOWN_ZONE_ID) ? -1 : static_cast<int>(currentZoneId);
    outDoc["connected_mask"] = wifiMonitorOk ? getConnectedMask() : -1;
    outDoc["usable_mask"] = wifiMonitorOk ? getUsableMask(nowMs) : -1;
    outDoc["buf_mask"] = getBufferedNodeMask();
    outDoc["sd_ready"] = sdReady;
    outDoc["sd_queue_dropped"] = getSDQueueDropped();
    outDoc["sd_write_errors"] = getSDWriteErrors();
    outDoc["sik_tx_ok"] = sikState.txOkCount;
    outDoc["sik_tx_deferred"] = sikState.txDeferredCount;
    outDoc["ugv_fix"] = ugvSnap.fixValid;
    outDoc["ugv_sats"] = ugvSnap.satellitesUsed;
    if (ugvSnap.fixValid) {
        outDoc["ugv_lat"] = ugvSnap.latitudeDeg;
        outDoc["ugv_lon"] = ugvSnap.longitudeDeg;
        if (ugvSnap.altitudeValid) {
            outDoc["ugv_alt"] = ugvSnap.altitudeM;
        }
    }
    if (sikState.rfPollValid) {
        if (sikState.localRssiValid) {
            outDoc["sik_rssi"] = roundOneDecimal(sikState.localRssiDbm);
        }
        if (sikState.remoteRssiValid) {
            outDoc["sik_rem_rssi"] = roundOneDecimal(sikState.remoteRssiDbm);
        }
        if (sikState.localNoiseRaw > 0) {
            outDoc["sik_noise"] = roundOneDecimal(sikState.localNoiseDbm);
        }
        if (sikState.remoteNoiseRaw > 0) {
            outDoc["sik_rem_noise"] = roundOneDecimal(sikState.remoteNoiseDbm);
        }
    }

    String jsonPayload;
    jsonPayload.reserve(420);
    serializeJson(outDoc, jsonPayload);

    if (transmitSiKFrame("sik_hb", -1, 0, 0, nextSeq, nowMs, jsonPayload, hasUtc ? txUtcMs : 0ULL)) {
        sikState.seq = nextSeq;
        sikState.lastHbTxMs = nowMs;
        return true;
    }

    return false;
}


void emitSiKStatus(uint32_t nowMs) {
    JsonDocument record;
    record["record_type"] = "sik_status";
    record["ugv_id"] = SiKConfig::UGV_ID;
    record["sik_ready"] = sikState.ready;
    record["sik_baud"] = SiKConfig::UART_BAUD;
    record["sik_tx_gpio"] = SiKConfig::TX_PIN;
    record["sik_rx_gpio"] = SiKConfig::RX_PIN;
    record["sik_netid"] = SiKConfig::NET_ID;
    record["sik_air_speed_kbps"] = SiKConfig::AIR_SPEED_KBPS;
    record["sik_tx_power_dbm"] = SiKConfig::TX_POWER_DBM;
    record["sik_ecc"] = SiKConfig::ECC_ENABLED;
    record["sik_mavlink"] = SiKConfig::MAVLINK_MODE;
    record["sik_oppresend"] = SiKConfig::OPPRESEND_ENABLED;
    record["sik_rtscts"] = SiKConfig::RTSCTS_ENABLED;
    record["sik_min_tx_interval_ms"] = SiKConfig::MIN_TX_INTERVAL_MS;
    record["sik_seq"] = sikState.seq;
    record["sik_tx_ok"] = sikState.txOkCount;
    record["sik_tx_deferred"] = sikState.txDeferredCount;
    record["sik_tx_errors"] = sikState.txErrorCount;
    record["sik_tx_bytes"] = sikState.txBytesTotal;
    record["throughput_bps"] = getSiKTxThroughputBps(nowMs);
    record["buf_mask"] = getBufferedNodeMask();
    record["sik_rf_state"] = sikState.rfLinkState;
    record["sik_rf_connected"] = sikState.rfConnected;
    record["sik_rssi_valid"] = sikState.localRssiValid || sikState.remoteRssiValid;
    if (sikState.localRssiValid) {
        record["sik_rssi_dbm"] = roundOneDecimal(sikState.localRssiDbm);
    } else {
        record["sik_rssi_dbm"] = nullptr;
    }
    if (sikState.remoteRssiValid) {
        record["sik_rem_rssi_dbm"] = roundOneDecimal(sikState.remoteRssiDbm);
    } else {
        record["sik_rem_rssi_dbm"] = nullptr;
    }
    record["sik_rssi_raw"] = sikState.localRssiRaw;
    record["sik_rem_rssi_raw"] = sikState.remoteRssiRaw;
    if (sikState.localNoiseRaw > 0) {
        record["sik_noise_dbm"] = roundOneDecimal(sikState.localNoiseDbm);
    } else {
        record["sik_noise_dbm"] = nullptr;
    }
    if (sikState.remoteNoiseRaw > 0) {
        record["sik_rem_noise_dbm"] = roundOneDecimal(sikState.remoteNoiseDbm);
    } else {
        record["sik_rem_noise_dbm"] = nullptr;
    }
    if (sikState.localRssiValid && sikState.localNoiseRaw > 0) {
        record["sik_snr_db"] = roundOneDecimal(sikState.localSnrDb);
    } else {
        record["sik_snr_db"] = nullptr;
    }
    if (sikState.remoteRssiValid && sikState.remoteNoiseRaw > 0) {
        record["sik_rem_snr_db"] = roundOneDecimal(sikState.remoteSnrDb);
    } else {
        record["sik_rem_snr_db"] = nullptr;
    }
    record["sik_rf_pkts"] = sikState.rfPkts;
    record["sik_rf_temp_c"] = sikState.rfTempC;

    const bool ackFresh = sikState.hasUavAck &&
        (static_cast<uint32_t>(nowMs - sikState.lastUavAckRxMs) <= SiKConfig::UAV_ACK_STALE_MS);
    record["uav_ack_received"] = ackFresh;
    record["uav_ack_rx_count"] = sikState.uavAckRxCount;
    record["uav_ack_crc_errors"] = sikState.uavAckCrcErrors;
    record["uav_ack_framing_errors"] = sikState.uavAckFramingErrors;
    if (sikState.hasUavAck) {
        record["uav_ack_age_ms"] = static_cast<uint32_t>(nowMs - sikState.lastUavAckRxMs);
        record["uav_last_sik_seq"] = sikState.uavLastSikSeq;
        record["uav_pdr_est_pct"] = sikState.uavPdrPct;
    } else {
        record["uav_ack_age_ms"] = nullptr;
        record["uav_last_sik_seq"] = 0;
        record["uav_pdr_est_pct"] = nullptr;
    }
    if (sikState.uavDistance2dValid) {
        record["uav_distance_2d_m"] = roundf(sikState.uavDistance2dM * 100.0f) / 100.0f;
    } else {
        record["uav_distance_2d_m"] = nullptr;
    }
    if (sikState.uavDistance3dValid) {
        record["uav_distance_3d_m"] = roundf(sikState.uavDistance3dM * 100.0f) / 100.0f;
    } else {
        record["uav_distance_3d_m"] = nullptr;
    }
    if (sikState.uavOwdValid) {
        record["uav_owd_ms"] = roundOneDecimal(sikState.uavOwdMs);
    } else {
        record["uav_owd_ms"] = nullptr;
    }
    if (sikState.uavOwdMeanValid) {
        record["uav_owd_mean_ms"] = roundOneDecimal(sikState.uavOwdMeanMs);
    } else {
        record["uav_owd_mean_ms"] = nullptr;
    }
    emitSystemRecord(record);
}


void processSiKReturnLine(const char* rawLine, size_t lineLen, uint32_t nowMs) {
    if (rawLine == nullptr || lineLen == 0) {
        return;
    }
    if (strcmp(rawLine, "+++") == 0 ||
        strcmp(rawLine, "ATO") == 0 ||
        strcmp(rawLine, "ATI7") == 0 ||
        strcmp(rawLine, "OK") == 0 ||
        strstr(rawLine, "L/R RSSI:") != nullptr) {
        return;
    }

    const char* start = strstr(rawLine, "@SIK|");
    if (start == nullptr) {
        sikState.uavAckFramingErrors++;
        return;
    }

    const char* crcStart = start + 5;
    if (strlen(crcStart) < 10 || crcStart[8] != '|') {
        sikState.uavAckFramingErrors++;
        return;
    }

    uint32_t expectedCrc = 0;
    if (!parseSiKHexUint32(crcStart, 8, expectedCrc)) {
        sikState.uavAckFramingErrors++;
        return;
    }

    const char* jsonPtr = crcStart + 9;
    const size_t jsonLen = strlen(jsonPtr);
    if (jsonLen == 0) {
        sikState.uavAckFramingErrors++;
        return;
    }

    const uint32_t actualCrc = computeCrc32(
        reinterpret_cast<const uint8_t*>(jsonPtr),
        jsonLen
    );
    if (actualCrc != expectedCrc) {
        sikState.uavAckCrcErrors++;
        Serial.printf("[SIK][UAV_ACK_CRC_ERR] len=%lu\n", static_cast<unsigned long>(jsonLen));
        return;
    }

    JsonDocument doc;
    const DeserializationError err = deserializeJson(doc, jsonPtr, jsonLen);
    if (err || !doc.is<JsonObject>()) {
        sikState.uavAckFramingErrors++;
        return;
    }

    const int ver = doc["v"].is<int>() ? doc["v"].as<int>() : 0;
    const char* frameType = doc["type"].is<const char*>() ? doc["type"].as<const char*>() : "";
    if (ver != 1 || strcmp(frameType, "uav_ack") != 0) {
        return;
    }

    const char* uavId = doc["uav_id"].is<const char*>() ? doc["uav_id"].as<const char*>() : "UAV-01";
    const char* uavBoot = doc["uav_boot"].is<const char*>() ? doc["uav_boot"].as<const char*>() : "";
    const uint32_t ackSeq = doc["ack_seq"].is<uint32_t>() ? doc["ack_seq"].as<uint32_t>() : 0;
    const char* uavLink = doc["link"].is<const char*>() ? doc["link"].as<const char*>() : "CONNECTED";
    const uint32_t lastSeq = doc["last_seq"].is<uint32_t>() ? doc["last_seq"].as<uint32_t>() : 0;
    const uint64_t rxOk = doc["rx_ok"].is<uint64_t>() ? doc["rx_ok"].as<uint64_t>() : 0;
    const uint64_t rxExp = doc["rx_exp"].is<uint64_t>() ? doc["rx_exp"].as<uint64_t>() : 0;
    const bool hasPdr = isJsonNumber(doc["pdr"]);
    const float uavPdr = hasPdr ? doc["pdr"].as<float>() : 0.0f;
    const bool hasThr = isJsonNumber(doc["thr"]);
    const float uavThr = hasThr ? doc["thr"].as<float>() : 0.0f;
    const uint64_t uavCrcErr = doc["crc_e"].is<uint64_t>() ? doc["crc_e"].as<uint64_t>() : 0;
    const uint64_t uavFrmErr = doc["frm_e"].is<uint64_t>() ? doc["frm_e"].as<uint64_t>() : 0;
    const int nmask = doc["nmask"].is<int>() ? doc["nmask"].as<int>() : 0;
    const bool rawHasOwd = isJsonNumber(doc["owd"]);
    const float rawOwdVal = rawHasOwd ? doc["owd"].as<float>() : 0.0f;
    const bool validOwd = rawHasOwd && isfinite(rawOwdVal) && rawOwdVal >= 0.0f && rawOwdVal <= 10000.0f;
    const bool rawHasOwdMean = isJsonNumber(doc["owd_m"]);
    const float rawOwdMeanVal = rawHasOwdMean ? doc["owd_m"].as<float>() : 0.0f;
    const bool validOwdMean = rawHasOwdMean && isfinite(rawOwdMeanVal) && rawOwdMeanVal >= 0.0f && rawOwdMeanVal <= 10000.0f;

    sikState.hasUavAck = true;
    sikState.lastUavAckRxMs = nowMs;
    sikState.uavAckRxCount++;
    sikState.uavAckSeq = ackSeq;
    strncpy(sikState.uavId, uavId, sizeof(sikState.uavId) - 1);
    sikState.uavId[sizeof(sikState.uavId) - 1] = '\0';
    strncpy(sikState.uavBootId, uavBoot, sizeof(sikState.uavBootId) - 1);
    sikState.uavBootId[sizeof(sikState.uavBootId) - 1] = '\0';
    strncpy(sikState.uavLinkState, uavLink, sizeof(sikState.uavLinkState) - 1);
    sikState.uavLinkState[sizeof(sikState.uavLinkState) - 1] = '\0';
    sikState.uavLastSikSeq = lastSeq;
    sikState.uavUniqueRx = rxOk;
    sikState.uavExpectedRx = rxExp;
    sikState.uavPdrPct = uavPdr;
    sikState.uavPlrPct = hasPdr ? (100.0f - uavPdr) : 0.0f;
    sikState.uavThroughputBps = uavThr;
    sikState.uavCrcErrors = uavCrcErr;
    sikState.uavFramingErrors = uavFrmErr;
    sikState.uavReceivedNodesMask = nmask;
    sikState.uavOwdValid = validOwd;
    sikState.uavOwdMs = validOwd ? rawOwdVal : 0.0f;
    sikState.uavOwdMeanValid = validOwdMean;
    sikState.uavOwdMeanMs = validOwdMean ? rawOwdMeanVal : 0.0f;

    const bool rawFix = doc["fix"].is<int>() ? (doc["fix"].as<int>() == 1) : (doc["fix"].is<bool>() && doc["fix"].as<bool>());
    const char* fixType = doc["ft"].is<const char*>() ? doc["ft"].as<const char*>() : (rawFix ? "GPS_FIX" : "NO_FIX");
    const int sats = doc["sat"].is<int>() ? doc["sat"].as<int>() : 0;
    const bool hasLatLon = isJsonNumber(doc["lat"]) && isJsonNumber(doc["lon"]);
    const double uavLat = hasLatLon ? doc["lat"].as<double>() : 0.0;
    const double uavLon = hasLatLon ? doc["lon"].as<double>() : 0.0;
    const bool validCoords = rawFix && hasLatLon &&
        isfinite(uavLat) && isfinite(uavLon) &&
        uavLat >= -90.0 && uavLat <= 90.0 &&
        uavLon >= -180.0 && uavLon <= 180.0 &&
        (uavLat != 0.0 || uavLon != 0.0);

    sikState.uavGpsFixValid = validCoords;
    strncpy(sikState.uavGpsFixType, validCoords ? fixType : "NO_FIX", sizeof(sikState.uavGpsFixType) - 1);
    sikState.uavGpsFixType[sizeof(sikState.uavGpsFixType) - 1] = '\0';
    sikState.uavGpsSats = sats;
    sikState.uavLatDeg = validCoords ? uavLat : 0.0;
    sikState.uavLonDeg = validCoords ? uavLon : 0.0;
    sikState.uavAltValid = validCoords && isJsonNumber(doc["alt"]);
    sikState.uavAltM = sikState.uavAltValid ? doc["alt"].as<float>() : 0.0f;
    sikState.uavRelAltValid = validCoords && isJsonNumber(doc["ralt"]);
    sikState.uavRelAltM = sikState.uavRelAltValid ? doc["ralt"].as<float>() : 0.0f;

    const GnssSnapshot ugvSnap = ugvGnssParser.snapshot(nowMs);
    sikState.uavDistance2dValid = false;
    sikState.uavDistance3dValid = false;
    if (validCoords && ugvSnap.fixValid) {
        const float d2d = computeHaversineMeters(uavLat, uavLon, ugvSnap.latitudeDeg, ugvSnap.longitudeDeg);
        sikState.uavDistance2dValid = true;
        sikState.uavDistance2dM = d2d;
        if (sikState.uavAltValid && ugvSnap.altitudeValid) {
            const float dz = sikState.uavAltM - ugvSnap.altitudeM;
            sikState.uavDistance3dValid = true;
            sikState.uavDistance3dM = sqrtf((d2d * d2d) + (dz * dz));
        } else if (sikState.uavRelAltValid) {
            sikState.uavDistance3dValid = true;
            sikState.uavDistance3dM = sqrtf((d2d * d2d) + (sikState.uavRelAltM * sikState.uavRelAltM));
        }
    }

    JsonDocument ackRecord;
    ackRecord["record_type"] = "uav_ack";
    ackRecord["ugv_id"] = SiKConfig::UGV_ID;
    ackRecord["uav_id"] = sikState.uavId;
    if (sikState.uavBootId[0] != '\0') {
        ackRecord["uav_boot_id"] = sikState.uavBootId;
    } else {
        ackRecord["uav_boot_id"] = nullptr;
    }
    ackRecord["uav_platform"] = "RASPI5";
    ackRecord["mode"] = "BIDIRECTIONAL_ACK";
    ackRecord["ack_seq"] = ackSeq;
    if (doc["uav_ms"].is<uint32_t>()) {
        ackRecord["uav_rx_uptime_ms"] = doc["uav_ms"].as<uint32_t>();
    }
    ackRecord["uav_link_state"] = sikState.uavLinkState;
    ackRecord["link_state"] = sikState.uavLinkState;
    ackRecord["sik_seq"] = lastSeq;
    ackRecord["unique_rx"] = rxOk;
    ackRecord["expected_rx_window"] = rxExp;
    ackRecord["missing_est"] = (rxExp >= rxOk) ? (rxExp - rxOk) : 0ULL;
    if (hasPdr) {
        ackRecord["pdr_est_pct"] = roundf(uavPdr * 100.0f) / 100.0f;
        ackRecord["plr_est_pct"] = roundf((100.0f - uavPdr) * 100.0f) / 100.0f;
    } else {
        ackRecord["pdr_est_pct"] = nullptr;
        ackRecord["plr_est_pct"] = nullptr;
    }
    if (hasThr) {
        ackRecord["throughput_bps"] = roundOneDecimal(uavThr);
    } else {
        ackRecord["throughput_bps"] = nullptr;
    }
    ackRecord["crc_errors"] = uavCrcErr;
    ackRecord["framing_errors"] = uavFrmErr;
    if (isJsonNumber(doc["age_ms"])) {
        ackRecord["last_rx_age_ms"] = doc["age_ms"].as<uint32_t>();
    } else {
        ackRecord["last_rx_age_ms"] = nullptr;
    }
    ackRecord["received_nodes_mask"] = nmask;
    ackRecord["uav_ack_rx_count"] = sikState.uavAckRxCount;
    ackRecord["uav_ack_crc_errors"] = sikState.uavAckCrcErrors;
    ackRecord["uav_ack_framing_errors"] = sikState.uavAckFramingErrors;

    ackRecord["fix_valid"] = validCoords;
    ackRecord["fix_type"] = sikState.uavGpsFixType;
    ackRecord["satellites_used"] = sats;
    ackRecord["position_source"] = "FC_MAVLINK";
    if (validCoords) {
        ackRecord["latitude_deg"] = round(uavLat * 1000000.0) / 1000000.0;
        ackRecord["longitude_deg"] = round(uavLon * 1000000.0) / 1000000.0;
        if (sikState.uavAltValid) {
            ackRecord["altitude_m"] = roundOneDecimal(sikState.uavAltM);
        } else {
            ackRecord["altitude_m"] = nullptr;
        }
        if (sikState.uavRelAltValid) {
            ackRecord["relative_alt_m"] = roundOneDecimal(sikState.uavRelAltM);
        } else {
            ackRecord["relative_alt_m"] = nullptr;
        }
        if (isJsonNumber(doc["hdop"])) {
            ackRecord["hdop"] = roundf(doc["hdop"].as<float>() * 100.0f) / 100.0f;
        } else {
            ackRecord["hdop"] = nullptr;
        }
        if (isJsonNumber(doc["spd"])) {
            ackRecord["speed_m_s"] = roundf(doc["spd"].as<float>() * 100.0f) / 100.0f;
        } else {
            ackRecord["speed_m_s"] = nullptr;
        }
        if (isJsonNumber(doc["hdg"])) {
            ackRecord["course_deg"] = roundOneDecimal(doc["hdg"].as<float>());
        } else {
            ackRecord["course_deg"] = nullptr;
        }
    } else {
        ackRecord["latitude_deg"] = nullptr;
        ackRecord["longitude_deg"] = nullptr;
        ackRecord["altitude_m"] = nullptr;
        ackRecord["relative_alt_m"] = nullptr;
        ackRecord["hdop"] = nullptr;
        ackRecord["speed_m_s"] = nullptr;
        ackRecord["course_deg"] = nullptr;
    }

    ackRecord["ugv_fix_valid"] = ugvSnap.fixValid;
    if (ugvSnap.fixValid) {
        ackRecord["ugv_latitude_deg"] = ugvSnap.latitudeDeg;
        ackRecord["ugv_longitude_deg"] = ugvSnap.longitudeDeg;
        if (ugvSnap.altitudeValid) {
            ackRecord["ugv_altitude_m"] = ugvSnap.altitudeM;
        } else {
            ackRecord["ugv_altitude_m"] = nullptr;
        }
    } else {
        ackRecord["ugv_latitude_deg"] = nullptr;
        ackRecord["ugv_longitude_deg"] = nullptr;
        ackRecord["ugv_altitude_m"] = nullptr;
    }

    if (sikState.uavDistance2dValid) {
        ackRecord["distance_2d_m"] = roundf(sikState.uavDistance2dM * 100.0f) / 100.0f;
    } else {
        ackRecord["distance_2d_m"] = nullptr;
    }
    if (sikState.uavDistance3dValid) {
        ackRecord["distance_3d_m"] = roundf(sikState.uavDistance3dM * 100.0f) / 100.0f;
    } else {
        ackRecord["distance_3d_m"] = nullptr;
    }
    if (validOwd) {
        ackRecord["owd_ms"] = roundOneDecimal(rawOwdVal);
    } else {
        ackRecord["owd_ms"] = nullptr;
    }
    if (validOwdMean) {
        ackRecord["owd_mean_ms"] = roundOneDecimal(rawOwdMeanVal);
    } else {
        ackRecord["owd_mean_ms"] = nullptr;
    }
    ackRecord["owd_basis"] = (validOwd || validOwdMean) ? "GPS_UTC_NMEA_MAVLINK" : nullptr;

    ackRecord["sik_rf_state"] = sikState.rfLinkState;
    ackRecord["sik_rssi_valid"] = sikState.localRssiValid || sikState.remoteRssiValid;
    if (sikState.localRssiValid) {
        ackRecord["sik_rssi_dbm"] = roundOneDecimal(sikState.localRssiDbm);
    } else {
        ackRecord["sik_rssi_dbm"] = nullptr;
    }
    if (sikState.remoteRssiValid) {
        ackRecord["sik_rem_rssi_dbm"] = roundOneDecimal(sikState.remoteRssiDbm);
    } else {
        ackRecord["sik_rem_rssi_dbm"] = nullptr;
    }
    if (sikState.localNoiseRaw > 0) {
        ackRecord["sik_noise_dbm"] = roundOneDecimal(sikState.localNoiseDbm);
    } else {
        ackRecord["sik_noise_dbm"] = nullptr;
    }
    if (sikState.localRssiValid && sikState.localNoiseRaw > 0) {
        ackRecord["sik_snr_db"] = roundOneDecimal(sikState.localSnrDb);
    } else {
        ackRecord["sik_snr_db"] = nullptr;
    }

    emitSystemRecord(ackRecord);

    Serial.printf("[SIK UAV_ACK] ack=#%lu seq=%lu rx=%llu/%llu pdr=%.2f%% gps=%s(%d) dist2d=%.1fm\n",
        static_cast<unsigned long>(ackSeq),
        static_cast<unsigned long>(lastSeq),
        static_cast<unsigned long long>(rxOk),
        static_cast<unsigned long long>(rxExp),
        uavPdr,
        sikState.uavGpsFixType,
        sats,
        sikState.uavDistance2dValid ? sikState.uavDistance2dM : -1.0f);
}


void pollSiKReturnLink(uint32_t nowMs) {
    size_t readCount = 0;
    while (Serial1.available() > 0 && readCount < 256U) {
        const int b = Serial1.read();
        if (b < 0) {
            break;
        }
        readCount++;
        sikState.lastRxByteMs = nowMs;
        const char ch = static_cast<char>(b);
        if (ch == '\r' || ch == '\0') {
            continue;
        }
        if (ch == '\n') {
            if (sikState.rxLineOverflowed) {
                sikState.uavAckFramingErrors++;
                sikState.rxLineLen = 0;
                sikState.rxLineOverflowed = false;
                continue;
            }
            if (sikState.rxLineLen > 0) {
                sikState.rxLineBuf[sikState.rxLineLen] = '\0';
                processSiKReturnLine(sikState.rxLineBuf, sikState.rxLineLen, nowMs);
                sikState.rxLineLen = 0;
            }
            continue;
        }
        if (ch == '@' && sikState.rxLineLen > 0) {
            if (!sikState.rxLineOverflowed && sikState.rxLineLen >= 16 && strstr(sikState.rxLineBuf, "@SIK|") != nullptr) {
                sikState.rxLineBuf[sikState.rxLineLen] = '\0';
                processSiKReturnLine(sikState.rxLineBuf, sikState.rxLineLen, nowMs);
            }
            sikState.rxLineBuf[0] = '@';
            sikState.rxLineLen = 1;
            sikState.rxLineOverflowed = false;
            continue;
        }
        if (sikState.rxLineOverflowed) {
            continue;
        }
        if (sikState.rxLineLen < SiKConfig::RX_LINE_MAX_BYTES) {
            sikState.rxLineBuf[sikState.rxLineLen++] = ch;
        } else {
            sikState.rxLineOverflowed = true;
        }
    }
}


// Non-blocking periodic ATI7 state machine to measure real RF link state and RSSI/SNR.
bool stepSiKLinkPoll(uint32_t nowMs) {
    auto appendSerial1ToPollBuf = []() {
        while (Serial1.available() > 0) {
            const int b = Serial1.read();
            if (b >= 0 && sikState.pollRxLen < sizeof(sikState.pollRxBuf) - 1) {
                sikState.pollRxBuf[sikState.pollRxLen++] = static_cast<char>(b);
            }
        }
        sikState.pollRxBuf[sikState.pollRxLen] = '\0';
    };

    switch (sikState.pollPhase) {
        case SiKLinkPollPhase::IDLE: {
            if (sikState.txPauseUntilMs != 0) {
                return false;
            }
            if (sikState.rxLineLen > 0 &&
                static_cast<uint32_t>(nowMs - sikState.lastRxByteMs) < 500UL) {
                return false;
            }
            const bool dueFirst = !sikState.hasPolledLink && (nowMs >= SiKConfig::LINK_POLL_FIRST_DELAY_MS);
            const bool dueRepeat = sikState.hasPolledLink &&
                (static_cast<uint32_t>(nowMs - sikState.lastLinkPollMs) >= SiKConfig::LINK_POLL_INTERVAL_MS);
            if (!dueFirst && !dueRepeat) {
                return false;
            }
            sikState.pollPhase = SiKLinkPollPhase::WAIT_PRE_GUARD;
            sikState.pollPhaseMs = nowMs;
            sikState.pollRxLen = 0;
            sikState.pollRxBuf[0] = '\0';
            return true;
        }

        case SiKLinkPollPhase::WAIT_PRE_GUARD: {
            pollSiKReturnLink(nowMs);
            const bool txQuiet = !sikState.hasFirstTx ||
                (static_cast<uint32_t>(nowMs - sikState.lastTxMs) >= SiKConfig::LINK_POLL_PRE_GUARD_MS);
            const bool guardElapsed =
                static_cast<uint32_t>(nowMs - sikState.pollPhaseMs) >= SiKConfig::LINK_POLL_PRE_GUARD_MS;
            if (!txQuiet || !guardElapsed) {
                return true;
            }
            while (Serial1.available() > 0) {
                Serial1.read();
            }
            sikState.rxLineLen = 0;
            sikState.rxLineOverflowed = false;
            sikState.pollRxLen = 0;
            sikState.pollRxBuf[0] = '\0';
            Serial1.print("+++");
            sikState.pollPhase = SiKLinkPollPhase::WAIT_OK;
            sikState.pollPhaseMs = nowMs;
            return true;
        }

        case SiKLinkPollPhase::WAIT_OK: {
            appendSerial1ToPollBuf();
            if (strstr(sikState.pollRxBuf, "OK") != nullptr) {
                sikState.pollRxLen = 0;
                sikState.pollRxBuf[0] = '\0';
                Serial1.print("ATI7\r\n");
                sikState.pollPhase = SiKLinkPollPhase::WAIT_ATI7;
                sikState.pollPhaseMs = nowMs;
                return true;
            }
            if (static_cast<uint32_t>(nowMs - sikState.pollPhaseMs) >= SiKConfig::LINK_POLL_OK_TIMEOUT_MS) {
                // Radio did not enter AT mode; do not transmit "ATO" in online mode or keep stale DISCONNECTED if prior poll succeeded.
                if (!sikState.rfPollValid) {
                    sikState.rfConnected = false;
                    strncpy(sikState.rfLinkState, "DISCONNECTED", sizeof(sikState.rfLinkState) - 1);
                    sikState.rfLinkState[sizeof(sikState.rfLinkState) - 1] = '\0';
                }
                sikState.rxLineLen = 0;
                sikState.rxLineOverflowed = false;
                sikState.hasPolledLink = true;
                sikState.lastLinkPollMs = nowMs;
                sikState.pollPhase = SiKLinkPollPhase::IDLE;
                return false;
            }
            return true;
        }

        case SiKLinkPollPhase::WAIT_ATI7: {
            appendSerial1ToPollBuf();
            const char* rssiPtr = strstr(sikState.pollRxBuf, "L/R RSSI:");
            const bool hasCompleteLine = (rssiPtr != nullptr) && (strchr(rssiPtr, '\n') != nullptr);
            const bool timedOut =
                static_cast<uint32_t>(nowMs - sikState.pollPhaseMs) >= SiKConfig::LINK_POLL_ATI7_TIMEOUT_MS;
            if (hasCompleteLine || timedOut) {
                if (!parseSiKAti7Line(sikState.pollRxBuf)) {
                    sikState.rfPollValid = false;
                    sikState.rfConnected = false;
                    sikState.localRssiValid = false;
                    sikState.remoteRssiValid = false;
                    strncpy(sikState.rfLinkState, "DISCONNECTED", sizeof(sikState.rfLinkState) - 1);
                    sikState.rfLinkState[sizeof(sikState.rfLinkState) - 1] = '\0';
                }
                Serial1.print("ATO\r\n");
                sikState.pollPhase = SiKLinkPollPhase::WAIT_ATO;
                sikState.pollPhaseMs = nowMs;
            }
            return true;
        }

        case SiKLinkPollPhase::WAIT_ATO: {
            while (Serial1.available() > 0) {
                Serial1.read();
            }
            if (static_cast<uint32_t>(nowMs - sikState.pollPhaseMs) < SiKConfig::LINK_POLL_ATO_SETTLE_MS) {
                return true;
            }
            while (Serial1.available() > 0) {
                Serial1.read();
            }
            sikState.rxLineLen = 0;
            sikState.rxLineOverflowed = false;
            sikState.hasPolledLink = true;
            sikState.lastLinkPollMs = nowMs;
            sikState.pollPhase = SiKLinkPollPhase::IDLE;
            sikState.lastStatusEmitMs = nowMs;
            emitSiKStatus(nowMs);
            return false;
        }
    }

    return false;
}


bool stepSiKTxDrain(uint32_t nowMs) {
    if (sikState.activeFrameSent >= sikState.activeFrameLen) {
        return false;
    }
    if (static_cast<uint32_t>(nowMs - sikState.lastChunkTxMs) < SiKConfig::TX_CHUNK_INTERVAL_MS) {
        return true;
    }
    const size_t remaining = sikState.activeFrameLen - sikState.activeFrameSent;
    const size_t chunk = (remaining < SiKConfig::TX_CHUNK_BYTES)
        ? remaining
        : SiKConfig::TX_CHUNK_BYTES;
    if (Serial1.availableForWrite() < static_cast<int>(chunk)) {
        return true;
    }
    const size_t written = Serial1.write(
        reinterpret_cast<const uint8_t*>(sikState.activeFrameBuf + sikState.activeFrameSent),
        chunk
    );
    sikState.activeFrameSent += written;
    sikState.lastChunkTxMs = nowMs;
    sikState.lastTxMs = nowMs;
    return (sikState.activeFrameSent < sikState.activeFrameLen);
}


void runSiKForwarder() {
    if (!sikState.ready) {
        return;
    }

    const uint32_t nowMs = millis();

    if (sikState.pollPhase == SiKLinkPollPhase::IDLE) {
        pollSiKReturnLink(nowMs);
    }

    if (stepSiKTxDrain(nowMs)) {
        return;
    }

    if (static_cast<uint32_t>(nowMs - sikState.lastStatusEmitMs) >= SiKConfig::STATUS_EMIT_INTERVAL_MS) {
        sikState.lastStatusEmitMs = nowMs;
        emitSiKStatus(nowMs);
    }

    if (sikState.txPauseUntilMs != 0) {
        if (static_cast<int32_t>(sikState.txPauseUntilMs - nowMs) > 0) {
            return;
        }
        sikState.txPauseUntilMs = 0;
    }

    if (stepSiKLinkPoll(nowMs)) {
        return;
    }

    if (sikState.hasFirstTx &&
        static_cast<uint32_t>(nowMs - sikState.lastTxMs) < SiKConfig::MIN_TX_INTERVAL_MS) {
        return;
    }

    if (!sikState.hasFirstTx ||
        static_cast<uint32_t>(nowMs - sikState.lastHbTxMs) >= SiKConfig::FORCED_HB_INTERVAL_MS) {
        sendSiKHeartbeat(nowMs);
        return;
    }

    // Round-robin through Latest-State RAM Buffer so one noisy node never starves others.
    for (size_t offset = 0; offset < Config::NODE_COUNT; offset++) {
        const size_t idx = (sikState.roundRobinCursor + offset) % Config::NODE_COUNT;
        const LatestNodeState& latest = latestNodeStates[idx];
        if (latest.hasData && latest.stateVersion != sikState.lastForwardedVersion[idx]) {
            if (forwardBufferedNodeToSiK(idx, nowMs)) {
                sikState.roundRobinCursor = (idx + 1) % Config::NODE_COUNT;
            }
            return;
        }
    }

    if (!sikState.hasFirstTx ||
        static_cast<uint32_t>(nowMs - sikState.lastTxMs) >= SiKConfig::HEARTBEAT_INTERVAL_MS) {
        sendSiKHeartbeat(nowMs);
    }
}


// =====================================================
// 36C. READ-ONLY SIK AT DIAGNOSTIC PROBE
// =====================================================

// Read buffered Serial1 bytes during AT probing while yielding to FreeRTOS.
String readSiKDiagResponse(uint32_t waitMs) {
    String response;
    response.reserve(512);
    const uint32_t startMs = millis();
    while (static_cast<uint32_t>(millis() - startMs) < waitMs) {
        while (Serial1.available() > 0) {
            const int ch = Serial1.read();
            if (ch >= 0) {
                response += static_cast<char>(ch);
            }
        }
        delay(2);
    }
    return response;
}


// Print trimmed non-empty lines from an AT command reply with `prefix`.
void printSiKPrefixedLines(const char* prefix, const String& response) {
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
            Serial.printf("%s   %s\n", prefix, line.c_str());
        }
        startIdx = lineEnd + 1;
        if (lineEnd == len) {
            break;
        }
    }
}


// Print trimmed non-empty lines from an AT command reply under [SIK_DIAG].
void printSiKDiagLines(const char* cmd, const String& response) {
    Serial.printf("[SIK_DIAG][%s]\n", cmd);
    printSiKPrefixedLines("[SIK_DIAG]", response);
}


// Flush UART1, switch to `baud`, wait for AT guard silence, and enter AT mode.
bool enterSiKAtMode(uint32_t baud, size_t* outRxBytes = nullptr) {
    Serial1.flush();
    Serial1.updateBaudRate(baud);
    // SiK AT guard interval requires >=1 s silence before sending "+++".
    delay(1250);

    while (Serial1.available() > 0) {
        Serial1.read();
    }

    Serial1.print("+++");
    Serial1.flush();
    String resp = readSiKDiagResponse(1350);
    size_t rxBytes = resp.length();

    if (resp.indexOf("OK") < 0) {
        Serial1.print("\r\nAT\r\n");
        Serial1.flush();
        String atResp = readSiKDiagResponse(450);
        rxBytes += atResp.length();
        resp = atResp;
    }

    if (outRxBytes != nullptr) {
        *outRxBytes = rxBytes;
    }
    return resp.indexOf("OK") >= 0;
}


// Send a single AT command terminated with CRLF and return the raw reply.
String sendSiKAtCommand(const char* cmd, uint32_t waitMs) {
    while (Serial1.available() > 0) {
        Serial1.read();
    }
    Serial1.print(cmd);
    Serial1.print("\r\n");
    Serial1.flush();
    return readSiKDiagResponse(waitMs);
}


// Enter read-only AT mode at `baud`, dump ATI/ATI2/ATI5/ATI7, and exit via ATO.
bool probeSiKAtBaud(uint32_t baud) {
    size_t rxBytes = 0;
    if (!enterSiKAtMode(baud, &rxBytes)) {
        Serial.printf("[SIK_DIAG] baud=%lu -> NO_AT_REPLY (rx_bytes=%lu)\n",
            static_cast<unsigned long>(baud),
            static_cast<unsigned long>(rxBytes));
        return false;
    }

    Serial.printf("[SIK_DIAG] baud=%lu -> AT_MODE_OK\n",
        static_cast<unsigned long>(baud));

    const char* cmds[] = {"ATI", "ATI2", "ATI5", "ATI7"};
    for (size_t i = 0; i < sizeof(cmds) / sizeof(cmds[0]); i++) {
        const uint32_t waitMs = (strcmp(cmds[i], "ATI5") == 0) ? 750UL : 450UL;
        const String cmdResp = sendSiKAtCommand(cmds[i], waitMs);
        printSiKDiagLines(cmds[i], cmdResp);
    }

    sendSiKAtCommand("ATO", 300);
    return true;
}


// Probe common SiK UART baud rates without changing radio EEPROM settings.
void runSiKDiagnosticProbe() {
    Serial.printf("[SIK_DIAG] BEGIN UGV (UART1 TX=GPIO%d RX=GPIO%d)\n",
        SiKConfig::TX_PIN,
        SiKConfig::RX_PIN);

    const uint32_t bauds[] = {57600, 115200, 38400, 19200, 9600};
    bool found = false;
    for (size_t i = 0; i < sizeof(bauds) / sizeof(bauds[0]); i++) {
        if (probeSiKAtBaud(bauds[i])) {
            found = true;
            break;
        }
    }

    Serial1.updateBaudRate(SiKConfig::UART_BAUD);
    while (Serial1.available() > 0) {
        Serial1.read();
    }
    sikState.pollPhase = SiKLinkPollPhase::IDLE;
    sikState.lastLinkPollMs = millis();

    Serial.printf("[SIK_DIAG] END UGV found=%s\n", found ? "true" : "false");
}


// Manually apply S10=20 and S15=131 to the UGV SiK radio and verify via ATI5.
void applySiK433OptimizedConfig() {
    Serial.println("[SIK_APPLY] BEGIN UGV (S10=20, S15=131)");

    if (!enterSiKAtMode(SiKConfig::UART_BAUD)) {
        Serial.println("[SIK_APPLY] ERROR no AT reply");
        Serial1.updateBaudRate(SiKConfig::UART_BAUD);
        while (Serial1.available() > 0) {
            Serial1.read();
        }
        Serial.println("[SIK_APPLY] END UGV ok=false");
        return;
    }

    const char* writeCmds[] = {"ATS10=20", "ATS15=131", "AT&W"};
    bool writeOk = true;
    for (size_t i = 0; i < sizeof(writeCmds) / sizeof(writeCmds[0]); i++) {
        const String reply = sendSiKAtCommand(writeCmds[i], 450);
        printSiKPrefixedLines("[SIK_APPLY]", reply);
        if (reply.indexOf("OK") < 0) {
            writeOk = false;
            break;
        }
    }

    if (!writeOk) {
        sendSiKAtCommand("ATO", 300);
        Serial1.updateBaudRate(SiKConfig::UART_BAUD);
        while (Serial1.available() > 0) {
            Serial1.read();
        }
        Serial.println("[SIK_APPLY] END UGV ok=false");
        return;
    }

    Serial1.print("ATZ\r\n");
    Serial1.flush();
    delay(1400);

    if (!enterSiKAtMode(SiKConfig::UART_BAUD)) {
        Serial.println("[SIK_APPLY] ERROR no AT reply after ATZ");
        Serial1.updateBaudRate(SiKConfig::UART_BAUD);
        while (Serial1.available() > 0) {
            Serial1.read();
        }
        Serial.println("[SIK_APPLY] END UGV ok=false");
        return;
    }

    const String ati5Resp = sendSiKAtCommand("ATI5", 750);
    printSiKPrefixedLines("[SIK_APPLY]", ati5Resp);
    const bool verified =
        (ati5Resp.indexOf("S10:NUM_CHANNELS=20") >= 0) &&
        (ati5Resp.indexOf("S15:MAX_WINDOW=131") >= 0);

    sendSiKAtCommand("ATO", 300);
    Serial1.updateBaudRate(SiKConfig::UART_BAUD);
    while (Serial1.available() > 0) {
        Serial1.read();
    }
    sikState.pollPhase = SiKLinkPollPhase::IDLE;
    sikState.lastLinkPollMs = millis();

    Serial.printf("[SIK_APPLY] END UGV ok=%s\n", verified ? "true" : "false");
}


// =====================================================
// 36D. UGV GNSS RECEIVER & TELEMETRY (UART2 - NEO-M8N)
// =====================================================

bool isSupportedGpsBaud(uint32_t baud) {
    for (size_t i = 0; i < GpsConfig::BAUD_CANDIDATE_COUNT; i++) {
        if (GpsConfig::BAUD_CANDIDATES[i] == baud) {
            return true;
        }
    }
    return false;
}

size_t findGpsBaudIndex(uint32_t baud) {
    for (size_t i = 0; i < GpsConfig::BAUD_CANDIDATE_COUNT; i++) {
        if (GpsConfig::BAUD_CANDIDATES[i] == baud) {
            return i;
        }
    }
    return 0U;
}

void saveUgvGnssPrefs(bool autoMode, uint32_t baud, bool swapped = ugvGpsPinsSwapped) {
    Preferences prefs;
    if (!prefs.begin(GpsConfig::NVS_NAMESPACE, false)) {
        return;
    }
    prefs.putUInt("build_baud", GpsConfig::UART_BAUD);
    prefs.putUChar("build_auto", GpsConfig::AUTO_BAUD_DEFAULT ? 1U : 0U);
    prefs.putUChar("mode", autoMode ? 0U : 1U);
    prefs.putUInt("baud", baud);
    prefs.putUChar("swap", swapped ? 1U : 0U);
    prefs.end();
    ugvGpsSavedNvsBaud = baud;
}

void loadUgvGnssPrefs() {
    ugvGpsAutoBaud = GpsConfig::AUTO_BAUD_DEFAULT;
    ugvGpsPreferredBaud = isSupportedGpsBaud(GpsConfig::UART_BAUD) ? GpsConfig::UART_BAUD : 9600UL;
    ugvGpsSavedNvsBaud = 0;
    ugvGpsPinsSwapped = false;
    ugvGpsRxPin = GpsConfig::RX_PIN;
    ugvGpsTxPin = GpsConfig::TX_PIN;

    Preferences prefs;
    if (!prefs.begin(GpsConfig::NVS_NAMESPACE, false)) {
        ugvGpsActiveBaud = ugvGpsPreferredBaud;
        return;
    }

    const uint32_t storedBuildBaud = prefs.getUInt("build_baud", 0UL);
    const uint8_t storedBuildAuto = prefs.getUChar("build_auto", 255U);
    const uint8_t defaultAutoFlag = GpsConfig::AUTO_BAUD_DEFAULT ? 1U : 0U;

    if (storedBuildBaud != GpsConfig::UART_BAUD || storedBuildAuto != defaultAutoFlag) {
        prefs.putUInt("build_baud", GpsConfig::UART_BAUD);
        prefs.putUChar("build_auto", defaultAutoFlag);
        prefs.putUChar("mode", ugvGpsAutoBaud ? 0U : 1U);
        prefs.putUInt("baud", ugvGpsPreferredBaud);
        prefs.putUChar("swap", 0U);
        ugvGpsSavedNvsBaud = ugvGpsPreferredBaud;
    } else {
        const uint8_t mode = prefs.getUChar("mode", ugvGpsAutoBaud ? 0U : 1U);
        const uint32_t savedBaud = prefs.getUInt("baud", ugvGpsPreferredBaud);
        const uint8_t savedSwap = prefs.getUChar("swap", 0U);
        ugvGpsAutoBaud = (mode == 0U);
        ugvGpsPinsSwapped = (savedSwap == 1U);
        ugvGpsRxPin = ugvGpsPinsSwapped ? GpsConfig::TX_PIN : GpsConfig::RX_PIN;
        ugvGpsTxPin = ugvGpsPinsSwapped ? GpsConfig::RX_PIN : GpsConfig::TX_PIN;
        if (isSupportedGpsBaud(savedBaud)) {
            ugvGpsPreferredBaud = savedBaud;
            ugvGpsSavedNvsBaud = savedBaud;
        }
    }
    prefs.end();
    ugvGpsActiveBaud = ugvGpsPreferredBaud;
}

const char* classifyPinDrive(int gpio) {
    pinMode(gpio, INPUT_PULLDOWN);
    delayMicroseconds(80);
    const int vDown = digitalRead(gpio);
    pinMode(gpio, INPUT_PULLUP);
    delayMicroseconds(80);
    const int vUp = digitalRead(gpio);
    pinMode(gpio, INPUT);
    delayMicroseconds(80);
    if (vDown == HIGH && vUp == HIGH) {
        return "HIGH";
    }
    if (vDown == LOW && vUp == LOW) {
        return "LOW";
    }
    return "FLOAT";
}

void samplePinGroup(
    const int* gpios,
    size_t count,
    uint32_t sampleMs,
    const char* drives[],
    uint32_t edges[]
) {
    int lastVals[20] = {0};
    for (size_t i = 0; i < count && i < 20U; i++) {
        drives[i] = classifyPinDrive(gpios[i]);
        edges[i] = 0U;
    }
    for (size_t i = 0; i < count && i < 20U; i++) {
        pinMode(gpios[i], INPUT);
        lastVals[i] = digitalRead(gpios[i]);
    }
    const uint32_t startMs = millis();
    uint32_t iter = 0;
    while (static_cast<uint32_t>(millis() - startMs) < sampleMs) {
        for (size_t i = 0; i < count && i < 20U; i++) {
            const int v = digitalRead(gpios[i]);
            if (v != lastVals[i]) {
                edges[i]++;
                lastVals[i] = v;
            }
        }
        iter++;
        if ((iter & 0x1FFU) == 0U) {
            yield();
        }
    }
}

void probePinActivity(int gpio, uint32_t sampleMs, const char*& outDrive, uint32_t& outEdges) {
    const int pins[1] = {gpio};
    const char* drives[1] = {"FLOAT"};
    uint32_t edges[1] = {0};
    samplePinGroup(pins, 1U, sampleMs, drives, edges);
    outDrive = drives[0];
    outEdges = edges[0];
}

bool probeUgvGnssBootPins() {
    const int pins[2] = {GpsConfig::RX_PIN, GpsConfig::TX_PIN};
    const char* drives[2] = {"FLOAT", "FLOAT"};
    uint32_t edges[2] = {0U, 0U};
    samplePinGroup(pins, 2U, 1200UL, drives, edges);
    Serial.printf(
        "[GPS_BOOT_PROBE] GPIO%d(drive=%s,edges=%lu) GPIO%d(drive=%s,edges=%lu)\n",
        GpsConfig::RX_PIN,
        drives[0],
        static_cast<unsigned long>(edges[0]),
        GpsConfig::TX_PIN,
        drives[1],
        static_cast<unsigned long>(edges[1])
    );
    if (ugvGpsAutoBaud) {
        if (edges[0] < 10UL && edges[1] >= 20UL) {
            ugvGpsPinsSwapped = true;
            ugvGpsRxPin = GpsConfig::TX_PIN;
            ugvGpsTxPin = GpsConfig::RX_PIN;
            Serial.printf(
                "[GPS_BOOT_PROBE] Auto-swapped UART2 -> RX=GPIO%d, TX=GPIO%d (TX/RX reversed on cable)\n",
                ugvGpsRxPin,
                ugvGpsTxPin
            );
            return true;
        }
        if (edges[0] >= 20UL && edges[1] < 10UL) {
            ugvGpsPinsSwapped = false;
            ugvGpsRxPin = GpsConfig::RX_PIN;
            ugvGpsTxPin = GpsConfig::TX_PIN;
            return true;
        }
    }
    const uint32_t activeEdges = ugvGpsPinsSwapped ? edges[1] : edges[0];
    return activeEdges >= 10UL;
}

void applyUgvGnssBaud(uint32_t newBaud, bool resetParser) {
    Serial2.updateBaudRate(newBaud);
    while (Serial2.available() > 0) {
        Serial2.read();
    }
    if (resetParser) {
        ugvGnssParser.reset();
    }
    ugvGpsActiveBaud = newBaud;
    const uint32_t nowMs = millis();
    ugvGpsBaudSwitchMs = nowMs;
    ugvGpsProbeMs = nowMs;
    ugvGpsProbeRetried = false;
    GnssNmeaParser::sendUbxMonVerPoll(Serial2);
}

void startUgvGnssBaudScan(uint32_t nowMs, bool keepCurrentFirst) {
    ugvGpsBaudLocked = false;
    ugvGpsBaudScanning = true;
    ugvGpsScanStepsDone = 0U;
    ugvGpsScanSawBytes = false;
    ugvGpsScanIndex = findGpsBaudIndex(ugvGpsActiveBaud);
    ugvGpsBaudSwitchMs = nowMs;
    if (!keepCurrentFirst) {
        ugvGpsScanIndex = (ugvGpsScanIndex + 1U) % GpsConfig::BAUD_CANDIDATE_COUNT;
        applyUgvGnssBaud(GpsConfig::BAUD_CANDIDATES[ugvGpsScanIndex], true);
    }
}

void emitUgvGnssRecord(uint32_t nowMs);

void reinitUgvGnssPins(bool swapped, bool saveNvs) {
    Serial2.end();
    ugvGpsPinsSwapped = swapped;
    ugvGpsRxPin = swapped ? GpsConfig::TX_PIN : GpsConfig::RX_PIN;
    ugvGpsTxPin = swapped ? GpsConfig::RX_PIN : GpsConfig::TX_PIN;
    Serial2.setRxBufferSize(GpsConfig::RX_BUFFER_BYTES);
    Serial2.begin(
        ugvGpsActiveBaud,
        SERIAL_8N1,
        ugvGpsRxPin,
        ugvGpsTxPin
    );
    ugvGnssParser.reset();
    ugvGpsBaudLocked = false;
    const uint32_t nowMs = millis();
    ugvGpsProbeMs = nowMs;
    ugvGpsBaudSwitchMs = nowMs;
    ugvGpsProbeRetried = false;
    GnssNmeaParser::sendUbxMonVerPoll(Serial2);
    if (saveNvs) {
        saveUgvGnssPrefs(ugvGpsAutoBaud, ugvGpsPreferredBaud, ugvGpsPinsSwapped);
    }
    emitUgvGnssRecord(nowMs);
}

void setupUgvGnss() {
    loadUgvGnssPrefs();
    const bool rxEdgesDetected = probeUgvGnssBootPins();
    Serial2.setRxBufferSize(GpsConfig::RX_BUFFER_BYTES);
    // ESP32 HardwareSerial::begin signature: (baud, config, rxPin, txPin)
    Serial2.begin(
        ugvGpsActiveBaud,
        SERIAL_8N1,
        ugvGpsRxPin,
        ugvGpsTxPin
    );

    ugvGpsReady = true;
    ugvGpsBaudLocked = false;
    ugvGpsBaudScanning = ugvGpsAutoBaud && rxEdgesDetected;
    ugvGpsScanStepsDone = 0U;
    ugvGpsScanSawBytes = rxEdgesDetected;
    ugvGpsScanIndex = findGpsBaudIndex(ugvGpsActiveBaud);
    lastUgvGpsEmitMs = millis();
    ugvGpsProbeMs = lastUgvGpsEmitMs;
    ugvGpsBaudSwitchMs = lastUgvGpsEmitMs;
    ugvGpsProbeRetried = false;
    GnssNmeaParser::sendUbxMonVerPoll(Serial2);

    Serial.println();
    Serial.println("===== UGV GNSS RECEIVER (UART2) =====");
    Serial.printf("Module / Src  : %s\n", GpsConfig::POSITION_SOURCE);
    Serial.printf("Baud / Mode   : %lu baud (%s) | RX=GPIO%d | TX=GPIO%d | Swapped=%s\n",
        static_cast<unsigned long>(ugvGpsActiveBaud),
        ugvGpsAutoBaud ? "AUTO" : "MANUAL",
        ugvGpsRxPin,
        ugvGpsTxPin,
        ugvGpsPinsSwapped ? "true" : "false");
    Serial.println("=====================================");
}


void pollUgvGnss() {
    if (!ugvGpsReady) {
        return;
    }

    const uint32_t nowMs = millis();
    size_t readCount = 0;

    while (Serial2.available() > 0 && readCount < GpsConfig::MAX_BYTES_PER_POLL) {
        const int byteRead = Serial2.read();
        if (byteRead < 0) {
            break;
        }
        ugvGnssParser.feed(static_cast<char>(byteRead), nowMs);
        readCount++;
    }
}


void emitUgvGnssRecord(uint32_t nowMs) {
    const GnssSnapshot snap = ugvGnssParser.snapshot(nowMs);

    JsonDocument record;
    record["record_type"] = "ugv_gps";
    record["ugv_id"] = SiKConfig::UGV_ID;
    record["gps_ready"] = ugvGpsReady;
    record["gps_baud"] = ugvGpsActiveBaud;
    record["gps_baud_mode"] = ugvGpsAutoBaud ? "AUTO" : "MANUAL";
    record["gps_baud_locked"] = ugvGpsBaudLocked;
    record["gps_baud_scanning"] = ugvGpsBaudScanning;
    record["gps_rx_gpio"] = ugvGpsRxPin;
    record["gps_tx_gpio"] = ugvGpsTxPin;
    record["gps_pins_swapped"] = ugvGpsPinsSwapped;

    GnssNmeaParser::writeJsonFields(
        record.as<JsonObject>(),
        snap,
        GpsConfig::POSITION_SOURCE
    );

    record["gps_rx_bytes"] = snap.rxBytes;
    record["gps_nmea_ok"] = snap.sentencesOk;
    record["gps_ubx_ok"] = snap.ubxFramesOk;
    record["gps_checksum_err"] = snap.checksumErrors;
    record["gps_ubx_checksum_err"] = snap.ubxChecksumErrors;
    record["gps_protocol"] = snap.protocol;
    record["gps_module_exact"] = snap.exactModuleDetected;
    if (snap.hasFixAge) {
        record["gps_fix_age_ms"] = snap.fixAgeMs;
    } else {
        record["gps_fix_age_ms"] = nullptr;
    }

    emitSystemRecord(record);
}


void stepUgvGnssAutoBaud(uint32_t nowMs) {
    const GnssSnapshot snap = ugvGnssParser.snapshot(nowMs);
    const bool validLocked = (snap.sentencesOk >= 2UL) || (snap.ubxFramesOk >= 1UL);

    if (!ugvGpsAutoBaud) {
        ugvGpsBaudLocked = validLocked;
        ugvGpsBaudScanning = false;
        return;
    }

    if (ugvGpsBaudLocked) {
        if (!ugvGnssParser.hasSentence() ||
            ugvGnssParser.lastSentenceAgeMs(nowMs) >= GpsConfig::AUTO_BAUD_REUNLOCK_MS) {
            Serial.println("[GPS_BAUD] Signal timeout -> unlocking for auto-baud scan");
            startUgvGnssBaudScan(nowMs, true);
        }
        return;
    }

    if (validLocked) {
        ugvGpsBaudLocked = true;
        ugvGpsBaudScanning = false;
        ugvGpsPreferredBaud = ugvGpsActiveBaud;
        if (ugvGpsActiveBaud != ugvGpsSavedNvsBaud) {
            saveUgvGnssPrefs(true, ugvGpsActiveBaud);
        }
        Serial.printf(
            "[GPS_BAUD] Locked at %lu baud (proto=%s, module=%s)\n",
            static_cast<unsigned long>(ugvGpsActiveBaud),
            snap.protocol,
            snap.detectedModule[0] != '\0' ? snap.detectedModule : "AUTO"
        );
        emitUgvGnssRecord(nowMs);
        lastUgvGpsEmitMs = nowMs;
        return;
    }

    if (!ugvGpsBaudScanning) {
        if (snap.rxBytes > 0ULL) {
            startUgvGnssBaudScan(nowMs, true);
        }
        return;
    }

    if (snap.rxBytes > 0ULL) {
        ugvGpsScanSawBytes = true;
    }

    if (static_cast<uint32_t>(nowMs - ugvGpsBaudSwitchMs) >= GpsConfig::AUTO_BAUD_DWELL_MS) {
        ugvGpsScanStepsDone++;
        if (ugvGpsScanStepsDone >= GpsConfig::BAUD_CANDIDATE_COUNT && !ugvGpsScanSawBytes) {
            ugvGpsBaudScanning = false;
            if (ugvGpsActiveBaud != ugvGpsPreferredBaud) {
                applyUgvGnssBaud(ugvGpsPreferredBaud, true);
            }
            Serial.printf(
                "[GPS_BAUD] No GNSS bytes across sweep; parked at %lu baud\n",
                static_cast<unsigned long>(ugvGpsActiveBaud)
            );
            return;
        }

        ugvGpsScanIndex = (ugvGpsScanIndex + 1U) % GpsConfig::BAUD_CANDIDATE_COUNT;
        if (GpsConfig::BAUD_CANDIDATES[ugvGpsScanIndex] == ugvGpsActiveBaud) {
            ugvGpsScanIndex = (ugvGpsScanIndex + 1U) % GpsConfig::BAUD_CANDIDATE_COUNT;
        }
        const uint32_t nextBaud = GpsConfig::BAUD_CANDIDATES[ugvGpsScanIndex];
        Serial.printf("[GPS_BAUD] Trying %lu baud...\n", static_cast<unsigned long>(nextBaud));
        applyUgvGnssBaud(nextBaud, true);
        if (ugvGpsScanStepsDone >= GpsConfig::BAUD_CANDIDATE_COUNT) {
            ugvGpsScanStepsDone = 0U;
            ugvGpsScanSawBytes = false;
        }
    }
}


void runUgvGnss() {
    if (!ugvGpsReady) {
        return;
    }

    pollUgvGnss();

    const uint32_t nowMs = millis();
    stepUgvGnssAutoBaud(nowMs);

    if (!ugvGpsProbeRetried &&
        !ugvGnssParser.hasExactModule() &&
        static_cast<uint32_t>(nowMs - ugvGpsProbeMs) >= 2500UL) {
        GnssNmeaParser::sendUbxMonVerPoll(Serial2);
        ugvGpsProbeRetried = true;
    }
    const GnssSnapshot snap = ugvGnssParser.snapshot(nowMs);
    const uint32_t intervalMs = snap.fixValid
        ? GpsConfig::EMIT_INTERVAL_FIX_MS
        : GpsConfig::EMIT_INTERVAL_NOFIX_MS;

    if (static_cast<uint32_t>(nowMs - lastUgvGpsEmitMs) >= intervalMs) {
        lastUgvGpsEmitMs = nowMs;
        emitUgvGnssRecord(nowMs);
    }
}


void printUgvGnssDiag() {
    const uint32_t nowMs = millis();
    const GnssSnapshot snap = ugvGnssParser.snapshot(nowMs);
    char hexBuf[112];
    char asciiBuf[40];
    ugvGnssParser.formatRawSampleHex(hexBuf, sizeof(hexBuf));
    ugvGnssParser.formatRawSampleAscii(asciiBuf, sizeof(asciiBuf));

    Serial.println("[GPS_DIAG] BEGIN UGV");
    Serial.printf(
        "[GPS_DIAG] source=%s detected=%s exact=%s uart2_baud=%lu baud_mode=%s baud_locked=%s scanning=%s rx_gpio=%d tx_gpio=%d swapped=%s ready=%s\n",
        GpsConfig::POSITION_SOURCE,
        snap.detectedModule[0] != '\0' ? snap.detectedModule : "NONE",
        snap.exactModuleDetected ? "true" : "false",
        static_cast<unsigned long>(ugvGpsActiveBaud),
        ugvGpsAutoBaud ? "AUTO" : "MANUAL",
        ugvGpsBaudLocked ? "true" : "false",
        ugvGpsBaudScanning ? "true" : "false",
        ugvGpsRxPin,
        ugvGpsTxPin,
        ugvGpsPinsSwapped ? "true" : "false",
        ugvGpsReady ? "true" : "false"
    );
    Serial.printf(
        "[GPS_DIAG] proto=%s rx_bytes=%llu nmea_ok=%lu ubx_ok=%lu checksum_err=%lu ubx_checksum_err=%lu last_sentence_age_ms=%lu\n",
        snap.protocol,
        static_cast<unsigned long long>(snap.rxBytes),
        static_cast<unsigned long>(snap.sentencesOk),
        static_cast<unsigned long>(snap.ubxFramesOk),
        static_cast<unsigned long>(snap.checksumErrors),
        static_cast<unsigned long>(snap.ubxChecksumErrors),
        static_cast<unsigned long>(ugvGnssParser.lastSentenceAgeMs(nowMs))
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
    Serial.printf("[GPS_DIAG] raw_hex=%s | raw_ascii=%s\n", hexBuf, asciiBuf);
    if (ugvGnssParser.lastRawSentence()[0] != '\0') {
        Serial.printf("[GPS_DIAG] last_nmea=%s\n", ugvGnssParser.lastRawSentence());
    } else {
        Serial.println("[GPS_DIAG] last_nmea=NONE");
    }
    Serial.println("[GPS_DIAG] END UGV");
}

void runUgvGnssPinScan() {
    Serial.println("[GPS_PINSCAN] BEGIN");
    Serial2.end();

    const int primaryPins[2] = {GpsConfig::RX_PIN, GpsConfig::TX_PIN};
    const char* primaryDrives[2] = {"FLOAT", "FLOAT"};
    uint32_t primaryEdges[2] = {0U, 0U};
    samplePinGroup(primaryPins, 2U, 1200UL, primaryDrives, primaryEdges);
    Serial.printf("[GPS_PINSCAN] GPIO%d: drive=%s edges=%lu\n",
        primaryPins[0], primaryDrives[0], static_cast<unsigned long>(primaryEdges[0]));
    Serial.printf("[GPS_PINSCAN] GPIO%d: drive=%s edges=%lu\n",
        primaryPins[1], primaryDrives[1], static_cast<unsigned long>(primaryEdges[1]));

    static const int kSparePins[] = {4, 5, 6, 7, 8, 9, 14, 19, 20, 21, 38, 39, 40, 41, 42};
    constexpr size_t spareCount = sizeof(kSparePins) / sizeof(kSparePins[0]);
    const char* spareDrives[spareCount];
    uint32_t spareEdges[spareCount];
    samplePinGroup(kSparePins, spareCount, 1100UL, spareDrives, spareEdges);
    for (size_t i = 0; i < spareCount; i++) {
        if (spareEdges[i] >= 10UL || strcmp(spareDrives[i], "FLOAT") != 0) {
            Serial.printf("[GPS_PINSCAN] SPARE GPIO%d: drive=%s edges=%lu\n",
                kSparePins[i], spareDrives[i], static_cast<unsigned long>(spareEdges[i]));
        }
    }

    if (primaryEdges[0] < 10UL && primaryEdges[1] >= 20UL) {
        Serial.printf("[GPS_PINSCAN] Activity on GPIO%d -> auto-swapping UART2 RX=GPIO%d, TX=GPIO%d\n",
            primaryPins[1], GpsConfig::TX_PIN, GpsConfig::RX_PIN);
        reinitUgvGnssPins(true, true);
        if (ugvGpsAutoBaud) {
            startUgvGnssBaudScan(millis(), true);
        }
    } else if (primaryEdges[0] >= 20UL && primaryEdges[1] < 10UL && ugvGpsPinsSwapped) {
        Serial.printf("[GPS_PINSCAN] Activity on GPIO%d -> restoring UART2 RX=GPIO%d, TX=GPIO%d\n",
            primaryPins[0], GpsConfig::RX_PIN, GpsConfig::TX_PIN);
        reinitUgvGnssPins(false, true);
        if (ugvGpsAutoBaud) {
            startUgvGnssBaudScan(millis(), true);
        }
    } else {
        Serial2.setRxBufferSize(GpsConfig::RX_BUFFER_BYTES);
        Serial2.begin(ugvGpsActiveBaud, SERIAL_8N1, ugvGpsRxPin, ugvGpsTxPin);
        GnssNmeaParser::sendUbxMonVerPoll(Serial2);
    }
    Serial.println("[GPS_PINSCAN] END");
}

void runUgvGnssRawCapture() {
    uint8_t buf[128];
    size_t len = 0U;
    const uint32_t startMs = millis();
    while (static_cast<uint32_t>(millis() - startMs) < 1500UL && len < sizeof(buf)) {
        while (Serial2.available() > 0 && len < sizeof(buf)) {
            const int b = Serial2.read();
            if (b < 0) {
                break;
            }
            buf[len++] = static_cast<uint8_t>(b);
            ugvGnssParser.feed(static_cast<char>(b), millis());
        }
        delay(2);
    }

    char hexOut[390];
    char asciiOut[132];
    if (len == 0U) {
        snprintf(hexOut, sizeof(hexOut), "NONE");
        snprintf(asciiOut, sizeof(asciiOut), "NONE");
    } else {
        size_t pos = 0U;
        for (size_t i = 0U; i < len && pos + 3U < sizeof(hexOut); i++) {
            const int n = snprintf(hexOut + pos, sizeof(hexOut) - pos, i == 0U ? "%02X" : " %02X", static_cast<unsigned>(buf[i]));
            if (n <= 0) break;
            pos += static_cast<size_t>(n);
        }
        hexOut[pos < sizeof(hexOut) ? pos : sizeof(hexOut) - 1U] = '\0';
        for (size_t i = 0U; i < len; i++) {
            asciiOut[i] = (buf[i] >= 32U && buf[i] <= 126U) ? static_cast<char>(buf[i]) : '.';
        }
        asciiOut[len] = '\0';
    }
    Serial.printf("[GPS_RAW] baud=%lu rx_gpio=%d rx=%u hex=%s ascii=%s\n",
        static_cast<unsigned long>(ugvGpsActiveBaud),
        ugvGpsRxPin,
        static_cast<unsigned>(len),
        hexOut,
        asciiOut);
}

void sendUbxFrame(Stream& port, uint8_t msgClass, uint8_t msgId, const uint8_t* payload, uint16_t len) {
    const uint8_t hdr[6] = {
        0xB5U, 0x62U, msgClass, msgId,
        static_cast<uint8_t>(len & 0xFFU),
        static_cast<uint8_t>((len >> 8) & 0xFFU)
    };
    uint8_t ckA = 0;
    uint8_t ckB = 0;
    for (size_t i = 2U; i < 6U; i++) {
        ckA = static_cast<uint8_t>(ckA + hdr[i]);
        ckB = static_cast<uint8_t>(ckB + ckA);
    }
    for (uint16_t i = 0U; i < len; i++) {
        ckA = static_cast<uint8_t>(ckA + payload[i]);
        ckB = static_cast<uint8_t>(ckB + ckA);
    }
    port.write(hdr, sizeof(hdr));
    if (len > 0U && payload != nullptr) {
        port.write(payload, len);
    }
    const uint8_t cksum[2] = {ckA, ckB};
    port.write(cksum, sizeof(cksum));
}

void sendUbxRamEnableMessages() {
    static const uint8_t kMsgs[][2] = {
        {0x01U, 0x07U}, // UBX-NAV-PVT
        {0x01U, 0x04U}, // UBX-NAV-DOP
        {0xF0U, 0x00U}, // NMEA GxGGA
        {0xF0U, 0x04U}, // NMEA GxRMC
        {0xF0U, 0x02U}, // NMEA GxGSA
    };
    for (size_t i = 0; i < sizeof(kMsgs) / sizeof(kMsgs[0]); i++) {
        const uint8_t payload[8] = {kMsgs[i][0], kMsgs[i][1], 0U, 1U, 0U, 0U, 0U, 0U};
        sendUbxFrame(Serial2, 0x06U, 0x01U, payload, sizeof(payload));
    }
    GnssNmeaParser::sendUbxMonVerPoll(Serial2);
    Serial.printf("[GPS_INIT_UBX] Sent RAM-only NAV-PVT/NAV-DOP/NMEA enable at %lu baud (EEPROM untouched)\n",
        static_cast<unsigned long>(ugvGpsActiveBaud));
}


void printBleStatusDiag() {
    Serial.printf(
        "[BLE_DIAG] name=%s ready=%d enabled=%d connected=%d mtu=%u enqueued=%lu dropped=%lu tx_bytes=%lu\n",
        ugvBleTelemetry.deviceName(),
        ugvBleTelemetry.isReady() ? 1 : 0,
        ugvBleTelemetry.isEnabled() ? 1 : 0,
        ugvBleTelemetry.isClientConnected() ? 1 : 0,
        static_cast<unsigned>(ugvBleTelemetry.peerMtu()),
        static_cast<unsigned long>(ugvBleTelemetry.enqueuedLines()),
        static_cast<unsigned long>(ugvBleTelemetry.droppedLines()),
        static_cast<unsigned long>(ugvBleTelemetry.txBytesSent())
    );
}

#include "ugv_ota.h"

void handleDiagCommand(const char* cmd) {
    if (cmd == nullptr || cmd[0] == '\0') {
        return;
    }
    if (strcmp(cmd, "SIK_DIAG") == 0) {
        runSiKDiagnosticProbe();
    } else if (strcmp(cmd, "SIK_PAUSE") == 0) {
        sikState.txPauseUntilMs = millis() + 10000UL;
        Serial.println("[SIK_DIAG] UGV TX paused for 10000 ms");
    } else if (strcmp(cmd, "SIK_APPLY_433_OPT") == 0) {
        applySiK433OptimizedConfig();
    } else if (strcmp(cmd, "GPS_DIAG") == 0) {
        printUgvGnssDiag();
    } else if (strcmp(cmd, "GPS_PINSCAN") == 0) {
        runUgvGnssPinScan();
    } else if (strcmp(cmd, "GPS_SWAP") == 0) {
        reinitUgvGnssPins(!ugvGpsPinsSwapped, true);
        Serial.printf("[GPS_PINSCAN] Toggled UART2 pins -> RX=GPIO%d, TX=GPIO%d (swapped=%s, saved to NVS)\n",
            ugvGpsRxPin, ugvGpsTxPin, ugvGpsPinsSwapped ? "true" : "false");
        if (ugvGpsAutoBaud) {
            startUgvGnssBaudScan(millis(), true);
        }
    } else if (strcmp(cmd, "GPS_RAW") == 0) {
        runUgvGnssRawCapture();
    } else if (strcmp(cmd, "GPS_INIT_UBX") == 0) {
        sendUbxRamEnableMessages();
    } else if (strcmp(cmd, "GPS_SCAN") == 0) {
        ugvGpsAutoBaud = true;
        saveUgvGnssPrefs(true, ugvGpsActiveBaud);
        startUgvGnssBaudScan(millis(), false);
        Serial.printf("[GPS_BAUD] Manual scan triggered (starting at %lu baud)\n",
            static_cast<unsigned long>(ugvGpsActiveBaud));
        emitUgvGnssRecord(millis());
    } else if (strcmp(cmd, "GPS_BAUD") == 0) {
        const GnssSnapshot snap = ugvGnssParser.snapshot(millis());
        Serial.printf(
            "[GPS_BAUD] active=%lu mode=%s locked=%s proto=%s | supported=AUTO,4800,9600,19200,38400,57600,115200,230400\n",
            static_cast<unsigned long>(ugvGpsActiveBaud),
            ugvGpsAutoBaud ? "AUTO" : "MANUAL",
            ugvGpsBaudLocked ? "true" : "false",
            snap.protocol
        );
    } else if (strncmp(cmd, "GPS_BAUD ", 9) == 0) {
        const char* arg = cmd + 9;
        while (*arg == ' ' || *arg == '\t') {
            arg++;
        }
        char trimmed[24];
        strncpy(trimmed, arg, sizeof(trimmed) - 1);
        trimmed[sizeof(trimmed) - 1] = '\0';
        size_t len = strlen(trimmed);
        while (len > 0U && (trimmed[len - 1U] == ' ' || trimmed[len - 1U] == '\t')) {
            trimmed[--len] = '\0';
        }
        if (strcasecmp(trimmed, "AUTO") == 0) {
            ugvGpsAutoBaud = true;
            saveUgvGnssPrefs(true, ugvGpsActiveBaud);
            startUgvGnssBaudScan(millis(), true);
            Serial.printf("[GPS_BAUD] Set AUTO mode (starting at %lu baud, saved to NVS)\n",
                static_cast<unsigned long>(ugvGpsActiveBaud));
            emitUgvGnssRecord(millis());
        } else {
            char* endPtr = nullptr;
            const unsigned long parsedBaud = strtoul(trimmed, &endPtr, 10);
            if (trimmed[0] != '\0' && endPtr != nullptr && *endPtr == '\0' &&
                isSupportedGpsBaud(static_cast<uint32_t>(parsedBaud))) {
                const uint32_t baud = static_cast<uint32_t>(parsedBaud);
                ugvGpsAutoBaud = false;
                ugvGpsBaudScanning = false;
                ugvGpsBaudLocked = false;
                ugvGpsPreferredBaud = baud;
                saveUgvGnssPrefs(false, baud);
                applyUgvGnssBaud(baud, true);
                Serial.printf("[GPS_BAUD] Set MANUAL baud=%lu (saved to NVS)\n",
                    static_cast<unsigned long>(baud));
                emitUgvGnssRecord(millis());
            } else {
                Serial.println("[GPS_BAUD] Invalid rate. Use: GPS_BAUD <AUTO|4800|9600|19200|38400|57600|115200|230400>");
            }
        }
    } else if (strcmp(cmd, "BLE_OFF") == 0) {
        ugvBleTelemetry.setEnabled(false);
        printBleStatusDiag();
    } else if (strcmp(cmd, "BLE_ON") == 0) {
        if (!ugvBleTelemetry.isReady()) {
            ugvBleTelemetry.begin(BleConfig::DEVICE_NAME);
        } else {
            ugvBleTelemetry.setEnabled(true);
        }
        printBleStatusDiag();
    } else if (strcmp(cmd, "BLE_STATUS") == 0) {
        printBleStatusDiag();
    }
}

// Poll USB Serial for non-blocking manual diagnostic commands.
void pollUsbDiagCommand() {
    // Sized for OTA_PUT lines (about 1 KB); ordinary diagnostic commands are short.
    static char cmdBuffer[UgvOta::LINE_BUFFER_BYTES];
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
            if (strncmp(cmdBuffer, "OTA_", 4) == 0) {
                UgvOta::handleLine(cmdBuffer);  // USB only, never BLE
            } else {
                handleDiagCommand(cmdBuffer);
            }
            cmdLen = 0;
            continue;
        }
        if (cmdLen < sizeof(cmdBuffer) - 1) {
            cmdBuffer[cmdLen++] = ch;
        }
    }
}

void pollBleDiagCommand() {
    char cmdBuffer[BleTelemetryServer::CMD_MAX_BYTES];
    while (ugvBleTelemetry.pollCommand(cmdBuffer, sizeof(cmdBuffer))) {
        handleDiagCommand(cmdBuffer);
    }
}


// =====================================================
// 37. SETUP
// =====================================================

void setup() {

    Serial.begin(115200);

    delay(500);

    Serial.println();

    Serial.println(
        "Starting UGV Multi-Node UDP Receiver..."
    );


    setupSDStorage();


    softAPReady = setupSoftAP();

    if (!softAPReady) {

        Serial.println("[FATAL] SoftAP failed");

        return;
    }


    udpReady = setupUDP();

    if (!udpReady) {

        Serial.println("[FATAL] UDP receiver failed");

        return;
    }

    setupSiKRadio();

    setupUgvGnss();

    const bool bleReady = BleConfig::AUTO_START
        ? ugvBleTelemetry.begin(BleConfig::DEVICE_NAME)
        : false;


    JsonDocument startupRecord;

    startupRecord["record_type"] = "system_status";

    startupRecord["status"] = "UGV_READY";

    startupRecord["storage_mode"] = "FULL_LOG";

    startupRecord["sd_ready"] = sdReady;

    startupRecord["udp_port"] = Config::UDP_PORT;

    startupRecord["ap_ip"] = WiFi.softAPIP().toString();

    startupRecord["sik_ready"] = sikState.ready;
    startupRecord["sik_ugv_id"] = SiKConfig::UGV_ID;
    startupRecord["sik_baud"] = SiKConfig::UART_BAUD;
    startupRecord["sik_tx_gpio"] = SiKConfig::TX_PIN;
    startupRecord["sik_rx_gpio"] = SiKConfig::RX_PIN;
    startupRecord["sik_netid"] = SiKConfig::NET_ID;
    startupRecord["sik_air_speed_kbps"] = SiKConfig::AIR_SPEED_KBPS;
    startupRecord["sik_tx_power_dbm"] = SiKConfig::TX_POWER_DBM;
    startupRecord["sik_ecc"] = SiKConfig::ECC_ENABLED;
    startupRecord["sik_mavlink"] = SiKConfig::MAVLINK_MODE;
    startupRecord["sik_oppresend"] = SiKConfig::OPPRESEND_ENABLED;
    startupRecord["sik_rtscts"] = SiKConfig::RTSCTS_ENABLED;

    startupRecord["gps_ready"] = ugvGpsReady;
    startupRecord["gps_baud"] = ugvGpsActiveBaud;
    startupRecord["gps_baud_mode"] = ugvGpsAutoBaud ? "AUTO" : "MANUAL";
    startupRecord["gps_rx_gpio"] = ugvGpsRxPin;
    startupRecord["gps_tx_gpio"] = ugvGpsTxPin;
    startupRecord["gps_pins_swapped"] = ugvGpsPinsSwapped;
    startupRecord["gps_source"] = GpsConfig::POSITION_SOURCE;
    startupRecord["ble_ready"] = bleReady;
    startupRecord["ble_enabled"] = ugvBleTelemetry.isEnabled();
    startupRecord["ble_device_name"] = BleConfig::DEVICE_NAME;

    emitSystemRecord(startupRecord);


    Serial.println();

    Serial.println("========================================");

    Serial.println(
        "UGV READY: SOFTAP + UDP + MICROSD + SIK + GNSS + BLE"
    );

    Serial.println(
        "Supported Node ID: 1, 2, 3"
    );

    Serial.println(
        "UDP Port: 5005"
    );

    Serial.println(
        "Storage Mode: FULL_LOG"
    );

    Serial.println(
        "SiK Radio UART1: 57600 baud (TX=GPIO17, RX=GPIO18)"
    );

    Serial.printf(
        "GPS UART2 (%s): %lu baud (RX=GPIO%d, TX=GPIO%d, Swapped=%s)\n",
        ugvGpsAutoBaud ? "AUTO-BAUD" : "MANUAL",
        static_cast<unsigned long>(ugvGpsActiveBaud),
        ugvGpsRxPin,
        ugvGpsTxPin,
        ugvGpsPinsSwapped ? "true" : "false"
    );

    Serial.printf(
        "BLE Telemetry NUS: %s (%s)\n",
        BleConfig::DEVICE_NAME,
        bleReady ? "ACTIVE" : "DISABLED"
    );

    Serial.println("========================================");
}


// =====================================================
// 38. MAIN LOOP
// =====================================================

void loop() {

    runUgvGnss();

    flushWifiEventLogs();

    if (softAPReady && udpReady) {

        handleUDP();
    }

    if (softAPReady) {
        runWifiZoneMonitor();
    }

    pollUsbDiagCommand();
    UgvOta::tick();
    pollBleDiagCommand();

    runSiKForwarder();


    const uint32_t nowMs = millis();

    if (
        static_cast<uint32_t>(nowMs - lastSDStatusMs) >=
        SDConfig::SD_STATUS_INTERVAL_MS
    ) {

        lastSDStatusMs = nowMs;

        emitSDStatus();
    }

    delay(1);
}
