mod analyze;
mod csv_export;
mod latest;
mod redact;
mod time;

use std::io::Write;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::ptr;
use std::slice;

use flate2::write::GzEncoder;
use flate2::Compression;

const ABI_VERSION: u32 = 1;

unsafe fn write_out(buf: Vec<u8>, out_ptr: *mut *mut u8, out_len: *mut usize) {
    let mut boxed = buf.into_boxed_slice();
    let len = boxed.len();
    let ptr = boxed.as_mut_ptr();
    std::mem::forget(boxed);
    if !out_ptr.is_null() {
        *out_ptr = ptr;
    }
    if !out_len.is_null() {
        *out_len = len;
    }
}

#[no_mangle]
pub extern "C" fn sanchar_abi_version() -> u32 {
    ABI_VERSION
}

#[no_mangle]
pub unsafe extern "C" fn sanchar_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    let slice = slice::from_raw_parts_mut(ptr, len);
    drop(Box::from_raw(slice));
}

#[no_mangle]
pub unsafe extern "C" fn sanchar_analyze_ndjson(
    ndjson_ptr: *const u8,
    ndjson_len: usize,
    filter_ptr: *const u8,
    filter_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    if !out_ptr.is_null() {
        *out_ptr = ptr::null_mut();
    }
    if !out_len.is_null() {
        *out_len = 0;
    }
    let ndjson = if ndjson_ptr.is_null() || ndjson_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(ndjson_ptr, ndjson_len)
    };
    let filter = if filter_ptr.is_null() || filter_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(filter_ptr, filter_len)
    };
    match catch_unwind(AssertUnwindSafe(|| analyze::analyze_ndjson(ndjson, filter))) {
        Ok(Ok(bytes)) => {
            write_out(bytes, out_ptr, out_len);
            0
        }
        Ok(Err(msg)) => {
            write_out(msg.into_bytes(), out_ptr, out_len);
            1
        }
        Err(_) => {
            write_out(b"sanchar_analyze_ndjson panicked".to_vec(), out_ptr, out_len);
            2
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn sanchar_analyze_cached(
    key_ptr: *const u8,
    key_len: usize,
    filter_ptr: *const u8,
    filter_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    if !out_ptr.is_null() {
        *out_ptr = ptr::null_mut();
    }
    if !out_len.is_null() {
        *out_len = 0;
    }
    let key_bytes = if key_ptr.is_null() || key_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(key_ptr, key_len)
    };
    let Ok(key) = std::str::from_utf8(key_bytes) else {
        write_out(b"Invalid cache key UTF-8".to_vec(), out_ptr, out_len);
        return 1;
    };
    let filter = if filter_ptr.is_null() || filter_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(filter_ptr, filter_len)
    };
    match catch_unwind(AssertUnwindSafe(|| analyze::analyze_cached(key, filter))) {
        Ok(Ok(Some(bytes))) => {
            write_out(bytes, out_ptr, out_len);
            0
        }
        Ok(Ok(None)) => 3,
        Ok(Err(msg)) => {
            write_out(msg.into_bytes(), out_ptr, out_len);
            1
        }
        Err(_) => {
            write_out(b"sanchar_analyze_cached panicked".to_vec(), out_ptr, out_len);
            2
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn sanchar_cache_put_and_analyze(
    key_ptr: *const u8,
    key_len: usize,
    ndjson_ptr: *const u8,
    ndjson_len: usize,
    filter_ptr: *const u8,
    filter_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    if !out_ptr.is_null() {
        *out_ptr = ptr::null_mut();
    }
    if !out_len.is_null() {
        *out_len = 0;
    }
    let key_bytes = if key_ptr.is_null() || key_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(key_ptr, key_len)
    };
    let Ok(key) = std::str::from_utf8(key_bytes) else {
        write_out(b"Invalid cache key UTF-8".to_vec(), out_ptr, out_len);
        return 1;
    };
    let ndjson = if ndjson_ptr.is_null() || ndjson_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(ndjson_ptr, ndjson_len)
    };
    let filter = if filter_ptr.is_null() || filter_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(filter_ptr, filter_len)
    };
    match catch_unwind(AssertUnwindSafe(|| {
        analyze::cache_put_and_analyze(key, ndjson, filter)
    })) {
        Ok(Ok(bytes)) => {
            write_out(bytes, out_ptr, out_len);
            0
        }
        Ok(Err(msg)) => {
            write_out(msg.into_bytes(), out_ptr, out_len);
            1
        }
        Err(_) => {
            write_out(
                b"sanchar_cache_put_and_analyze panicked".to_vec(),
                out_ptr,
                out_len,
            );
            2
        }
    }
}

#[no_mangle]
pub extern "C" fn sanchar_cache_clear() -> i32 {
    analyze::clear_session_cache();
    0
}

#[no_mangle]
pub unsafe extern "C" fn sanchar_export_csv(
    ndjson_ptr: *const u8,
    ndjson_len: usize,
    compress_gzip: u8,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    if !out_ptr.is_null() {
        *out_ptr = ptr::null_mut();
    }
    if !out_len.is_null() {
        *out_len = 0;
    }
    let ndjson = if ndjson_ptr.is_null() || ndjson_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(ndjson_ptr, ndjson_len)
    };
    match catch_unwind(AssertUnwindSafe(|| {
        csv_export::export_csv_ndjson(ndjson, compress_gzip != 0)
    })) {
        Ok(Ok(bytes)) => {
            write_out(bytes, out_ptr, out_len);
            0
        }
        Ok(Err(msg)) => {
            write_out(msg.into_bytes(), out_ptr, out_len);
            1
        }
        Err(_) => {
            write_out(b"sanchar_export_csv panicked".to_vec(), out_ptr, out_len);
            2
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn sanchar_gzip_bytes(
    data_ptr: *const u8,
    data_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    if !out_ptr.is_null() {
        *out_ptr = ptr::null_mut();
    }
    if !out_len.is_null() {
        *out_len = 0;
    }
    let data = if data_ptr.is_null() || data_len == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(data_ptr, data_len)
    };
    match catch_unwind(AssertUnwindSafe(|| -> Result<Vec<u8>, String> {
        let mut enc = GzEncoder::new(Vec::new(), Compression::new(5));
        enc.write_all(data)
            .map_err(|e| format!("gzip write failed: {e}"))?;
        enc.finish()
            .map_err(|e| format!("gzip finish failed: {e}"))
    })) {
        Ok(Ok(bytes)) => {
            write_out(bytes, out_ptr, out_len);
            0
        }
        Ok(Err(msg)) => {
            write_out(msg.into_bytes(), out_ptr, out_len);
            1
        }
        Err(_) => {
            write_out(b"sanchar_gzip_bytes panicked".to_vec(), out_ptr, out_len);
            2
        }
    }
}
