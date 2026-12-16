import asyncio
import collections
import threading
import time

NUS_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
NUS_RX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
NUS_TX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"


def is_ble_available():
    try:
        import bleak  # noqa: F401
        return True
    except ImportError:
        return False


def _is_sanchar_device(name, service_uuids):
    upper_name = (name or "").upper()
    if "SANCHAR" in upper_name or "UGV" in upper_name:
        return True
    return any(NUS_SERVICE_UUID in str(uuid).lower() for uuid in (service_uuids or []))


async def _async_scan_ble(timeout_s=4.0):
    from bleak import BleakScanner

    discovered = await BleakScanner.discover(timeout=timeout_s, return_adv=True)
    devices = []
    for item in discovered.values():
        dev, adv = item
        name = (getattr(dev, "name", None) or getattr(adv, "local_name", None) or "").strip()
        address = str(getattr(dev, "address", "") or "").strip()
        if not address:
            continue
        rssi = getattr(adv, "rssi", None)
        uuids = [str(u).lower() for u in (getattr(adv, "service_uuids", None) or [])]
        is_sanchar = _is_sanchar_device(name, uuids)
        rssi_text = f"{rssi} dBm" if isinstance(rssi, (int, float)) else None
        label_name = name or "Perangkat BLE"
        desc_parts = [label_name]
        if rssi_text:
            desc_parts.append(rssi_text)
        devices.append({
            "device": address,
            "address": address,
            "name": label_name,
            "rssi": int(rssi) if isinstance(rssi, (int, float)) else None,
            "service_uuids": uuids,
            "is_sanchar": is_sanchar,
            "description": " · ".join(desc_parts),
        })
    devices.sort(key=lambda d: (not d["is_sanchar"], -(d["rssi"] if d["rssi"] is not None else -999), d["name"].lower(), d["address"]))
    return devices


def scan_ble_devices(timeout_s=4.0):
    if not is_ble_available():
        raise ValueError("bleak belum tersedia. Jalankan python -m pip install bleak.")
    try:
        return asyncio.run(_async_scan_ble(timeout_s=float(timeout_s)))
    except Exception as error:
        raise ValueError(
            f"Pemindaian Bluetooth BLE gagal. Pastikan Bluetooth Windows aktif dan tidak sedang dalam mode pesawat. ({error})"
        ) from error


class BleLineStream:
    """Synchronous stream wrapper around a BleakClient Nordic UART Service connection."""

    def __init__(self, address, timeout_s=12.0):
        if not is_ble_available():
            raise ValueError("bleak belum tersedia. Jalankan python -m pip install bleak.")
        self.address = str(address)
        self.timeout_s = float(timeout_s)
        self._lock = threading.Lock()
        self._cond = threading.Condition(self._lock)
        self._rx_buf = bytearray()
        self._ready = threading.Event()
        self._connect_error = None
        self._disconnected = False
        self._closed = False
        self._loop = None
        self._stop_event = None
        self._write_queue = collections.deque()
        self._thread = threading.Thread(target=self._run_loop, name=f"sanchar-ble-{self.address}", daemon=True)
        self._thread.start()
        if not self._ready.wait(self.timeout_s + 2.0):
            self.close()
            raise OSError(f"Timeout koneksi BLE ke {self.address} setelah {self.timeout_s:.0f} detik.")
        if self._connect_error is not None:
            err = self._connect_error
            self.close()
            raise OSError(f"Gagal membuka koneksi BLE ke {self.address}: {err}") from err

    @property
    def in_waiting(self):
        with self._lock:
            if self._closed:
                return 0
            if self._rx_buf:
                return len(self._rx_buf)
            if self._disconnected:
                raise OSError(f"Koneksi BLE ke {self.address} terputus.")
            return 0

    def read(self, size=1, timeout=0.05):
        with self._cond:
            if not self._rx_buf and not self._disconnected and not self._closed and timeout and timeout > 0:
                self._cond.wait(timeout=timeout)
            if self._rx_buf:
                n = max(1, int(size))
                chunk = bytes(self._rx_buf[:n])
                del self._rx_buf[:n]
                return chunk
            if self._disconnected:
                raise OSError(f"Koneksi BLE ke {self.address} terputus.")
            return b""

    def write(self, data):
        payload = bytes(data)
        if not payload:
            return 0
        with self._lock:
            if self._closed or self._disconnected:
                raise OSError(f"Koneksi BLE ke {self.address} tidak aktif.")
            self._write_queue.append(payload)
        return len(payload)

    def close(self):
        with self._cond:
            self._closed = True
            loop = self._loop
            stop_event = self._stop_event
            self._cond.notify_all()
        if loop is not None and stop_event is not None and not loop.is_closed():
            try:
                loop.call_soon_threadsafe(stop_event.set)
            except RuntimeError:
                pass
        if self._thread.is_alive() and threading.current_thread() is not self._thread:
            self._thread.join(timeout=2.5)

    def _run_loop(self):
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        with self._lock:
            self._loop = loop
        try:
            loop.run_until_complete(self._ble_session(loop))
        finally:
            try:
                loop.close()
            except Exception:
                pass

    async def _ble_session(self, loop):
        from bleak import BleakClient

        stop_event = asyncio.Event()
        with self._lock:
            self._stop_event = stop_event

        def on_disconnect(_client):
            with self._cond:
                self._disconnected = True
                self._cond.notify_all()
            if not loop.is_closed():
                try:
                    loop.call_soon_threadsafe(stop_event.set)
                except RuntimeError:
                    pass

        def on_notify(_sender, data):
            if not data:
                return
            with self._cond:
                if not self._closed:
                    self._rx_buf.extend(data)
                    self._cond.notify_all()

        try:
            async with BleakClient(
                self.address,
                timeout=self.timeout_s,
                disconnected_callback=on_disconnect,
            ) as client:
                await client.start_notify(NUS_TX_UUID, on_notify)
                self._ready.set()
                while not stop_event.is_set():
                    pending = None
                    with self._lock:
                        if self._closed or self._disconnected:
                            break
                        if self._write_queue:
                            pending = self._write_queue.popleft()
                    if pending is not None:
                        await client.write_gatt_char(NUS_RX_UUID, pending, response=False)
                        continue
                    try:
                        await asyncio.wait_for(stop_event.wait(), timeout=0.05)
                    except asyncio.TimeoutError:
                        pass
                try:
                    if client.is_connected:
                        await client.stop_notify(NUS_TX_UUID)
                except Exception:
                    pass
        except Exception as error:
            with self._lock:
                self._connect_error = error
                self._disconnected = True
            self._ready.set()
        finally:
            with self._cond:
                self._disconnected = True
                self._cond.notify_all()
