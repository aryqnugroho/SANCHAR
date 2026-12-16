"""Optional native Rust acceleration bridge via ctypes (ABI v1)."""
import ctypes
import json
import os
import sys
from pathlib import Path

EXPECTED_ABI = 1
_LIB_LOCK_LOADED = False
_LIB = None
_LOAD_ERROR = None


def _lib_filename():
    if sys.platform == "win32":
        return "sanchar_accel.dll"
    if sys.platform == "darwin":
        return "libsanchar_accel.dylib"
    return "libsanchar_accel.so"


def _candidate_paths():
    name = _lib_filename()
    app_dir = Path(__file__).resolve().parent
    dash_dir = app_dir.parents[1]
    return [
        app_dir / "_native" / name,
        dash_dir / "rust_accel" / "target" / "release" / name,
    ]


def _load_lib():
    global _LIB_LOCK_LOADED, _LIB, _LOAD_ERROR
    if _LIB_LOCK_LOADED:
        return _LIB
    _LIB_LOCK_LOADED = True
    for candidate in _candidate_paths():
        if not candidate.is_file():
            continue
        try:
            lib = ctypes.CDLL(str(candidate))
            lib.sanchar_abi_version.argtypes = []
            lib.sanchar_abi_version.restype = ctypes.c_uint32

            lib.sanchar_free.argtypes = [ctypes.POINTER(ctypes.c_uint8), ctypes.c_size_t]
            lib.sanchar_free.restype = None

            lib.sanchar_analyze_ndjson.argtypes = [
                ctypes.POINTER(ctypes.c_uint8),
                ctypes.c_size_t,
                ctypes.POINTER(ctypes.c_uint8),
                ctypes.c_size_t,
                ctypes.POINTER(ctypes.POINTER(ctypes.c_uint8)),
                ctypes.POINTER(ctypes.c_size_t),
            ]
            lib.sanchar_analyze_ndjson.restype = ctypes.c_int32

            lib.sanchar_export_csv.argtypes = [
                ctypes.POINTER(ctypes.c_uint8),
                ctypes.c_size_t,
                ctypes.c_uint8,
                ctypes.POINTER(ctypes.POINTER(ctypes.c_uint8)),
                ctypes.POINTER(ctypes.c_size_t),
            ]
            lib.sanchar_export_csv.restype = ctypes.c_int32

            lib.sanchar_gzip_bytes.argtypes = [
                ctypes.POINTER(ctypes.c_uint8),
                ctypes.c_size_t,
                ctypes.POINTER(ctypes.POINTER(ctypes.c_uint8)),
                ctypes.POINTER(ctypes.c_size_t),
            ]
            lib.sanchar_gzip_bytes.restype = ctypes.c_int32

            if hasattr(lib, "sanchar_analyze_cached") and hasattr(lib, "sanchar_cache_put_and_analyze") and hasattr(lib, "sanchar_cache_clear"):
                lib.sanchar_analyze_cached.argtypes = [
                    ctypes.POINTER(ctypes.c_uint8),
                    ctypes.c_size_t,
                    ctypes.POINTER(ctypes.c_uint8),
                    ctypes.c_size_t,
                    ctypes.POINTER(ctypes.POINTER(ctypes.c_uint8)),
                    ctypes.POINTER(ctypes.c_size_t),
                ]
                lib.sanchar_analyze_cached.restype = ctypes.c_int32

                lib.sanchar_cache_put_and_analyze.argtypes = [
                    ctypes.POINTER(ctypes.c_uint8),
                    ctypes.c_size_t,
                    ctypes.POINTER(ctypes.c_uint8),
                    ctypes.c_size_t,
                    ctypes.POINTER(ctypes.c_uint8),
                    ctypes.c_size_t,
                    ctypes.POINTER(ctypes.POINTER(ctypes.c_uint8)),
                    ctypes.POINTER(ctypes.c_size_t),
                ]
                lib.sanchar_cache_put_and_analyze.restype = ctypes.c_int32

                lib.sanchar_cache_clear.argtypes = []
                lib.sanchar_cache_clear.restype = ctypes.c_int32

            abi = int(lib.sanchar_abi_version())
            if abi != EXPECTED_ABI:
                _LOAD_ERROR = f"ABI mismatch: expected {EXPECTED_ABI}, got {abi}"
                continue
            _LIB = lib
            _LOAD_ERROR = None
            return _LIB
        except OSError as exc:
            _LOAD_ERROR = str(exc)
    return None


def active_engine():
    mode = os.environ.get("SANCHAR_ENGINE", "auto").strip().lower()
    if mode == "python":
        return "python"
    lib = _load_lib()
    if lib is not None:
        return "rust"
    if mode == "rust":
        raise RuntimeError(f"SANCHAR_ENGINE=rust requested but sanchar_accel failed to load: {_LOAD_ERROR or 'not found'}")
    return "python"


def _take_bytes(lib, ptr, length):
    try:
        if not ptr or not length:
            return b""
        return ctypes.string_at(ptr, int(length))
    finally:
        if ptr:
            lib.sanchar_free(ptr, length)


def _u8_ptr(buf):
    return ctypes.cast(ctypes.c_char_p(buf), ctypes.POINTER(ctypes.c_uint8)) if buf else ctypes.POINTER(ctypes.c_uint8)()


def has_stateful_cache():
    lib = _load_lib()
    return bool(
        lib is not None
        and hasattr(lib, "sanchar_analyze_cached")
        and hasattr(lib, "sanchar_cache_put_and_analyze")
        and hasattr(lib, "sanchar_cache_clear")
    )


def analyze_ndjson(ndjson_bytes, filters=None):
    lib = _load_lib()
    if lib is None:
        raise RuntimeError("Native sanchar_accel library not loaded.")
    filter_bytes = json.dumps(filters or {}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    in_buf = ndjson_bytes if isinstance(ndjson_bytes, bytes) else bytes(ndjson_bytes)
    out_ptr = ctypes.POINTER(ctypes.c_uint8)()
    out_len = ctypes.c_size_t(0)
    rc = lib.sanchar_analyze_ndjson(
        _u8_ptr(in_buf), len(in_buf),
        _u8_ptr(filter_bytes), len(filter_bytes),
        ctypes.byref(out_ptr), ctypes.byref(out_len),
    )
    payload = _take_bytes(lib, out_ptr, out_len.value)
    if rc != 0:
        raise RuntimeError(payload.decode("utf-8", errors="replace") or f"sanchar_analyze_ndjson failed ({rc})")
    return json.loads(payload)


def analyze_cached(cache_key, filters=None):
    lib = _load_lib()
    if lib is None or not hasattr(lib, "sanchar_analyze_cached"):
        return None
    key_bytes = str(cache_key).encode("utf-8")
    filter_bytes = json.dumps(filters or {}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    out_ptr = ctypes.POINTER(ctypes.c_uint8)()
    out_len = ctypes.c_size_t(0)
    rc = lib.sanchar_analyze_cached(
        _u8_ptr(key_bytes), len(key_bytes),
        _u8_ptr(filter_bytes), len(filter_bytes),
        ctypes.byref(out_ptr), ctypes.byref(out_len),
    )
    payload = _take_bytes(lib, out_ptr, out_len.value)
    if rc == 3:
        return None
    if rc != 0:
        raise RuntimeError(payload.decode("utf-8", errors="replace") or f"sanchar_analyze_cached failed ({rc})")
    return json.loads(payload)


def cache_put_and_analyze(cache_key, ndjson_bytes, filters=None):
    lib = _load_lib()
    if lib is None:
        raise RuntimeError("Native sanchar_accel library not loaded.")
    if not hasattr(lib, "sanchar_cache_put_and_analyze"):
        return analyze_ndjson(ndjson_bytes, filters)
    key_bytes = str(cache_key).encode("utf-8")
    in_buf = ndjson_bytes if isinstance(ndjson_bytes, bytes) else bytes(ndjson_bytes)
    filter_bytes = json.dumps(filters or {}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    out_ptr = ctypes.POINTER(ctypes.c_uint8)()
    out_len = ctypes.c_size_t(0)
    rc = lib.sanchar_cache_put_and_analyze(
        _u8_ptr(key_bytes), len(key_bytes),
        _u8_ptr(in_buf), len(in_buf),
        _u8_ptr(filter_bytes), len(filter_bytes),
        ctypes.byref(out_ptr), ctypes.byref(out_len),
    )
    payload = _take_bytes(lib, out_ptr, out_len.value)
    if rc != 0:
        raise RuntimeError(payload.decode("utf-8", errors="replace") or f"sanchar_cache_put_and_analyze failed ({rc})")
    return json.loads(payload)


def clear_cache():
    if _LIB is not None and hasattr(_LIB, "sanchar_cache_clear"):
        _LIB.sanchar_cache_clear()


def export_csv_ndjson(ndjson_bytes, compress_gzip=False):
    lib = _load_lib()
    if lib is None:
        raise RuntimeError("Native sanchar_accel library not loaded.")
    in_buf = ndjson_bytes if isinstance(ndjson_bytes, bytes) else bytes(ndjson_bytes)
    out_ptr = ctypes.POINTER(ctypes.c_uint8)()
    out_len = ctypes.c_size_t(0)
    rc = lib.sanchar_export_csv(
        _u8_ptr(in_buf), len(in_buf),
        1 if compress_gzip else 0,
        ctypes.byref(out_ptr), ctypes.byref(out_len),
    )
    payload = _take_bytes(lib, out_ptr, out_len.value)
    if rc != 0:
        raise RuntimeError(payload.decode("utf-8", errors="replace") or f"sanchar_export_csv failed ({rc})")
    return payload


def gzip_bytes(data):
    lib = _load_lib()
    if lib is None:
        raise RuntimeError("Native sanchar_accel library not loaded.")
    in_buf = data if isinstance(data, bytes) else bytes(data)
    out_ptr = ctypes.POINTER(ctypes.c_uint8)()
    out_len = ctypes.c_size_t(0)
    rc = lib.sanchar_gzip_bytes(
        _u8_ptr(in_buf), len(in_buf),
        ctypes.byref(out_ptr), ctypes.byref(out_len),
    )
    payload = _take_bytes(lib, out_ptr, out_len.value)
    if rc != 0:
        raise RuntimeError(payload.decode("utf-8", errors="replace") or f"sanchar_gzip_bytes failed ({rc})")
    return payload
