import base64
import hashlib
import hmac
import tempfile
import threading
import unittest
import zlib
from pathlib import Path

from dashboard.backend.app.ota import CHUNK_BYTES, OtaService, sign_manifest

KEY = "ab" * 32


class FakeCapture:
    def __init__(self):
        self.line_listeners = []
        self.sent = []

    def status(self):
        return {"active": True}

    def emit(self, text):
        for listener in self.line_listeners:
            listener(text)


class FakeUgv:
    """Mimics ugv_ota.h replies. `corrupt_first` drops one chunk with a NACK."""

    def __init__(self, capture, node_state="ok", drop_first_ack=False, tamper=False, fail_begin_err=None):
        self.capture, self.node_state, self.tamper = capture, node_state, tamper
        self.fail_begin_err = fail_begin_err
        self.drop_first_ack, self.data, self.expected, self.size = drop_first_ack, b"", 0, 0
        self.manifest = None

    def __call__(self, line):
        self.capture.sent.append(line)
        parts = line.split(" ")
        cmd = parts[0]
        if cmd == "OTA_ARM":
            self.capture.emit("[OTA] ARMED minutes=20 http_port=8080")
        elif cmd == "OTA_PUT_BEGIN":
            if self.fail_begin_err:
                self.capture.emit(f"[OTA] ERR {self.fail_begin_err}")
                return
            self.size, self.data, self.expected = int(parts[2]), b"", 0
            self.capture.emit(f"[OTA] PUT_READY target={parts[1]} size={parts[2]}")
        elif cmd == "OTA_PUT":
            offset, crc, raw = int(parts[1]), int(parts[2], 16), base64.b64decode(parts[3])
            if self.drop_first_ack:
                self.drop_first_ack = False
                self.capture.emit(f"[OTA] NACK {self.expected}")
            elif offset != self.expected or zlib.crc32(raw) != crc:
                self.capture.emit(f"[OTA] NACK {self.expected}")
            else:
                self.data += raw
                self.expected += len(raw)
                self.capture.emit(f"[OTA] ACK {self.expected}")
        elif cmd == "OTA_PUT_END":
            data = self.data[:-1] + b"X" if self.tamper else self.data
            self.capture.emit(f"[OTA] STAGED target=node1 size={len(self.data)} sha256={hashlib.sha256(data).hexdigest()}")
        elif cmd == "OTA_SEND":
            self.manifest = parts
            self.capture.emit("[OTA] SENT target=node1 size=1 sha256=00")
            self.capture.emit(f"[OTA] NODE node=1 state={self.node_state} detail=rebooting")


def image(size=2000):
    return b"\xe9" + bytes(range(256)) * (size // 256)


class OtaServiceTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.key_path = Path(self.tmp.name) / "ota_key.txt"
        self.key_path.write_text(KEY)
        self.capture = FakeCapture()

    def tearDown(self):
        self.tmp.cleanup()

    def run_ota(self, ugv, img):
        service = OtaService(self.capture, self.key_path, send_line=ugv)
        service.start("node1", 2, img)
        service.thread.join(10)
        return service

    def test_signature_matches_manual_hmac(self):
        mac = sign_manifest(KEY, "node1", 2, 10, "ff" * 32)
        expected = hmac.new(KEY.encode(), f"node1|2|10|{'ff' * 32}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(mac, expected)

    def test_full_transfer_with_nack_retry(self):
        img = image(CHUNK_BYTES * 3 + 10)
        ugv = FakeUgv(self.capture, drop_first_ack=True)
        service = self.run_ota(ugv, img)
        self.assertEqual(service.status()["phase"], "done", service.status())
        self.assertEqual(ugv.data, img)
        self.assertEqual(ugv.manifest[3], sign_manifest(KEY, "node1", 2, len(img), hashlib.sha256(img).hexdigest()))
        self.assertEqual(self.capture.sent[-1], "OTA_DISARM")

    def test_staging_hash_mismatch_fails_and_never_signs(self):
        service = self.run_ota(FakeUgv(self.capture, tamper=True), image())
        self.assertEqual(service.status()["phase"], "failed")
        self.assertEqual(service.status()["failed_phase"], "staging")
        self.assertFalse(any(line.startswith("OTA_SEND") for line in self.capture.sent))

    def test_node_reject_reported(self):
        service = self.run_ota(FakeUgv(self.capture, node_state="reject"), image())
        self.assertEqual(service.status()["phase"], "failed")
        self.assertIn("reject", service.status()["message"])

    def test_ugv_fs_error_reports_staging_failure(self):
        service = self.run_ota(FakeUgv(self.capture, fail_begin_err="fs_no_space"), image())
        status = service.status()
        self.assertEqual(status["phase"], "failed")
        self.assertEqual(status["failed_phase"], "staging")
        self.assertIn("fs_no_space", status["message"])
        self.assertFalse(any(line.startswith("OTA_SEND") for line in self.capture.sent))
        self.assertEqual(self.capture.sent[-1], "OTA_DISARM")

    def test_validation(self):
        service = OtaService(self.capture, self.key_path, send_line=lambda line: None)
        for target, version, img in (("bad", 2, image()), ("node1", 0, image()), ("node1", 2, b"\x00" * 10)):
            with self.assertRaises(ValueError):
                service.start(target, version, img)
        self.key_path.unlink()
        with self.assertRaises(ValueError):
            service.start("node1", 2, image())


if __name__ == "__main__":
    unittest.main()
