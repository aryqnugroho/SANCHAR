#ifndef SANCHAR_GNSS_NMEA_H
#define SANCHAR_GNSS_NMEA_H

#include <Arduino.h>
#include <ArduinoJson.h>
#include <ctype.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/**
 * Snapshot of parsed GNSS fix state, metadata, and UART parser diagnostics.
 */
struct GnssSnapshot {
    bool fixValid = false;
    const char* fixType = "NO_FIX";
    double latitudeDeg = 0.0;
    double longitudeDeg = 0.0;
    bool altitudeValid = false;
    float altitudeM = 0.0f;
    int satellitesUsed = 0;
    bool hdopValid = false;
    float hdop = 0.0f;
    bool speedValid = false;
    float speedMS = 0.0f;
    bool courseValid = false;
    float courseDeg = 0.0f;
    bool timestampValid = false;
    char positionTimestamp[24] = {0};
    bool utcEpochValid = false;
    uint64_t utcEpochMs = 0;
    bool hasFixAge = false;
    uint32_t fixAgeMs = 0;
    uint64_t rxBytes = 0;
    uint32_t sentencesOk = 0;
    uint32_t checksumErrors = 0;
    uint32_t ubxFramesOk = 0;
    uint32_t ubxChecksumErrors = 0;
    const char* protocol = "NONE";
    char detectedModule[24] = {0};
    bool exactModuleDetected = false;
};

/**
 * Incremental, talker-agnostic NMEA-0183 and u-blox UBX (NAV-PVT, NAV-DOP, MON-VER)
 * parser for u-blox NEO-6M ($GP) and NEO-M8N receivers with zero heap allocations.
 */
class GnssNmeaParser {

public:
    explicit GnssNmeaParser(uint32_t fixTimeoutMs = 5000UL)
        : fixTimeoutMs_(fixTimeoutMs) {}

    /**
     * Reset parser state and counters while preserving configured fix timeout.
     */
    void reset() {
        lineLen_ = 0;
        collecting_ = false;
        lineOverflowed_ = false;
        rxBytes_ = 0;
        sentencesOk_ = 0;
        checksumErrors_ = 0;
        ubxFramesOk_ = 0;
        ubxChecksumErrors_ = 0;
        hasSentence_ = false;
        lastSentenceMs_ = 0;
        lastRawSentence_[0] = '\0';
        hasFix_ = false;
        hasValidFixEver_ = false;
        lastValidFixMs_ = 0;
        ggaQuality_ = 0;
        hasGsaSample_ = false;
        lastGsaMs_ = 0;
        gsaFixMode_ = 1;
        latitudeDeg_ = 0.0;
        longitudeDeg_ = 0.0;
        altitudeValid_ = false;
        altitudeM_ = 0.0f;
        satellitesUsed_ = 0;
        hdopValid_ = false;
        hdop_ = 0.0f;
        speedValid_ = false;
        speedMS_ = 0.0f;
        courseValid_ = false;
        courseDeg_ = 0.0f;
        timestampValid_ = false;
        positionTimestamp_[0] = '\0';
        utcAnchorValid_ = false;
        utcAnchorEpochMs_ = 0;
        utcAnchorMonoMs_ = 0;
        exactModule_[0] = '\0';
        exactModuleDetected_ = false;
        seenMultiGnssTalker_ = false;
        seenGpTalker_ = false;
        seenUbxNav_ = false;
        ubxState_ = 0;
        ubxClass_ = 0;
        ubxId_ = 0;
        ubxPayloadLen_ = 0;
        ubxPayloadIdx_ = 0;
        ubxCkA_ = 0;
        ubxCkB_ = 0;
        ubxTextLen_ = 0;
        rawSampleLen_ = 0;
    }

    /**
     * Send a non-blocking UBX-MON-VER poll frame so u-blox modules (NEO-6M, NEO-7M, NEO-M8N, etc.)
     * report their exact hardware/ROM model string without altering module configuration.
     */
    static void sendUbxMonVerPoll(Stream& port) {
        static const uint8_t kPoll[8] = {0xB5, 0x62, 0x0A, 0x04, 0x00, 0x00, 0x0E, 0x34};
        port.write(kPoll, sizeof(kPoll));
    }

    /**
     * Feed a single byte from the GNSS UART stream at monotonic timestamp `nowMs`.
     */
    void feed(char ch, uint32_t nowMs) {
        rxBytes_++;
        if (rawSampleLen_ < RAW_SAMPLE_MAX) {
            rawSample_[rawSampleLen_++] = static_cast<uint8_t>(ch);
        }
        if (feedUbxByte(static_cast<uint8_t>(ch), nowMs)) {
            return;
        }

        if (ch == '\r') {
            return;
        }

        // Resynchronize immediately on '$' in case a previous line lacked '\n'.
        if (ch == '$') {
            collecting_ = true;
            lineOverflowed_ = false;
            lineLen_ = 0;
            lineBuf_[lineLen_++] = '$';
            return;
        }

        if (!collecting_) {
            return;
        }

        if (ch == '\n') {
            collecting_ = false;
            if (!lineOverflowed_ && lineLen_ > 6U) {
                lineBuf_[lineLen_] = '\0';
                processSentence(lineBuf_, lineLen_, nowMs);
            }
            lineLen_ = 0;
            lineOverflowed_ = false;
            return;
        }

        if (lineOverflowed_) {
            return;
        }

        if (lineLen_ < sizeof(lineBuf_) - 1U) {
            lineBuf_[lineLen_++] = ch;
        } else {
            lineOverflowed_ = true;
        }
    }

    /**
     * Estimate current Unix epoch UTC time in milliseconds from the latest
     * RMC fix anchored to monotonic `millis()`. Valid while fresh (<= 10 s).
     */
    bool estimateUtcMs(uint32_t nowMs, uint64_t& outUtcMs) const {
        if (!utcAnchorValid_) {
            return false;
        }
        const uint32_t elapsed = static_cast<uint32_t>(nowMs - utcAnchorMonoMs_);
        if (elapsed > UTC_FRESH_TIMEOUT_MS) {
            return false;
        }
        outUtcMs = utcAnchorEpochMs_ + static_cast<uint64_t>(elapsed);
        return true;
    }

    /**
     * Build a fresh snapshot at `nowMs`, enforcing fix timeout so stale or
     * unverified coordinates are never reported as valid.
     */
    GnssSnapshot snapshot(uint32_t nowMs) const {
        GnssSnapshot out;
        out.rxBytes = rxBytes_;
        out.sentencesOk = sentencesOk_;
        out.checksumErrors = checksumErrors_;
        out.ubxFramesOk = ubxFramesOk_;
        out.ubxChecksumErrors = ubxChecksumErrors_;
        out.protocol = detectedProtocol();
        out.exactModuleDetected = exactModuleDetected_;
        const char* mod = detectedModule();
        if (mod[0] != '\0') {
            strncpy(out.detectedModule, mod, sizeof(out.detectedModule) - 1U);
            out.detectedModule[sizeof(out.detectedModule) - 1U] = '\0';
        }

        const bool streamFresh =
            hasSentence_ &&
            (static_cast<uint32_t>(nowMs - lastSentenceMs_) <= fixTimeoutMs_);

        out.satellitesUsed = streamFresh ? satellitesUsed_ : 0;

        if (hasValidFixEver_) {
            out.hasFixAge = true;
            out.fixAgeMs = static_cast<uint32_t>(nowMs - lastValidFixMs_);
        }

        const bool activeFix =
            hasFix_ &&
            hasValidFixEver_ &&
            (static_cast<uint32_t>(nowMs - lastValidFixMs_) <= fixTimeoutMs_);

        out.utcEpochValid = estimateUtcMs(nowMs, out.utcEpochMs);

        if (!activeFix) {
            out.fixValid = false;
            out.fixType = "NO_FIX";
            return out;
        }

        out.fixValid = true;
        const bool gsaFresh =
            hasGsaSample_ &&
            (static_cast<uint32_t>(nowMs - lastGsaMs_) <= fixTimeoutMs_);

        if (ggaQuality_ == 2) {
            out.fixType = "DGPS";
        } else if (gsaFresh && gsaFixMode_ == 3) {
            out.fixType = "3D";
        } else if (gsaFresh && gsaFixMode_ == 2) {
            out.fixType = "2D";
        } else {
            out.fixType = "GPS_FIX";
        }

        out.latitudeDeg = round(latitudeDeg_ * 1000000.0) / 1000000.0;
        out.longitudeDeg = round(longitudeDeg_ * 1000000.0) / 1000000.0;

        if (altitudeValid_) {
            out.altitudeValid = true;
            out.altitudeM = roundf(altitudeM_ * 10.0f) / 10.0f;
        }
        if (hdopValid_) {
            out.hdopValid = true;
            out.hdop = roundf(hdop_ * 100.0f) / 100.0f;
        }
        if (speedValid_) {
            out.speedValid = true;
            out.speedMS = roundf(speedMS_ * 100.0f) / 100.0f;
        }
        if (courseValid_) {
            out.courseValid = true;
            out.courseDeg = roundf(courseDeg_ * 10.0f) / 10.0f;
        }
        if (timestampValid_) {
            out.timestampValid = true;
            strncpy(out.positionTimestamp, positionTimestamp_, sizeof(out.positionTimestamp) - 1U);
            out.positionTimestamp[sizeof(out.positionTimestamp) - 1U] = '\0';
        }

        return out;
    }

    /**
     * Populate normalized GNSS fields in `target` matching SANCHAR parsers.py.
     * Unmeasured or invalid fields are written as JSON null, never fabricated.
     */
    static void writeJsonFields(
        JsonObject target,
        const GnssSnapshot& s,
        const char* positionSource = nullptr
    ) {
        target["fix_valid"] = s.fixValid;
        target["fix_type"] = s.fixType;

        if (s.fixValid) {
            target["latitude_deg"] = s.latitudeDeg;
            target["longitude_deg"] = s.longitudeDeg;
        } else {
            target["latitude_deg"] = nullptr;
            target["longitude_deg"] = nullptr;
        }

        if (s.fixValid && s.altitudeValid) {
            target["altitude_m"] = s.altitudeM;
        } else {
            target["altitude_m"] = nullptr;
        }

        target["satellites_used"] = s.satellitesUsed;

        if (s.fixValid && s.hdopValid) {
            target["hdop"] = s.hdop;
        } else {
            target["hdop"] = nullptr;
        }

        if (s.fixValid && s.speedValid) {
            target["speed_m_s"] = s.speedMS;
        } else {
            target["speed_m_s"] = nullptr;
        }

        if (s.fixValid && s.courseValid) {
            target["course_deg"] = s.courseDeg;
        } else {
            target["course_deg"] = nullptr;
        }

        if (s.fixValid && s.timestampValid) {
            target["position_timestamp"] = s.positionTimestamp;
        } else {
            target["position_timestamp"] = nullptr;
        }

        if (s.utcEpochValid) {
            target["gps_utc_ms"] = s.utcEpochMs;
        } else {
            target["gps_utc_ms"] = nullptr;
        }

        if (s.detectedModule[0] != '\0') {
            target["position_source"] = s.detectedModule;
        } else if (positionSource != nullptr && positionSource[0] != '\0' && strcmp(positionSource, "AUTO") != 0) {
            target["position_source"] = positionSource;
        } else {
            target["position_source"] = nullptr;
        }
    }

    bool hasExactModule() const {
        return exactModuleDetected_;
    }

    uint32_t validFrameCount() const {
        return sentencesOk_ + ubxFramesOk_;
    }

    const char* detectedProtocol() const {
        if (sentencesOk_ > 0U && ubxFramesOk_ > 0U) {
            return "NMEA+UBX";
        }
        if (sentencesOk_ > 0U) {
            return "NMEA";
        }
        if (ubxFramesOk_ > 0U) {
            return "UBX";
        }
        return "NONE";
    }

    const char* detectedModule() const {
        if (exactModule_[0] != '\0') {
            return exactModule_;
        }
        if (seenMultiGnssTalker_) {
            return "Multi-GNSS";
        }
        if (seenGpTalker_) {
            return "GPS NMEA";
        }
        if (seenUbxNav_) {
            return "u-blox UBX";
        }
        return "";
    }

    const char* lastRawSentence() const {
        return lastRawSentence_;
    }

    bool hasSentence() const {
        return hasSentence_;
    }

    uint32_t lastSentenceAgeMs(uint32_t nowMs) const {
        return hasSentence_ ? static_cast<uint32_t>(nowMs - lastSentenceMs_) : 0UL;
    }

    size_t rawSampleLen() const {
        return rawSampleLen_;
    }

    void formatRawSampleHex(char* out, size_t outSize) const {
        if (out == nullptr || outSize == 0U) {
            return;
        }
        if (rawSampleLen_ == 0U) {
            snprintf(out, outSize, "NONE");
            return;
        }
        size_t pos = 0U;
        for (size_t i = 0U; i < rawSampleLen_ && pos + 3U < outSize; i++) {
            const int n = snprintf(
                out + pos,
                outSize - pos,
                i == 0U ? "%02X" : " %02X",
                static_cast<unsigned>(rawSample_[i])
            );
            if (n <= 0) {
                break;
            }
            pos += static_cast<size_t>(n);
        }
        out[pos < outSize ? pos : (outSize - 1U)] = '\0';
    }

    void formatRawSampleAscii(char* out, size_t outSize) const {
        if (out == nullptr || outSize == 0U) {
            return;
        }
        if (rawSampleLen_ == 0U) {
            snprintf(out, outSize, "NONE");
            return;
        }
        size_t i = 0U;
        for (; i < rawSampleLen_ && i + 1U < outSize; i++) {
            const uint8_t b = rawSample_[i];
            out[i] = (b >= 32U && b <= 126U) ? static_cast<char>(b) : '.';
        }
        out[i] = '\0';
    }

private:
    static constexpr size_t MAX_LINE_BYTES = 120U;
    static constexpr size_t MAX_FIELDS = 24U;
    static constexpr size_t RAW_SAMPLE_MAX = 32U;
    static constexpr float KNOTS_TO_M_S = 0.514444f;
    static constexpr uint32_t UTC_FRESH_TIMEOUT_MS = 10000UL;
    static constexpr uint64_t MIN_VALID_UNIX_MS = 1577836800000ULL;

    uint32_t fixTimeoutMs_ = 5000UL;

    char lineBuf_[MAX_LINE_BYTES + 1U] = {0};
    size_t lineLen_ = 0;
    bool collecting_ = false;
    bool lineOverflowed_ = false;
    uint8_t rawSample_[RAW_SAMPLE_MAX] = {0};
    size_t rawSampleLen_ = 0;

    uint64_t rxBytes_ = 0;
    uint32_t sentencesOk_ = 0;
    uint32_t checksumErrors_ = 0;
    uint32_t ubxFramesOk_ = 0;
    uint32_t ubxChecksumErrors_ = 0;
    bool hasSentence_ = false;
    uint32_t lastSentenceMs_ = 0;
    char lastRawSentence_[96] = {0};

    bool hasFix_ = false;
    bool hasValidFixEver_ = false;
    uint32_t lastValidFixMs_ = 0;
    int ggaQuality_ = 0;

    bool hasGsaSample_ = false;
    uint32_t lastGsaMs_ = 0;
    int gsaFixMode_ = 1;

    double latitudeDeg_ = 0.0;
    double longitudeDeg_ = 0.0;
    bool altitudeValid_ = false;
    float altitudeM_ = 0.0f;
    int satellitesUsed_ = 0;
    bool hdopValid_ = false;
    float hdop_ = 0.0f;
    bool speedValid_ = false;
    float speedMS_ = 0.0f;
    bool courseValid_ = false;
    float courseDeg_ = 0.0f;
    bool timestampValid_ = false;
    char positionTimestamp_[24] = {0};
    bool utcAnchorValid_ = false;
    uint64_t utcAnchorEpochMs_ = 0;
    uint32_t utcAnchorMonoMs_ = 0;

    char exactModule_[24] = {0};
    bool exactModuleDetected_ = false;
    bool seenMultiGnssTalker_ = false;
    bool seenGpTalker_ = false;
    bool seenUbxNav_ = false;

    uint8_t ubxState_ = 0;
    uint8_t ubxClass_ = 0;
    uint8_t ubxId_ = 0;
    uint16_t ubxPayloadLen_ = 0;
    uint16_t ubxPayloadIdx_ = 0;
    uint8_t ubxCkA_ = 0;
    uint8_t ubxCkB_ = 0;
    uint8_t ubxPayload_[160] = {0};
    char ubxTextBuf_[160] = {0};
    size_t ubxTextLen_ = 0;

    static bool containsIgnoreCase(const char* hay, const char* needle) {
        if (hay == nullptr || needle == nullptr || needle[0] == '\0') {
            return false;
        }
        const size_t nLen = strlen(needle);
        for (size_t i = 0U; hay[i] != '\0'; i++) {
            size_t j = 0U;
            while (j < nLen && hay[i + j] != '\0' &&
                   tolower(static_cast<unsigned char>(hay[i + j])) ==
                   tolower(static_cast<unsigned char>(needle[j]))) {
                j++;
            }
            if (j == nLen) {
                return true;
            }
        }
        return false;
    }

    void setExactModule(const char* name, bool exact = true) {
        if (name == nullptr || name[0] == '\0') {
            return;
        }
        if (exactModuleDetected_ && !exact) {
            return;
        }
        strncpy(exactModule_, name, sizeof(exactModule_) - 1U);
        exactModule_[sizeof(exactModule_) - 1U] = '\0';
        if (exact) {
            exactModuleDetected_ = true;
        }
    }

    void detectModuleFromText(const char* text) {
        if (text == nullptr || text[0] == '\0') {
            return;
        }
        if (containsIgnoreCase(text, "NEO-M8N") || containsIgnoreCase(text, "UBX-M8030") || containsIgnoreCase(text, "M8030")) {
            setExactModule("NEO-M8N", true);
        } else if (containsIgnoreCase(text, "NEO-M8") || containsIgnoreCase(text, "UBX-M8")) {
            setExactModule("NEO-M8", true);
        } else if (containsIgnoreCase(text, "NEO-M9") || containsIgnoreCase(text, "UBX-M9")) {
            setExactModule("NEO-M9N", true);
        } else if (containsIgnoreCase(text, "NEO-M10") || containsIgnoreCase(text, "UBX-M10")) {
            setExactModule("NEO-M10", true);
        } else if (containsIgnoreCase(text, "NEO-7M") || containsIgnoreCase(text, "NEO-7N") || containsIgnoreCase(text, "UBX-G70")) {
            setExactModule("NEO-7M", true);
        } else if (containsIgnoreCase(text, "NEO-6M") || containsIgnoreCase(text, "UBX-G60") || containsIgnoreCase(text, "G60xx") || containsIgnoreCase(text, "ROM CORE 7.03")) {
            setExactModule("NEO-6M", true);
        } else if (containsIgnoreCase(text, "ATGM336")) {
            setExactModule("ATGM336H", true);
        } else if (containsIgnoreCase(text, "u-blox")) {
            setExactModule("u-blox GNSS", false);
        }
    }

    static uint16_t readU16Le(const uint8_t* p) {
        return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
    }

    static int32_t readI32Le(const uint8_t* p) {
        const uint32_t u =
            static_cast<uint32_t>(p[0]) |
            (static_cast<uint32_t>(p[1]) << 8) |
            (static_cast<uint32_t>(p[2]) << 16) |
            (static_cast<uint32_t>(p[3]) << 24);
        return static_cast<int32_t>(u);
    }

    void processUbxNavPvt(uint32_t nowMs) {
        if (ubxPayloadLen_ < 92U || sizeof(ubxPayload_) < 92U) {
            return;
        }
        seenUbxNav_ = true;

        const uint16_t year = readU16Le(ubxPayload_ + 4U);
        const uint8_t month = ubxPayload_[6U];
        const uint8_t day = ubxPayload_[7U];
        const uint8_t hour = ubxPayload_[8U];
        const uint8_t minute = ubxPayload_[9U];
        const uint8_t sec = ubxPayload_[10U];
        const uint8_t valid = ubxPayload_[11U];
        const int32_t nano = readI32Le(ubxPayload_ + 16U);

        const uint8_t fixType = ubxPayload_[20U];
        const uint8_t flags = ubxPayload_[21U];
        const uint8_t numSV = ubxPayload_[23U];

        const double lon = static_cast<double>(readI32Le(ubxPayload_ + 24U)) * 1e-7;
        const double lat = static_cast<double>(readI32Le(ubxPayload_ + 28U)) * 1e-7;
        const float hMslM = static_cast<float>(readI32Le(ubxPayload_ + 36U)) * 0.001f;
        const float gSpeedMs = static_cast<float>(readI32Le(ubxPayload_ + 60U)) * 0.001f;
        const float headMotDeg = static_cast<float>(readI32Le(ubxPayload_ + 64U)) * 1e-5f;

        satellitesUsed_ = static_cast<int>(numSV);

        if ((valid & 0x03U) == 0x03U &&
            year >= 2020U && year <= 2099U &&
            month >= 1U && month <= 12U) {
            const int maxDay = daysInMonth(static_cast<int>(year), static_cast<int>(month));
            if (day >= 1U && static_cast<int>(day) <= maxDay &&
                hour <= 23U && minute <= 59U && sec <= 59U) {
                snprintf(
                    positionTimestamp_,
                    sizeof(positionTimestamp_),
                    "%04u-%02u-%02uT%02u:%02u:%02uZ",
                    static_cast<unsigned>(year),
                    static_cast<unsigned>(month),
                    static_cast<unsigned>(day),
                    static_cast<unsigned>(hour),
                    static_cast<unsigned>(minute),
                    static_cast<unsigned>(sec)
                );
                timestampValid_ = true;

                const int64_t days = civilToDays(static_cast<int64_t>(year), month, day);
                if (days >= 0) {
                    const int64_t secOfDay =
                        static_cast<int64_t>(hour) * 3600LL +
                        static_cast<int64_t>(minute) * 60LL +
                        static_cast<int64_t>(sec);
                    const int64_t epochMs =
                        days * 86400000LL +
                        secOfDay * 1000LL +
                        (static_cast<int64_t>(nano) / 1000000LL);
                    if (epochMs >= static_cast<int64_t>(MIN_VALID_UNIX_MS)) {
                        utcAnchorValid_ = true;
                        utcAnchorEpochMs_ = static_cast<uint64_t>(epochMs);
                        utcAnchorMonoMs_ = nowMs;
                    }
                }
            }
        }

        const bool ok =
            ((flags & 0x01U) != 0U) &&
            (fixType >= 2U && fixType <= 4U) &&
            isfinite(lat) && isfinite(lon) &&
            lat >= -90.0 && lat <= 90.0 &&
            lon >= -180.0 && lon <= 180.0;

        if (ok) {
            latitudeDeg_ = lat;
            longitudeDeg_ = lon;
            hasFix_ = true;
            hasValidFixEver_ = true;
            lastValidFixMs_ = nowMs;

            if (isfinite(hMslM)) {
                altitudeM_ = hMslM;
                altitudeValid_ = true;
            } else {
                altitudeValid_ = false;
            }

            if (isfinite(gSpeedMs) && gSpeedMs >= 0.0f) {
                speedMS_ = gSpeedMs;
                speedValid_ = true;
            } else {
                speedValid_ = false;
            }

            if (isfinite(headMotDeg)) {
                float normCourse = fmodf(headMotDeg, 360.0f);
                if (normCourse < 0.0f) {
                    normCourse += 360.0f;
                }
                courseDeg_ = normCourse;
                courseValid_ = true;
            } else {
                courseValid_ = false;
            }

            ggaQuality_ = ((flags & 0x02U) != 0U) ? 2 : 1;
            gsaFixMode_ = (fixType >= 3U) ? 3 : 2;
            hasGsaSample_ = true;
            lastGsaMs_ = nowMs;
        } else {
            hasFix_ = false;
            ggaQuality_ = 0;
            altitudeValid_ = false;
            speedValid_ = false;
            courseValid_ = false;
        }
    }

    void processUbxNavDop() {
        if (ubxPayloadLen_ < 18U || sizeof(ubxPayload_) < 18U) {
            return;
        }
        const uint16_t hdopRaw = readU16Le(ubxPayload_ + 12U);
        if (hdopRaw > 0U && hdopRaw < 9900U) {
            hdop_ = static_cast<float>(hdopRaw) * 0.01f;
            hdopValid_ = true;
        }
    }

    void processUbxMessage(uint32_t nowMs) {
        if (ubxClass_ == 0x0AU && ubxId_ == 0x04U) {
            ubxTextBuf_[ubxTextLen_] = '\0';
            detectModuleFromText(ubxTextBuf_);
        } else if (ubxClass_ == 0x01U && ubxId_ == 0x07U) {
            processUbxNavPvt(nowMs);
        } else if (ubxClass_ == 0x01U && ubxId_ == 0x04U) {
            processUbxNavDop();
        }
    }

    bool feedUbxByte(uint8_t b, uint32_t nowMs) {
        switch (ubxState_) {
            case 0:
                if (b == 0xB5U) {
                    ubxState_ = 1;
                }
                return false;
            case 1:
                if (b == 0x62U) {
                    ubxState_ = 2;
                    ubxCkA_ = 0;
                    ubxCkB_ = 0;
                    collecting_ = false;
                    lineLen_ = 0;
                    lineOverflowed_ = false;
                    return true;
                }
                ubxState_ = (b == 0xB5U) ? 1 : 0;
                return false;
            case 2:
                ubxClass_ = b;
                ubxCkA_ = static_cast<uint8_t>(ubxCkA_ + b);
                ubxCkB_ = static_cast<uint8_t>(ubxCkB_ + ubxCkA_);
                ubxState_ = 3;
                return true;
            case 3:
                ubxId_ = b;
                ubxCkA_ = static_cast<uint8_t>(ubxCkA_ + b);
                ubxCkB_ = static_cast<uint8_t>(ubxCkB_ + ubxCkA_);
                ubxState_ = 4;
                return true;
            case 4:
                ubxPayloadLen_ = b;
                ubxCkA_ = static_cast<uint8_t>(ubxCkA_ + b);
                ubxCkB_ = static_cast<uint8_t>(ubxCkB_ + ubxCkA_);
                ubxState_ = 5;
                return true;
            case 5:
                ubxPayloadLen_ |= static_cast<uint16_t>(b) << 8;
                ubxCkA_ = static_cast<uint8_t>(ubxCkA_ + b);
                ubxCkB_ = static_cast<uint8_t>(ubxCkB_ + ubxCkA_);
                ubxPayloadIdx_ = 0U;
                ubxTextLen_ = 0U;
                if (ubxPayloadLen_ > 512U) {
                    ubxState_ = 0;
                } else if (ubxPayloadLen_ == 0U) {
                    ubxState_ = 7;
                } else {
                    ubxState_ = 6;
                }
                return true;
            case 6:
                ubxCkA_ = static_cast<uint8_t>(ubxCkA_ + b);
                ubxCkB_ = static_cast<uint8_t>(ubxCkB_ + ubxCkA_);
                if (ubxPayloadIdx_ < sizeof(ubxPayload_)) {
                    ubxPayload_[ubxPayloadIdx_] = b;
                }
                if (ubxClass_ == 0x0AU && ubxId_ == 0x04U &&
                    ubxTextLen_ < sizeof(ubxTextBuf_) - 1U) {
                    ubxTextBuf_[ubxTextLen_++] = (b >= 32U && b <= 126U) ? static_cast<char>(b) : ' ';
                }
                ubxPayloadIdx_++;
                if (ubxPayloadIdx_ >= ubxPayloadLen_) {
                    ubxState_ = 7;
                }
                return true;
            case 7:
                if (b == ubxCkA_) {
                    ubxState_ = 8;
                } else {
                    ubxChecksumErrors_++;
                    ubxState_ = (b == 0xB5U) ? 1 : 0;
                }
                return true;
            case 8:
                if (b == ubxCkB_) {
                    ubxFramesOk_++;
                    hasSentence_ = true;
                    lastSentenceMs_ = nowMs;
                    processUbxMessage(nowMs);
                    ubxState_ = 0;
                } else {
                    ubxChecksumErrors_++;
                    ubxState_ = (b == 0xB5U) ? 1 : 0;
                }
                return true;
            default:
                ubxState_ = 0;
                return false;
        }
    }

    void parseTxt(char* fields[], size_t count) {
        if (count >= 5U && fields[4] != nullptr) {
            detectModuleFromText(fields[4]);
        }
    }

    static int hexDigit(char c) {
        if (c >= '0' && c <= '9') {
            return c - '0';
        }
        if (c >= 'A' && c <= 'F') {
            return 10 + (c - 'A');
        }
        if (c >= 'a' && c <= 'f') {
            return 10 + (c - 'a');
        }
        return -1;
    }

    static bool verifyChecksum(const char* sentence, size_t len, size_t& outStarIndex) {
        if (sentence == nullptr || len < 4U || sentence[0] != '$') {
            return false;
        }
        const char* star = strchr(sentence, '*');
        if (star == nullptr) {
            return false;
        }
        const size_t starIdx = static_cast<size_t>(star - sentence);
        if (starIdx + 3U != len) {
            return false;
        }
        const int hi = hexDigit(star[1]);
        const int lo = hexDigit(star[2]);
        if (hi < 0 || lo < 0) {
            return false;
        }
        uint8_t xorSum = 0;
        for (size_t i = 1U; i < starIdx; i++) {
            xorSum ^= static_cast<uint8_t>(sentence[i]);
        }
        const uint8_t expected = static_cast<uint8_t>((hi << 4) | lo);
        if (xorSum != expected) {
            return false;
        }
        outStarIndex = starIdx;
        return true;
    }

    static bool isSupportedTalker(const char* id) {
        if (id == nullptr || strlen(id) != 5U) {
            return false;
        }
        const char a = id[0];
        const char b = id[1];
        return (a == 'G') && (b == 'P' || b == 'N' || b == 'L' || b == 'A' || b == 'B');
    }

    // Split comma-separated fields in-place while preserving empty slots (",,") .
    static size_t splitFields(char* body, char* fields[], size_t maxFields) {
        if (body == nullptr || maxFields == 0U) {
            return 0U;
        }
        size_t count = 0U;
        char* ptr = body;
        fields[count++] = ptr;
        while (*ptr != '\0') {
            if (*ptr == ',') {
                *ptr = '\0';
                if (count >= maxFields) {
                    break;
                }
                fields[count++] = ptr + 1;
            }
            ptr++;
        }
        return count;
    }

    static bool parseIntField(const char* str, int& outVal) {
        if (str == nullptr || str[0] == '\0') {
            return false;
        }
        char* endPtr = nullptr;
        const long val = strtol(str, &endPtr, 10);
        if (endPtr == str || *endPtr != '\0') {
            return false;
        }
        outVal = static_cast<int>(val);
        return true;
    }

    static bool parseFloatField(const char* str, float& outVal) {
        if (str == nullptr || str[0] == '\0') {
            return false;
        }
        char* endPtr = nullptr;
        const float val = strtof(str, &endPtr);
        if (endPtr == str || *endPtr != '\0' || !isfinite(val)) {
            return false;
        }
        outVal = val;
        return true;
    }

    static bool parseNmeaCoord(
        const char* degMinStr,
        const char* hemiStr,
        bool isLon,
        double& outDeg
    ) {
        if (degMinStr == nullptr || degMinStr[0] == '\0' ||
            hemiStr == nullptr || hemiStr[0] == '\0' || hemiStr[1] != '\0') {
            return false;
        }
        char* endPtr = nullptr;
        const double raw = strtod(degMinStr, &endPtr);
        if (endPtr == degMinStr || *endPtr != '\0' || !isfinite(raw) || raw < 0.0) {
            return false;
        }

        const double degPart = floor(raw / 100.0);
        const double minPart = raw - (degPart * 100.0);
        if (minPart < 0.0 || minPart >= 60.0) {
            return false;
        }

        double val = degPart + (minPart / 60.0);
        const char hemi = hemiStr[0];
        if (!isLon) {
            if (hemi == 'S') {
                val = -val;
            } else if (hemi != 'N') {
                return false;
            }
            if (val < -90.0 || val > 90.0) {
                return false;
            }
        } else {
            if (hemi == 'W') {
                val = -val;
            } else if (hemi != 'E') {
                return false;
            }
            if (val < -180.0 || val > 180.0) {
                return false;
            }
        }

        outDeg = val;
        return true;
    }

    static int daysInMonth(int year, int month) {
        static const int kDays[12] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
        if (month < 1 || month > 12) {
            return 0;
        }
        int days = kDays[month - 1];
        if (month == 2 && ((year % 4 == 0 && year % 100 != 0) || (year % 400 == 0))) {
            days = 29;
        }
        return days;
    }

    static int parseTwoDigits(const char* p) {
        if (!isdigit(static_cast<unsigned char>(p[0])) ||
            !isdigit(static_cast<unsigned char>(p[1]))) {
            return -1;
        }
        return (p[0] - '0') * 10 + (p[1] - '0');
    }

    static int64_t civilToDays(int64_t y, unsigned m, unsigned d) {
        y -= (m <= 2) ? 1 : 0;
        const int64_t era = (y >= 0 ? y : y - 399) / 400;
        const unsigned yoe = static_cast<unsigned>(y - era * 400);
        const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
        const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        return era * 146097 + static_cast<int64_t>(doe) - 719468;
    }

    static bool parseUtcEpochMs(
        const char* utcTime,
        const char* utcDate,
        uint64_t& outMs
    ) {
        if (utcTime == nullptr || utcDate == nullptr ||
            strlen(utcTime) < 6U || strlen(utcDate) != 6U) {
            return false;
        }
        const int hh = parseTwoDigits(utcTime);
        const int mm = parseTwoDigits(utcTime + 2);
        const int ss = parseTwoDigits(utcTime + 4);
        const int dd = parseTwoDigits(utcDate);
        const int mo = parseTwoDigits(utcDate + 2);
        const int yy = parseTwoDigits(utcDate + 4);
        if (hh < 0 || mm < 0 || ss < 0 || dd < 0 || mo < 0 || yy < 0) {
            return false;
        }
        const int year = 2000 + yy;
        if (year < 2020 || year > 2099 || mo < 1 || mo > 12) {
            return false;
        }
        const int maxDay = daysInMonth(year, mo);
        if (dd < 1 || dd > maxDay || hh > 23 || mm > 59 || ss > 59) {
            return false;
        }

        uint32_t fracMs = 0;
        if (utcTime[6] == '.') {
            const char* f = utcTime + 7;
            uint32_t scale = 100U;
            while (*f != '\0' && isdigit(static_cast<unsigned char>(*f)) && scale >= 1U) {
                fracMs += static_cast<uint32_t>(*f - '0') * scale;
                scale /= 10U;
                f++;
            }
        }

        const int64_t days = civilToDays(year, static_cast<unsigned>(mo), static_cast<unsigned>(dd));
        if (days < 0) {
            return false;
        }
        const uint64_t secOfDay = static_cast<uint64_t>(hh * 3600 + mm * 60 + ss);
        const uint64_t epochMs =
            static_cast<uint64_t>(days) * 86400000ULL +
            secOfDay * 1000ULL +
            static_cast<uint64_t>(fracMs);
        if (epochMs < MIN_VALID_UNIX_MS) {
            return false;
        }
        outMs = epochMs;
        return true;
    }

    static bool formatUtcTimestamp(
        const char* utcTime,
        const char* utcDate,
        char* outIso,
        size_t outSize
    ) {
        if (utcTime == nullptr || utcDate == nullptr ||
            strlen(utcTime) < 6U || strlen(utcDate) != 6U) {
            return false;
        }
        const int hh = parseTwoDigits(utcTime);
        const int mm = parseTwoDigits(utcTime + 2);
        const int ss = parseTwoDigits(utcTime + 4);
        const int dd = parseTwoDigits(utcDate);
        const int mo = parseTwoDigits(utcDate + 2);
        const int yy = parseTwoDigits(utcDate + 4);

        if (hh < 0 || mm < 0 || ss < 0 || dd < 0 || mo < 0 || yy < 0) {
            return false;
        }
        const int year = 2000 + yy;
        if (year < 2020 || year > 2099 || mo < 1 || mo > 12) {
            return false;
        }
        const int maxDay = daysInMonth(year, mo);
        if (dd < 1 || dd > maxDay || hh > 23 || mm > 59 || ss > 59) {
            return false;
        }
        snprintf(
            outIso,
            outSize,
            "%04d-%02d-%02dT%02d:%02d:%02dZ",
            year,
            mo,
            dd,
            hh,
            mm,
            ss
        );
        return true;
    }

    void processSentence(const char* sentence, size_t len, uint32_t nowMs) {
        size_t starIdx = 0U;
        if (!verifyChecksum(sentence, len, starIdx)) {
            checksumErrors_++;
            return;
        }

        sentencesOk_++;
        hasSentence_ = true;
        lastSentenceMs_ = nowMs;

        const size_t copyLen =
            (len < sizeof(lastRawSentence_) - 1U) ? len : (sizeof(lastRawSentence_) - 1U);
        memcpy(lastRawSentence_, sentence, copyLen);
        lastRawSentence_[copyLen] = '\0';

        // Copy body between '$' and '*' for non-destructive comma splitting.
        if (starIdx <= 1U || starIdx > MAX_LINE_BYTES) {
            return;
        }
        char body[MAX_LINE_BYTES + 1U];
        const size_t bodyLen = starIdx - 1U;
        memcpy(body, sentence + 1U, bodyLen);
        body[bodyLen] = '\0';

        char* fields[MAX_FIELDS];
        const size_t fieldCount = splitFields(body, fields, MAX_FIELDS);
        if (fieldCount == 0U || !isSupportedTalker(fields[0])) {
            return;
        }

        const char talker = fields[0][1];
        if (talker == 'N' || talker == 'L' || talker == 'A' || talker == 'B') {
            seenMultiGnssTalker_ = true;
        } else if (talker == 'P') {
            seenGpTalker_ = true;
        }

        const char* type = fields[0] + 2;
        if (strcmp(type, "GGA") == 0) {
            parseGga(fields, fieldCount, nowMs);
        } else if (strcmp(type, "RMC") == 0) {
            parseRmc(fields, fieldCount, nowMs);
        } else if (strcmp(type, "GSA") == 0) {
            parseGsa(fields, fieldCount, nowMs);
        } else if (strcmp(type, "TXT") == 0) {
            parseTxt(fields, fieldCount);
        }
    }

    void parseGga(char* fields[], size_t count, uint32_t nowMs) {
        if (count < 10U) {
            return;
        }

        int sats = 0;
        if (parseIntField(fields[7], sats) && sats >= 0) {
            satellitesUsed_ = sats;
        }

        int quality = 0;
        if (!parseIntField(fields[6], quality) || quality <= 0) {
            hasFix_ = false;
            ggaQuality_ = 0;
            altitudeValid_ = false;
            hdopValid_ = false;
            return;
        }

        double lat = 0.0;
        double lon = 0.0;
        if (!parseNmeaCoord(fields[2], fields[3], false, lat) ||
            !parseNmeaCoord(fields[4], fields[5], true, lon)) {
            hasFix_ = false;
            ggaQuality_ = 0;
            altitudeValid_ = false;
            hdopValid_ = false;
            return;
        }

        ggaQuality_ = quality;
        latitudeDeg_ = lat;
        longitudeDeg_ = lon;
        hasFix_ = true;
        hasValidFixEver_ = true;
        lastValidFixMs_ = nowMs;

        float hdopVal = 0.0f;
        if (parseFloatField(fields[8], hdopVal) && hdopVal > 0.0f && hdopVal < 99.0f) {
            hdop_ = hdopVal;
            hdopValid_ = true;
        } else {
            hdopValid_ = false;
        }

        float altVal = 0.0f;
        if (parseFloatField(fields[9], altVal)) {
            altitudeM_ = altVal;
            altitudeValid_ = true;
        } else {
            altitudeValid_ = false;
        }
    }

    void parseRmc(char* fields[], size_t count, uint32_t nowMs) {
        if (count < 10U) {
            return;
        }

        if (fields[2][0] != 'A') {
            hasFix_ = false;
            speedValid_ = false;
            courseValid_ = false;
            timestampValid_ = false;
            positionTimestamp_[0] = '\0';
            return;
        }

        double lat = 0.0;
        double lon = 0.0;
        if (!parseNmeaCoord(fields[3], fields[4], false, lat) ||
            !parseNmeaCoord(fields[5], fields[6], true, lon)) {
            hasFix_ = false;
            speedValid_ = false;
            courseValid_ = false;
            timestampValid_ = false;
            positionTimestamp_[0] = '\0';
            return;
        }

        latitudeDeg_ = lat;
        longitudeDeg_ = lon;
        hasFix_ = true;
        hasValidFixEver_ = true;
        lastValidFixMs_ = nowMs;

        float speedKnots = 0.0f;
        if (parseFloatField(fields[7], speedKnots) && speedKnots >= 0.0f) {
            speedMS_ = speedKnots * KNOTS_TO_M_S;
            speedValid_ = true;
        } else {
            speedValid_ = false;
        }

        float courseVal = 0.0f;
        if (parseFloatField(fields[8], courseVal) && courseVal >= 0.0f && courseVal <= 360.0f) {
            courseDeg_ = courseVal;
            courseValid_ = true;
        } else {
            courseValid_ = false;
        }

        char isoBuf[24] = {0};
        if (formatUtcTimestamp(fields[1], fields[9], isoBuf, sizeof(isoBuf))) {
            strncpy(positionTimestamp_, isoBuf, sizeof(positionTimestamp_) - 1U);
            positionTimestamp_[sizeof(positionTimestamp_) - 1U] = '\0';
            timestampValid_ = true;
            uint64_t epochMs = 0;
            if (parseUtcEpochMs(fields[1], fields[9], epochMs)) {
                utcAnchorValid_ = true;
                utcAnchorEpochMs_ = epochMs;
                utcAnchorMonoMs_ = nowMs;
            }
        } else {
            timestampValid_ = false;
            positionTimestamp_[0] = '\0';
        }
    }

    void parseGsa(char* fields[], size_t count, uint32_t nowMs) {
        if (count < 3U) {
            return;
        }
        int navMode = 0;
        if (!parseIntField(fields[2], navMode) || navMode < 1 || navMode > 3) {
            return;
        }

        // NEO-M8N emits multiple *GSA sentences per epoch; retain the best mode within 400 ms.
        if (!hasGsaSample_ || static_cast<uint32_t>(nowMs - lastGsaMs_) > 400UL) {
            gsaFixMode_ = navMode;
        } else if (navMode > gsaFixMode_) {
            gsaFixMode_ = navMode;
        }
        hasGsaSample_ = true;
        lastGsaMs_ = nowMs;
    }
};

#endif // SANCHAR_GNSS_NMEA_H
