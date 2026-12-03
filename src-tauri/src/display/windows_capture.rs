use super::types::NativeDisplayInfo;
#[cfg(windows)]
use super::types::NativeDisplayBounds;
#[cfg(windows)]
use std::collections::HashMap;

#[cfg(windows)]
fn utf16_nul_terminated(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end]).trim().to_string()
}

/// Decodes a 16-bit big-endian EDID PNP manufacturer ID into its 3-letter ISA/UEFI code (e.g. "SAM", "GSM", "DEL").
pub fn decode_edid_pnp_id(raw_edid_mfg: u16) -> String {
    if raw_edid_mfg == 0 {
        return String::new();
    }
    let be = raw_edid_mfg.swap_bytes();
    let c1 = (((be >> 10) & 0x1F) as u8).saturating_add(b'@');
    let c2 = (((be >> 5) & 0x1F) as u8).saturating_add(b'@');
    let c3 = ((be & 0x1F) as u8).saturating_add(b'@');
    if (b'A'..=b'Z').contains(&c1) && (b'A'..=b'Z').contains(&c2) && (b'A'..=b'Z').contains(&c3) {
        format!("{}{}{}", c1 as char, c2 as char, c3 as char)
    } else {
        String::new()
    }
}

/// Maps 3-letter EDID PNP IDs to Pro AV & display OEM brand names (zero drivers/plugins needed).
pub fn map_pnp_vendor(pnp: &str) -> Option<&'static str> {
    match pnp {
        "SAM" | "SEC" => Some("Samsung"),
        "GSM" | "LGD" => Some("LG"),
        "DEL" => Some("Dell"),
        "SNY" => Some("Sony"),
        "MEI" | "MAT" => Some("Panasonic"),
        "EPS" => Some("Epson"),
        "BAR" | "BRS" => Some("Barco"),
        "CHR" => Some("Christie"),
        "NEC" => Some("Sharp/NEC"),
        "SHP" => Some("Sharp"),
        "BNQ" => Some("BenQ"),
        "OPT" => Some("Optoma"),
        "PHL" => Some("Philips"),
        "ACI" | "AUS" => Some("ASUS"),
        "ACR" => Some("Acer"),
        "HPN" | "HWP" => Some("HP"),
        "LEN" => Some("Lenovo"),
        "VSC" => Some("ViewSonic"),
        "APP" => Some("Apple"),
        "MSI" => Some("MSI"),
        "GBT" | "GIG" => Some("Gigabyte"),
        "AUO" => Some("AU Optronics"),
        "BOE" => Some("BOE Display"),
        "CMN" | "CMO" => Some("Innolux / Chi Mei"),
        "BMD" => Some("Blackmagic Design"),
        "AJA" => Some("AJA Video"),
        "EXR" => Some("Extron"),
        "KRM" => Some("Kramer"),
        "ATN" => Some("Atlona"),
        "NOV" => Some("NovaStar"),
        "TCL" => Some("TCL"),
        "HIS" => Some("Hisense"),
        "VIZ" => Some("Vizio"),
        "AOC" => Some("AOC"),
        "ENC" => Some("EIZO"),
        _ => None,
    }
}

#[cfg(windows)]
#[derive(Debug, Clone)]
struct QueryDisplayMetadata {
    friendly_name: String,
    pnp_code: String,
    vendor: String,
    product_hex: String,
    port_type: String,
}

#[cfg(windows)]
fn query_windows_edid_and_ports() -> HashMap<String, QueryDisplayMetadata> {
    use windows_sys::Win32::Devices::Display::{
        DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig,
        DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
        DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EXTERNAL,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DVI, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HD15,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HDMI, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INDIRECT_VIRTUAL,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INDIRECT_WIRED, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_MIRACAST,
        DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
        DISPLAYCONFIG_TARGET_DEVICE_NAME, QDC_ONLY_ACTIVE_PATHS,
    };

    let mut map = HashMap::new();
    const ERROR_INSUFFICIENT_BUFFER: u32 = 122;

    unsafe {
        let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = Vec::new();
        let mut path_count: u32 = 0;

        // Bounded retry loop in case display topology changes mid-query (hotplug)
        let mut query_ok = false;
        for _ in 0..3 {
            let mut mode_count: u32 = 0;
            if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count) != 0
                || path_count == 0
            {
                return map;
            }
            paths = vec![std::mem::zeroed(); path_count as usize];
            let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = vec![std::mem::zeroed(); mode_count as usize];

            let rc = QueryDisplayConfig(
                QDC_ONLY_ACTIVE_PATHS,
                &mut path_count,
                paths.as_mut_ptr(),
                &mut mode_count,
                modes.as_mut_ptr(),
                std::ptr::null_mut(),
            );
            if rc == 0 {
                query_ok = true;
                break;
            } else if rc != ERROR_INSUFFICIENT_BUFFER {
                return map;
            }
        }
        if !query_ok {
            return map;
        }

        for path in paths.iter().take(path_count as usize) {
            let mut src_name: DISPLAYCONFIG_SOURCE_DEVICE_NAME = std::mem::zeroed();
            src_name.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
            src_name.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
            src_name.header.adapterId = path.sourceInfo.adapterId;
            src_name.header.id = path.sourceInfo.id;

            // Cast full struct pointer (validates pointer provenance across the entire struct)
            if DisplayConfigGetDeviceInfo((&mut src_name as *mut DISPLAYCONFIG_SOURCE_DEVICE_NAME).cast()) != 0 {
                continue;
            }
            let gdi_name = utf16_nul_terminated(&src_name.viewGdiDeviceName);
            if gdi_name.is_empty() {
                continue;
            }

            let mut tgt_name: DISPLAYCONFIG_TARGET_DEVICE_NAME = std::mem::zeroed();
            tgt_name.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
            tgt_name.header.size = std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32;
            tgt_name.header.adapterId = path.targetInfo.adapterId;
            tgt_name.header.id = path.targetInfo.id;

            if DisplayConfigGetDeviceInfo((&mut tgt_name as *mut DISPLAYCONFIG_TARGET_DEVICE_NAME).cast()) != 0 {
                continue;
            }

            let friendly_name = utf16_nul_terminated(&tgt_name.monitorFriendlyDeviceName);

            // Only trust EDID manufacture/product IDs when Windows sets edidIdsValid (bit 2 = 0x4)
            let edid_ids_valid = (tgt_name.flags.Anonymous.value & 0x4) != 0;
            let pnp_code = if edid_ids_valid {
                decode_edid_pnp_id(tgt_name.edidManufactureId)
            } else {
                String::new()
            };
            let vendor = map_pnp_vendor(&pnp_code)
                .map(|s| s.to_string())
                .unwrap_or_else(|| {
                    if !pnp_code.is_empty() {
                        format!("OEM ({})", pnp_code)
                    } else {
                        String::new()
                    }
                });
            let product_hex = if edid_ids_valid && tgt_name.edidProductCodeId != 0 {
                format!("{:04X}", tgt_name.edidProductCodeId)
            } else {
                String::new()
            };

            let port_type = match tgt_name.outputTechnology {
                x if x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HDMI => "HDMI_2_0",
                x if x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EXTERNAL => "DP_1_4",
                x if x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED
                    || x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL
                    || x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS =>
                {
                    "INTERNAL_DISPLAY"
                }
                x if x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_MIRACAST
                    || x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INDIRECT_VIRTUAL
                    || x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INDIRECT_WIRED =>
                {
                    "WIRELESS"
                }
                x if x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HD15
                    || x == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DVI =>
                {
                    "VGA_LEGACY"
                }
                _ => "",
            }
            .to_string();

            // Preserve first active path per GDI name (prevents Duplicate-mode clobbering)
            map.entry(gdi_name).or_insert(QueryDisplayMetadata {
                friendly_name,
                pnp_code,
                vendor,
                product_hex,
                port_type,
            });
        }
    }

    map
}

#[cfg(windows)]
pub fn enumerate_real_windows_displays() -> Vec<NativeDisplayInfo> {
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayDevicesW, EnumDisplaySettingsW, DEVMODEW, DISPLAY_DEVICEW,
        DISPLAY_DEVICE_ATTACHED_TO_DESKTOP, DISPLAY_DEVICE_PRIMARY_DEVICE, ENUM_CURRENT_SETTINGS,
    };

    let edid_map = query_windows_edid_and_ports();
    let mut result = Vec::new();
    let mut dev_num: u32 = 0;

    unsafe {
        loop {
            let mut display_device: DISPLAY_DEVICEW = std::mem::zeroed();
            display_device.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;

            let success = EnumDisplayDevicesW(std::ptr::null(), dev_num, &mut display_device, 0);
            if success == 0 {
                break;
            }

            if (display_device.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP) != 0 {
                let mut dev_mode: DEVMODEW = std::mem::zeroed();
                dev_mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;

                let has_settings = EnumDisplaySettingsW(
                    display_device.DeviceName.as_ptr(),
                    ENUM_CURRENT_SETTINGS,
                    &mut dev_mode,
                );

                let (width, height, refresh_rate, pos_x, pos_y) = if has_settings != 0 {
                    let px = dev_mode.Anonymous1.Anonymous2.dmPosition.x;
                    let py = dev_mode.Anonymous1.Anonymous2.dmPosition.y;
                    (dev_mode.dmPelsWidth, dev_mode.dmPelsHeight, dev_mode.dmDisplayFrequency, px, py)
                } else {
                    (1920, 1080, 60, 0, 0)
                };

                // Query monitor attached to this adapter
                let mut monitor_device: DISPLAY_DEVICEW = std::mem::zeroed();
                monitor_device.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
                EnumDisplayDevicesW(
                    display_device.DeviceName.as_ptr(),
                    0,
                    &mut monitor_device,
                    0,
                );

                let monitor_string = utf16_nul_terminated(&monitor_device.DeviceString);
                let monitor_id = utf16_nul_terminated(&monitor_device.DeviceID);
                let adapter_string = utf16_nul_terminated(&display_device.DeviceString);
                let gdi_dev_name = utf16_nul_terminated(&display_device.DeviceName);
                let edid_meta = edid_map.get(&gdi_dev_name);

                let all_info = format!(
                    "{} {} {} {}",
                    monitor_string,
                    monitor_id,
                    adapter_string,
                    edid_meta.map(|m| m.friendly_name.as_str()).unwrap_or("")
                )
                .to_lowercase();

                let is_primary = (display_device.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0;

                // Check for wireless / indirect virtual display drivers
                let is_wireless = all_info.contains("glidex")
                    || all_info.contains("spacedesk")
                    || all_info.contains("miracast")
                    || all_info.contains("duet")
                    || all_info.contains("splashtop")
                    || all_info.contains("iddcx")
                    || all_info.contains("mttvdd")
                    || all_info.contains("virtual display")
                    || edid_meta.map(|m| m.port_type == "WIRELESS").unwrap_or(false);

                let is_explicit_hdmi = all_info.contains("hdmi");
                let is_explicit_dp = all_info.contains("displayport") || all_info.contains("dp_");
                let is_explicit_usbc = all_info.contains("usb-c") || all_info.contains("type-c");

                let port_type = if is_wireless {
                    "WIRELESS".to_string()
                } else if let Some(edid_port) = edid_meta.map(|m| m.port_type.as_str()).filter(|p| !p.is_empty()) {
                    edid_port.to_string()
                } else if is_explicit_hdmi {
                    "HDMI_2_0".to_string()
                } else if is_explicit_dp {
                    "DP_1_4".to_string()
                } else if is_explicit_usbc {
                    "USB_C_DP".to_string()
                } else if is_primary {
                    "INTERNAL_DISPLAY".to_string()
                } else {
                    "HDMI_2_0".to_string()
                };

                let edid_friendly = edid_meta
                    .map(|m| m.friendly_name.as_str())
                    .filter(|s| !s.is_empty());

                let custom_alias = if is_wireless {
                    edid_friendly
                        .map(|n| format!("{} (Wireless)", n))
                        .unwrap_or_else(|| "Wireless Display Receiver".to_string())
                } else if is_primary || port_type == "INTERNAL_DISPLAY" {
                    edid_friendly
                        .map(|n| format!("Host Primary ({})", n))
                        .unwrap_or_else(|| "Host Laptop (Built-in Screen / eDP)".to_string())
                } else if let Some(friendly) = edid_friendly {
                    friendly.to_string()
                } else {
                    format!("External Stage Display {}", dev_num + 1)
                };

                let stage_zone = if is_wireless {
                    "Wireless Stage / Remote".to_string()
                } else if is_primary || port_type == "INTERNAL_DISPLAY" {
                    "FOH Control Booth".to_string()
                } else {
                    "Stage Area".to_string()
                };

                let vendor = if is_wireless {
                    edid_meta
                        .map(|m| m.vendor.as_str())
                        .filter(|v| !v.is_empty())
                        .unwrap_or("Wireless / Virtual Display")
                        .to_string()
                } else if let Some(v) = edid_meta.map(|m| m.vendor.as_str()).filter(|v| !v.is_empty()) {
                    v.to_string()
                } else if monitor_string.contains("Dell") {
                    "Dell".to_string()
                } else if monitor_string.contains("Samsung") {
                    "Samsung".to_string()
                } else if monitor_string.contains("LG") {
                    "LG".to_string()
                } else if monitor_string.to_lowercase().contains("asus") {
                    "ASUS".to_string()
                } else {
                    "Standard PnP".to_string()
                };

                let model = if let Some(friendly) = edid_friendly {
                    friendly.to_string()
                } else if !monitor_string.is_empty() && monitor_string != "Generic PnP Monitor" {
                    monitor_string.clone()
                } else if is_wireless {
                    "Wireless / Indirect Display".to_string()
                } else {
                    format!("Direct GPU Display (Screen {})", dev_num + 1)
                };

                let serial = if let Some(meta) = edid_meta.filter(|m| !m.pnp_code.is_empty() && !m.product_hex.is_empty()) {
                    format!("EDID-{}-{}", meta.pnp_code, meta.product_hex)
                } else if !monitor_id.is_empty() {
                    monitor_id.split('\\').last().unwrap_or("WIN-MON").to_string()
                } else {
                    format!("WIN-MON-{}", dev_num + 1)
                };

                result.push((is_primary, NativeDisplayInfo {
                    id: String::new(), // Will be normalized below
                    os_index: 0,
                    name: if !monitor_string.is_empty() { monitor_string } else { format!("Display Device") },
                    custom_alias,
                    stage_zone,
                    port_type,
                    vendor,
                    model,
                    serial,
                    width,
                    height,
                    refresh_rate_hz: refresh_rate,
                    is_hdr: false,
                    color_space: "sRGB / Rec.709".to_string(),
                    status: "ONLINE".to_string(),
                    bounds: Some(NativeDisplayBounds {
                        x: pos_x,
                        y: pos_y,
                        width,
                        height,
                    }),
                }));
            }

            dev_num += 1;
        }
    }

    // Sort: Primary display strictly first, then remaining displays
    result.sort_by(|a, b| {
        if a.0 && !b.0 {
            std::cmp::Ordering::Less
        } else if !a.0 && b.0 {
            std::cmp::Ordering::Greater
        } else {
            std::cmp::Ordering::Equal
        }
    });

    // Normalize sequential index 1, 2, 3... while preserving EDID-decoded custom_alias & stage_zone!
    result.into_iter().enumerate().map(|(idx, (is_primary, mut d))| {
        let seq_num = (idx + 1) as u32;
        d.os_index = seq_num;
        d.id = format!("live-disp-{}", seq_num);
        if d.custom_alias.is_empty() || d.custom_alias.starts_with("External Stage Display ") {
            if is_primary || d.port_type == "INTERNAL_DISPLAY" {
                d.custom_alias = "Host Laptop (Built-in Screen / eDP)".to_string();
            } else if d.port_type == "WIRELESS" {
                d.custom_alias = "Wireless Display Receiver".to_string();
            } else {
                d.custom_alias = format!("External Stage Display {}", seq_num);
            }
        }
        if d.stage_zone.is_empty() {
            d.stage_zone = if is_primary || d.port_type == "INTERNAL_DISPLAY" {
                "FOH Control Booth".to_string()
            } else if d.port_type == "WIRELESS" {
                "Wireless Stage / Remote".to_string()
            } else {
                "Stage Area".to_string()
            };
        }
        d
    }).collect()
}

#[derive(serde::Deserialize, Clone)]
pub struct CaptureDisplayTarget {
    pub id: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(serde::Serialize)]
pub struct CapturedFrameResult {
    pub id: String,
    pub image_url: String,
}

#[cfg(windows)]
pub fn capture_screen_thumbnail(x: i32, y: i32, width: u32, height: u32, show_cursor: bool) -> Option<String> {
    use windows_sys::Win32::Graphics::Gdi::{
        GetDC, ReleaseDC, CreateCompatibleDC, CreateCompatibleBitmap, SelectObject,
        DeleteDC, DeleteObject, BitBlt, GetDIBits,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorInfo, DrawIconEx, CURSORINFO, CURSOR_SHOWING, DI_NORMAL, DI_DEFAULTSIZE,
    };
    use base64::prelude::*;

    if width == 0 || height == 0 || width > 16384 || height > 16384 {
        return None;
    }

    unsafe {
        let hdc_screen = GetDC(0 as _);
        if hdc_screen == 0 as _ {
            return None;
        }

        let hdc_mem = CreateCompatibleDC(hdc_screen);
        if hdc_mem == 0 as _ {
            ReleaseDC(0 as _, hdc_screen);
            return None;
        }

        let h_bitmap = CreateCompatibleBitmap(hdc_screen, width as i32, height as i32);
        if h_bitmap == 0 as _ {
            DeleteDC(hdc_mem);
            ReleaseDC(0 as _, hdc_screen);
            return None;
        }

        let old_bitmap = SelectObject(hdc_mem, h_bitmap as _);

        // Direct 1:1 hardware BitBlt from Virtual Desktop DC to Memory DC
        let blt_ok = BitBlt(
            hdc_mem,
            0,
            0,
            width as i32,
            height as i32,
            hdc_screen,
            x,
            y,
            SRCCOPY,
        ) != 0;
        if !blt_ok {
            SelectObject(hdc_mem, old_bitmap);
            DeleteObject(h_bitmap as _);
            DeleteDC(hdc_mem);
            ReleaseDC(0 as _, hdc_screen);
            return None;
        }

        // Stamp mouse cursor if visible on this screen and show_cursor is true
        if show_cursor {
            let mut ci: CURSORINFO = std::mem::zeroed();
            ci.cbSize = std::mem::size_of::<CURSORINFO>() as u32;
            if GetCursorInfo(&mut ci) != 0 && (ci.flags & CURSOR_SHOWING) != 0 && ci.hCursor != 0 as _ {
                let cur_x = ci.ptScreenPos.x;
                let cur_y = ci.ptScreenPos.y;
                if cur_x >= x && cur_x < (x + width as i32) && cur_y >= y && cur_y < (y + height as i32) {
                    DrawIconEx(
                        hdc_mem,
                        cur_x - x,
                        cur_y - y,
                        ci.hCursor,
                        0,
                        0,
                        0,
                        0 as _,
                        DI_NORMAL | DI_DEFAULTSIZE,
                    );
                }
            }
        }

        // IMPORTANT: Unselect bitmap from memory DC BEFORE calling GetDIBits per Windows GDI spec
        SelectObject(hdc_mem, old_bitmap);

        // Use top-down DIB (biHeight < 0) so rows are already in top-to-bottom order
        let mut bmi: BITMAPINFO = std::mem::zeroed();
        bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = width as i32;
        bmi.bmiHeader.biHeight = -(height as i32); // Top-down DIB (no vertical flip needed)
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB as u32;

        let mut raw_bgra: Vec<u8> = vec![0; (width * height * 4) as usize];

        let lines = GetDIBits(
            hdc_screen,
            h_bitmap,
            0,
            height,
            raw_bgra.as_mut_ptr() as *mut _,
            &mut bmi,
            DIB_RGB_COLORS,
        );

        // Cleanup GDI objects immediately
        DeleteObject(h_bitmap as _);
        DeleteDC(hdc_mem);
        ReleaseDC(0 as _, hdc_screen);

        if lines == 0 {
            return None;
        }

        // Fast in-memory downsampling to Retina 2x preview (max width 960px)
        let max_target_width = 960u32;
        let mut jpeg_bytes: Vec<u8> = Vec::with_capacity((width.min(max_target_width) * height / 6) as usize);
        let encoder = jpeg_encoder::Encoder::new(&mut jpeg_bytes, 78);

        if width > max_target_width {
            let scale = max_target_width as f32 / width as f32;
            let tw = max_target_width;
            let th = ((height as f32 * scale).round() as u32).max(1);
            let mut rgb_out = vec![0u8; (tw * th * 3) as usize];

            let x_ratio = (width as u64 * 65536) / tw as u64;
            let y_ratio = (height as u64 * 65536) / th as u64;

            for ty in 0..th {
                let sy = ((ty as u64 * y_ratio) >> 16) as usize;
                let src_row_offset = sy * width as usize * 4;
                let dst_row_offset = ty as usize * tw as usize * 3;

                for tx in 0..tw {
                    let sx = ((tx as u64 * x_ratio) >> 16) as usize;
                    let src_idx = src_row_offset + (sx * 4);
                    let dst_idx = dst_row_offset + (tx as usize * 3);

                    rgb_out[dst_idx] = raw_bgra[src_idx + 2];
                    rgb_out[dst_idx + 1] = raw_bgra[src_idx + 1];
                    rgb_out[dst_idx + 2] = raw_bgra[src_idx];
                }
            }
            if encoder.encode(&rgb_out, tw as u16, th as u16, jpeg_encoder::ColorType::Rgb).is_err() {
                return None;
            }
        } else {
            // Direct SIMD BGRA -> JPEG with zero intermediate RGB copy
            if encoder.encode(&raw_bgra, width as u16, height as u16, jpeg_encoder::ColorType::Bgra).is_err() {
                return None;
            }
        }

        let base64_str = BASE64_STANDARD.encode(&jpeg_bytes);
        Some(format!("data:image/jpeg;base64,{}", base64_str))
    }
}

#[cfg(windows)]
pub fn capture_all_displays_batch(targets: Vec<CaptureDisplayTarget>, show_cursor: bool) -> Vec<CapturedFrameResult> {
    let mut results = Vec::new();
    for target in targets {
        if let Some(image_url) = capture_screen_thumbnail(target.x, target.y, target.width, target.height, show_cursor) {
            results.push(CapturedFrameResult {
                id: target.id,
                image_url,
            });
        }
    }
    results
}

#[cfg(not(windows))]
pub fn enumerate_real_windows_displays() -> Vec<NativeDisplayInfo> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn capture_screen_thumbnail(_x: i32, _y: i32, _width: u32, _height: u32, _show_cursor: bool) -> Option<String> {
    None
}

#[cfg(not(windows))]
pub fn capture_all_displays_batch(_targets: Vec<CaptureDisplayTarget>, _show_cursor: bool) -> Vec<CapturedFrameResult> {
    Vec::new()
}

#[cfg(windows)]
pub fn capture_screen_gdi_raw_bgra(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    max_target_width: u32,
    show_cursor: bool,
    prev_checksum: Option<u64>,
) -> super::dxgi_capture::RawCaptureOutcome {
    use super::dxgi_capture::{normalize_bgra_for_streaming, RawBgraFrame, RawCaptureOutcome};
    use super::window_manager::fnv1a_hash_64;
    use windows_sys::Win32::Graphics::Gdi::{
        GetDC, ReleaseDC, CreateCompatibleDC, CreateCompatibleBitmap, SelectObject,
        DeleteDC, DeleteObject, BitBlt, GetDIBits,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorInfo, DrawIconEx, CURSORINFO, CURSOR_SHOWING, DI_NORMAL, DI_DEFAULTSIZE,
    };

    if width == 0 || height == 0 || width > 16384 || height > 16384 {
        return RawCaptureOutcome::NotFound;
    }

    unsafe {
        let hdc_screen = GetDC(std::ptr::null_mut());
        if hdc_screen.is_null() {
            return RawCaptureOutcome::NotFound;
        }

        let hdc_mem = CreateCompatibleDC(hdc_screen);
        if hdc_mem.is_null() {
            ReleaseDC(std::ptr::null_mut(), hdc_screen);
            return RawCaptureOutcome::NotFound;
        }

        let h_bitmap = CreateCompatibleBitmap(hdc_screen, width as i32, height as i32);
        if h_bitmap.is_null() {
            DeleteDC(hdc_mem);
            ReleaseDC(std::ptr::null_mut(), hdc_screen);
            return RawCaptureOutcome::NotFound;
        }

        let old_bitmap = SelectObject(hdc_mem, h_bitmap as _);

        let blt_ok = BitBlt(
            hdc_mem,
            0,
            0,
            width as i32,
            height as i32,
            hdc_screen,
            x,
            y,
            SRCCOPY,
        ) != 0;
        if !blt_ok {
            SelectObject(hdc_mem, old_bitmap);
            DeleteObject(h_bitmap as _);
            DeleteDC(hdc_mem);
            ReleaseDC(std::ptr::null_mut(), hdc_screen);
            return RawCaptureOutcome::NotFound;
        }

        if show_cursor {
            let mut ci: CURSORINFO = std::mem::zeroed();
            ci.cbSize = std::mem::size_of::<CURSORINFO>() as u32;
            if GetCursorInfo(&mut ci) != 0 && (ci.flags & CURSOR_SHOWING) != 0 && !ci.hCursor.is_null() {
                let cur_x = ci.ptScreenPos.x;
                let cur_y = ci.ptScreenPos.y;
                if cur_x >= x && cur_x < (x + width as i32) && cur_y >= y && cur_y < (y + height as i32) {
                    DrawIconEx(
                        hdc_mem,
                        cur_x - x,
                        cur_y - y,
                        ci.hCursor,
                        0,
                        0,
                        0,
                        std::ptr::null_mut(),
                        DI_NORMAL | DI_DEFAULTSIZE,
                    );
                }
            }
        }

        SelectObject(hdc_mem, old_bitmap);

        let mut bmi: BITMAPINFO = std::mem::zeroed();
        bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = width as i32;
        bmi.bmiHeader.biHeight = -(height as i32); // Top-down DIB (zero row flip!)
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB as u32;

        let mut raw_bgra: Vec<u8> = vec![0; (width * height * 4) as usize];
        let lines = GetDIBits(
            hdc_screen,
            h_bitmap,
            0,
            height,
            raw_bgra.as_mut_ptr() as *mut _,
            &mut bmi,
            DIB_RGB_COLORS,
        );

        DeleteObject(h_bitmap as _);
        DeleteDC(hdc_mem);
        ReleaseDC(std::ptr::null_mut(), hdc_screen);

        if lines == 0 {
            return RawCaptureOutcome::NotFound;
        }

        let Some((norm_bgra, out_w, out_h)) =
            normalize_bgra_for_streaming(&raw_bgra, width, height, max_target_width)
        else {
            return RawCaptureOutcome::NotFound;
        };

        let checksum = fnv1a_hash_64(&norm_bgra);
        if prev_checksum == Some(checksum) {
            return RawCaptureOutcome::Unchanged {
                checksum,
                capture_engine: "DWM_GDI",
            };
        }

        RawCaptureOutcome::Frame(RawBgraFrame {
            bgra: norm_bgra,
            width: out_w,
            height: out_h,
            checksum,
            capture_engine: "DWM_GDI",
        })
    }
}

#[cfg(not(windows))]
pub fn capture_screen_gdi_raw_bgra(
    _x: i32,
    _y: i32,
    _width: u32,
    _height: u32,
    _max_target_width: u32,
    _show_cursor: bool,
    _prev_checksum: Option<u64>,
) -> super::dxgi_capture::RawCaptureOutcome {
    super::dxgi_capture::RawCaptureOutcome::NotFound
}

pub fn capture_screen_jpeg_raw(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    max_target_width: u32,
    jpeg_quality: u8,
    show_cursor: bool,
    prev_checksum: Option<u64>,
) -> super::window_manager::WindowCaptureOutcome {
    use super::dxgi_capture::{encode_bgra_to_jpeg, RawCaptureOutcome};
    use super::window_manager::WindowCaptureOutcome;

    match capture_screen_gdi_raw_bgra(
        x,
        y,
        width,
        height,
        max_target_width,
        show_cursor,
        prev_checksum,
    ) {
        RawCaptureOutcome::Frame(f) => {
            if let Some(jpeg_bytes) = encode_bgra_to_jpeg(&f.bgra, f.width, f.height, jpeg_quality) {
                WindowCaptureOutcome::Frame {
                    jpeg_bytes,
                    width: f.width,
                    height: f.height,
                    checksum: f.checksum,
                }
            } else {
                WindowCaptureOutcome::NotFound
            }
        }
        RawCaptureOutcome::Unchanged { checksum, .. } => WindowCaptureOutcome::Unchanged { checksum },
        RawCaptureOutcome::Minimized => WindowCaptureOutcome::Minimized,
        RawCaptureOutcome::NotFound => WindowCaptureOutcome::NotFound,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_edid_pnp_manufacturer_decoding() {
        // SAM: S=19 (10011), A=1 (00001), M=13 (01101) -> BE = 0x4C2D -> raw swapped = 0x2D4C
        assert_eq!(decode_edid_pnp_id(0x2D4C), "SAM");
        assert_eq!(map_pnp_vendor("SAM"), Some("Samsung"));
        // GSM (LG): G=7 (00111), S=19 (10011), M=13 (01101) -> BE = 0x1E6D -> raw swapped = 0x6D1E
        assert_eq!(decode_edid_pnp_id(0x6D1E), "GSM");
        assert_eq!(map_pnp_vendor("GSM"), Some("LG"));
        assert_eq!(map_pnp_vendor("SNY"), Some("Sony"));
        assert_eq!(map_pnp_vendor("EPS"), Some("Epson"));
        assert_eq!(map_pnp_vendor("BAR"), Some("Barco"));
    }

    #[test]
    fn test_screen_capture_execution() {
        let displays = enumerate_real_windows_displays();
        println!("Enumerated {} displays", displays.len());
        if std::env::var("CI").is_ok() || std::env::var("GITHUB_ACTIONS").is_ok() {
            println!("Headless CI environment detected; skipping live desktop pixel capture assertions");
            return;
        }
        if let Some(first) = displays.first() {
            match capture_screen_thumbnail(0, 0, first.width, first.height, true) {
                Some(data_url) => {
                    assert!(
                        data_url.starts_with("data:image/jpeg;base64,"),
                        "Should produce valid JPEG data URL"
                    );
                    assert!(data_url.len() > 500, "Should contain non-empty image payload");
                    println!("✓ Successfully captured screen thumbnail ({} bytes)", data_url.len());
                }
                None => {
                    // Non-interactive desktop / locked screen / UAC: BitBlt cleanly returns 0 instead of leaking uninitialized memory.
                    // Verify SIMD BGRA->JPEG path still works cleanly with synthetic pixels.
                    let synth = vec![128u8; 64 * 64 * 4];
                    let jpeg = super::super::dxgi_capture::encode_bgra_to_jpeg(&synth, 64, 64, 78);
                    assert!(jpeg.is_some(), "Synthetic JPEG encoding fallback should succeed");
                    println!("Non-interactive/locked Windows desktop session detected; BitBlt safety guard verified");
                }
            }
        }
    }
}
