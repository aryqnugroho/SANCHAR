"""2D Haversine and 3D slant-range distance calculation between UAV and UGV."""
import math

EARTH_RADIUS_M = 6371000.0


def _finite(val):
    if val is None or isinstance(val, bool):
        return None
    try:
        out = float(val)
    except (TypeError, ValueError):
        return None
    return out if math.isfinite(out) else None


def haversine_2d_m(lat1, lon1, lat2, lon2) -> float | None:
    """Compute horizontal ground distance in meters between two WGS84 coordinates."""
    a1, o1 = _finite(lat1), _finite(lon1)
    a2, o2 = _finite(lat2), _finite(lon2)
    if None in (a1, o1, a2, o2):
        return None
    if not (-90.0 <= a1 <= 90.0 and -90.0 <= a2 <= 90.0):
        return None
    if not (-180.0 <= o1 <= 180.0 and -180.0 <= o2 <= 180.0):
        return None
    p1, p2 = math.radians(a1), math.radians(a2)
    dp = math.radians(a2 - a1)
    dl = math.radians(o2 - o1)
    h = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(h)))


def compute_ugv_uav_distance(
    uav_gps: dict | None,
    ugv_live_gps: dict | None,
    ugv_manual_ref: dict | None = None,
) -> dict:
    """Compute 2D and 3D distance prioritizing live UGV GNSS over manual UGV fallback."""
    ugv_pos = None
    ugv_source = "NOT_MEASURED"

    if ugv_live_gps and ugv_live_gps.get("fix_valid"):
        lat = _finite(ugv_live_gps.get("latitude_deg"))
        lon = _finite(ugv_live_gps.get("longitude_deg"))
        if lat is not None and lon is not None:
            ugv_pos = {
                "lat": lat,
                "lon": lon,
                "alt_m": _finite(ugv_live_gps.get("altitude_m")),
            }
            ugv_source = "MEASURED_UGV_GPS"

    if ugv_pos is None and ugv_manual_ref:
        lat = _finite(ugv_manual_ref.get("lat"))
        lon = _finite(ugv_manual_ref.get("lon"))
        if lat is not None and lon is not None and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
            ugv_pos = {
                "lat": lat,
                "lon": lon,
                "alt_m": _finite(ugv_manual_ref.get("alt_m")),
            }
            ugv_source = "USER_PROVIDED_UGV_MANUAL"

    if not uav_gps or not uav_gps.get("fix_valid") or ugv_pos is None:
        return {
            "distance_2d_m": None,
            "distance_3d_m": None,
            "distance_3d_basis": None,
            "ugv_pos_source": ugv_source,
            "ugv_ref_lat": ugv_pos["lat"] if ugv_pos else None,
            "ugv_ref_lon": ugv_pos["lon"] if ugv_pos else None,
            "ugv_ref_alt_m": ugv_pos["alt_m"] if ugv_pos else None,
        }

    d2d = haversine_2d_m(
        uav_gps.get("latitude_deg"),
        uav_gps.get("longitude_deg"),
        ugv_pos["lat"],
        ugv_pos["lon"],
    )
    if d2d is None:
        return {
            "distance_2d_m": None,
            "distance_3d_m": None,
            "distance_3d_basis": None,
            "ugv_pos_source": ugv_source,
            "ugv_ref_lat": ugv_pos["lat"],
            "ugv_ref_lon": ugv_pos["lon"],
            "ugv_ref_alt_m": ugv_pos["alt_m"],
        }

    uav_alt = _finite(uav_gps.get("altitude_m"))
    uav_rel = _finite(uav_gps.get("relative_alt_m"))
    ugv_alt = ugv_pos["alt_m"]

    d3d = None
    basis = None
    if uav_alt is not None and ugv_alt is not None:
        d3d = math.hypot(d2d, uav_alt - ugv_alt)
        basis = "MSL_DIFF"
    elif uav_rel is not None:
        d3d = math.hypot(d2d, uav_rel)
        basis = "AGL_REL"

    return {
        "distance_2d_m": round(d2d, 2),
        "distance_3d_m": round(d3d, 2) if d3d is not None else None,
        "distance_3d_basis": basis,
        "ugv_pos_source": ugv_source,
        "ugv_ref_lat": ugv_pos["lat"],
        "ugv_ref_lon": ugv_pos["lon"],
        "ugv_ref_alt_m": ugv_pos["alt_m"],
    }
