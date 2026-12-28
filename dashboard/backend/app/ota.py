"""Phase 1 OTA courier: dashboard -> UGV (USB) -> node (Wi-Fi).

The dashboard signs a release manifest ("<target>|<version>|<size>|<sha256>")
with the shared HMAC key and streams the image to UGV internal flash (LittleFS) over the
live USB connection (stop-and-wait, per-chunk CRC32). The UGV then tells the
node to pull it. Protocol lines are documented in firmware/ugv/esp32s3_ugv/
include/ugv_ota.h and in the dashboard Referensi tab.
"""
import base64
import hashlib
import hmac
import re
import threading
import time
import zlib
from collections import deque

CHUNK_BYTES = 768
MAX_IMAGE_BYTES = 1_900_000
TARGETS = ("node1", "node2", "node3")
REPLY_TIMEOUT_S = 4.0
NODE_RESULT_TIMEOUT_S = 240.0
MAX_RETRIES = 4

_ACK = re.compile(r"\[OTA\] ACK (\d+)")


def sign_manifest(key, target, version, size, sha256_hex):
    message = f"{target}|{version}|{size}|{sha256_hex}".encode("ascii")
    return hmac.new(key.encode("ascii"), message, hashlib.sha256).hexdigest()


class OtaError(Exception):
    pass


class OtaService:
    def __init__(self, capture, key_path, send_line=None):
        self.capture = capture
        self.key_path = key_path
        self._send = send_line or capture.send_line
        self.lock = threading.Lock()
        self.replies = deque(maxlen=200)
        self.cond = threading.Condition()
        self.cancel = threading.Event()
        self.thread = None
        self.state = {"phase": "idle", "message": "Belum ada pembaruan.", "target": None, "version": None,
                      "size": 0, "sent": 0, "log": []}
        capture.line_listeners.append(self.on_line)

    # -- state -----------------------------------------------------------
    def key(self):
        try:
            return self.key_path.read_text(encoding="ascii").strip()
        except OSError:
            return None

    def status(self):
        with self.lock:
            return {**self.state, "log": list(self.state["log"]), "key_ready": self.key() is not None,
                    "busy": bool(self.thread and self.thread.is_alive())}

    def _set(self, **changes):
        with self.lock:
            self.state.update(changes)

    def _fail(self, message):
        # failed_phase tells the UI which step broke.
        with self.lock:
            self.state.update(failed_phase=self.state["phase"], phase="failed", message=message)
        self._log(f"GAGAL: {message}")

    def _log(self, text):
        with self.lock:
            self.state["log"] = (self.state["log"] + [f"{time.strftime('%H:%M:%S')} {text}"])[-60:]

    # -- serial replies --------------------------------------------------
    def on_line(self, text):
        if "[OTA]" not in text:
            return
        with self.cond:
            self.replies.append(text.strip())
            self.cond.notify_all()

    def _expect(self, pattern, timeout=REPLY_TIMEOUT_S):
        """Return the first new reply line matching `pattern` (regex), else None."""
        deadline = time.monotonic() + timeout
        regex = re.compile(pattern)
        with self.cond:
            while True:
                while self.replies:
                    line = self.replies.popleft()
                    if "[OTA] ERR" in line:
                        raise OtaError(f"UGV menolak: {line.split('[OTA] ')[-1]}")
                    match = regex.search(line)
                    if match:
                        return match
                remaining = deadline - time.monotonic()
                if remaining <= 0 or self.cancel.is_set():
                    return None
                self.cond.wait(min(remaining, 0.25))

    # -- release ---------------------------------------------------------
    def start(self, target, version, image):
        if target not in TARGETS:
            raise ValueError("Target harus node1, node2, atau node3.")
        if not (1 <= version <= 0xFFFFFFFF):
            raise ValueError("Versi harus bilangan bulat positif.")
        if not (0 < len(image) <= MAX_IMAGE_BYTES):
            raise ValueError(f"Ukuran image harus 1..{MAX_IMAGE_BYTES} byte.")
        if image[:1] != b"\xe9":
            raise ValueError("File bukan image firmware ESP32 (byte pertama harus 0xE9).")
        key = self.key()
        if not key:
            raise ValueError("Kunci OTA belum dibuat. Jalankan python dashboard/scripts/ota_keygen.py.")
        if not (self.capture.status().get("active")):
            raise ValueError("Live capture ke UGV (USB) belum aktif.")
        with self.lock:
            if self.thread and self.thread.is_alive():
                raise ValueError("Pembaruan lain sedang berjalan.")
            self.cancel.clear()
            self.replies.clear()
            self.state = {"phase": "starting", "message": "Memulai.", "target": target, "version": version,
                          "size": len(image), "sent": 0, "log": []}
            self.thread = threading.Thread(target=self._run, args=(target, version, image, key), daemon=True,
                                           name="ota-transfer")
            self.thread.start()
        return self.status()

    def abort(self):
        self.cancel.set()
        with self.cond:
            self.cond.notify_all()
        return self.status()

    def _run(self, target, version, image, key):
        sha = hashlib.sha256(image).hexdigest()
        try:
            self._set(phase="arming", message="Mengaktifkan mode OTA di UGV.")
            self._send("OTA_ARM 20")
            if not self._expect(r"\] ARMED"):
                raise OtaError("UGV tidak merespons. Pastikan live capture tersambung ke UGV dan firmware UGV berisi OTA.")
            self._log("UGV armed")

            self._set(phase="staging", message="Mengirim file ke memori OTA UGV (LittleFS).")
            self._send(f"OTA_PUT_BEGIN {target} {len(image)}")
            if not self._expect(r"PUT_READY"):
                raise OtaError("UGV tidak siap menerima image (periksa LittleFS UGV).")
            offset = 0
            retries = 0
            while offset < len(image):
                if self.cancel.is_set():
                    raise OtaError("Dibatalkan oleh operator.")
                chunk = image[offset:offset + CHUNK_BYTES]
                crc = zlib.crc32(chunk) & 0xFFFFFFFF
                self._send(f"OTA_PUT {offset} {crc:08x} {base64.b64encode(chunk).decode('ascii')}")
                match = self._expect(r"\[OTA\] (?:ACK|NACK) (\d+)")
                if match is None:
                    retries += 1
                    if retries > MAX_RETRIES:
                        raise OtaError(f"Tidak ada ACK dari UGV pada offset {offset}.")
                    continue
                reported = int(match.group(1))
                if _ACK.search(match.string) and reported == offset + len(chunk):
                    offset, retries = reported, 0
                    self._set(sent=offset)
                else:  # NACK: UGV states the offset it expects
                    retries += 1
                    if retries > MAX_RETRIES:
                        raise OtaError(f"Chunk ditolak berulang pada offset {offset}.")
                    if reported < offset:
                        offset = reported
            self._send("OTA_PUT_END")
            staged = self._expect(r"STAGED target=\S+ size=(\d+) sha256=([0-9a-f]{64})", timeout=30)
            if not staged:
                raise OtaError("UGV tidak mengonfirmasi hasil staging.")
            if int(staged.group(1)) != len(image) or staged.group(2) != sha:
                raise OtaError("SHA-256 di memori OTA UGV berbeda dengan file asli. Staging rusak.")
            self._log("Staging terverifikasi (SHA-256 cocok)")

            mac = sign_manifest(key, target, version, len(image), sha)
            self._set(phase="node_update", message=f"{target} mengunduh firmware dari UGV lalu memasangnya.")
            self._send(f"OTA_SEND {target} {version} {mac}")
            if not self._expect(r"SENT target="):
                raise OtaError("UGV gagal mengirim perintah ke node.")
            result = self._expect(r"NODE node=\d state=(ok|fail|reject) detail=(\S*)", timeout=NODE_RESULT_TIMEOUT_S)
            if not result:
                raise OtaError("Node tidak melapor dalam 4 menit. Periksa sinyal Wi-Fi node dan log serial node.")
            state, detail = result.group(1), result.group(2)
            if state != "ok":
                verb = "menolak firmware" if state == "reject" else "gagal memasang firmware"
                raise OtaError(f"Node {verb} ({state}: {detail}). Firmware lama tetap aktif; "
                               "cari kode ini di tabel debugging Referensi.")
            self._set(phase="done", message="Node sudah memasang firmware dan reboot. Cek boot_id baru di telemetri. "
                      "Jika firmware baru tidak sehat, node kembali ke versi lama.", sent=len(image))
            self._log("Selesai")
        except OtaError as error:
            self._fail(str(error))
        except Exception as error:  # keep the thread from dying silently
            self._fail(f"Kesalahan internal: {error}")
        finally:
            try:
                self._send("OTA_DISARM")
            except Exception:
                pass
