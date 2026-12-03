#[cfg(windows)]
use super::window_manager::fnv1a_hash_64;

/// Raw BGRA frame captured from GPU (DXGI) or DWM/GDI, normalized to even dimensions for H.264 + SIMD JPEG.
#[derive(Debug, Clone)]
pub struct RawBgraFrame {
    pub bgra: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub checksum: u64,
    pub capture_engine: &'static str,
}

#[derive(Debug, Clone)]
pub enum RawCaptureOutcome {
    Frame(RawBgraFrame),
    Unchanged {
        checksum: u64,
        capture_engine: &'static str,
    },
    Minimized,
    NotFound,
}

/// Ensures width/height are even (>= 2) as required by H.264 YUV420p (I420) encoders.
#[inline]
pub fn make_even_dim(v: u32) -> u32 {
    (v & !1).max(2)
}

/// Fast BGRA normalization / downscale to `max_target_width` (and max 2160px height for H.264 Level 5.1)
/// with even dimensions for both OpenH264 I420 and SIMD JPEG.
pub fn normalize_bgra_for_streaming(
    src_bgra: &[u8],
    src_w: u32,
    src_h: u32,
    max_target_width: u32,
) -> Option<(Vec<u8>, u32, u32)> {
    if src_w < 2 || src_h < 2 || src_w > 16384 || src_h > 16384 {
        return None;
    }
    let expected_len = (src_w as usize)
        .checked_mul(src_h as usize)?
        .checked_mul(4)?;
    if src_bgra.len() < expected_len {
        return None;
    }

    let clamp_max_w = make_even_dim(max_target_width.clamp(320, 1920));
    let clamp_max_h = 2160u32;

    if src_w <= clamp_max_w && src_h <= clamp_max_h {
        let out_w = make_even_dim(src_w);
        let out_h = make_even_dim(src_h);
        if out_w == src_w && out_h == src_h {
            return Some((src_bgra[..expected_len].to_vec(), out_w, out_h));
        }
        let out_bytes = (out_w as usize).checked_mul(out_h as usize)?.checked_mul(4)?;
        let mut out = Vec::with_capacity(out_bytes);
        let src_stride = (src_w as usize).checked_mul(4)?;
        let row_bytes = (out_w as usize).checked_mul(4)?;
        for y in 0..out_h as usize {
            let start = y * src_stride;
            out.extend_from_slice(&src_bgra[start..start + row_bytes]);
        }
        return Some((out, out_w, out_h));
    }

    let scale_w = clamp_max_w as f64 / src_w as f64;
    let scale_h = clamp_max_h as f64 / src_h as f64;
    let scale = scale_w.min(scale_h).min(1.0);
    let out_w = make_even_dim(((src_w as f64 * scale).round() as u32).clamp(2, clamp_max_w));
    let out_h = make_even_dim(((src_h as f64 * scale).round() as u32).clamp(2, clamp_max_h));

    let out_bytes = (out_w as usize).checked_mul(out_h as usize)?.checked_mul(4)?;
    let mut out = vec![0u8; out_bytes];
    let x_ratio = ((src_w as u64) << 16) / (out_w as u64);
    let y_ratio = ((src_h as u64) << 16) / (out_h as u64);

    // Precompute source X byte offsets once (avoids inner-loop shifts & multiplications)
    let mut x_offsets = Vec::with_capacity(out_w as usize);
    for tx in 0..out_w {
        let sx = (((tx as u64) * x_ratio) >> 16).min((src_w - 1) as u64) as usize;
        x_offsets.push(sx * 4);
    }

    let src_stride = (src_w as usize).checked_mul(4)?;
    let dst_stride = (out_w as usize).checked_mul(4)?;

    for ty in 0..out_h as usize {
        let sy = (((ty as u64) * y_ratio) >> 16).min((src_h - 1) as u64) as usize;
        let src_row = &src_bgra[sy * src_stride..(sy + 1) * src_stride];
        let dst_row = &mut out[ty * dst_stride..(ty + 1) * dst_stride];
        for (tx, &sx_off) in x_offsets.iter().enumerate() {
            let d = tx * 4;
            dst_row[d..d + 4].copy_from_slice(&src_row[sx_off..sx_off + 4]);
        }
    }

    Some((out, out_w, out_h))
}

/// Encodes a raw BGRA buffer directly into JPEG via SIMD `jpeg-encoder` (zero intermediate RGB copy!).
pub fn encode_bgra_to_jpeg(bgra: &[u8], width: u32, height: u32, quality: u8) -> Option<Vec<u8>> {
    if width == 0 || height == 0 || width > u16::MAX as u32 || height > u16::MAX as u32 {
        return None;
    }
    let expected = (width as usize).checked_mul(height as usize)?.checked_mul(4)?;
    if bgra.len() < expected {
        return None;
    }
    let q = quality.clamp(45, 92);
    let mut jpeg_bytes = Vec::with_capacity(((width * height) / 6).max(4096) as usize);
    let encoder = jpeg_encoder::Encoder::new(&mut jpeg_bytes, q);
    encoder
        .encode(&bgra[..expected], width as u16, height as u16, jpeg_encoder::ColorType::Bgra)
        .ok()?;
    Some(jpeg_bytes)
}

#[cfg(windows)]
mod win_dxgi {
    use super::*;
    use windows::core::Interface;
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::Graphics::Direct3D::{
        D3D_DRIVER_TYPE_UNKNOWN, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1,
        D3D_FEATURE_LEVEL_10_0,
    };
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D,
        D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE,
        D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
    };
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, IDXGIAdapter1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication,
        IDXGIResource, DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_INVALID_CALL, DXGI_ERROR_WAIT_TIMEOUT,
        DXGI_OUTDUPL_FRAME_INFO,
    };
    use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};

    struct DxgiSession {
        target_bounds: (i32, i32, u32, u32),
        device: ID3D11Device,
        context: ID3D11DeviceContext,
        duplication: IDXGIOutputDuplication,
        staging: Option<ID3D11Texture2D>,
        staging_dims: (u32, u32),
        scratch_bgra: Vec<u8>,
        last_raw_dims: (u32, u32),
        last_checksum: Option<u64>,
        has_acquired_once: bool,
    }

    // Safety: DxgiMonitorCapturer is always exclusively owned by a single slot worker thread (or Mutex).
    unsafe impl Send for DxgiSession {}

    pub struct DxgiMonitorCapturer {
        session: Option<DxgiSession>,
        consecutive_failures: u32,
        cooldown_until: Option<std::time::Instant>,
        last_requested_bounds: Option<(i32, i32, u32, u32)>,
    }

    impl DxgiMonitorCapturer {
        pub fn new() -> Self {
            Self {
                session: None,
                consecutive_failures: 0,
                cooldown_until: None,
                last_requested_bounds: None,
            }
        }

        pub fn reset(&mut self) {
            self.session = None;
            self.consecutive_failures = 0;
            self.cooldown_until = None;
            self.last_requested_bounds = None;
        }

        fn init_session(x: i32, y: i32, width: u32, height: u32) -> Result<DxgiSession, String> {
            unsafe {
                let factory: IDXGIFactory1 =
                    CreateDXGIFactory1().map_err(|e| format!("CreateDXGIFactory1: {e}"))?;

                let mut matched: Option<(IDXGIAdapter1, IDXGIOutput1)> = None;
                let mut fallback_primary: Option<(IDXGIAdapter1, IDXGIOutput1)> = None;

                let mut adapter_idx = 0u32;
                while let Ok(adapter) = factory.EnumAdapters1(adapter_idx) {
                    adapter_idx += 1;
                    let mut output_idx = 0u32;
                    while let Ok(output) = adapter.EnumOutputs(output_idx) {
                        output_idx += 1;
                        if let Ok(desc) = output.GetDesc() {
                            if !desc.AttachedToDesktop.as_bool() {
                                continue;
                            }
                            let r = desc.DesktopCoordinates;
                            let ow = (r.right - r.left).max(0) as u32;
                            let oh = (r.bottom - r.top).max(0) as u32;
                            if ow < 2 || oh < 2 {
                                continue;
                            }
                            if let Ok(output1) = output.cast::<IDXGIOutput1>() {
                                if fallback_primary.is_none() && r.left == 0 && r.top == 0 {
                                    fallback_primary = Some((adapter.clone(), output1.clone()));
                                }
                                if r.left == x && r.top == y && ow == width && oh == height {
                                    matched = Some((adapter.clone(), output1));
                                    break;
                                }
                            }
                        }
                    }
                    if matched.is_some() {
                        break;
                    }
                }

                let (adapter, output1) = matched
                    .or_else(|| if x == 0 && y == 0 { fallback_primary } else { None })
                    .ok_or_else(|| "No DXGI output matched display bounds".to_string())?;

                let feature_levels = [
                    D3D_FEATURE_LEVEL_11_0,
                    D3D_FEATURE_LEVEL_10_1,
                    D3D_FEATURE_LEVEL_10_0,
                ];
                let mut device_opt: Option<ID3D11Device> = None;
                let mut context_opt: Option<ID3D11DeviceContext> = None;

                D3D11CreateDevice(
                    &adapter,
                    D3D_DRIVER_TYPE_UNKNOWN,
                    HMODULE::default(),
                    D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    Some(&feature_levels),
                    D3D11_SDK_VERSION,
                    Some(&mut device_opt),
                    None,
                    Some(&mut context_opt),
                )
                .map_err(|e| format!("D3D11CreateDevice: {e}"))?;

                let device = device_opt.ok_or("D3D11CreateDevice returned null device")?;
                let context = context_opt.ok_or("D3D11CreateDevice returned null context")?;

                let duplication = output1
                    .DuplicateOutput(&device)
                    .map_err(|e| format!("DuplicateOutput: {e}"))?;

                Ok(DxgiSession {
                    target_bounds: (x, y, width, height),
                    device,
                    context,
                    duplication,
                    staging: None,
                    staging_dims: (0, 0),
                    scratch_bgra: Vec::new(),
                    last_raw_dims: (0, 0),
                    last_checksum: None,
                    has_acquired_once: false,
                })
            }
        }

        /// Attempts ultra-fast GPU Desktop Duplication capture for `(x, y, width, height)`.
        /// Returns `None` if DXGI is unavailable (caller transparently falls back to GDI `BitBlt`).
        pub fn capture_display(
            &mut self,
            x: i32,
            y: i32,
            width: u32,
            height: u32,
            max_target_width: u32,
            prev_checksum: Option<u64>,
        ) -> Option<RawCaptureOutcome> {
            if width < 2 || height < 2 || width > 16384 || height > 16384 {
                return None;
            }
            let req_bounds = (x, y, width, height);
            if self.last_requested_bounds != Some(req_bounds) {
                // Switching monitors clears any prior display-specific HDR/virtual cooldown immediately
                self.last_requested_bounds = Some(req_bounds);
                self.consecutive_failures = 0;
                self.cooldown_until = None;
            }
            if let Some(until) = self.cooldown_until {
                if std::time::Instant::now() < until {
                    return None;
                }
                self.cooldown_until = None;
            }

            let needs_reinit = match &self.session {
                Some(s) => s.target_bounds != (x, y, width, height),
                None => true,
            };
            if needs_reinit {
                match Self::init_session(x, y, width, height) {
                    Ok(s) => {
                        self.session = Some(s);
                        self.consecutive_failures = 0;
                    }
                    Err(_) => {
                        self.consecutive_failures = self.consecutive_failures.saturating_add(1);
                        if self.consecutive_failures >= 3 {
                            self.cooldown_until =
                                Some(std::time::Instant::now() + std::time::Duration::from_secs(5));
                        }
                        return None;
                    }
                }
            }

            let session = self.session.as_mut()?;

            unsafe {
                let mut frame_info: DXGI_OUTDUPL_FRAME_INFO = std::mem::zeroed();
                let mut desktop_resource: Option<IDXGIResource> = None;

                // Non-blocking acquire after first frame (15ms max on initial warmup)
                let timeout_ms = if session.has_acquired_once { 0 } else { 15 };
                let acquire_res = session.duplication.AcquireNextFrame(
                    timeout_ms,
                    &mut frame_info,
                    &mut desktop_resource,
                );

                if let Err(err) = acquire_res {
                    let code = err.code();
                    if code == DXGI_ERROR_WAIT_TIMEOUT {
                        // Zero GPU updates since last frame!
                        if session.has_acquired_once && !session.scratch_bgra.is_empty() {
                            if let (Some(prev), Some(last)) = (prev_checksum, session.last_checksum) {
                                if prev == last {
                                    return Some(RawCaptureOutcome::Unchanged {
                                        checksum: last,
                                        capture_engine: "DXGI_GPU",
                                    });
                                }
                            }
                            // Caller forced a fresh frame (heartbeat / Configure change / new client): re-emit cached GPU buffer
                            let (rw, rh) = session.last_raw_dims;
                            let (norm, out_w, out_h) = normalize_bgra_for_streaming(
                                &session.scratch_bgra,
                                rw,
                                rh,
                                max_target_width,
                            )?;
                            let checksum = fnv1a_hash_64(&norm);
                            session.last_checksum = Some(checksum);
                            return Some(RawCaptureOutcome::Frame(RawBgraFrame {
                                bgra: norm,
                                width: out_w,
                                height: out_h,
                                checksum,
                                capture_engine: "DXGI_GPU",
                            }));
                        }
                        // First frame wasn't ready within 15ms; fall back to GDI for this single tick
                        return None;
                    }
                    if code == DXGI_ERROR_ACCESS_LOST || code == DXGI_ERROR_INVALID_CALL {
                        self.session = None;
                    } else {
                        // Session disconnected / access denied (UAC / lock screen): back off so GDI fallback runs smoothly
                        self.session = None;
                        self.consecutive_failures = self.consecutive_failures.saturating_add(1);
                        if self.consecutive_failures >= 2 {
                            self.cooldown_until =
                                Some(std::time::Instant::now() + std::time::Duration::from_secs(5));
                        }
                    }
                    return None;
                }

                // Guarantee ReleaseFrame runs even on error paths
                struct ReleaseGuard<'a>(&'a IDXGIOutputDuplication);
                impl<'a> Drop for ReleaseGuard<'a> {
                    fn drop(&mut self) {
                        unsafe {
                            let _ = self.0.ReleaseFrame();
                        }
                    }
                }
                let _release_guard = ReleaseGuard(&session.duplication);

                // Fast path (H8): if only hardware cursor moved (LastPresentTime == 0) and desktop pixels did not change,
                // skip the 8-33MB GPU->CPU staging copy entirely!
                if frame_info.LastPresentTime == 0 && session.has_acquired_once {
                    if let (Some(prev), Some(last)) = (prev_checksum, session.last_checksum) {
                        if prev == last {
                            return Some(RawCaptureOutcome::Unchanged {
                                checksum: last,
                                capture_engine: "DXGI_GPU",
                            });
                        }
                    }
                }

                let Some(resource) = desktop_resource else {
                    return None;
                };
                let Ok(desktop_tex) = resource.cast::<ID3D11Texture2D>() else {
                    return None;
                };
                let mut tex_desc: D3D11_TEXTURE2D_DESC = std::mem::zeroed();
                desktop_tex.GetDesc(&mut tex_desc);

                let tex_w = tex_desc.Width;
                let tex_h = tex_desc.Height;
                if tex_w < 2
                    || tex_h < 2
                    || tex_w > 16384
                    || tex_h > 16384
                    || tex_desc.Format != DXGI_FORMAT_B8G8R8A8_UNORM
                {
                    // Non-BGRA (e.g. Windows 11 HDR FP16/R10G10B10A2): drop session & enter cooldown so
                    // DWM-tonemapped GDI capture runs at full speed without 15ms-per-tick DXGI stalls!
                    drop(desktop_tex);
                    drop(resource);
                    drop(_release_guard);
                    self.session = None;
                    self.cooldown_until =
                        Some(std::time::Instant::now() + std::time::Duration::from_secs(10));
                    return None;
                }

                // Lazily create or resize reusable CPU-readable staging texture
                if session.staging.is_none() || session.staging_dims != (tex_w, tex_h) {
                    let staging_desc = D3D11_TEXTURE2D_DESC {
                        Width: tex_w,
                        Height: tex_h,
                        MipLevels: 1,
                        ArraySize: 1,
                        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                        Usage: D3D11_USAGE_STAGING,
                        BindFlags: 0,
                        CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                        MiscFlags: 0,
                    };
                    let mut staging_opt: Option<ID3D11Texture2D> = None;
                    if session
                        .device
                        .CreateTexture2D(&staging_desc, None, Some(&mut staging_opt))
                        .is_err()
                    {
                        drop(desktop_tex);
                        drop(resource);
                        drop(_release_guard);
                        self.session = None;
                        self.cooldown_until =
                            Some(std::time::Instant::now() + std::time::Duration::from_secs(5));
                        return None;
                    }
                    session.staging = staging_opt;
                    session.staging_dims = (tex_w, tex_h);
                }

                let staging = session.staging.as_ref()?;
                session.context.CopyResource(staging, &desktop_tex);

                let mut mapped: D3D11_MAPPED_SUBRESOURCE = std::mem::zeroed();
                if session
                    .context
                    .Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                    .is_err()
                {
                    drop(desktop_tex);
                    drop(resource);
                    drop(_release_guard);
                    self.session = None;
                    self.cooldown_until =
                        Some(std::time::Instant::now() + std::time::Duration::from_secs(5));
                    return None;
                }

                // RAII guard ensures Unmap ALWAYS runs even on allocation unwind
                struct UnmapGuard<'a>(&'a ID3D11DeviceContext, &'a ID3D11Texture2D);
                impl<'a> Drop for UnmapGuard<'a> {
                    fn drop(&mut self) {
                        unsafe {
                            self.0.Unmap(self.1, 0);
                        }
                    }
                }
                let _unmap_guard = UnmapGuard(&session.context, staging);

                let Some(row_bytes) = (tex_w as usize).checked_mul(4) else {
                    return None;
                };
                let pitch = mapped.RowPitch as usize;
                let Some(total_bytes) = row_bytes.checked_mul(tex_h as usize) else {
                    return None;
                };

                if mapped.pData.is_null() || pitch < row_bytes || total_bytes == 0 {
                    return None;
                }

                if session.scratch_bgra.len() != total_bytes {
                    session.scratch_bgra.resize(total_bytes, 0);
                }
                let src_base = mapped.pData as *const u8;
                if pitch == row_bytes {
                    std::ptr::copy_nonoverlapping(
                        src_base,
                        session.scratch_bgra.as_mut_ptr(),
                        total_bytes,
                    );
                } else {
                    for row in 0..tex_h as usize {
                        let src_ptr = src_base.add(row * pitch);
                        let dst_ptr = session.scratch_bgra.as_mut_ptr().add(row * row_bytes);
                        std::ptr::copy_nonoverlapping(src_ptr, dst_ptr, row_bytes);
                    }
                }
                drop(_unmap_guard);

                session.last_raw_dims = (tex_w, tex_h);
                session.has_acquired_once = true;

                let (norm, out_w, out_h) = normalize_bgra_for_streaming(
                    &session.scratch_bgra,
                    tex_w,
                    tex_h,
                    max_target_width,
                )?;
                let checksum = fnv1a_hash_64(&norm);
                session.last_checksum = Some(checksum);

                if prev_checksum == Some(checksum) {
                    return Some(RawCaptureOutcome::Unchanged {
                        checksum,
                        capture_engine: "DXGI_GPU",
                    });
                }

                Some(RawCaptureOutcome::Frame(RawBgraFrame {
                    bgra: norm,
                    width: out_w,
                    height: out_h,
                    checksum,
                    capture_engine: "DXGI_GPU",
                }))
            }
        }
    }
}

#[cfg(windows)]
pub use win_dxgi::DxgiMonitorCapturer;

#[cfg(not(windows))]
pub struct DxgiMonitorCapturer;

#[cfg(not(windows))]
impl DxgiMonitorCapturer {
    pub fn new() -> Self {
        Self
    }

    pub fn reset(&mut self) {}

    pub fn capture_display(
        &mut self,
        _x: i32,
        _y: i32,
        _width: u32,
        _height: u32,
        _max_target_width: u32,
        _prev_checksum: Option<u64>,
    ) -> Option<RawCaptureOutcome> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bgra_downscale_even_dimensions_and_jpeg_encode() {
        // Odd 1365x767 input should cleanly downscale and align to even dimensions (e.g. 960x540)
        let w = 1365u32;
        let h = 767u32;
        let mut src = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let idx = ((y * w + x) * 4) as usize;
                src[idx] = (x & 0xFF) as u8; // B
                src[idx + 1] = (y & 0xFF) as u8; // G
                src[idx + 2] = 200; // R
                src[idx + 3] = 255; // A
            }
        }

        let (scaled, out_w, out_h) =
            normalize_bgra_for_streaming(&src, w, h, 960).expect("normalize succeeds");
        assert_eq!(out_w, 960);
        assert_eq!(out_h % 2, 0, "height must be even for H.264 I420");
        assert_eq!(scaled.len(), (out_w * out_h * 4) as usize);

        let jpeg = encode_bgra_to_jpeg(&scaled, out_w, out_h, 78).expect("JPEG encode succeeds");
        assert!(jpeg.len() > 1000 && jpeg[0] == 0xFF && jpeg[1] == 0xD8);
    }
}
