use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, Path, Query, State,
    },
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse, Json, Redirect},
    routing::{delete, get, post},
    Router,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use tower_http::cors::{Any, CorsLayer};

use crate::display::window_manager::{
    list_capturable_windows, recall_stray_windows_to_primary, restore_window_behind,
    route_window_to_display,
};
use super::network::{get_preferred_lan_ip, list_network_interfaces, NetworkAdapterInfo};
use super::stagelink::{
    allocate_slot_for_client, allocate_slot_for_new_client, broadcast_stage_whisper, clear_all_stage_whispers,
    clear_stage_whisper, ensure_default_slot_exists, ensure_slot_worker_running,
    get_security_config, get_slot_runtime, get_total_live_client_count, list_stage_slots,
    now_epoch_ms, record_companion_heartbeat, record_receiver_telemetry_for_runtime,
    remove_stage_slot, send_stage_whisper, set_slot_blackout, set_slot_freeze, trigger_slot_flash,
    upsert_stage_slot, verify_access_key_or_pin, CreateOrUpdateSlotInput, SlotRuntime,
    StageBroadcastPacket,
};
use super::webrtc_h264::{
    accept_answer_and_spawn_peer, create_server_offer, WebRtcPendingPeer,
};
use super::web_views::{render_companion_director_html, render_screen_tester_html, render_stage_receiver_html};

static SERVER_BOUND_OK: AtomicBool = AtomicBool::new(false);

fn default_companion_port() -> u16 {
    8766
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompanionServerStatus {
    pub is_running: bool,
    pub port: u16,
    #[serde(default = "default_companion_port")]
    pub companion_port: u16,
    pub host: String,
    pub interfaces: Vec<NetworkAdapterInfo>,
    pub active_pin: String,
    pub session_token: String,
    pub pin_lock_enabled: bool,
    pub client_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompanionDisplayPayload {
    pub id: String,
    pub os_index: u32,
    pub name: String,
    pub custom_alias: String,
    pub stage_zone: String,
    pub port_type: String,
    pub width: u32,
    pub height: u32,
    pub refresh_rate_hz: u32,
    pub is_primary: bool,
    pub is_frozen: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bounds_x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bounds_y: Option<i32>,
}

static SYNCED_DISPLAYS: LazyLock<Mutex<Vec<CompanionDisplayPayload>>> =
    LazyLock::new(|| Mutex::new(Vec::new()));

pub fn update_synced_displays(displays: Vec<CompanionDisplayPayload>) {
    if let Ok(mut lock) = SYNCED_DISPLAYS.lock() {
        *lock = displays;
    }
}

pub fn get_synced_displays() -> Vec<CompanionDisplayPayload> {
    if let Ok(lock) = SYNCED_DISPLAYS.lock() {
        if !lock.is_empty() {
            return lock.clone();
        }
    }
    let raw = crate::display::windows_capture::enumerate_real_windows_displays();
    raw.into_iter()
        .enumerate()
        .map(|(idx, d)| {
            let (bx, by) = if let Some(ref b) = d.bounds {
                (Some(b.x), Some(b.y))
            } else {
                (None, None)
            };
            CompanionDisplayPayload {
                id: d.id,
                os_index: (idx + 1) as u32,
                name: d.name,
                custom_alias: d.custom_alias,
                stage_zone: d.stage_zone,
                port_type: d.port_type,
                width: d.width,
                height: d.height,
                refresh_rate_hz: d.refresh_rate_hz,
                is_primary: idx == 0,
                is_frozen: false,
                bounds_x: bx,
                bounds_y: by,
            }
        })
        .collect()
}

#[derive(Clone)]
pub struct AppState {
    pub app_handle: Option<tauri::AppHandle>,
}

pub fn get_companion_status() -> CompanionServerStatus {
    let interfaces = list_network_interfaces();
    let host = interfaces
        .first()
        .map(|i| i.ip.clone())
        .unwrap_or_else(get_preferred_lan_ip);
    let sec = get_security_config();

    CompanionServerStatus {
        is_running: SERVER_BOUND_OK.load(Ordering::Relaxed),
        port: 8765,
        companion_port: 8766,
        host,
        interfaces,
        active_pin: sec.active_pin,
        session_token: sec.session_token,
        pin_lock_enabled: sec.pin_lock_enabled,
        client_count: get_total_live_client_count(),
    }
}

pub fn build_companion_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/", get(serve_mobile_ui))
        .route("/stage", get(serve_stage_gateway))
        .route("/stage/join", get(serve_stage_default_ui))
        .route("/stage/:slot_id", get(serve_stage_ui))
        .route("/ws/stage", get(ws_stage_default_handler))
        .route("/ws/stage/:slot_id", get(ws_stage_handler))
        .route("/:slot_id", get(serve_stage_fallback_route))
        .route("/api/status", get(api_status))
        .route("/api/network-interfaces", get(api_network_interfaces))
        .route("/api/auth/check", get(api_auth_check))
        .route("/api/auth/verify", post(api_auth_verify))
        .route("/api/displays", get(api_displays))
        .route("/api/flash/:id", post(api_flash))
        .route("/api/windows", get(api_windows))
        .route("/api/windows/route", post(api_route_window))
        .route("/api/windows/restore", post(api_restore_window))
        .route("/api/windows/recall", post(api_recall_windows))
        .route("/api/stagelink/slots", get(api_list_slots).post(api_upsert_slot))
        .route("/api/stagelink/slots/:id", delete(api_delete_slot))
        .route("/api/stagelink/slots/:id/freeze", post(api_freeze_slot))
        .route("/api/stagelink/slots/:id/blackout", post(api_blackout_slot))
        .route("/api/stagelink/slots/:id/flash", post(api_flash_slot))
        .route("/api/stagelink/slots/:id/whisper", post(api_whisper_slot))
        .route(
            "/api/stagelink/slots/:id/whisper/clear",
            post(api_clear_whisper_slot),
        )
        .route("/api/stagelink/whisper/broadcast", post(api_broadcast_whisper))
        .route("/api/stagelink/whisper/clear_all", post(api_clear_all_whispers))
        .layer(cors)
        .with_state(state)
}

pub fn build_screen_tester_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/", get(serve_screen_tester_ui))
        .route("/api/status", get(api_tester_status))
        .route("/api/displays", get(api_displays_tester))
        .route("/api/flash/:id", post(api_flash_tester))
        .layer(cors)
        .with_state(state)
}

async fn serve_screen_tester_ui() -> Html<&'static str> {
    Html(render_screen_tester_html())
}

async fn api_tester_status() -> impl IntoResponse {
    Json(serde_json::json!({
        "status": "online",
        "service": "Xteon Mobile Companion (Screen Tester)",
        "port": 8766
    }))
}

async fn api_displays_tester() -> impl IntoResponse {
    let displays = get_synced_displays();
    Json(displays)
}

async fn api_flash_tester(
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> impl IntoResponse {
    println!("⚡ [Mobile Screen Tester 8766] Flashing display: {}", id);
    if let Some(ref app_handle) = state.app_handle {
        let displays = get_synced_displays();
        if let Some(target) = displays.iter().find(|d| d.id == id || d.os_index.to_string() == id) {
            let bx = target.bounds_x.unwrap_or(0);
            let by = target.bounds_y.unwrap_or(0);
            let display_title = format!("{} ({}x{})", target.custom_alias, target.width, target.height);
            let _ = crate::trigger_flash_native(
                app_handle.clone(),
                display_title,
                bx,
                by,
                target.width,
                target.height,
            );
        }
    }
    (StatusCode::OK, format!("Flashed {}", id))
}

pub async fn start_companion_server_with_handle(app_handle: tauri::AppHandle) {
    let stage_port = 8765;
    let tester_port = 8766;
    let state = AppState {
        app_handle: Some(app_handle),
    };

    // 1. Spawn Dedicated Screen Tester on Port 8766 (No PIN, pure display testing)
    let tester_state = state.clone();
    tokio::spawn(async move {
        let tester_app = build_screen_tester_router(tester_state);
        let tester_addr = std::net::SocketAddr::from(([0, 0, 0, 0], tester_port));
        if let Ok(listener) = tokio::net::TcpListener::bind(tester_addr).await {
            println!(
                "⚡ [Xteon Screen Tester] Listening on http://{}:{} (Dedicated Walk-the-Room Screen Tester)",
                get_preferred_lan_ip(),
                tester_port
            );
            let _ = axum::serve(listener, tester_app).await;
        } else {
            eprintln!("⚠️ [Xteon Screen Tester] Could not bind port {}", tester_port);
        }
    });

    // 2. StageLink Live Streaming Server on Port 8765
    let app = build_companion_router(state);
    let addr = std::net::SocketAddr::from(([0, 0, 0, 0], stage_port));
    if let Ok(listener) = tokio::net::TcpListener::bind(addr).await {
        SERVER_BOUND_OK.store(true, Ordering::SeqCst);
        println!(
            "🚀 [Xteon StageLink] Live Server listening on http://{}:{}",
            get_preferred_lan_ip(),
            stage_port
        );
        let _ = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        )
        .await;
        SERVER_BOUND_OK.store(false, Ordering::SeqCst);
    }
}

fn check_query_auth(params: &HashMap<String, String>) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    let key = params.get("key").map(|s| s.as_str()).unwrap_or("");
    if verify_access_key_or_pin(key) {
        if let Some(cid) = params.get("cid") {
            record_companion_heartbeat(cid);
        }
        Ok(())
    } else {
        Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "PIN or QR Session Key required" })),
        ))
    }
}

async fn serve_mobile_ui() -> Html<&'static str> {
    Html(render_companion_director_html())
}

fn sanitize_query_token(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(128)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_query_token_blocks_xss_and_crlf() {
        assert_eq!(sanitize_query_token("xt_abc-123"), "xt_abc-123");
        assert_eq!(sanitize_query_token("\";alert(1);//\r\nX-Injected: 1"), "alert1X-Injected1");
        assert_eq!(sanitize_query_token("stage-1\r\nLocation: evil"), "stage-1Locationevil");
    }

    #[test]
    fn test_authorize_foh_preview_requires_loopback_and_session_token() {
        let sec = get_security_config();
        let loopback_v4: std::net::IpAddr = "127.0.0.1".parse().unwrap();
        let loopback_v6: std::net::IpAddr = "::1".parse().unwrap();
        let remote_lan: std::net::IpAddr = "192.168.1.42".parse().unwrap();

        assert!(authorize_foh_preview(loopback_v4, &sec.session_token));
        assert!(authorize_foh_preview(loopback_v6, &sec.session_token));
        assert!(!authorize_foh_preview(remote_lan, &sec.session_token), "Remote LAN must never use foh_preview");
        assert!(!authorize_foh_preview(loopback_v4, &sec.active_pin), "PIN alone must not grant foh_preview");
        assert!(!authorize_foh_preview(loopback_v4, ""), "Empty key must not grant foh_preview");
    }
}

async fn serve_stage_gateway() -> impl IntoResponse {
    // C1 FIX: Zero server-side string interpolation of query params into JS (prevents reflected XSS).
    // Browser JS reads `window.location.search` directly and safely carries `key` forward via URLSearchParams.
    let html = r#"<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Connecting to Xteon Stage...</title>
  <style>
    body { background: #0b0f19; color: #38bdf8; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .spinner { width: 36px; height: 36px; border: 3px solid rgba(56, 189, 248, 0.2); border-top-color: #38bdf8; border-radius: 50%; animation: spin 0.8s linear infinite; margin-bottom: 16px; }
    @keyframes spin { to { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <div class="spinner"></div>
  <div style="font-size:14px;font-weight:700;">Connecting Stage Receiver...</div>
  <script>
    let cid = '';
    try { cid = localStorage.getItem('xteon_stage_cid') || ''; } catch (e) {}
    if (!cid) {
      cid = 'dev-' + Math.random().toString(36).substring(2, 9);
      try { localStorage.setItem('xteon_stage_cid', cid); } catch (e) {}
    }
    const q = new URLSearchParams(window.location.search);
    q.set('cid', cid);
    window.location.replace('/stage/join?' + q.toString());
  </script>
</body>
</html>"#;
    Html(html)
}

async fn serve_stage_default_ui(
    headers: HeaderMap,
    Query(params): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    let clean_cid = params
        .get("cid")
        .map(|s| sanitize_query_token(s))
        .filter(|s| !s.is_empty());
    let clean_key = params
        .get("key")
        .map(|s| sanitize_query_token(s))
        .filter(|s| !s.is_empty());
    let user_agent = headers.get("user-agent").and_then(|h| h.to_str().ok());
    let slot_id = sanitize_query_token(&allocate_slot_for_client(clean_cid.as_deref(), user_agent));
    let safe_slot = if slot_id.is_empty() {
        "stage-1".to_string()
    } else {
        slot_id
    };
    let mut q_parts = Vec::new();
    if let Some(key) = clean_key {
        q_parts.push(format!("key={key}"));
    }
    if let Some(c) = clean_cid {
        q_parts.push(format!("cid={c}"));
    }
    let q_str = if q_parts.is_empty() {
        String::new()
    } else {
        format!("?{}", q_parts.join("&"))
    };
    Redirect::temporary(&format!("/stage/{safe_slot}{q_str}"))
}

async fn serve_stage_fallback_route(
    Path(slot_id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    let safe_slot = sanitize_query_token(&slot_id);
    if safe_slot.starts_with("stage") {
        let q_str = params
            .get("key")
            .map(|k| sanitize_query_token(k))
            .filter(|k| !k.is_empty())
            .map(|k| format!("?key={k}"))
            .unwrap_or_default();
        Redirect::temporary(&format!("/stage/{safe_slot}{q_str}")).into_response()
    } else {
        StatusCode::NOT_FOUND.into_response()
    }
}

async fn serve_stage_ui(Path(slot_id): Path<String>) -> Html<String> {
    Html(render_stage_receiver_html(&slot_id))
}

async fn ws_stage_default_handler(
    ConnectInfo(peer_addr): ConnectInfo<std::net::SocketAddr>,
    headers: HeaderMap,
    Query(params): Query<HashMap<String, String>>,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    // H1 FIX: Authenticate BEFORE allocating any StageLink slot, and disallow foh_preview on the auto-allocating route
    let key = params.get("key").map(|s| s.as_str()).unwrap_or("");
    if !verify_access_key_or_pin(key) {
        return (
            StatusCode::UNAUTHORIZED,
            "PIN or QR Session Key required",
        )
            .into_response();
    }
    let _ = peer_addr;
    let cid = params.get("cid").map(|s| s.as_str());
    let user_agent = headers.get("user-agent").and_then(|h| h.to_str().ok());
    let slot_id = allocate_slot_for_client(cid, user_agent);
    let cid_owned = params.get("cid").cloned().unwrap_or_else(|| "guest".to_string());
    ws.on_upgrade(move |socket| handle_stage_ws(socket, slot_id, cid_owned, false))
        .into_response()
}

fn authorize_foh_preview(peer_ip: std::net::IpAddr, key: &str) -> bool {
    let sec = get_security_config();
    peer_ip.is_loopback() && !sec.session_token.is_empty() && key == sec.session_token
}

async fn ws_stage_handler(
    ConnectInfo(peer_addr): ConnectInfo<std::net::SocketAddr>,
    Path(slot_id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    let key = params.get("key").map(|s| s.as_str()).unwrap_or("");
    let requested_foh_preview = params.get("mode").map(|s| s == "foh_preview").unwrap_or(false);
    if requested_foh_preview {
        // H1 FIX: FOH observer mode is strictly restricted to loopback + host session_token
        // so remote LAN devices can never stealth-watch feeds with 0 reported clients.
        if !authorize_foh_preview(peer_addr.ip(), key) {
            return (
                StatusCode::FORBIDDEN,
                "FOH preview mode requires loopback connection and host session token",
            )
                .into_response();
        }
    } else if !verify_access_key_or_pin(key) {
        return (
            StatusCode::UNAUTHORIZED,
            "PIN or QR Session Key required",
        )
            .into_response();
    }
    let cid = params.get("cid").cloned().unwrap_or_else(|| "guest".to_string());
    ws.on_upgrade(move |socket| handle_stage_ws(socket, slot_id, cid, requested_foh_preview))
        .into_response()
}

struct SubscriberGuard(Arc<SlotRuntime>);
impl Drop for SubscriberGuard {
    fn drop(&mut self) {
        let prev = self.0.subscriber_count.fetch_sub(1, Ordering::SeqCst);
        let remaining = prev.saturating_sub(1);
        if let Ok(mut s) = self.0.slot.lock() {
            s.connected_clients = remaining;
            if remaining == 0 && self.0.webrtc_peer_count.load(Ordering::Relaxed) == 0 {
                // H6 FIX: Clear remote telemetry immediately even if an FOH preview observer keeps the worker alive
                s.active_transport = "STANDBY".to_string();
                s.rx_fps = 0;
                s.glass_latency_ms = 0;
            }
        }
    }
}

struct PreviewObserverGuard(Arc<SlotRuntime>);
impl Drop for PreviewObserverGuard {
    fn drop(&mut self) {
        self.0.preview_observer_count.fetch_sub(1, Ordering::SeqCst);
    }
}

struct WsCanvasConsumerGuard {
    rt: Arc<SlotRuntime>,
    active: bool,
}
impl WsCanvasConsumerGuard {
    fn new(rt: Arc<SlotRuntime>) -> Self {
        rt.ws_canvas_consumer_count.fetch_add(1, Ordering::SeqCst);
        Self { rt, active: true }
    }
    fn set_active(&mut self, want_active: bool) {
        if self.active == want_active {
            return;
        }
        if want_active {
            self.rt.ws_canvas_consumer_count.fetch_add(1, Ordering::SeqCst);
        } else {
            self.rt.ws_canvas_consumer_count.fetch_sub(1, Ordering::SeqCst);
        }
        self.active = want_active;
    }
}
impl Drop for WsCanvasConsumerGuard {
    fn drop(&mut self) {
        if self.active {
            self.rt.ws_canvas_consumer_count.fetch_sub(1, Ordering::SeqCst);
        }
    }
}

struct WebRtcShutdownGuard(Option<tokio::sync::watch::Sender<bool>>);
impl WebRtcShutdownGuard {
    fn replace(&mut self, next: tokio::sync::watch::Sender<bool>) {
        if let Some(prev) = self.0.take() {
            let _ = prev.send(true);
        }
        self.0 = Some(next);
    }
    fn stop(&mut self) {
        if let Some(prev) = self.0.take() {
            let _ = prev.send(true);
        }
    }
}
impl Drop for WebRtcShutdownGuard {
    fn drop(&mut self) {
        self.stop();
    }
}

async fn handle_stage_ws(mut socket: WebSocket, slot_id: String, cid: String, is_foh_preview: bool) {
    let rt = match get_slot_runtime(&slot_id) {
        Some(rt) => rt,
        None => {
            if !is_foh_preview && (slot_id == "stage" || slot_id == "stage-default") {
                let candidate = allocate_slot_for_new_client();
                get_slot_runtime(&candidate).unwrap_or_else(|| ensure_default_slot_exists())
            } else {
                let _ = socket
                    .send(axum::extract::ws::Message::Text(
                        serde_json::json!({ "type": "slot_removed", "slot_id": slot_id }).to_string(),
                    ))
                    .await;
                let _ = socket.close().await;
                return;
            }
        }
    };

    // FOH local inspector preview uses PreviewObserverGuard so it wakes up the capture loop
    // without inflating remote `connected_clients` counts OR forcing full-res 60 FPS JPEG dual-encoding
    // alongside 1080p WebRTC H.264 (M2 FIX).
    let (_sub_guard, _preview_guard, mut canvas_guard) = if is_foh_preview {
        rt.preview_observer_count.fetch_add(1, Ordering::SeqCst);
        rt.force_ws_frame.store(true, Ordering::SeqCst);
        (None, Some(PreviewObserverGuard(rt.clone())), None)
    } else {
        rt.subscriber_count.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut s) = rt.slot.lock() {
            s.connected_clients = rt.subscriber_count.load(Ordering::Relaxed);
        }
        (
            Some(SubscriberGuard(rt.clone())),
            None,
            Some(WsCanvasConsumerGuard::new(rt.clone())),
        )
    };
    let mut webrtc_shutdown = WebRtcShutdownGuard(None);
    let mut pending_webrtc: Option<WebRtcPendingPeer> = None;
    let mut ws_canvas_paused = false;

    ensure_slot_worker_running(rt.clone());
    let mut rx = rt.tx.subscribe();
    let mut frame_rx = rt.frame_tx.subscribe();

    // Send initial slot state immediately, dropping MutexGuard before .await
    let initial_payload = {
        if let Ok(slot) = rt.slot.lock() {
            let mut public_slot = slot.clone();
            public_slot.preview_data_url = None;
            Some(
                serde_json::json!({
                    "type": "slot_state",
                    "slot": public_slot,
                })
                .to_string(),
            )
        } else {
            None
        }
    };
    if let Some(txt) = initial_payload {
        let _ = socket.send(Message::Text(txt)).await;
    }

    // Immediately send cached latest frame so receiver paints in <50ms even while WebRTC handshakes
    let initial_frame = rt.last_frame_primary.lock().ok().and_then(|g| g.clone());
    if let Some(bytes) = initial_frame {
        if socket.send(Message::Binary((*bytes).clone())).await.is_err() {
            return;
        }
    }

    let _ = cid;
    let mut last_client_activity = std::time::Instant::now();
    let mut keepalive_interval = tokio::time::interval(std::time::Duration::from_secs(6));
    keepalive_interval.tick().await;

    loop {
        tokio::select! {
            biased;
            // Control plane JSON packets (whisper, blackout, freeze, flash) always have priority
            packet = rx.recv() => {
                match packet {
                    Ok(StageBroadcastPacket::JsonText(txt)) => {
                        if socket.send(Message::Text(txt)).await.is_err() {
                            break;
                        }
                    }
                    Ok(StageBroadcastPacket::BinaryFrame(bytes)) => {
                        if !ws_canvas_paused {
                            if socket.send(Message::Binary((*bytes).clone())).await.is_err() {
                                break;
                            }
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                        continue;
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                        break;
                    }
                }
            }
            // Data plane: latest-frame-only watch channel (automatically paused while WebRTC H.264 is active!)
            changed = frame_rx.changed(), if !ws_canvas_paused => {
                if changed.is_err() {
                    break;
                }
                let latest = frame_rx.borrow_and_update().clone();
                if let Some(bytes) = latest {
                    if socket.send(Message::Binary((*bytes).clone())).await.is_err() {
                        break;
                    }
                }
            }
            // M2 FIX: Dead-client inactivity watchdog cleans up silent disconnected tablets even in WebRTC mode
            _ = keepalive_interval.tick() => {
                if last_client_activity.elapsed() > std::time::Duration::from_secs(20) {
                    break;
                }
                if socket.send(Message::Ping(vec![1, 2, 3, 4])).await.is_err() {
                    break;
                }
            }
            client_msg = socket.recv() => {
                match client_msg {
                    Some(Ok(Message::Text(txt))) => {
                        last_client_activity = std::time::Instant::now();
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) {
                            match val.get("type").and_then(|v| v.as_str()) {
                                Some("sync_ping") => {
                                    let t0 = val.get("t0").cloned().unwrap_or(serde_json::json!(0));
                                    let (cap_ms, enc_ms) = rt
                                        .slot
                                        .lock()
                                        .map(|s| (s.capture_ms, s.encode_ms))
                                        .unwrap_or((0, 0));
                                    let pong = serde_json::json!({
                                        "type": "sync_pong",
                                        "t0": t0,
                                        "server_ms": now_epoch_ms(),
                                        "capture_ms": cap_ms,
                                        "encode_ms": enc_ms,
                                    });
                                    if socket.send(Message::Text(pong.to_string())).await.is_err() {
                                        break;
                                    }
                                }
                                Some("webrtc_request") if !is_foh_preview => {
                                    let allow_webrtc = rt
                                        .slot
                                        .lock()
                                        .map(|s| s.transport_mode != "CANVAS_WS")
                                        .unwrap_or(true);
                                    if !allow_webrtc {
                                        let msg = serde_json::json!({
                                            "type": "webrtc_unavailable",
                                            "reason": "Direct Canvas mode locked by FOH"
                                        });
                                        let _ = socket.send(Message::Text(msg.to_string())).await;
                                        continue;
                                    }
                                    let host_ips: Vec<std::net::IpAddr> = list_network_interfaces()
                                        .into_iter()
                                        .filter_map(|iface| iface.ip.parse().ok())
                                        .collect();
                                    match create_server_offer(rt.clone(), host_ips).await {
                                        Ok((offer_sdp, pending)) => {
                                            pending_webrtc = Some(pending);
                                            let msg = serde_json::json!({
                                                "type": "webrtc_offer",
                                                "sdp": offer_sdp,
                                            });
                                            if socket.send(Message::Text(msg.to_string())).await.is_err() {
                                                break;
                                            }
                                        }
                                        Err(err) => {
                                            let msg = serde_json::json!({
                                                "type": "webrtc_unavailable",
                                                "reason": err,
                                            });
                                            let _ = socket.send(Message::Text(msg.to_string())).await;
                                        }
                                    }
                                }
                                Some("webrtc_answer") => {
                                    if let (Some(pending), Some(answer_sdp)) = (
                                        pending_webrtc.take(),
                                        val.get("sdp").and_then(|v| v.as_str()),
                                    ) {
                                        let (sh_tx, sh_rx) = tokio::sync::watch::channel(false);
                                        match accept_answer_and_spawn_peer(pending, answer_sdp, sh_rx) {
                                            Ok(()) => {
                                                webrtc_shutdown.replace(sh_tx);
                                                let msg = serde_json::json!({ "type": "webrtc_ready" });
                                                let _ = socket.send(Message::Text(msg.to_string())).await;
                                            }
                                            Err(err) => {
                                                let msg = serde_json::json!({
                                                    "type": "webrtc_unavailable",
                                                    "reason": err,
                                                });
                                                let _ = socket.send(Message::Text(msg.to_string())).await;
                                            }
                                        }
                                    }
                                }
                                Some("webrtc_active") if !is_foh_preview => {
                                    let active = val.get("active").and_then(|v| v.as_bool()).unwrap_or(false);
                                    ws_canvas_paused = active;
                                    if let Some(ref mut guard) = canvas_guard {
                                        guard.set_active(!active);
                                    }
                                    if !active {
                                        webrtc_shutdown.stop();
                                        // M5 FIX: Force an immediate Direct-Canvas WS frame WITHOUT resetting DXGI for other peers
                                        rt.force_ws_frame.store(true, Ordering::SeqCst);
                                    }
                                }
                                Some("rx_telemetry") if !is_foh_preview => {
                                    let glass_ms = val.get("glass_ms").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                                    let rx_fps = val.get("rx_fps").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                                    let transport = val.get("transport").and_then(|v| v.as_str()).unwrap_or("WS_CANVAS");
                                    record_receiver_telemetry_for_runtime(&rt, glass_ms, rx_fps, transport);
                                }
                                _ => {}
                            }
                        }
                    }
                    Some(Ok(Message::Ping(p))) => {
                        last_client_activity = std::time::Instant::now();
                        if socket.send(Message::Pong(p)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Pong(_))) => {
                        last_client_activity = std::time::Instant::now();
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => {
                        break;
                    }
                    _ => {}
                }
            }
        }
    }
}

async fn api_status(
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let mut status = get_companion_status();
    // Redact plaintext PIN and session token from HTTP responses
    status.session_token = String::new();
    status.active_pin = String::new();
    Ok(Json(serde_json::to_value(status).unwrap_or_default()))
}

async fn api_network_interfaces(
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<Vec<NetworkAdapterInfo>>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    Ok(Json(list_network_interfaces()))
}

async fn api_auth_check(Query(params): Query<HashMap<String, String>>) -> impl IntoResponse {
    match check_query_auth(&params) {
        Ok(()) => (StatusCode::OK, Json(serde_json::json!({ "authorized": true }))),
        Err(e) => e,
    }
}

#[derive(Deserialize)]
struct VerifyPinBody {
    pin: String,
}

async fn api_auth_verify(Json(body): Json<VerifyPinBody>) -> impl IntoResponse {
    let trimmed = body.pin.trim();
    if !trimmed.is_empty() && verify_access_key_or_pin(trimmed) {
        let sec = get_security_config();
        (
            StatusCode::OK,
            Json(serde_json::json!({
                "authorized": true,
                "session_token": sec.session_token
            })),
        )
    } else {
        (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "authorized": false })),
        )
    }
}

async fn api_displays(
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<Vec<CompanionDisplayPayload>>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let displays = get_synced_displays();
    Ok(Json(displays))
}

async fn api_flash(
    Path(id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    State(state): State<AppState>,
) -> Result<(StatusCode, String), (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    println!("Mobile companion triggered flash on display: {}", id);
    if let Some(ref app_handle) = state.app_handle {
        let displays = get_synced_displays();
        if let Some(target) = displays.iter().find(|d| d.id == id || d.os_index.to_string() == id) {
            let bx = target.bounds_x.unwrap_or(0);
            let by = target.bounds_y.unwrap_or(0);
            let display_title = format!("{} ({}x{})", target.custom_alias, target.width, target.height);
            let _ = crate::trigger_flash_native(
                app_handle.clone(),
                display_title,
                bx,
                by,
                target.width,
                target.height,
            );
        }
    }
    Ok((StatusCode::OK, format!("Flashed {id}")))
}

async fn api_windows(
    Query(params): Query<HashMap<String, String>>,
    State(state): State<AppState>,
) -> Result<Json<Vec<crate::display::window_manager::CapturableWindow>>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let displays = state
        .app_handle
        .as_ref()
        .map(|h| crate::get_connected_displays(h.clone()));
    let wins = tokio::task::spawn_blocking(move || list_capturable_windows(displays))
        .await
        .unwrap_or_default();
    Ok(Json(wins))
}

#[derive(Deserialize)]
struct RouteWinReq {
    hwnd_id: String,
    display_id: String,
    borderless_fullscreen: Option<bool>,
    pin_to_stage: Option<bool>,
}

async fn api_route_window(
    Query(params): Query<HashMap<String, String>>,
    State(state): State<AppState>,
    Json(req): Json<RouteWinReq>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let displays = state
        .app_handle
        .as_ref()
        .map(|h| crate::get_connected_displays(h.clone()))
        .unwrap_or_else(crate::display::windows_capture::enumerate_real_windows_displays);

    let target = displays
        .iter()
        .find(|d| d.id == req.display_id || d.os_index.to_string() == req.display_id);

    let Some(disp) = target else {
        return Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Target display not found" })),
        ));
    };

    let (tx, ty, tw, th) = if let Some(ref b) = disp.bounds {
        (b.x, b.y, b.width, b.height)
    } else {
        (0, 0, disp.width, disp.height)
    };

    let borderless = req.borderless_fullscreen.unwrap_or(true);
    let pin = req.pin_to_stage.unwrap_or(true);

    match route_window_to_display(&req.hwnd_id, tx, ty, tw, th, borderless, pin) {
        Ok(msg) => Ok(Json(serde_json::json!({ "ok": true, "message": msg }))),
        Err(err) => Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err })),
        )),
    }
}

#[derive(Deserialize)]
struct RestoreWinReq {
    hwnd_id: String,
}

async fn api_restore_window(
    Query(params): Query<HashMap<String, String>>,
    Json(req): Json<RestoreWinReq>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    match restore_window_behind(&req.hwnd_id) {
        Ok(msg) => Ok(Json(serde_json::json!({ "ok": true, "message": msg }))),
        Err(err) => Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err })),
        )),
    }
}

async fn api_recall_windows(
    Query(params): Query<HashMap<String, String>>,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let displays = state
        .app_handle
        .as_ref()
        .map(|h| crate::get_connected_displays(h.clone()))
        .unwrap_or_else(crate::display::windows_capture::enumerate_real_windows_displays);

    let rescued = recall_stray_windows_to_primary(&displays).unwrap_or(0);
    Ok(Json(serde_json::json!({ "ok": true, "rescued": rescued })))
}

async fn api_list_slots(
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<Vec<super::stagelink::StageLinkSlot>>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    Ok(Json(list_stage_slots(false)))
}

async fn api_upsert_slot(
    Query(params): Query<HashMap<String, String>>,
    Json(input): Json<CreateOrUpdateSlotInput>,
) -> Result<Json<super::stagelink::StageLinkSlot>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let created = tokio::task::spawn_blocking(move || upsert_stage_slot(input))
        .await
        .map_err(|_| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": "Slot creation failed" })),
            )
        })?;
    Ok(Json(created))
}

async fn api_delete_slot(
    Path(id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let removed = remove_stage_slot(&id);
    Ok(Json(serde_json::json!({ "removed": removed })))
}

#[derive(Deserialize)]
struct FreezeBody {
    frozen: bool,
}

async fn api_freeze_slot(
    Path(id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    Json(body): Json<FreezeBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let res = set_slot_freeze(&id, body.frozen);
    Ok(Json(serde_json::json!({ "slot": res })))
}

#[derive(Deserialize)]
struct BlackoutBody {
    blackout: bool,
}

async fn api_blackout_slot(
    Path(id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    Json(body): Json<BlackoutBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let res = set_slot_blackout(&id, body.blackout);
    Ok(Json(serde_json::json!({ "slot": res })))
}

async fn api_flash_slot(
    Path(id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let res = trigger_slot_flash(&id);
    Ok(Json(serde_json::json!({ "slot": res })))
}

#[derive(Deserialize)]
struct WhisperBody {
    message: String,
    tone: Option<String>,
    duration_seconds: Option<u32>,
}

async fn api_whisper_slot(
    Path(id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    Json(body): Json<WhisperBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let res = send_stage_whisper(
        &id,
        body.message,
        body.tone.unwrap_or_else(|| "WARN".to_string()),
        body.duration_seconds,
    );
    Ok(Json(serde_json::json!({ "slot": res })))
}

async fn api_clear_whisper_slot(
    Path(id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let res = clear_stage_whisper(&id);
    Ok(Json(serde_json::json!({ "slot": res })))
}

async fn api_broadcast_whisper(
    Query(params): Query<HashMap<String, String>>,
    Json(body): Json<WhisperBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let updated = broadcast_stage_whisper(
        body.message,
        body.tone.unwrap_or_else(|| "WARN".to_string()),
        body.duration_seconds,
    );
    Ok(Json(serde_json::json!({ "ok": true, "slots": updated })))
}

async fn api_clear_all_whispers(
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    check_query_auth(&params)?;
    let updated = clear_all_stage_whispers();
    Ok(Json(serde_json::json!({ "ok": true, "slots": updated })))
}
