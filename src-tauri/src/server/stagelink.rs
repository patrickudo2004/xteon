use base64::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::{broadcast, watch};

use crate::display::dxgi_capture::{
    encode_bgra_to_jpeg, normalize_bgra_for_streaming, DxgiMonitorCapturer, RawBgraFrame,
    RawCaptureOutcome,
};
use crate::display::types::NativeDisplayInfo;
use crate::display::window_manager::{
    capture_window_raw_bgra, enumerate_real_displays_fallback, list_capturable_windows,
    lookup_window_identity, restore_window_behind,
};
use crate::display::windows_capture::capture_screen_gdi_raw_bgra;
use super::webrtc_h264::{EncodedH264Frame, H264StreamEncoder};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageWhisperPayload {
    pub id: String,
    pub message: String,
    pub tone: String, // "INFO" | "WARN" | "CRITICAL"
    pub created_at_ms: u64,
    pub expires_at_ms: Option<u64>,
}

fn default_true() -> bool {
    true
}

fn default_transport_mode() -> String {
    "AUTO".to_string()
}

fn default_standby() -> String {
    "STANDBY".to_string()
}

pub fn normalize_transport_mode(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_uppercase()).as_deref() {
        Some("WEBRTC") => "WEBRTC".to_string(),
        Some("CANVAS_WS") => "CANVAS_WS".to_string(),
        _ => "AUTO".to_string(),
    }
}

/// Timestamped binary WebSocket frame packet (0x11 magic byte + 8-byte capture epoch ms + 2-byte host ms + JPEG).
pub fn pack_timestamped_jpeg_frame(capture_epoch_ms: u64, host_ms: u16, jpeg_bytes: &[u8]) -> Vec<u8> {
    let mut packet = Vec::with_capacity(jpeg_bytes.len() + 11);
    packet.push(0x11u8);
    packet.extend_from_slice(&capture_epoch_ms.to_be_bytes());
    packet.extend_from_slice(&host_ms.to_be_bytes());
    packet.extend_from_slice(jpeg_bytes);
    packet
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageLinkSlot {
    pub id: String,
    pub name: String,
    pub stage_zone: String,
    pub source_mode: String, // "WINDOW" | "DISPLAY"
    pub primary_source_id: String,
    pub primary_source_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_source_process: Option<String>,
    pub secondary_source_id: Option<String>,
    pub secondary_source_label: Option<String>,
    pub split_layout: String,
    pub target_fps: u32,
    pub max_width: u32,
    pub jpeg_quality: u8,
    #[serde(default = "default_transport_mode")]
    pub transport_mode: String, // "AUTO" | "WEBRTC" | "CANVAS_WS"
    #[serde(default = "default_standby")]
    pub active_transport: String, // "STANDBY" | "WEBRTC_H264" | "WS_CANVAS"
    #[serde(default = "default_standby")]
    pub capture_engine: String, // "DXGI_GPU" | "DWM_GDI" | "DWM_WINDOW" | "STANDBY"
    pub is_frozen: bool,
    pub is_blackout: bool,
    pub is_flashing: bool,
    #[serde(default = "default_true")]
    pub auto_keep_alive: bool,
    pub active_whisper: Option<StageWhisperPayload>,
    pub connected_clients: usize,
    #[serde(default)]
    pub webrtc_peers: usize,
    pub source_minimized: bool,
    pub source_missing: bool,
    pub live_fps: u32,
    #[serde(default)]
    pub rx_fps: u32,
    pub last_frame_kb: u32,
    #[serde(default)]
    pub capture_ms: u32,
    #[serde(default)]
    pub encode_ms: u32,
    #[serde(default)]
    pub glass_latency_ms: u32,
    #[serde(default)]
    pub output_width: u32,
    #[serde(default)]
    pub output_height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateOrUpdateSlotInput {
    pub id: Option<String>,
    pub name: String,
    pub stage_zone: String,
    pub source_mode: String,
    pub primary_source_id: String,
    pub primary_source_label: String,
    pub secondary_source_id: Option<String>,
    pub secondary_source_label: Option<String>,
    pub split_layout: Option<String>,
    pub target_fps: Option<u32>,
    pub max_width: Option<u32>,
    #[serde(default)]
    pub transport_mode: Option<String>,
    #[serde(default)]
    pub auto_keep_alive: Option<bool>,
}

#[derive(Clone, Debug)]
pub enum StageBroadcastPacket {
    /// Binary frame packet (0x11 timestamped JPEG or legacy 0x01)
    BinaryFrame(Arc<Vec<u8>>),
    /// JSON control event (slot_state, whisper, flash, blackout, etc.)
    JsonText(String),
}

pub struct SlotRuntime {
    pub slot: Mutex<StageLinkSlot>,
    pub tx: broadcast::Sender<StageBroadcastPacket>,
    /// Latest-frame-only watch channel for Direct-Canvas WS fallback: zero Wi-Fi bufferbloat latency!
    pub frame_tx: watch::Sender<Option<Arc<Vec<u8>>>>,
    /// Bounded broadcast channel for H.264 inter-frame integrity (prevents P-frame & IDR drops)
    pub h264_tx: broadcast::Sender<Arc<EncodedH264Frame>>,
    pub subscriber_count: AtomicUsize,
    /// FOH local inspector preview observers: wake up the capture worker & canvas stream without inflating remote client counts
    pub preview_observer_count: AtomicUsize,
    pub webrtc_peer_count: AtomicUsize,
    pub ws_canvas_consumer_count: AtomicUsize,
    pub force_keyframe: AtomicBool,
    /// Emits an immediate fresh Direct-Canvas WS frame without resetting DXGI GPU session for other peers
    pub force_ws_frame: AtomicBool,
    pub last_frame_primary: Mutex<Option<Arc<Vec<u8>>>>,
    pub last_frame_secondary: Mutex<Option<Arc<Vec<u8>>>>,
    pub worker_running: AtomicBool,
    pub removed: AtomicBool,
    /// Bumped whenever Configure changes FPS, resolution, quality, transport, or source so the worker applies immediately
    pub config_version: AtomicU64,
}

fn quality_for_max_width(max_width: u32) -> u8 {
    if max_width <= 960 {
        66
    } else if max_width <= 1280 {
        78
    } else {
        88
    }
}

fn generate_session_token() -> String {
    let now_ns = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(982_451_653);
    let pid = std::process::id() as u64;
    let mut seed = now_ns ^ (pid.rotate_left(19)) ^ 0x517cc1b727220a95;
    seed = seed.wrapping_mul(0x100000001b3) ^ (seed >> 29);
    format!("xt_{:016x}{:08x}", seed, pid ^ (now_ns as u32 as u64))
}

fn generate_random_pin() -> String {
    let now_ns = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(982_451_653);
    let pid = std::process::id() as u64;
    let mut seed = now_ns ^ (pid.rotate_left(23)) ^ 0xa24b9c1d;
    seed = seed.wrapping_mul(0x100000001b3) ^ (seed >> 17);
    let p1 = ((seed % 900) + 100) as u32;
    let p2 = (((seed >> 16) % 900) + 100) as u32;
    format!("{p1:03}-{p2:03}")
}

static SESSION_SECURITY: LazyLock<Mutex<SecurityConfig>> = LazyLock::new(|| {
    let token = generate_session_token();
    let pin = generate_random_pin();

    Mutex::new(SecurityConfig {
        session_token: token,
        active_pin: pin,
        pin_lock_enabled: true,
    })
});

#[derive(Debug, Clone)]
pub struct SecurityConfig {
    pub session_token: String,
    pub active_pin: String,
    pub pin_lock_enabled: bool,
}

static COMPANION_HTTP_SESSIONS: LazyLock<Mutex<HashMap<String, u64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

static STAGE_SLOTS: LazyLock<Mutex<HashMap<String, Arc<SlotRuntime>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

static LAST_ALLOCATED_SLOT_TIME: LazyLock<Mutex<HashMap<String, u64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

static CLIENT_SLOT_MAP: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn get_security_config() -> SecurityConfig {
    SESSION_SECURITY
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|e| e.into_inner().clone())
}

pub fn set_security_pin(new_pin: Option<String>, pin_lock_enabled: Option<bool>) -> SecurityConfig {
    if let Ok(mut sec) = SESSION_SECURITY.lock() {
        let mut security_changed = false;
        if let Some(p) = new_pin {
            let trimmed = p.trim();
            if !trimmed.is_empty() && trimmed != sec.active_pin {
                sec.active_pin = trimmed.to_string();
                security_changed = true;
            }
        }
        if let Some(lock) = pin_lock_enabled {
            if lock != sec.pin_lock_enabled {
                sec.pin_lock_enabled = lock;
                security_changed = true;
            }
        }
        if security_changed {
            sec.session_token = generate_session_token();
        }
        return sec.clone();
    }
    get_security_config()
}

pub fn verify_access_key_or_pin(candidate: &str) -> bool {
    let sec = get_security_config();
    if !sec.pin_lock_enabled {
        return true;
    }
    let clean = candidate.trim();
    if clean.is_empty() {
        return false;
    }
    if clean == sec.session_token {
        return true;
    }
    let norm_cand: String = clean.chars().filter(|c| c.is_alphanumeric()).collect();
    let norm_pin: String = sec.active_pin.chars().filter(|c| c.is_alphanumeric()).collect();
    !norm_pin.is_empty() && norm_cand.eq_ignore_ascii_case(&norm_pin)
}

pub fn record_companion_heartbeat(client_id: &str) {
    if client_id.is_empty() {
        return;
    }
    let now = now_epoch_ms();
    if let Ok(mut map) = COMPANION_HTTP_SESSIONS.lock() {
        map.insert(client_id.to_string(), now);
        // Prune sessions idle > 12 seconds
        map.retain(|_, ts| now.saturating_sub(*ts) <= 12_000);
    }
}

pub fn get_total_live_client_count() -> usize {
    let now = now_epoch_ms();
    let http_clients = COMPANION_HTTP_SESSIONS
        .lock()
        .map(|mut map| {
            map.retain(|_, ts| now.saturating_sub(*ts) <= 12_000);
            map.len()
        })
        .unwrap_or(0);

    let ws_clients: usize = STAGE_SLOTS
        .lock()
        .map(|slots| {
            slots
                .values()
                .map(|rt| rt.subscriber_count.load(Ordering::Relaxed))
                .sum()
        })
        .unwrap_or(0);

    http_clients + ws_clients
}

pub fn ensure_default_slot_exists() -> Arc<SlotRuntime> {
    if let Some(rt) = STAGE_SLOTS.lock().ok().and_then(|m| m.get("stage-1").cloned()) {
        return rt;
    }
    upsert_stage_slot(CreateOrUpdateSlotInput {
        id: Some("stage-1".to_string()),
        name: "Stage Confidence Monitor".to_string(),
        stage_zone: "Stage Center".to_string(),
        source_mode: "DISPLAY".to_string(),
        primary_source_id: "D:display-1".to_string(),
        primary_source_label: "Desktop Screen (Host Laptop)".to_string(),
        secondary_source_id: None,
        secondary_source_label: None,
        split_layout: Some("SIDE_70_30".to_string()),
        target_fps: Some(30),
        max_width: Some(1280),
        transport_mode: Some("AUTO".to_string()),
        auto_keep_alive: Some(true),
    });
    STAGE_SLOTS
        .lock()
        .ok()
        .and_then(|m| m.get("stage-1").cloned())
        .expect("default slot stage-1 must exist after upsert")
}

pub fn allocate_slot_for_client(client_id: Option<&str>, user_agent: Option<&str>) -> String {
    let now = now_epoch_ms();
    let cid_clean = client_id
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());

    // 1. If this exact client ID already has a designated slot that still exists, return it!
    if let Some(cid) = cid_clean {
        if let Ok(c_map) = CLIENT_SLOT_MAP.lock() {
            if let Some(existing_slot) = c_map.get(cid) {
                if let Ok(slots) = STAGE_SLOTS.lock() {
                    if slots.contains_key(existing_slot) {
                        return existing_slot.clone();
                    }
                }
            }
        }
    }

    let runtimes: Vec<Arc<SlotRuntime>> = STAGE_SLOTS
        .lock()
        .map(|m| m.values().cloned().collect())
        .unwrap_or_default();

    // 2. Check if there is an unassigned existing slot (not claimed by any active client in CLIENT_SLOT_MAP and has 0 subscribers)
    let claimed_slots: std::collections::HashSet<String> = CLIENT_SLOT_MAP
        .lock()
        .map(|m| m.values().cloned().collect())
        .unwrap_or_default();

    for rt in &runtimes {
        if rt.subscriber_count.load(Ordering::Relaxed) == 0 {
            if let Ok(slot) = rt.slot.lock() {
                if !claimed_slots.contains(&slot.id) {
                    if let Some(cid) = cid_clean {
                        if let Ok(mut m) = CLIENT_SLOT_MAP.lock() {
                            m.insert(cid.to_string(), slot.id.clone());
                        }
                    }
                    if let Ok(mut m) = LAST_ALLOCATED_SLOT_TIME.lock() {
                        m.insert(slot.id.clone(), now);
                    }
                    return slot.id.clone();
                }
            }
        }
    }

    // 3. Otherwise, allocate the next slot (stage-1, stage-2, stage-3...)
    let existing_ids: std::collections::HashSet<String> = runtimes
        .iter()
        .filter_map(|rt| rt.slot.lock().ok().map(|s| s.id.clone()))
        .collect();

    let ua = user_agent.unwrap_or("").to_lowercase();
    let is_phone = ua.contains("iphone") || (ua.contains("android") && ua.contains("mobile"));
    let is_tablet = ua.contains("ipad") || (ua.contains("android") && !ua.contains("mobile"));

    for i in 1..=50 {
        let candidate = format!("stage-{}", i);
        if !existing_ids.contains(&candidate) {
            let label = if i == 1 {
                if is_phone {
                    "Stage Mobile Monitor".to_string()
                } else if is_tablet {
                    "Stage Confidence Tablet".to_string()
                } else {
                    "Stage Confidence Monitor".to_string()
                }
            } else if i == 2 {
                if is_tablet {
                    "Downstage Wedge Tablet".to_string()
                } else if is_phone {
                    "Downstage Mobile Monitor".to_string()
                } else {
                    "Secondary Stage Monitor".to_string()
                }
            } else {
                format!("Stage Receiver {}", i)
            };
            let zone = match i {
                1 => "Stage Center",
                2 => "Downstage Left",
                3 => "Downstage Right",
                4 => "Backstage / Green Room",
                _ => "Stage Zone",
            };
            upsert_stage_slot(CreateOrUpdateSlotInput {
                id: Some(candidate.clone()),
                name: label,
                stage_zone: zone.to_string(),
                source_mode: "DISPLAY".to_string(),
                primary_source_id: "D:display-1".to_string(),
                primary_source_label: "Desktop Screen (Host Laptop)".to_string(),
                secondary_source_id: None,
                secondary_source_label: None,
                split_layout: Some("SIDE_70_30".to_string()),
                target_fps: Some(30),
                max_width: Some(1280),
                transport_mode: Some("AUTO".to_string()),
                auto_keep_alive: Some(true),
            });
            if let Some(cid) = cid_clean {
                if let Ok(mut m) = CLIENT_SLOT_MAP.lock() {
                    m.insert(cid.to_string(), candidate.clone());
                }
            }
            if let Ok(mut m) = LAST_ALLOCATED_SLOT_TIME.lock() {
                m.insert(candidate.clone(), now);
            }
            return candidate;
        }
    }

    "stage-1".to_string()
}

pub fn allocate_slot_for_new_client() -> String {
    allocate_slot_for_client(None, None)
}

pub fn list_stage_slots(include_previews: bool) -> Vec<StageLinkSlot> {
    let runtimes: Vec<Arc<SlotRuntime>> = STAGE_SLOTS
        .lock()
        .map(|m| m.values().cloned().collect())
        .unwrap_or_default();

    let now = now_epoch_ms();
    let mut list = Vec::with_capacity(runtimes.len());

    for rt in runtimes {
        if let Ok(mut slot) = rt.slot.lock() {
            // Auto-expire timed whisper if elapsed
            if let Some(ref w) = slot.active_whisper {
                if let Some(exp) = w.expires_at_ms {
                    if now >= exp {
                        slot.active_whisper = None;
                    }
                }
            }
            slot.connected_clients = rt.subscriber_count.load(Ordering::Relaxed);
            let mut cloned = slot.clone();
            if !include_previews {
                cloned.preview_data_url = None;
            }
            list.push(cloned);
        }
    }

    list.sort_by(|a, b| a.id.cmp(&b.id));
    list
}

pub fn get_slot_runtime(slot_id: &str) -> Option<Arc<SlotRuntime>> {
    STAGE_SLOTS
        .lock()
        .ok()
        .and_then(|m| m.get(slot_id).cloned())
}

pub fn upsert_stage_slot(input: CreateOrUpdateSlotInput) -> StageLinkSlot {
    let slot_id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .map(|s| {
            let clean: String = s.chars().filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_').collect();
            if clean.is_empty() { "stage-1".to_string() } else { clean }
        })
        .unwrap_or_else(|| {
            if let Ok(guard) = STAGE_SLOTS.lock() {
                for i in 1..=50 {
                    let candidate = format!("stage-{i}");
                    if !guard.contains_key(&candidate) {
                        return candidate;
                    }
                }
            }
            "stage-1".to_string()
        });

    let split_layout = input
        .split_layout
        .unwrap_or_else(|| "SIDE_70_30".to_string());
    let target_fps = input.target_fps.unwrap_or(30).clamp(5, 60);
    let max_width = input.max_width.unwrap_or(1280).clamp(640, 1920);
    let jpeg_quality = quality_for_max_width(max_width);
    let requested_transport = input
        .transport_mode
        .as_deref()
        .map(|m| normalize_transport_mode(Some(m)));
    let resolved_process = if input.source_mode == "WINDOW" || input.primary_source_id.starts_with("W:") {
        lookup_window_identity(&input.primary_source_id).map(|(p, _)| p)
    } else {
        None
    };

    let existing = get_slot_runtime(&slot_id);
    if let Some(rt) = existing {
        let updated_snapshot = {
            let mut slot = rt.slot.lock().unwrap_or_else(|e| e.into_inner());
            let source_changed = slot.primary_source_id != input.primary_source_id
                || slot.secondary_source_id != input.secondary_source_id
                || slot.source_mode != input.source_mode;

            slot.name = input.name;
            slot.stage_zone = input.stage_zone;
            slot.source_mode = input.source_mode;
            slot.primary_source_id = input.primary_source_id;
            slot.primary_source_label = input.primary_source_label;
            if resolved_process.is_some() || source_changed {
                slot.primary_source_process = resolved_process;
            }
            slot.secondary_source_id = input.secondary_source_id;
            slot.secondary_source_label = input.secondary_source_label;
            slot.split_layout = split_layout;
            slot.target_fps = target_fps;
            slot.max_width = max_width;
            slot.jpeg_quality = jpeg_quality;
            if let Some(tm) = requested_transport {
                slot.transport_mode = tm;
            }
            if let Some(aka) = input.auto_keep_alive {
                slot.auto_keep_alive = aka;
            }
            if source_changed {
                slot.source_minimized = false;
                slot.source_missing = false;
            }
            if slot.primary_source_id.is_empty() {
                slot.preview_data_url = None;
                slot.live_fps = 0;
                slot.rx_fps = 0;
                slot.glass_latency_ms = 0;
                slot.active_transport = "STANDBY".to_string();
            }
            slot.clone()
        };

        if updated_snapshot.primary_source_id.is_empty() {
            if let Ok(mut lp) = rt.last_frame_primary.lock() {
                *lp = None;
            }
            let _ = rt.frame_tx.send(None);
        }

        // Signal active worker to flush checksum, force H.264 IDR keyframe & apply Configure changes immediately
        rt.config_version.fetch_add(1, Ordering::SeqCst);
        rt.force_keyframe.store(true, Ordering::SeqCst);

        let has_live_consumers = rt.subscriber_count.load(Ordering::Relaxed) > 0
            || rt.preview_observer_count.load(Ordering::Relaxed) > 0;
        if !has_live_consumers && !updated_snapshot.primary_source_id.is_empty() {
            capture_single_preview_for_runtime(&rt);
        }

        let refreshed_snapshot = rt.slot.lock().map(|s| s.clone()).unwrap_or(updated_snapshot);
        broadcast_slot_state(&rt, &refreshed_snapshot);
        if has_live_consumers && !refreshed_snapshot.primary_source_id.is_empty() {
            ensure_slot_worker_running(rt.clone());
        }
        return refreshed_snapshot;
    }

    let new_slot = StageLinkSlot {
        id: slot_id.clone(),
        name: if input.name.trim().is_empty() {
            format!("Wireless Stage {}", slot_id)
        } else {
            input.name
        },
        stage_zone: if input.stage_zone.trim().is_empty() {
            "Stage Center".to_string()
        } else {
            input.stage_zone
        },
        source_mode: input.source_mode,
        primary_source_id: input.primary_source_id,
        primary_source_label: input.primary_source_label,
        primary_source_process: resolved_process,
        secondary_source_id: input.secondary_source_id,
        secondary_source_label: input.secondary_source_label,
        split_layout,
        target_fps,
        max_width,
        jpeg_quality,
        transport_mode: requested_transport.unwrap_or_else(default_transport_mode),
        active_transport: default_standby(),
        capture_engine: default_standby(),
        is_frozen: false,
        is_blackout: false,
        is_flashing: false,
        auto_keep_alive: input.auto_keep_alive.unwrap_or(true),
        active_whisper: None,
        connected_clients: 0,
        webrtc_peers: 0,
        source_minimized: false,
        source_missing: false,
        live_fps: 0,
        rx_fps: 0,
        last_frame_kb: 0,
        capture_ms: 0,
        encode_ms: 0,
        glass_latency_ms: 0,
        output_width: 0,
        output_height: 0,
        preview_data_url: None,
    };

    let (tx, _) = broadcast::channel(16);
    let (frame_tx, _) = watch::channel(None);
    let (h264_tx, _) = broadcast::channel(8);
    let rt = Arc::new(SlotRuntime {
        slot: Mutex::new(new_slot.clone()),
        tx,
        frame_tx,
        h264_tx,
        subscriber_count: AtomicUsize::new(0),
        preview_observer_count: AtomicUsize::new(0),
        webrtc_peer_count: AtomicUsize::new(0),
        ws_canvas_consumer_count: AtomicUsize::new(0),
        force_keyframe: AtomicBool::new(true),
        force_ws_frame: AtomicBool::new(false),
        last_frame_primary: Mutex::new(None),
        last_frame_secondary: Mutex::new(None),
        worker_running: AtomicBool::new(false),
        removed: AtomicBool::new(false),
        config_version: AtomicU64::new(1),
    });

    if let Ok(mut map) = STAGE_SLOTS.lock() {
        map.insert(slot_id, rt.clone());
    }

    // Capture one initial preview frame so FOH sees the live thumbnail immediately
    capture_single_preview_for_runtime(&rt);
    if rt.subscriber_count.load(Ordering::Relaxed) > 0 && !new_slot.primary_source_id.is_empty() {
        ensure_slot_worker_running(rt.clone());
    }
    let final_state = rt.slot.lock().map(|s| s.clone()).unwrap_or(new_slot);
    final_state
}

pub fn remove_stage_slot(slot_id: &str) -> bool {
    if let Ok(mut c_map) = CLIENT_SLOT_MAP.lock() {
        c_map.retain(|_, v| v != slot_id);
    }
    if let Ok(mut t_map) = LAST_ALLOCATED_SLOT_TIME.lock() {
        t_map.remove(slot_id);
    }
    let removed_rt = STAGE_SLOTS
        .lock()
        .ok()
        .and_then(|mut map| map.remove(slot_id));

    if let Some(rt) = removed_rt {
        rt.removed.store(true, Ordering::SeqCst);
        let _ = rt.tx.send(StageBroadcastPacket::JsonText(
            serde_json::json!({ "type": "slot_removed", "slot_id": slot_id }).to_string(),
        ));
        return true;
    }
    false
}

pub fn set_slot_freeze(slot_id: &str, frozen: bool) -> Option<StageLinkSlot> {
    let rt = get_slot_runtime(slot_id)?;
    let snap = {
        let mut slot = rt.slot.lock().ok()?;
        slot.is_frozen = frozen;
        slot.clone()
    };
    broadcast_slot_state(&rt, &snap);
    Some(snap)
}

pub fn set_slot_blackout(slot_id: &str, blackout: bool) -> Option<StageLinkSlot> {
    let rt = get_slot_runtime(slot_id)?;
    let snap = {
        let mut slot = rt.slot.lock().ok()?;
        slot.is_blackout = blackout;
        slot.clone()
    };
    broadcast_slot_state(&rt, &snap);
    Some(snap)
}

pub fn trigger_slot_flash(slot_id: &str) -> Option<StageLinkSlot> {
    let rt = get_slot_runtime(slot_id)?;
    let snap = {
        let mut slot = rt.slot.lock().ok()?;
        slot.is_flashing = true;
        slot.clone()
    };
    broadcast_slot_state(&rt, &snap);

    let rt_clone = rt.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(tokio::time::Duration::from_secs(5)).await;
        let cleared = {
            if let Ok(mut slot) = rt_clone.slot.lock() {
                slot.is_flashing = false;
                Some(slot.clone())
            } else {
                None
            }
        };
        if let Some(s) = cleared {
            broadcast_slot_state(&rt_clone, &s);
        }
    });

    Some(snap)
}

pub fn send_stage_whisper(
    slot_id: &str,
    message: String,
    tone: String,
    duration_seconds: Option<u32>,
) -> Option<StageLinkSlot> {
    let rt = get_slot_runtime(slot_id)?;
    let trimmed = message.trim().to_string();
    if trimmed.is_empty() {
        return clear_stage_whisper(slot_id);
    }

    let now = now_epoch_ms();
    let expires_at_ms = duration_seconds
        .filter(|&d| d > 0)
        .map(|d| now + (d as u64) * 1000);

    let whisper_id = format!("w-{now}");
    let whisper = StageWhisperPayload {
        id: whisper_id.clone(),
        message: trimmed,
        tone: match tone.to_uppercase().as_str() {
            "CRITICAL" | "ERROR" => "CRITICAL".to_string(),
            "WARN" | "AMBER" => "WARN".to_string(),
            _ => "INFO".to_string(),
        },
        created_at_ms: now,
        expires_at_ms,
    };

    let snap = {
        let mut slot = rt.slot.lock().ok()?;
        slot.active_whisper = Some(whisper);
        slot.clone()
    };
    broadcast_slot_state(&rt, &snap);

    if let Some(secs) = duration_seconds.filter(|&d| d > 0) {
        let rt_clone = rt.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(tokio::time::Duration::from_secs(secs as u64)).await;
            let cleared = {
                if let Ok(mut slot) = rt_clone.slot.lock() {
                    if slot
                        .active_whisper
                        .as_ref()
                        .map(|w| w.id == whisper_id)
                        .unwrap_or(false)
                    {
                        slot.active_whisper = None;
                        Some(slot.clone())
                    } else {
                        None
                    }
                } else {
                    None
                }
            };
            if let Some(s) = cleared {
                broadcast_slot_state(&rt_clone, &s);
            }
        });
    }

    Some(snap)
}

pub fn clear_stage_whisper(slot_id: &str) -> Option<StageLinkSlot> {
    let rt = get_slot_runtime(slot_id)?;
    let snap = {
        let mut slot = rt.slot.lock().ok()?;
        slot.active_whisper = None;
        slot.clone()
    };
    broadcast_slot_state(&rt, &snap);
    Some(snap)
}

pub fn broadcast_stage_whisper(
    message: String,
    tone: String,
    duration_seconds: Option<u32>,
) -> Vec<StageLinkSlot> {
    let ids: Vec<String> = STAGE_SLOTS
        .lock()
        .map(|m| m.keys().cloned().collect())
        .unwrap_or_default();

    let mut updated = Vec::with_capacity(ids.len());
    for id in ids {
        if let Some(slot) = send_stage_whisper(&id, message.clone(), tone.clone(), duration_seconds) {
            updated.push(slot);
        }
    }
    updated
}

pub fn clear_all_stage_whispers() -> Vec<StageLinkSlot> {
    let ids: Vec<String> = STAGE_SLOTS
        .lock()
        .map(|m| m.keys().cloned().collect())
        .unwrap_or_default();

    let mut updated = Vec::with_capacity(ids.len());
    for id in ids {
        if let Some(slot) = clear_stage_whisper(&id) {
            updated.push(slot);
        }
    }
    updated
}

pub fn record_receiver_telemetry_for_runtime(
    rt: &Arc<SlotRuntime>,
    glass_ms: u32,
    rx_fps: u32,
    transport: &str,
) {
    if let Ok(mut slot) = rt.slot.lock() {
        slot.glass_latency_ms = glass_ms.min(9999);
        slot.rx_fps = rx_fps.min(240);
        let clean_t = match transport.trim().to_uppercase().as_str() {
            "WEBRTC_H264" => "WEBRTC_H264",
            "WS_CANVAS" => "WS_CANVAS",
            _ => "WS_CANVAS",
        };
        slot.active_transport = clean_t.to_string();
    }
}

pub fn record_receiver_telemetry(slot_id: &str, glass_ms: u32, rx_fps: u32, transport: &str) {
    if let Some(rt) = get_slot_runtime(slot_id) {
        record_receiver_telemetry_for_runtime(&rt, glass_ms, rx_fps, transport);
    }
}

pub fn broadcast_slot_state(rt: &Arc<SlotRuntime>, slot: &StageLinkSlot) {
    let mut public_slot = slot.clone();
    public_slot.preview_data_url = None;
    let payload = serde_json::json!({
        "type": "slot_state",
        "slot": public_slot,
    });
    let _ = rt.tx.send(StageBroadcastPacket::JsonText(payload.to_string()));
}

fn capture_any_source_raw_bgra(
    source_spec: &str,
    default_mode: &str,
    max_width: u32,
    prev_checksum: Option<u64>,
    displays_cache: &[NativeDisplayInfo],
    dxgi: Option<&mut DxgiMonitorCapturer>,
) -> RawCaptureOutcome {
    let (kind, raw_id) = if let Some(rest) = source_spec.strip_prefix("W:") {
        ("WINDOW", rest)
    } else if let Some(rest) = source_spec.strip_prefix("D:") {
        ("DISPLAY", rest)
    } else if default_mode == "DISPLAY" {
        ("DISPLAY", source_spec)
    } else {
        ("WINDOW", source_spec)
    };

    if kind == "DISPLAY" {
        if raw_id == "display-virtual-stage" || raw_id == "virtual-stage" {
            let all_windows = list_capturable_windows(Some(displays_cache.to_vec()));
            if let Some(target_win) = all_windows.iter().find(|w| {
                w.title.contains("Xteon Virtual Extended") || w.title.contains("Virtual Stage")
            }) {
                let outcome = capture_window_raw_bgra(&target_win.hwnd_id, max_width, prev_checksum);
                if matches!(outcome, RawCaptureOutcome::Frame(_) | RawCaptureOutcome::Unchanged { .. }) {
                    return outcome;
                }
            }
        }

        let disp = displays_cache
            .iter()
            .find(|d| d.id == raw_id || d.os_index.to_string() == raw_id)
            .or_else(|| displays_cache.first());

        if let Some(d) = disp {
            if let Some(ref b) = d.bounds {
                // Tier 2 GPU Path: 1-3ms DXGI Desktop Duplication on Windows with zero-copy change detection
                if let Some(capturer) = dxgi {
                    if let Some(gpu_outcome) = capturer.capture_display(
                        b.x,
                        b.y,
                        b.width,
                        b.height,
                        max_width,
                        prev_checksum,
                    ) {
                        return gpu_outcome;
                    }
                }
                // Seamless fallback to fast GDI BitBlt capture (also handles HDR/headless/non-Windows)
                return capture_screen_gdi_raw_bgra(
                    b.x,
                    b.y,
                    b.width,
                    b.height,
                    max_width,
                    true,
                    prev_checksum,
                );
            }
        }
        return RawCaptureOutcome::NotFound;
    }

    capture_window_raw_bgra(raw_id, max_width, prev_checksum)
}

pub fn capture_single_preview_for_runtime(rt: &Arc<SlotRuntime>) {
    let (source_mode, prim_id, max_w, qual, is_frozen, is_blackout) = {
        let Ok(slot) = rt.slot.lock() else { return };
        (
            slot.source_mode.clone(),
            slot.primary_source_id.clone(),
            slot.max_width,
            slot.jpeg_quality,
            slot.is_frozen,
            slot.is_blackout,
        )
    };

    if is_frozen || is_blackout || prim_id.is_empty() {
        return;
    }

    let displays = enumerate_real_displays_fallback();
    let cap_start = Instant::now();
    let capture_epoch = now_epoch_ms();
    let outcome = capture_any_source_raw_bgra(&prim_id, &source_mode, max_w, None, &displays, None);
    let cap_ms = cap_start.elapsed().as_millis() as u32;

    match outcome {
        RawCaptureOutcome::Frame(raw) => {
            let enc_start = Instant::now();
            let Some(jpeg_bytes) = encode_bgra_to_jpeg(&raw.bgra, raw.width, raw.height, qual) else {
                return;
            };
            let enc_ms = enc_start.elapsed().as_millis() as u32;
            let b64 = BASE64_STANDARD.encode(&jpeg_bytes);
            let data_url = format!("data:image/jpeg;base64,{b64}");

            let host_ms = (cap_ms.saturating_add(enc_ms)).min(u16::MAX as u32) as u16;
            let arc_pkt = Arc::new(pack_timestamped_jpeg_frame(capture_epoch, host_ms, &jpeg_bytes));
            if let Ok(mut last_p) = rt.last_frame_primary.lock() {
                *last_p = Some(arc_pkt.clone());
            }
            let _ = rt.frame_tx.send(Some(arc_pkt));

            if let Ok(mut slot) = rt.slot.lock() {
                slot.last_frame_kb = ((jpeg_bytes.len() + 1023) / 1024) as u32;
                slot.capture_ms = cap_ms;
                slot.encode_ms = enc_ms;
                slot.capture_engine = raw.capture_engine.to_string();
                slot.output_width = raw.width;
                slot.output_height = raw.height;
                slot.preview_data_url = Some(data_url);
                slot.source_minimized = false;
                slot.source_missing = false;
            }
        }
        RawCaptureOutcome::Minimized => {
            if let Ok(mut slot) = rt.slot.lock() {
                slot.source_minimized = true;
                slot.source_missing = false;
            }
        }
        RawCaptureOutcome::NotFound => {
            if let Ok(mut slot) = rt.slot.lock() {
                slot.source_missing = true;
            }
        }
        RawCaptureOutcome::Unchanged { .. } => {}
    }
}

pub fn refresh_all_slot_previews() -> Vec<StageLinkSlot> {
    let runtimes: Vec<Arc<SlotRuntime>> = STAGE_SLOTS
        .lock()
        .map(|m| m.values().cloned().collect())
        .unwrap_or_default();

    for rt in &runtimes {
        // Only run manual preview capture if background streaming worker isn't already actively capturing
        if rt.subscriber_count.load(Ordering::Relaxed) == 0
            && rt.preview_observer_count.load(Ordering::Relaxed) == 0
        {
            capture_single_preview_for_runtime(rt);
        }
    }

    list_stage_slots(true)
}

struct SlotCapturePipeline {
    dxgi: DxgiMonitorCapturer,
    h264: H264StreamEncoder,
    last_raw: Option<RawBgraFrame>,
}

struct TickPipelineOutput {
    outcome_kind: TickOutcomeKind,
    capture_ms: u32,
    encode_ms: u32,
    capture_engine: &'static str,
    width: u32,
    height: u32,
    checksum: u64,
    frame_kb: u32,
    ws_packet: Option<Arc<Vec<u8>>>,
    h264_frame: Option<Arc<EncodedH264Frame>>,
    preview_data_url: Option<String>,
}

enum TickOutcomeKind {
    Frame,
    Unchanged,
    Minimized,
    NotFound,
}

struct WorkerRunningGuard {
    rt: Arc<SlotRuntime>,
    armed: bool,
}
impl WorkerRunningGuard {
    fn new(rt: Arc<SlotRuntime>) -> Self {
        Self { rt, armed: true }
    }
    fn disarm(&mut self) {
        self.armed = false;
    }
}
impl Drop for WorkerRunningGuard {
    fn drop(&mut self) {
        if self.armed {
            self.rt.worker_running.store(false, Ordering::SeqCst);
        }
    }
}

pub fn ensure_slot_worker_running(rt: Arc<SlotRuntime>) {
    if rt
        .worker_running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    tokio::spawn(async move {
        // M5 FIX: Guarantee worker_running is cleared even if a panic unwinds the worker task
        let mut run_guard = WorkerRunningGuard::new(rt.clone());
        let pipeline = Arc::new(Mutex::new(SlotCapturePipeline {
            dxgi: DxgiMonitorCapturer::new(),
            h264: H264StreamEncoder::new(),
            last_raw: None,
        }));

        let mut prev_checksum_a: Option<u64> = None;
        let mut frames_sent_window: u32 = 0;
        let mut window_start_ms = now_epoch_ms();
        let mut displays_cache = enumerate_real_displays_fallback();
        let mut last_disp_refresh_ms = window_start_ms;
        let mut prev_minimized = false;
        let mut prev_missing = false;
        let mut last_forced_keyframe_ms = window_start_ms;
        let mut last_preview_encode_ms: u64 = 0;
        let mut last_foh_ws_ms: u64 = 0;
        let mut last_auto_restore_ms: u64 = 0;
        let mut last_reattach_scan_ms: u64 = 0;
        let mut seen_config_ver: u64 = rt.config_version.load(Ordering::Relaxed);

        loop {
            let tick_start = Instant::now();

            if rt.removed.load(Ordering::SeqCst)
                || (rt.subscriber_count.load(Ordering::SeqCst) == 0
                    && rt.webrtc_peer_count.load(Ordering::SeqCst) == 0
                    && rt.preview_observer_count.load(Ordering::SeqCst) == 0)
            {
                {
                    let mut s = rt.slot.lock().unwrap_or_else(|e| e.into_inner());
                    s.live_fps = 0;
                    s.rx_fps = 0;
                    s.glass_latency_ms = 0;
                    s.active_transport = "STANDBY".to_string();
                    s.connected_clients = rt.subscriber_count.load(Ordering::SeqCst);
                    s.webrtc_peers = rt.webrtc_peer_count.load(Ordering::SeqCst);
                }
                rt.worker_running.store(false, Ordering::SeqCst);
                run_guard.disarm();
                // H9 FIX: Use SeqCst loads after SeqCst store to prevent ARM64 reordering race
                if !rt.removed.load(Ordering::SeqCst)
                    && (rt.subscriber_count.load(Ordering::SeqCst) > 0
                        || rt.webrtc_peer_count.load(Ordering::SeqCst) > 0
                        || rt.preview_observer_count.load(Ordering::SeqCst) > 0)
                {
                    ensure_slot_worker_running(rt);
                }
                break;
            }

            let cur_cfg_ver = rt.config_version.load(Ordering::Relaxed);
            if cur_cfg_ver != seen_config_ver {
                seen_config_ver = cur_cfg_ver;
                prev_checksum_a = None;
                last_preview_encode_ms = 0;
                last_foh_ws_ms = 0;
                if let Ok(mut p) = pipeline.lock() {
                    p.dxgi.reset();
                    p.last_raw = None;
                }
            }

            let (source_mode, prim_id, prim_label, prim_proc, target_fps, max_w, qual, is_frozen, is_blackout, auto_keep_alive) = {
                let s = rt.slot.lock().unwrap_or_else(|e| e.into_inner());
                (
                    s.source_mode.clone(),
                    s.primary_source_id.clone(),
                    s.primary_source_label.clone(),
                    s.primary_source_process.clone(),
                    s.target_fps.clamp(5, 60),
                    s.max_width.clamp(640, 1920),
                    s.jpeg_quality,
                    s.is_frozen,
                    s.is_blackout,
                    s.auto_keep_alive,
                )
            };

            let frame_interval_us = (1_000_000u64 / target_fps as u64).max(16_666);

            if is_frozen || is_blackout || prim_id.is_empty() {
                prev_checksum_a = None;
                tokio::time::sleep(Duration::from_millis(120)).await;
                continue;
            }

            let now = now_epoch_ms();
            if now.saturating_sub(last_disp_refresh_ms) > 3000 {
                displays_cache = enumerate_real_displays_fallback();
                last_disp_refresh_ms = now;
            }

            let has_webrtc = rt.webrtc_peer_count.load(Ordering::Relaxed) > 0;
            let has_remote_ws = rt.ws_canvas_consumer_count.load(Ordering::Relaxed) > 0
                || (!has_webrtc && rt.subscriber_count.load(Ordering::Relaxed) > 0);
            let has_foh_preview = rt.preview_observer_count.load(Ordering::Relaxed) > 0;
            let force_kf = rt.force_keyframe.swap(false, Ordering::SeqCst);
            let force_ws = rt.force_ws_frame.swap(false, Ordering::SeqCst);

            // M2 FIX: When 1080p WebRTC H.264 is active and ONLY FOH local inspector is watching WS,
            // throttle FOH preview JPEG to ~15 FPS @ <=640px so stage WebRTC H.264 pacing never contends!
            let foh_throttled_mode = has_webrtc && !has_remote_ws && has_foh_preview;
            let foh_ws_due = if foh_throttled_mode {
                force_ws || now.saturating_sub(last_foh_ws_ms) >= 66
            } else {
                has_foh_preview
            };
            if foh_ws_due && has_foh_preview {
                last_foh_ws_ms = now;
            }
            let need_ws_jpeg = has_remote_ws || foh_ws_due;

            // Forced keyframe heartbeat keeps both WebRTC decoders & static canvas receivers crisp
            let heartbeat_interval = if has_webrtc { 1000 } else { 1500 };
            let is_heartbeat =
                force_kf || force_ws || now.saturating_sub(last_forced_keyframe_ms) >= heartbeat_interval;
            if is_heartbeat {
                last_forced_keyframe_ms = now;
            }
            let request_idr = force_kf || is_heartbeat;

            let need_preview = now.saturating_sub(last_preview_encode_ms) >= 450;
            if need_preview {
                last_preview_encode_ms = now;
            }

            let disp_clone = displays_cache.clone();
            let mode_clone = source_mode.clone();
            let prim_clone = prim_id.clone();
            let prev_a = if is_heartbeat { None } else { prev_checksum_a };
            let pipe_clone = pipeline.clone();

            let tick_res = tokio::task::spawn_blocking(move || {
                let mut pipe = match pipe_clone.lock() {
                    Ok(g) => g,
                    Err(e) => e.into_inner(),
                };
                let cap_epoch = now_epoch_ms();
                let cap_start = Instant::now();
                let raw_out = capture_any_source_raw_bgra(
                    &prim_clone,
                    &mode_clone,
                    max_w,
                    prev_a,
                    &disp_clone,
                    Some(&mut pipe.dxgi),
                );
                let cap_ms = cap_start.elapsed().as_millis() as u32;

                match raw_out {
                    RawCaptureOutcome::Frame(raw) => {
                        let width = raw.width;
                        let height = raw.height;
                        let checksum = raw.checksum;
                        let capture_engine = raw.capture_engine;

                        let mut enc_ms = 0u32;
                        let mut frame_kb = 0u32;

                        // 1. Ultra-low-latency OpenH264 encode (only when WebRTC peer(s) attached!)
                        let h264_frame = if has_webrtc {
                            pipe.h264
                                .encode_bgra(&raw.bgra, width, height, target_fps, cap_epoch, request_idr)
                                .map(|f| {
                                    enc_ms = enc_ms.max(f.encode_ms);
                                    frame_kb = ((f.nal_annex_b.len() + 1023) / 1024) as u32;
                                    Arc::new(f)
                                })
                        } else {
                            None
                        };

                        // 2. Direct-Canvas WS SIMD JPEG (skipped at 60 FPS when all remote peers are on WebRTC;
                        //    lightweight <=640px @ ~15 FPS when only local FOH inspector is observing!)
                        let mut ws_packet = None;
                        let mut preview_data_url = None;
                        if need_ws_jpeg || need_preview {
                            let j_start = Instant::now();
                            let jpeg_opt = if foh_throttled_mode && !has_remote_ws {
                                if let Some((small_bgra, sw, sh)) =
                                    normalize_bgra_for_streaming(&raw.bgra, width, height, 640)
                                {
                                    encode_bgra_to_jpeg(&small_bgra, sw, sh, 68)
                                } else {
                                    encode_bgra_to_jpeg(&raw.bgra, width, height, 68)
                                }
                            } else {
                                encode_bgra_to_jpeg(&raw.bgra, width, height, qual)
                            };
                            if let Some(jpeg_bytes) = jpeg_opt {
                                let j_ms = j_start.elapsed().as_millis() as u32;
                                if !has_webrtc {
                                    enc_ms = j_ms;
                                    frame_kb = ((jpeg_bytes.len() + 1023) / 1024) as u32;
                                }
                                if need_preview {
                                    let b64 = BASE64_STANDARD.encode(&jpeg_bytes);
                                    preview_data_url = Some(format!("data:image/jpeg;base64,{b64}"));
                                }
                                if need_ws_jpeg {
                                    let host_ms = (cap_ms.saturating_add(j_ms)).min(u16::MAX as u32) as u16;
                                    ws_packet = Some(Arc::new(pack_timestamped_jpeg_frame(
                                        cap_epoch,
                                        host_ms,
                                        &jpeg_bytes,
                                    )));
                                }
                            }
                        }

                        pipe.last_raw = Some(raw);

                        TickPipelineOutput {
                            outcome_kind: TickOutcomeKind::Frame,
                            capture_ms: cap_ms,
                            encode_ms: enc_ms,
                            capture_engine,
                            width,
                            height,
                            checksum,
                            frame_kb,
                            ws_packet,
                            h264_frame,
                            preview_data_url,
                        }
                    }
                    RawCaptureOutcome::Unchanged { checksum, capture_engine } => {
                        // If a newly joined WebRTC peer or PLI requested a keyframe on a static screen,
                        // re-encode our cached raw BGRA frame immediately as an IDR keyframe!
                        let mut h264_frame = None;
                        let mut enc_ms = 0u32;
                        let mut frame_kb = 0u32;
                        let mut width = 0u32;
                        let mut height = 0u32;
                        if has_webrtc && force_kf {
                            if let Some(cached) = pipe.last_raw.clone() {
                                width = cached.width;
                                height = cached.height;
                                h264_frame = pipe
                                    .h264
                                    .encode_bgra(&cached.bgra, width, height, target_fps, cap_epoch, true)
                                    .map(|f| {
                                        enc_ms = f.encode_ms;
                                        frame_kb = ((f.nal_annex_b.len() + 1023) / 1024) as u32;
                                        Arc::new(f)
                                    });
                            }
                        }
                        TickPipelineOutput {
                            outcome_kind: if h264_frame.is_some() {
                                TickOutcomeKind::Frame
                            } else {
                                TickOutcomeKind::Unchanged
                            },
                            capture_ms: cap_ms,
                            encode_ms: enc_ms,
                            capture_engine,
                            width,
                            height,
                            checksum,
                            frame_kb,
                            ws_packet: None,
                            h264_frame,
                            preview_data_url: None,
                        }
                    }
                    RawCaptureOutcome::Minimized => TickPipelineOutput {
                        outcome_kind: TickOutcomeKind::Minimized,
                        capture_ms: cap_ms,
                        encode_ms: 0,
                        capture_engine: "STANDBY",
                        width: 0,
                        height: 0,
                        checksum: 0,
                        frame_kb: 0,
                        ws_packet: None,
                        h264_frame: None,
                        preview_data_url: None,
                    },
                    RawCaptureOutcome::NotFound => TickPipelineOutput {
                        outcome_kind: TickOutcomeKind::NotFound,
                        capture_ms: cap_ms,
                        encode_ms: 0,
                        capture_engine: "STANDBY",
                        width: 0,
                        height: 0,
                        checksum: 0,
                        frame_kb: 0,
                        ws_packet: None,
                        h264_frame: None,
                        preview_data_url: None,
                    },
                }
            })
            .await;

            if let Ok(out) = tick_res {
                let mut state_flag_changed = false;

                match out.outcome_kind {
                    TickOutcomeKind::Frame => {
                        prev_checksum_a = Some(out.checksum);
                        frames_sent_window += 1;

                        if let Some(h264) = out.h264_frame {
                            let _ = rt.h264_tx.send(h264);
                        }
                        if let Some(arc_pkt) = out.ws_packet {
                            if let Ok(mut lp) = rt.last_frame_primary.lock() {
                                *lp = Some(arc_pkt.clone());
                            }
                            let _ = rt.frame_tx.send(Some(arc_pkt));
                        }

                        if let Ok(mut s) = rt.slot.lock() {
                            if out.frame_kb > 0 {
                                s.last_frame_kb = out.frame_kb;
                            }
                            s.capture_ms = out.capture_ms;
                            s.encode_ms = out.encode_ms;
                            s.capture_engine = out.capture_engine.to_string();
                            if out.width > 0 && out.height > 0 {
                                s.output_width = out.width;
                                s.output_height = out.height;
                            }
                            s.connected_clients = rt.subscriber_count.load(Ordering::Relaxed);
                            s.webrtc_peers = rt.webrtc_peer_count.load(Ordering::Relaxed);
                            if s.connected_clients == 0 && s.webrtc_peers == 0 {
                                // H6 FIX: Never show stale remote receiver telemetry when only FOH preview is observing
                                s.active_transport = "STANDBY".to_string();
                                s.rx_fps = 0;
                                s.glass_latency_ms = 0;
                            } else if s.webrtc_peers > 0 && s.active_transport == "STANDBY" {
                                s.active_transport = "WEBRTC_H264".to_string();
                            } else if s.connected_clients > 0 && s.active_transport == "STANDBY" {
                                s.active_transport = "WS_CANVAS".to_string();
                            }
                            if let Some(preview_url) = out.preview_data_url {
                                s.preview_data_url = Some(preview_url);
                            }
                            if s.source_minimized || s.source_missing {
                                s.source_minimized = false;
                                s.source_missing = false;
                                state_flag_changed = true;
                            }
                        }
                        prev_minimized = false;
                        prev_missing = false;
                    }
                    TickOutcomeKind::Unchanged => {
                        prev_checksum_a = Some(out.checksum);
                        if prev_minimized || prev_missing {
                            if let Ok(mut s) = rt.slot.lock() {
                                s.source_minimized = false;
                                s.source_missing = false;
                                state_flag_changed = true;
                            }
                            prev_minimized = false;
                            prev_missing = false;
                        }
                    }
                    TickOutcomeKind::Minimized => {
                        let raw_hwnd = prim_id.strip_prefix("W:").unwrap_or(&prim_id).to_string();
                        if auto_keep_alive
                            && (source_mode == "WINDOW" || prim_id.starts_with("W:"))
                            && now.saturating_sub(last_auto_restore_ms) >= 2500
                        {
                            last_auto_restore_ms = now;
                            let _ = tokio::task::spawn_blocking(move || restore_window_behind(&raw_hwnd)).await;
                        }

                        if !prev_minimized {
                            prev_minimized = true;
                            if let Ok(mut s) = rt.slot.lock() {
                                s.source_minimized = true;
                                s.source_missing = false;
                                state_flag_changed = true;
                            }
                        }
                    }
                    TickOutcomeKind::NotFound => {
                        if (source_mode == "WINDOW" || prim_id.starts_with("W:"))
                            && !prim_label.is_empty()
                            && now.saturating_sub(last_reattach_scan_ms) >= 1500
                        {
                            last_reattach_scan_ms = now;
                            let proc_hint = prim_proc.clone();
                            let label_hint = prim_label.clone();
                            let disp_for_scan = displays_cache.clone();

                            let reattached = tokio::task::spawn_blocking(move || {
                                let wins = list_capturable_windows(Some(disp_for_scan));
                                if let Some(ref p) = proc_hint {
                                    if let Some(w) = wins.iter().find(|w| {
                                        !w.is_xteon_self
                                            && w.process_name.eq_ignore_ascii_case(p)
                                            && w.title.eq_ignore_ascii_case(&label_hint)
                                    }) {
                                        return Some((w.hwnd_id.clone(), w.title.clone(), w.process_name.clone()));
                                    }
                                }
                                if let Some(ref p) = proc_hint {
                                    let p_lower = p.to_lowercase();
                                    let is_generic_browser = p_lower.contains("chrome")
                                        || p_lower.contains("msedge")
                                        || p_lower.contains("firefox");
                                    if !is_generic_browser {
                                        if let Some(w) = wins.iter().find(|w| {
                                            !w.is_xteon_self && w.process_name.eq_ignore_ascii_case(p)
                                        }) {
                                            return Some((w.hwnd_id.clone(), w.title.clone(), w.process_name.clone()));
                                        }
                                    }
                                }
                                let needle = label_hint.to_lowercase();
                                wins.into_iter()
                                    .find(|w| !w.is_xteon_self && w.title.to_lowercase().contains(&needle))
                                    .map(|w| (w.hwnd_id, w.title, w.process_name))
                            })
                            .await
                            .ok()
                            .flatten();

                            if let Some((new_hwnd, new_title, new_proc)) = reattached {
                                if let Ok(mut s) = rt.slot.lock() {
                                    s.primary_source_id = format!("W:{}", new_hwnd);
                                    s.primary_source_label = new_title;
                                    s.primary_source_process = Some(new_proc);
                                    s.source_missing = false;
                                    s.source_minimized = false;
                                    state_flag_changed = true;
                                }
                                prev_missing = false;
                                prev_minimized = false;
                                prev_checksum_a = None;
                            }
                        }

                        if !prev_missing {
                            prev_missing = true;
                            if let Ok(mut s) = rt.slot.lock() {
                                if s.source_missing || !state_flag_changed {
                                    s.source_missing = true;
                                    state_flag_changed = true;
                                }
                            }
                        }
                    }
                }

                let elapsed = now_epoch_ms().saturating_sub(window_start_ms);
                if elapsed >= 1000 {
                    let measured_fps =
                        ((frames_sent_window as u64 * 1000) / elapsed.max(1)) as u32;
                    if let Ok(mut s) = rt.slot.lock() {
                        s.live_fps = measured_fps;
                        s.connected_clients = rt.subscriber_count.load(Ordering::Relaxed);
                        s.webrtc_peers = rt.webrtc_peer_count.load(Ordering::Relaxed);
                    }
                    frames_sent_window = 0;
                    window_start_ms = now_epoch_ms();
                }

                if state_flag_changed {
                    let snap = rt.slot.lock().ok().map(|s| s.clone());
                    if let Some(s) = snap {
                        broadcast_slot_state(&rt, &s);
                    }
                }
            }

            // Fixed-cadence microsecond pacing: subtract capture/encode work time so 30/60 FPS stays exact & low-latency
            let target_dur = Duration::from_micros(frame_interval_us);
            let spent = tick_start.elapsed();
            if spent < target_dur {
                tokio::time::sleep(target_dur - spent).await;
            } else {
                tokio::task::yield_now().await;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_timestamped_frame_packet_header() {
        let ts: u64 = 1_735_689_600_123;
        let host_ms: u16 = 14;
        let payload = [0xFFu8, 0xD8, 0xFF, 0xE0, 0x01, 0x02];
        let pkt = pack_timestamped_jpeg_frame(ts, host_ms, &payload);
        assert_eq!(pkt.len(), 11 + payload.len());
        assert_eq!(pkt[0], 0x11);
        let parsed_ts = u64::from_be_bytes(pkt[1..9].try_into().unwrap());
        let parsed_host = u16::from_be_bytes(pkt[9..11].try_into().unwrap());
        assert_eq!(parsed_ts, ts);
        assert_eq!(parsed_host, host_ms);
        assert_eq!(&pkt[11..], &payload);
        assert_eq!(normalize_transport_mode(Some("webrtc")), "WEBRTC");
        assert_eq!(normalize_transport_mode(Some("canvas_ws")), "CANVAS_WS");
        assert_eq!(normalize_transport_mode(None), "AUTO");
    }
}
