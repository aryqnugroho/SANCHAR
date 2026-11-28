"""SANCHAR Raspberry Pi 5 UAV Companion Daemon (SiK 433 MHz + MAVLink FC GPS + Distance)."""
import argparse
import glob
import os
import signal
import sys
import time
from pathlib import Path

from distance import compute_ugv_uav_distance
from logger_io import UavSessionLogger
from mavlink_gps import MavlinkGpsReader
from sik_protocol import (
    SIK_BAUD,
    SiKReceiverState,
    encode_sik_frame,
    run_sik_at_diag,
)


def detect_sik_port() -> str | None:
    """Prefer persistent FTDI USB-UART symlink, fallback to /dev/ttyUSB*."""
    ftdi_matches = sorted(glob.glob("/dev/serial/by-id/usb-FTDI*"))
    if ftdi_matches:
        return ftdi_matches[0]
    by_id = sorted(glob.glob("/dev/serial/by-id/*"))
    if by_id:
        return by_id[0]
    usb = sorted(glob.glob("/dev/ttyUSB*"))
    if usb:
        return usb[0]
    return None


def _attach_gps_and_distance(record: dict, gps_snap: dict | None, dist_info: dict) -> None:
    if gps_snap is not None:
        record.update({
            "fix_valid": gps_snap["fix_valid"],
            "fix_type": gps_snap["fix_type"],
            "latitude_deg": gps_snap["latitude_deg"],
            "longitude_deg": gps_snap["longitude_deg"],
            "altitude_m": gps_snap["altitude_m"],
            "relative_alt_m": gps_snap["relative_alt_m"],
            "satellites_used": gps_snap["satellites_used"],
            "hdop": gps_snap["hdop"],
            "speed_m_s": gps_snap["speed_m_s"],
            "course_deg": gps_snap["course_deg"],
            "position_timestamp": gps_snap["position_timestamp"],
            "position_source": gps_snap["position_source"],
        })
    record.update({
        "ugv_pos_source": dist_info["ugv_pos_source"],
        "ugv_ref_lat": dist_info["ugv_ref_lat"],
        "ugv_ref_lon": dist_info["ugv_ref_lon"],
        "ugv_ref_alt_m": dist_info["ugv_ref_alt_m"],
        "distance_2d_m": dist_info["distance_2d_m"],
        "distance_3d_m": dist_info["distance_3d_m"],
        "distance_3d_basis": dist_info["distance_3d_basis"],
    })


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="SANCHAR UAV Companion (Raspberry Pi 5): SiK 433 MHz + MAVLink FC GPS + UGV Distance",
    )
    parser.add_argument("--sik-port", default=None, help="SiK USB serial device (auto-detect FTDI by-id if omitted)")
    parser.add_argument("--sik-baud", type=int, default=SIK_BAUD, help=f"SiK UART baudrate (default: {SIK_BAUD})")
    parser.add_argument("--mavlink", default="tcp:127.0.0.1:5760", help="MAVLink endpoint (default: tcp:127.0.0.1:5760)")
    parser.add_argument("--no-mavlink", action="store_true", help="Disable FC MAVLink GPS reader")
    parser.add_argument("--uav-id", default="UAV-01", help="UAV identifier (default: UAV-01)")
    parser.add_argument("--ack-interval", type=float, default=3.0, help="Return-link uav_ack interval in seconds (default: 3.0)")
    parser.add_argument("--status-interval", type=float, default=2.0, help="Local uav_status emit interval in seconds (default: 2.0)")
    parser.add_argument("--rx-only", action="store_true", help="Passive RX only; do not send uav_ack over SiK")
    parser.add_argument("--ugv-lat", type=float, default=None, help="Fallback manual UGV latitude (deg)")
    parser.add_argument("--ugv-lon", type=float, default=None, help="Fallback manual UGV longitude (deg)")
    parser.add_argument("--ugv-alt", type=float, default=None, help="Fallback manual UGV altitude MSL (m)")
    parser.add_argument("--log-dir", default=str(Path(__file__).resolve().parent / "logs"), help="Directory for session logs")
    parser.add_argument("--duration", type=float, default=None, help="Optional run duration in seconds")
    parser.add_argument("--diag", action="store_true", help="Run read-only SiK AT diagnostic (ATI/ATI2/ATI5/ATI7) and exit")
    return parser.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    sik_port = args.sik_port or detect_sik_port()
    if not sik_port:
        print("[ERROR] SiK USB serial device not found (/dev/serial/by-id/usb-FTDI* or /dev/ttyUSB*)", file=sys.stderr)
        return 2

    if args.diag:
        print(f"[SIK_DIAG] Probing {sik_port} @ {args.sik_baud} baud (read-only)...")
        diag = run_sik_at_diag(sik_port, args.sik_baud)
        print(f"[SIK_DIAG] at_ok={diag['at_ok']}")
        for cmd, reply in diag.get("commands", {}).items():
            print(f"--- {cmd} ---")
            print(reply)
        if not diag["at_ok"] and "raw_reply" in diag:
            print(f"[SIK_DIAG] raw_reply={diag['raw_reply']!r}")
        return 0 if diag["at_ok"] else 1

    import serial

    ugv_manual_ref = None
    if args.ugv_lat is not None and args.ugv_lon is not None:
        ugv_manual_ref = {"lat": args.ugv_lat, "lon": args.ugv_lon, "alt_m": args.ugv_alt}

    receiver = SiKReceiverState(uav_id=args.uav_id)
    gps_reader = MavlinkGpsReader(endpoint=args.mavlink, enabled=not args.no_mavlink)
    gps_reader.start()

    stop_requested = False

    def _handle_sig(_signum, _frame):
        nonlocal stop_requested
        stop_requested = True

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    start_mono = time.monotonic()
    manifest = {
        "schema_version": 1,
        "uav_id": args.uav_id,
        "uav_boot_id": receiver.uav_boot_id,
        "uav_platform": "RASPI5",
        "sik_port": os.path.realpath(sik_port),
        "sik_port_requested": sik_port,
        "sik_baud": args.sik_baud,
        "mavlink_endpoint": None if args.no_mavlink else args.mavlink,
        "ack_enabled": not args.rx_only,
        "ack_interval_s": args.ack_interval,
        "ugv_manual_ref": ugv_manual_ref,
    }
    logger = UavSessionLogger(Path(args.log_dir), manifest)
    print(f"[SANCHAR-UAV] Boot={receiver.uav_boot_id} | SiK={sik_port}@{args.sik_baud} | MAVLink={manifest['mavlink_endpoint']}")
    print(f"[SANCHAR-UAV] Logging to {logger.folder}")

    logger.write_record(receiver.build_uav_ready(0), write_csv=False)

    ack_seq = 0
    last_status_mono = start_mono
    last_ack_mono = start_mono
    last_valid_rx_mono: float | None = None
    ack_pending = False

    try:
        with serial.Serial(port=sik_port, baudrate=args.sik_baud, timeout=0.05, write_timeout=0.5) as ser:
            ser.reset_input_buffer()
            while not stop_requested:
                now_mono = time.monotonic()
                if args.duration is not None and (now_mono - start_mono) >= args.duration:
                    break
                now_ms = int((now_mono - start_mono) * 1000.0)
                got_valid_rx_this_iter = False

                waiting = ser.in_waiting
                chunk = ser.read(max(1, min(waiting, 2048))) if waiting or True else b""
                if chunk:
                    now_mono = time.monotonic()
                    now_ms = int((now_mono - start_mono) * 1000.0)
                    rx_utc_ms = gps_reader.current_utc_ms(now_mono) if not args.no_mavlink else None
                    records = receiver.feed_bytes(chunk, now_ms, rx_utc_ms=rx_utc_ms)
                    gps_snap = gps_reader.snapshot(now_mono) if not args.no_mavlink else None
                    dist_info = compute_ugv_uav_distance(gps_snap, receiver.ugv_live_gps, ugv_manual_ref)
                    for rec in records:
                        _attach_gps_and_distance(rec, gps_snap, dist_info)
                        logger.write_record(rec, write_csv=True)
                        if rec.get("status") in ("ACCEPTED", "OUT_OF_ORDER"):
                            got_valid_rx_this_iter = True
                            last_valid_rx_mono = now_mono
                            d2 = dist_info["distance_2d_m"]
                            d3 = dist_info["distance_3d_m"]
                            d_txt = f"{d2:.1f}m/{d3:.1f}m" if d2 is not None and d3 is not None else (f"{d2:.1f}m" if d2 is not None else "N/A")
                            node_tag = f"N{rec['node_id']}({rec.get('node_name')})" if rec.get("node_id") else "HB"
                            gps_txt = (
                                f"{gps_snap['fix_type']}({gps_snap['satellites_used']})"
                                if gps_snap else "OFF"
                            )
                            owd_txt = f" owd={rec['owd_ms']:.1f}ms" if rec.get("owd_ms") is not None else ""
                            print(
                                f"[RX] seq={rec['sik_seq']} {node_tag} pdr={rec.get('pdr_est_pct')}% "
                                f"thr={rec.get('throughput_bps')}bps fix={gps_txt} dist={d_txt}{owd_txt}"
                            )
                        else:
                            print(f"[RX_ERR] status={rec.get('status')} crc_err={rec.get('crc_errors')} frm_err={rec.get('framing_errors')}")

                now_mono = time.monotonic()
                now_ms = int((now_mono - start_mono) * 1000.0)

                if (now_mono - last_status_mono) >= args.status_interval:
                    last_status_mono = now_mono
                    gps_snap = gps_reader.snapshot(now_mono) if not args.no_mavlink else None
                    dist_info = compute_ugv_uav_distance(gps_snap, receiver.ugv_live_gps, ugv_manual_ref)
                    st = receiver.build_uav_status(now_ms)
                    _attach_gps_and_distance(st, gps_snap, dist_info)
                    logger.write_record(st, write_csv=True)

                if not args.rx_only and (now_mono - last_ack_mono) >= args.ack_interval:
                    ack_pending = True

                if ack_pending and receiver.rx_buffer_empty:
                    slot_ready = (
                        got_valid_rx_this_iter
                        or (last_valid_rx_mono is None and (now_mono - start_mono) >= 3.0)
                        or (last_valid_rx_mono is not None and (now_mono - last_valid_rx_mono) >= 3.5)
                    )
                    if slot_ready:
                        if got_valid_rx_this_iter:
                            # Turnaround guard inside UGV's guaranteed 700 ms inter-frame gap.
                            time.sleep(0.03)
                        gps_snap = gps_reader.snapshot(time.monotonic()) if not args.no_mavlink else None
                        ack_seq += 1
                        ack_payload = receiver.build_uav_ack_payload(now_ms, gps_snap, ack_seq)
                        ack_frame = encode_sik_frame(ack_payload)
                        ser.write(ack_frame)
                        ser.flush()
                        last_ack_mono = time.monotonic()
                        ack_pending = False
                        coord_txt = (
                            f" ({ack_payload['lat']:.5f},{ack_payload['lon']:.5f})"
                            if ack_payload.get("fix") == 1 else ""
                        )
                        print(
                            f"[TX_ACK] ack=#{ack_seq} ({len(ack_frame)}B) last_seq={ack_payload['last_seq']} "
                            f"rx={ack_payload['rx_ok']}/{ack_payload['rx_exp']} fix={ack_payload['ft']}({ack_payload.get('sat', 0)}){coord_txt}"
                        )
    finally:
        gps_reader.stop()
        logger.close()
        final_ms = int((time.monotonic() - start_mono) * 1000.0)
        print(
            f"[SANCHAR-UAV] Stopped after {final_ms/1000.0:.1f}s | unique_rx={receiver.session.sequence.unique_rx}/"
            f"{receiver.session.sequence.expected_packets()} | crc_err={receiver.crc_errors} | "
            f"frm_err={receiver.framing_errors} | ack_sent={ack_seq} | logs={logger.folder}"
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
