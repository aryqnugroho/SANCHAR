#pragma once

#include <Arduino.h>
#include <BLEAdvertising.h>
#include <BLECharacteristic.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <atomic>
#include <esp_coexist.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include <freertos/stream_buffer.h>
#include <freertos/task.h>
#include <string.h>

class BleTelemetryServer {
public:
    static constexpr const char* NUS_SERVICE_UUID = "6E400001-B5A3-F393-E0A9-E50E24DCCA9E";
    static constexpr const char* NUS_RX_UUID      = "6E400002-B5A3-F393-E0A9-E50E24DCCA9E";
    static constexpr const char* NUS_TX_UUID      = "6E400003-B5A3-F393-E0A9-E50E24DCCA9E";

    static constexpr size_t STREAM_BUFFER_BYTES = 32768;
    static constexpr size_t MAX_LINE_BYTES      = 4096;
    static constexpr size_t CMD_MAX_BYTES       = 48;
    static constexpr size_t CMD_QUEUE_LEN       = 8;
    static constexpr uint32_t NOTIFY_PACE_MS    = 8;

    bool begin(const char* deviceName) {
        if (ready_) {
            return true;
        }
        strncpy(deviceName_, deviceName ? deviceName : "SANCHAR-UGV-01", sizeof(deviceName_) - 1);
        deviceName_[sizeof(deviceName_) - 1] = '\0';

        txStream_ = xStreamBufferCreate(STREAM_BUFFER_BYTES, 1);
        cmdQueue_ = xQueueCreate(CMD_QUEUE_LEN, CMD_MAX_BYTES);
        enqueueMutex_ = xSemaphoreCreateMutex();
        if (txStream_ == nullptr || cmdQueue_ == nullptr || enqueueMutex_ == nullptr) {
            return false;
        }

        // Prioritize 2.4 GHz Wi-Fi SoftAP UDP RX from WSN nodes over BLE advertising/GATT.
        esp_coex_preference_set(ESP_COEX_PREFER_WIFI);

        BLEDevice::init(deviceName_);
        BLEDevice::setMTU(517);

        server_ = BLEDevice::createServer();
        server_->setCallbacks(new ServerCallbacks(this));

        BLEService* service = server_->createService(NUS_SERVICE_UUID);
        txChar_ = service->createCharacteristic(
            NUS_TX_UUID,
            BLECharacteristic::PROPERTY_NOTIFY
        );
        rxChar_ = service->createCharacteristic(
            NUS_RX_UUID,
            BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
        );
        rxChar_->setCallbacks(new RxCallbacks(this));

        service->start();

        BLEAdvertising* adv = BLEDevice::getAdvertising();
        adv->addServiceUUID(NUS_SERVICE_UUID);
        adv->setScanResponse(true);
        server_->advertiseOnDisconnect(true);

        BaseType_t taskOk = xTaskCreatePinnedToCore(
            txTaskEntry,
            "ble_tx",
            4096,
            this,
            1,
            &txTask_,
            0
        );
        if (taskOk != pdPASS) {
            return false;
        }

        enabled_ = true;
        ready_ = true;
        BLEDevice::startAdvertising();
        return true;
    }

    void enqueueLine(const char* prefix, const char* json) {
        if (!ready_ || !enabled_ || !clientConnected_ || txStream_ == nullptr || enqueueMutex_ == nullptr) {
            return;
        }
        if (prefix == nullptr || json == nullptr) {
            return;
        }

        const size_t prefixLen = strlen(prefix);
        const size_t jsonLen = strlen(json);
        const size_t totalLen = prefixLen + jsonLen + 1;
        if (totalLen > MAX_LINE_BYTES) {
            droppedLines_++;
            return;
        }

        if (xSemaphoreTake(enqueueMutex_, 0) != pdTRUE) {
            droppedLines_++;
            return;
        }
        if (xStreamBufferSpacesAvailable(txStream_) < totalLen) {
            xSemaphoreGive(enqueueMutex_);
            droppedLines_++;
            return;
        }
        const char newline = '\n';
        const size_t sent =
            xStreamBufferSend(txStream_, prefix, prefixLen, 0) +
            xStreamBufferSend(txStream_, json, jsonLen, 0) +
            xStreamBufferSend(txStream_, &newline, 1, 0);
        xSemaphoreGive(enqueueMutex_);
        if (sent == totalLen) {
            enqueuedLines_++;
        } else {
            droppedLines_++;
        }
    }

    bool pollCommand(char* outBuf, size_t maxLen) {
        if (cmdQueue_ == nullptr || outBuf == nullptr || maxLen == 0) {
            return false;
        }
        char item[CMD_MAX_BYTES];
        if (xQueueReceive(cmdQueue_, item, 0) != pdTRUE) {
            return false;
        }
        strncpy(outBuf, item, maxLen - 1);
        outBuf[maxLen - 1] = '\0';
        return true;
    }

    void setEnabled(bool enabled) {
        if (!ready_) {
            return;
        }
        enabled_ = enabled;
        if (enabled_) {
            if (!clientConnected_) {
                BLEDevice::startAdvertising();
            }
        } else {
            BLEDevice::stopAdvertising();
            if (clientConnected_ && server_ != nullptr) {
                server_->disconnect(connId_);
            }
            resetRequested_.store(true);
        }
    }

    bool isReady() const { return ready_.load(); }
    bool isEnabled() const { return enabled_.load(); }
    bool isClientConnected() const { return clientConnected_.load(); }
    const char* deviceName() const { return deviceName_; }
    uint32_t enqueuedLines() const { return enqueuedLines_.load(); }
    uint32_t droppedLines() const { return droppedLines_.load(); }
    uint32_t txBytesSent() const { return txBytesSent_.load(); }
    uint16_t peerMtu() const {
        return (server_ != nullptr && clientConnected_.load()) ? server_->getPeerMTU(connId_) : 0;
    }

private:
    class ServerCallbacks : public BLEServerCallbacks {
    public:
        explicit ServerCallbacks(BleTelemetryServer* owner) : owner_(owner) {}

        void onConnect(BLEServer* server) override {
            owner_->connId_ = server->getConnId();
            owner_->rxCmdLen_ = 0;
            owner_->clientConnected_ = true;
        }

        void onDisconnect(BLEServer* server) override {
            (void)server;
            owner_->clientConnected_ = false;
            owner_->rxCmdLen_ = 0;
            owner_->resetRequested_.store(true);
            if (owner_->enabled_) {
                BLEDevice::startAdvertising();
            }
        }

    private:
        BleTelemetryServer* owner_;
    };

    class RxCallbacks : public BLECharacteristicCallbacks {
    public:
        explicit RxCallbacks(BleTelemetryServer* owner) : owner_(owner) {}

        void onWrite(BLECharacteristic* characteristic) override {
            String value = characteristic->getValue();
            if (value.isEmpty() || owner_->cmdQueue_ == nullptr) {
                return;
            }
            for (size_t i = 0; i < value.length(); ++i) {
                const char ch = value.charAt(i);
                if (ch == '\r') {
                    continue;
                }
                if (ch == '\n') {
                    if (owner_->rxCmdLen_ > 0) {
                        owner_->rxCmdBuf_[owner_->rxCmdLen_] = '\0';
                        char queued[CMD_MAX_BYTES];
                        strncpy(queued, owner_->rxCmdBuf_, CMD_MAX_BYTES - 1);
                        queued[CMD_MAX_BYTES - 1] = '\0';
                        xQueueSend(owner_->cmdQueue_, queued, 0);
                        owner_->rxCmdLen_ = 0;
                    }
                    continue;
                }
                if (owner_->rxCmdLen_ < CMD_MAX_BYTES - 1) {
                    owner_->rxCmdBuf_[owner_->rxCmdLen_++] = ch;
                }
            }
        }

    private:
        BleTelemetryServer* owner_;
    };

    static void txTaskEntry(void* arg) {
        static_cast<BleTelemetryServer*>(arg)->txTaskLoop();
    }

    void txTaskLoop() {
        uint8_t chunk[244];
        for (;;) {
            if (resetRequested_.exchange(false) && txStream_ != nullptr) {
                xStreamBufferReset(txStream_);
            }
            if (!ready_ || !enabled_ || !clientConnected_ || txChar_ == nullptr) {
                vTaskDelay(pdMS_TO_TICKS(50));
                continue;
            }

            size_t mtu = 23;
            if (server_ != nullptr) {
                const uint16_t peerMtu = server_->getPeerMTU(connId_);
                if (peerMtu >= 23) {
                    mtu = peerMtu;
                }
            }
            size_t maxChunk = (mtu > 3) ? (mtu - 3) : 20;
            if (maxChunk > 240) {
                maxChunk = 240;
            }

            const size_t n = xStreamBufferReceive(txStream_, chunk, maxChunk, pdMS_TO_TICKS(50));
            if (n > 0 && enabled_ && clientConnected_) {
                txChar_->setValue(chunk, n);
                txChar_->notify();
                txBytesSent_ += static_cast<uint32_t>(n);
                vTaskDelay(pdMS_TO_TICKS(NOTIFY_PACE_MS));
            }
        }
    }

    BLEServer* server_ = nullptr;
    BLECharacteristic* txChar_ = nullptr;
    BLECharacteristic* rxChar_ = nullptr;
    StreamBufferHandle_t txStream_ = nullptr;
    QueueHandle_t cmdQueue_ = nullptr;
    SemaphoreHandle_t enqueueMutex_ = nullptr;
    TaskHandle_t txTask_ = nullptr;

    char deviceName_[32] = "SANCHAR-UGV-01";
    char rxCmdBuf_[CMD_MAX_BYTES] = {0};
    size_t rxCmdLen_ = 0;
    std::atomic<bool> ready_{false};
    std::atomic<bool> enabled_{false};
    std::atomic<bool> clientConnected_{false};
    std::atomic<bool> resetRequested_{false};
    volatile uint16_t connId_ = 0;
    std::atomic<uint32_t> enqueuedLines_{0};
    std::atomic<uint32_t> droppedLines_{0};
    std::atomic<uint32_t> txBytesSent_{0};
};
