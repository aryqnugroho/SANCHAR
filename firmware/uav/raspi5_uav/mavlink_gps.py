"""Flight Controller GPS reader via MAVLink (default tcp:127.0.0.1:5760 via mavlink-routerd)."""
import math
import threading
import time
from datetime import datetime, timezone

FIX_TYPE_MAP = {
    0: "NO_GPS",
    1: "NO_FIX",
    2: "2D",
    3: "3D",
    4: "DGPS",
    5: "RTK_FLOAT",
    6: "RTK_FIXED",
}

FIX_TIMEOUT_S = 5.0
MIN_VALID_UNIX_US = 1_577_836_800_000_000  # 2020-01-01T00:00:00Z


def _finite(val):
    if val is None or isinstance(val, bool):
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    return num if math.isfinite(num) else None


def initial_gps_state() -> dict:
    return {
        "fix_type_num": 0,
        "fix_type": "NO_GPS",
        "lat": None,
        "lon": None,
        "alt_msl_m": None,
        "relative_alt_m": None,
        "satellites_used": 0,
        "hdop": None,
        "speed_m_s": None,
        "course_deg": None,
        "gps_utc_ms": None,
        "gps_utc_mono": None,
        "position_timestamp": None,
        "last_fix_mono": None,
        "last_msg_mono": None,
        "msg_count": 0,
        "fc_heartbeat": False,
        "fc_armed": False,
    }


def parse_mavlink_dict(msg_type: str, data: dict, state: dict, now_mono: float) -> None:
    """Update internal FC GNSS state from a decoded MAVLink message dictionary."""
    state["last_msg_mono"] = now_mono
    state["msg_count"] += 1

    if msg_type == "HEARTBEAT":
        state["fc_heartbeat"] = True
        base_mode = int(data.get("base_mode") or 0)
        state["fc_armed"] = bool(base_mode & 128)
        return

    if msg_type == "GPS_RAW_INT":
        ft = int(data.get("fix_type") or 0)
        state["fix_type_num"] = ft
        state["fix_type"] = FIX_TYPE_MAP.get(ft, f"FIX_{ft}")
        sats = data.get("satellites_visible")
        if isinstance(sats, int) and 0 <= sats < 255:
            state["satellites_used"] = sats
        eph = data.get("eph")
        if isinstance(eph, (int, float)) and 0 < eph < 65535:
            state["hdop"] = round(float(eph) / 100.0, 2)
        vel = data.get("vel")
        if isinstance(vel, (int, float)) and 0 <= vel < 65535:
            state["speed_m_s"] = round(float(vel) / 100.0, 2)
        cog = data.get("cog")
        if isinstance(cog, (int, float)) and 0 <= cog < 65535:
            state["course_deg"] = round(float(cog) / 100.0, 1)

        lat_raw = _finite(data.get("lat"))
        lon_raw = _finite(data.get("lon"))
        alt_raw = _finite(data.get("alt"))
        if ft >= 2 and lat_raw is not None and lon_raw is not None:
            lat = lat_raw / 1e7
            lon = lon_raw / 1e7
            if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0 and (lat != 0.0 or lon != 0.0):
                state["lat"] = round(lat, 6)
                state["lon"] = round(lon, 6)
                if alt_raw is not None:
                    state["alt_msl_m"] = round(alt_raw / 1000.0, 2)
                state["last_fix_mono"] = now_mono
        return

    if msg_type == "GLOBAL_POSITION_INT":
        lat_raw = _finite(data.get("lat"))
        lon_raw = _finite(data.get("lon"))
        alt_raw = _finite(data.get("alt"))
        rel_raw = _finite(data.get("relative_alt"))
        hdg_raw = data.get("hdg")
        if state["fix_type_num"] >= 2 and lat_raw is not None and lon_raw is not None:
            lat = lat_raw / 1e7
            lon = lon_raw / 1e7
            if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0 and (lat != 0.0 or lon != 0.0):
                state["lat"] = round(lat, 6)
                state["lon"] = round(lon, 6)
                if alt_raw is not None:
                    state["alt_msl_m"] = round(alt_raw / 1000.0, 2)
                if rel_raw is not None:
                    state["relative_alt_m"] = round(rel_raw / 1000.0, 2)
                state["last_fix_mono"] = now_mono
        elif rel_raw is not None and state["fix_type_num"] >= 2:
            state["relative_alt_m"] = round(rel_raw / 1000.0, 2)
        if isinstance(hdg_raw, (int, float)) and 0 <= hdg_raw < 65535:
            state["course_deg"] = round(float(hdg_raw) / 100.0, 1)
        return

    if msg_type == "VFR_HUD":
        gs = _finite(data.get("groundspeed"))
        hdg = _finite(data.get("heading"))
        if gs is not None:
            state["speed_m_s"] = round(gs, 2)
        if hdg is not None and 0.0 <= hdg <= 360.0:
            state["course_deg"] = round(hdg, 1)
        return

    if msg_type == "SYSTEM_TIME":
        unix_us = _finite(data.get("time_unix_usec"))
        if unix_us is not None and unix_us >= MIN_VALID_UNIX_US:
            utc_ms = int(unix_us // 1000)
            state["gps_utc_ms"] = utc_ms
            state["gps_utc_mono"] = now_mono
            dt = datetime.fromtimestamp(utc_ms / 1000.0, tz=timezone.utc)
            state["position_timestamp"] = dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def estimate_utc_ms(state: dict, now_mono: float, max_age_s: float = 10.0) -> int | None:
    """Propagate latest MAVLink SYSTEM_TIME Unix epoch ms using monotonic clock."""
    base_ms = state.get("gps_utc_ms")
    base_mono = state.get("gps_utc_mono")
    if base_ms is None or base_mono is None:
        return None
    elapsed_s = now_mono - base_mono
    if elapsed_s < 0.0 or elapsed_s > max_age_s:
        return None
    return int(round(base_ms + elapsed_s * 1000.0))


def build_gps_snapshot(state: dict, now_mono: float, fix_timeout_s: float = FIX_TIMEOUT_S) -> dict:
    """Return canonical GNSS dict enforcing strict NO_FIX nullability."""
    last_fix = state.get("last_fix_mono")
    fresh_fix = last_fix is not None and (now_mono - last_fix) <= fix_timeout_s
    last_msg = state.get("last_msg_mono")
    stream_fresh = last_msg is not None and (now_mono - last_msg) <= fix_timeout_s
    live_utc_ms = estimate_utc_ms(state, now_mono)

    lat = state.get("lat")
    lon = state.get("lon")
    fix_valid = bool(
        fresh_fix
        and state.get("fix_type_num", 0) >= 2
        and lat is not None
        and lon is not None
        and -90.0 <= lat <= 90.0
        and -180.0 <= lon <= 180.0
        and (lat != 0.0 or lon != 0.0)
    )

    if not fix_valid:
        return {
            "fix_valid": False,
            "fix_type": state.get("fix_type") if stream_fresh and state.get("fix_type_num", 0) <= 1 else "NO_FIX",
            "latitude_deg": None,
            "longitude_deg": None,
            "altitude_m": None,
            "relative_alt_m": None,
            "satellites_used": state.get("satellites_used", 0) if stream_fresh else 0,
            "hdop": None,
            "speed_m_s": None,
            "course_deg": None,
            "gps_utc_ms": live_utc_ms,
            "position_timestamp": state.get("position_timestamp") if stream_fresh else None,
            "position_source": "FC_MAVLINK",
            "mavlink_connected": stream_fresh,
            "mavlink_msg_count": state.get("msg_count", 0),
        }

    return {
        "fix_valid": True,
        "fix_type": state.get("fix_type") or "GPS_FIX",
        "latitude_deg": lat,
        "longitude_deg": lon,
        "altitude_m": state.get("alt_msl_m"),
        "relative_alt_m": state.get("relative_alt_m"),
        "satellites_used": state.get("satellites_used", 0),
        "hdop": state.get("hdop"),
        "speed_m_s": state.get("speed_m_s"),
        "course_deg": state.get("course_deg"),
        "gps_utc_ms": live_utc_ms,
        "position_timestamp": state.get("position_timestamp"),
        "position_source": "FC_MAVLINK",
        "mavlink_connected": stream_fresh,
        "mavlink_msg_count": state.get("msg_count", 0),
    }


class MavlinkGpsReader:
    """Background MAVLink GNSS reader connecting to mavlink-routerd or serial FC."""

    def __init__(self, endpoint: str = "tcp:127.0.0.1:5760", enabled: bool = True):
        self.endpoint = endpoint
        self.enabled = enabled
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._state = initial_gps_state()
        self._last_error: str | None = None
        self._thread: threading.Thread | None = None

    def start(self):
        if not self.enabled or self._thread is not None:
            return
        self._thread = threading.Thread(target=self._run, name="fc-mavlink-gps", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)

    def snapshot(self, now_mono: float | None = None) -> dict:
        now = time.monotonic() if now_mono is None else now_mono
        with self._lock:
            snap = build_gps_snapshot(self._state, now)
            snap["mavlink_endpoint"] = self.endpoint
            snap["mavlink_error"] = self._last_error
            return snap

    def current_utc_ms(self, now_mono: float | None = None) -> int | None:
        now = time.monotonic() if now_mono is None else now_mono
        with self._lock:
            return estimate_utc_ms(self._state, now)

    def _request_gps_streams(self, conn, target_sys: int, target_comp: int):
        from pymavlink import mavutil

        conn.mav.request_data_stream_send(
            target_sys,
            target_comp,
            mavutil.mavlink.MAV_DATA_STREAM_ALL,
            2,
            1,
        )

    def _run(self):
        from pymavlink import mavutil

        wanted = {"HEARTBEAT", "GPS_RAW_INT", "GLOBAL_POSITION_INT", "SYSTEM_TIME", "VFR_HUD"}
        while not self._stop.is_set():
            conn = None
            try:
                conn = mavutil.mavlink_connection(
                    self.endpoint,
                    source_system=245,
                    source_component=191,
                )
                with self._lock:
                    self._last_error = None
                streams_requested_at = 0.0
                last_gps_msg_at = 0.0
                while not self._stop.is_set():
                    msg = conn.recv_match(blocking=True, timeout=0.5)
                    if msg is None:
                        continue
                    mtype = msg.get_type()
                    if mtype == "BAD_DATA" or mtype not in wanted:
                        continue
                    now = time.monotonic()
                    if mtype in ("GPS_RAW_INT", "GLOBAL_POSITION_INT"):
                        last_gps_msg_at = now
                    elif mtype == "HEARTBEAT":
                        src_sys = msg.get_srcSystem()
                        src_comp = msg.get_srcComponent()
                        # Ignore other GCS heartbeats (e.g. 255); request streams from autopilot when GPS is quiet.
                        if src_sys not in (0, 245, 255) and (now - last_gps_msg_at) >= 3.0 and (now - streams_requested_at) >= 4.0:
                            try:
                                self._request_gps_streams(conn, src_sys, src_comp)
                                streams_requested_at = now
                            except Exception:
                                pass
                    with self._lock:
                        parse_mavlink_dict(mtype, msg.to_dict(), self._state, now)
            except Exception as exc:
                with self._lock:
                    self._last_error = str(exc)
                self._stop.wait(1.5)
            finally:
                if conn is not None:
                    try:
                        conn.close()
                    except Exception:
                        pass
