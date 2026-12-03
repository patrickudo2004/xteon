use openh264::encoder::{
    BitRate, Complexity, Encoder, EncoderConfig, FrameRate, FrameType, IntraFramePeriod, Profile,
    RateControlMode, SpsPpsStrategy, UsageType, VuiConfig,
};
use openh264::formats::YUVSlices;
use openh264::{OpenH264API, Timestamp};
use std::collections::HashSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::Ordering;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};
use str0m::change::{SdpAnswer, SdpPendingOffer};
use str0m::config::DtlsCert;
use str0m::crypto::CryptoProvider;
use str0m::format::Codec;
use str0m::media::{Direction, Frequency, MediaKind, MediaTime, Mid, Pt};
use str0m::net::{Protocol, Receive};
use str0m::rtp::Extension;
use str0m::{Candidate, Event, IceConnectionState, Input, Output, Rtc, RtcConfig};
use tokio::net::UdpSocket;
use tokio::sync::{broadcast, watch};

use super::stagelink::SlotRuntime;

/// Encoded H.264 Annex-B video access unit broadcast to all WebRTC UDP peers on a slot.
#[derive(Debug, Clone)]
pub struct EncodedH264Frame {
    pub frame_seq: u64,
    pub nal_annex_b: Arc<Vec<u8>>,
    pub width: u32,
    pub height: u32,
    pub is_keyframe: bool,
    pub encode_ms: u32,
    pub capture_epoch_ms: u64,
    pub pts_90khz: u64,
}

static SHARED_CRYPTO_PROVIDER: LazyLock<Arc<CryptoProvider>> =
    LazyLock::new(|| Arc::new(str0m::crypto::from_feature_flags()));

static SHARED_DTLS_CERT: LazyLock<DtlsCert> = LazyLock::new(|| {
    SHARED_CRYPTO_PROVIDER
        .dtls_provider
        .generate_certificate()
        .expect("pure-Rust DTLS certificate generation must succeed")
});

/// Fast integer BT.709 limited-range BGRA -> YUV420p (I420) conversion with reusable plane buffers.
pub fn bgra_to_i420(
    bgra: &[u8],
    width: u32,
    height: u32,
    y_plane: &mut Vec<u8>,
    u_plane: &mut Vec<u8>,
    v_plane: &mut Vec<u8>,
) -> bool {
    if width < 2 || height < 2 || (width & 1) != 0 || (height & 1) != 0 {
        return false;
    }
    let w = width as usize;
    let h = height as usize;
    let expected = match w.checked_mul(h).and_then(|px| px.checked_mul(4)) {
        Some(n) => n,
        None => return false,
    };
    if bgra.len() < expected {
        return false;
    }

    let y_len = w * h;
    let uv_w = w / 2;
    let uv_h = h / 2;
    let uv_len = uv_w * uv_h;

    if y_plane.len() != y_len {
        y_plane.resize(y_len, 16);
    }
    if u_plane.len() != uv_len {
        u_plane.resize(uv_len, 128);
    }
    if v_plane.len() != uv_len {
        v_plane.resize(uv_len, 128);
    }

    let stride = w * 4;

    // Process 2x2 pixel blocks in one pass so chroma subsampling avoids second memory walk
    for by in 0..uv_h {
        let row0 = (by * 2) * stride;
        let row1 = row0 + stride;
        let y_row0 = (by * 2) * w;
        let y_row1 = y_row0 + w;
        let uv_row = by * uv_w;

        for bx in 0..uv_w {
            let x2 = bx * 2;
            let p00 = row0 + x2 * 4;
            let p01 = p00 + 4;
            let p10 = row1 + x2 * 4;
            let p11 = p10 + 4;

            let b00 = bgra[p00] as i32;
            let g00 = bgra[p00 + 1] as i32;
            let r00 = bgra[p00 + 2] as i32;

            let b01 = bgra[p01] as i32;
            let g01 = bgra[p01 + 1] as i32;
            let r01 = bgra[p01 + 2] as i32;

            let b10 = bgra[p10] as i32;
            let g10 = bgra[p10 + 1] as i32;
            let r10 = bgra[p10 + 2] as i32;

            let b11 = bgra[p11] as i32;
            let g11 = bgra[p11 + 1] as i32;
            let r11 = bgra[p11 + 2] as i32;

            // BT.709 limited-range luma Y' in [16, 235]
            y_plane[y_row0 + x2] = (((47 * r00 + 157 * g00 + 16 * b00 + 128) >> 8) + 16).clamp(16, 235) as u8;
            y_plane[y_row0 + x2 + 1] = (((47 * r01 + 157 * g01 + 16 * b01 + 128) >> 8) + 16).clamp(16, 235) as u8;
            y_plane[y_row1 + x2] = (((47 * r10 + 157 * g10 + 16 * b10 + 128) >> 8) + 16).clamp(16, 235) as u8;
            y_plane[y_row1 + x2 + 1] = (((47 * r11 + 157 * g11 + 16 * b11 + 128) >> 8) + 16).clamp(16, 235) as u8;

            // 2x2 average RGB for crisp 4:2:0 chroma U/V in [16, 240]
            let r_avg = (r00 + r01 + r10 + r11 + 2) >> 2;
            let g_avg = (g00 + g01 + g10 + g11 + 2) >> 2;
            let b_avg = (b00 + b01 + b10 + b11 + 2) >> 2;

            u_plane[uv_row + bx] = (((-26 * r_avg - 87 * g_avg + 112 * b_avg + 128) >> 8) + 128).clamp(16, 240) as u8;
            v_plane[uv_row + bx] = (((112 * r_avg - 102 * g_avg - 10 * b_avg + 128) >> 8) + 128).clamp(16, 240) as u8;
        }
    }

    true
}

/// Persistent ultra-low-latency OpenH264 screen-content encoder (zero B-frames, Baseline profile).
pub struct H264StreamEncoder {
    encoder: Option<Encoder>,
    configured_key: (u32, u32, u32), // (width, height, target_fps)
    y_plane: Vec<u8>,
    u_plane: Vec<u8>,
    v_plane: Vec<u8>,
    scratch_nal: Vec<u8>,
    stream_start: Instant,
    frame_seq: u64,
    last_pts_90khz: u64,
}

impl H264StreamEncoder {
    pub fn new() -> Self {
        Self {
            encoder: None,
            configured_key: (0, 0, 0),
            y_plane: Vec::new(),
            u_plane: Vec::new(),
            v_plane: Vec::new(),
            scratch_nal: Vec::with_capacity(64 * 1024),
            stream_start: Instant::now(),
            frame_seq: 0,
            last_pts_90khz: 0,
        }
    }

    fn bitrate_for_dims(width: u32, target_fps: u32) -> u32 {
        let base_bps = if width <= 960 {
            1_800_000
        } else if width <= 1280 {
            3_500_000
        } else {
            6_500_000
        };
        if target_fps >= 50 {
            (base_bps as f32 * 1.35) as u32
        } else {
            base_bps
        }
    }

    fn ensure_configured(&mut self, width: u32, height: u32, target_fps: u32) -> Result<(), String> {
        let fps = target_fps.clamp(5, 60);
        if self.encoder.is_some() && self.configured_key == (width, height, fps) {
            return Ok(());
        }

        let bitrate = Self::bitrate_for_dims(width, fps);
        let config = EncoderConfig::new()
            .bitrate(BitRate::from_bps(bitrate))
            .max_frame_rate(FrameRate::from_hz(fps as f32))
            .rate_control_mode(RateControlMode::Bitrate)
            .usage_type(UsageType::ScreenContentRealTime)
            .profile(Profile::Baseline)
            .complexity(Complexity::Low)
            .adaptive_quantization(false)
            .background_detection(false)
            .skip_frames(true)
            .sps_pps_strategy(SpsPpsStrategy::ConstantId)
            .intra_frame_period(IntraFramePeriod::from_num_frames(fps.saturating_mul(2)))
            .num_threads(0)
            .vui(VuiConfig::bt709())
            .debug(false);

        let api = OpenH264API::from_source();
        let enc = Encoder::with_api_config(api, config)
            .map_err(|e| format!("OpenH264 init failed: {e}"))?;
        self.encoder = Some(enc);
        self.configured_key = (width, height, fps);
        Ok(())
    }

    pub fn encode_bgra(
        &mut self,
        bgra: &[u8],
        width: u32,
        height: u32,
        target_fps: u32,
        capture_epoch_ms: u64,
        force_keyframe: bool,
    ) -> Option<EncodedH264Frame> {
        let enc_start = Instant::now();
        if self.ensure_configured(width, height, target_fps).is_err() {
            return None;
        }
        if !bgra_to_i420(
            bgra,
            width,
            height,
            &mut self.y_plane,
            &mut self.u_plane,
            &mut self.v_plane,
        ) {
            return None;
        }

        let enc = self.encoder.as_mut()?;
        if force_keyframe {
            enc.force_intra_frame();
        }

        let w = width as usize;
        let h = height as usize;
        let yuv = YUVSlices::new(
            (&self.y_plane, &self.u_plane, &self.v_plane),
            (w, h),
            (w, w / 2, w / 2),
        );

        let elapsed = self.stream_start.elapsed();
        let elapsed_ms = elapsed.as_millis().min(u64::MAX as u128) as u64;
        let bitstream = enc.encode_at(&yuv, Timestamp::from_millis(elapsed_ms)).ok()?;
        let frame_type = bitstream.frame_type();
        if matches!(frame_type, FrameType::Skip | FrameType::Invalid) {
            return None;
        }

        self.scratch_nal.clear();
        bitstream.write_vec(&mut self.scratch_nal);
        if self.scratch_nal.is_empty() {
            return None;
        }

        let is_keyframe = matches!(frame_type, FrameType::IDR | FrameType::I);
        let elapsed_us = elapsed.as_micros() as u64;
        // Strict monotonic 90,000 Hz RTP video clock base
        let raw_pts = (elapsed_us.saturating_mul(9)) / 100;
        let pts_90khz = if self.frame_seq == 0 {
            raw_pts
        } else {
            raw_pts.max(self.last_pts_90khz.saturating_add(1))
        };
        self.last_pts_90khz = pts_90khz;
        self.frame_seq = self.frame_seq.saturating_add(1);
        let encode_ms = enc_start.elapsed().as_millis() as u32;

        Some(EncodedH264Frame {
            frame_seq: self.frame_seq,
            nal_annex_b: Arc::new(self.scratch_nal.clone()),
            width,
            height,
            is_keyframe,
            encode_ms,
            capture_epoch_ms,
            pts_90khz,
        })
    }
}

/// Pending WebRTC server-offer peer waiting for browser SDP answer over the StageLink WebSocket.
pub struct WebRtcPendingPeer {
    rtc: Rtc,
    pending: SdpPendingOffer,
    mid: Mid,
    udp_socket: UdpSocket,
    local_port: u16,
    local_ipv4s: Vec<Ipv4Addr>,
    slot_rt: Arc<SlotRuntime>,
}

fn match_local_dest(source: SocketAddr, local_ipv4s: &[Ipv4Addr], local_port: u16) -> SocketAddr {
    if let IpAddr::V4(src_v4) = source.ip() {
        if src_v4.is_loopback() {
            return SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), local_port);
        }
        let s_oct = src_v4.octets();
        // Prefer longest-prefix subnet match (/24 -> /16 -> /8) for multi-VLAN venue networks
        if let Some(&m24) = local_ipv4s.iter().find(|ip| {
            let o = ip.octets();
            o[0] == s_oct[0] && o[1] == s_oct[1] && o[2] == s_oct[2]
        }) {
            return SocketAddr::new(IpAddr::V4(m24), local_port);
        }
        if let Some(&m16) = local_ipv4s.iter().find(|ip| {
            let o = ip.octets();
            o[0] == s_oct[0] && o[1] == s_oct[1]
        }) {
            return SocketAddr::new(IpAddr::V4(m16), local_port);
        }
        if let Some(&m8) = local_ipv4s.iter().find(|ip| ip.octets()[0] == s_oct[0]) {
            return SocketAddr::new(IpAddr::V4(m8), local_port);
        }
        if let Some(&first_lan) = local_ipv4s.iter().find(|ip| !ip.is_loopback()) {
            return SocketAddr::new(IpAddr::V4(first_lan), local_port);
        }
    }
    let fallback = local_ipv4s.first().copied().unwrap_or(Ipv4Addr::LOCALHOST);
    SocketAddr::new(IpAddr::V4(fallback), local_port)
}

/// Builds a pure-Rust `str0m` WebRTC `SendOnly` H.264 SDP offer with LAN host UDP candidates,
/// RFC 6184 packetization-mode=1 ONLY (matching str0m's FU-A/STAP-A packetizer), and PlayoutDelay extmap.
pub async fn create_server_offer(
    slot_rt: Arc<SlotRuntime>,
    host_ips: Vec<IpAddr>,
) -> Result<(String, WebRtcPendingPeer), String> {
    let udp_socket = UdpSocket::bind(SocketAddr::from(([0, 0, 0, 0], 0)))
        .await
        .map_err(|e| format!("Failed to bind WebRTC UDP socket: {e}"))?;
    let local_port = udp_socket
        .local_addr()
        .map_err(|e| format!("Failed to query UDP local_addr: {e}"))?
        .port();

    let mut config = RtcConfig::new()
        .set_crypto_provider(SHARED_CRYPTO_PROVIDER.clone())
        .set_dtls_cert(SHARED_DTLS_CERT.clone())
        .set_ice_lite(true)
        .set_extension(5, Extension::PlayoutDelay)
        .clear_codecs();
    // Negotiate ONLY packetization-mode=1 Baseline & Constrained Baseline (matches OpenH264 + str0m FU-A/STAP-A!)
    config.codec_config().add_h264(108.into(), Some(109.into()), true, 0x42e01f);
    config.codec_config().add_h264(127.into(), Some(121.into()), true, 0x42001f);
    let mut rtc = config.build(Instant::now());

    // Add every discovered host IPv4 plus 127.0.0.1 for local workstation testing
    let mut added_ips = HashSet::new();
    let mut local_ipv4s = Vec::new();
    for ip in host_ips {
        if let IpAddr::V4(v4) = ip {
            if !v4.is_unspecified() && added_ips.insert(v4) {
                if let Ok(cand) = Candidate::host(SocketAddr::new(IpAddr::V4(v4), local_port), "udp") {
                    rtc.add_local_candidate(cand);
                    local_ipv4s.push(v4);
                }
            }
        }
    }
    let loopback = Ipv4Addr::LOCALHOST;
    if added_ips.insert(loopback) {
        if let Ok(cand) = Candidate::host(SocketAddr::new(IpAddr::V4(loopback), local_port), "udp") {
            rtc.add_local_candidate(cand);
            local_ipv4s.push(loopback);
        }
    }

    let mut changes = rtc.sdp_api();
    let mid = changes.add_media(MediaKind::Video, Direction::SendOnly, None, None, None);
    let (offer, pending) = changes
        .apply()
        .ok_or_else(|| "str0m failed to build SDP offer".to_string())?;

    let offer_sdp = offer.to_sdp_string();
    Ok((
        offer_sdp,
        WebRtcPendingPeer {
            rtc,
            pending,
            mid,
            udp_socket,
            local_port,
            local_ipv4s,
            slot_rt,
        },
    ))
}

struct WebRtcPeerCountGuard(Arc<SlotRuntime>);
impl Drop for WebRtcPeerCountGuard {
    fn drop(&mut self) {
        let prev = self.0.webrtc_peer_count.fetch_sub(1, Ordering::SeqCst);
        let now_peers = prev.saturating_sub(1);
        if let Ok(mut s) = self.0.slot.lock() {
            s.webrtc_peers = now_peers;
            if now_peers == 0 {
                if s.connected_clients > 0 {
                    if s.active_transport == "WEBRTC_H264" {
                        s.active_transport = "WS_CANVAS".to_string();
                    }
                } else {
                    s.active_transport = "STANDBY".to_string();
                    s.rx_fps = 0;
                    s.glass_latency_ms = 0;
                }
            }
        }
    }
}

fn pick_h264_pt(rtc: &mut Rtc, mid: Mid) -> Option<Pt> {
    let writer = rtc.writer(mid)?;
    let pt = writer
        .payload_params()
        .find(|p| p.spec().codec == Codec::H264 && p.spec().format.packetization_mode == Some(1))
        .or_else(|| writer.payload_params().find(|p| p.spec().codec == Codec::H264))
        .map(|p| p.pt());
    pt
}

async fn drain_close_outputs(rtc: &mut Rtc, udp: &UdpSocket) {
    for _ in 0..16 {
        match rtc.poll_output() {
            Ok(Output::Transmit(tx)) => {
                let _ = udp.send_to(&tx.contents, tx.destination).await;
            }
            Ok(Output::Timeout(_)) | Err(_) => break,
            Ok(Output::Event(_)) => {}
        }
    }
}

/// Accepts browser SDP answer and spawns the ultra-low-latency `str0m` UDP RTP video sender task.
pub fn accept_answer_and_spawn_peer(
    mut peer: WebRtcPendingPeer,
    answer_sdp: &str,
    mut shutdown_rx: watch::Receiver<bool>,
) -> Result<(), String> {
    let answer = SdpAnswer::from_sdp_string(answer_sdp)
        .map_err(|e| format!("Invalid WebRTC SDP answer: {e}"))?;
    peer.rtc
        .sdp_api()
        .accept_answer(peer.pending, answer)
        .map_err(|e| format!("str0m accept_answer failed: {e}"))?;

    let slot_rt = peer.slot_rt.clone();
    let new_count = slot_rt.webrtc_peer_count.fetch_add(1, Ordering::SeqCst) + 1;
    if let Ok(mut s) = slot_rt.slot.lock() {
        s.webrtc_peers = new_count;
    }
    // Create RAII guard BEFORE tokio::spawn so peer count can never leak even if task is cancelled pre-poll
    let guard = WebRtcPeerCountGuard(slot_rt.clone());
    slot_rt.force_keyframe.store(true, Ordering::SeqCst);

    tokio::spawn(async move {
        let _guard = guard;
        let mut rtc = peer.rtc;
        let mid = peer.mid;
        let udp = peer.udp_socket;
        let local_port = peer.local_port;
        let local_ipv4s = peer.local_ipv4s;
        let mut h264_rx = slot_rt.h264_tx.subscribe();

        let mut recv_buf = vec![0u8; 2048];
        let mut h264_pt: Option<Pt> = None;
        let mut sent_first_keyframe = false;
        let mut last_sent_seq: u64 = 0;
        let mut immediate_timeout_streak: u8 = 0;
        let created_at = Instant::now();
        let mut ever_connected = false;
        let mut disconnected_since: Option<Instant> = None;

        loop {
            if *shutdown_rx.borrow() || slot_rt.removed.load(Ordering::Relaxed) || !rtc.is_alive() {
                let _ = rtc.close();
                drain_close_outputs(&mut rtc, &udp).await;
                break;
            }

            // 1. Drain ALL str0m outputs until Output::Timeout (strict single-mutation invariant)
            let mut peer_closed = false;
            let next_timeout = loop {
                match rtc.poll_output() {
                    Ok(Output::Timeout(t)) => break t,
                    Ok(Output::Transmit(tx)) => {
                        let _ = udp.send_to(&tx.contents, tx.destination).await;
                    }
                    Ok(Output::Event(ev)) => match ev {
                        Event::Connected => {
                            ever_connected = true;
                            disconnected_since = None;
                            sent_first_keyframe = false;
                            slot_rt.force_keyframe.store(true, Ordering::SeqCst);
                            if h264_pt.is_none() {
                                h264_pt = pick_h264_pt(&mut rtc, mid);
                            }
                        }
                        Event::IceConnectionStateChange(state) => match state {
                            IceConnectionState::Connected | IceConnectionState::Completed => {
                                ever_connected = true;
                                disconnected_since = None;
                            }
                            IceConnectionState::Disconnected => {
                                if disconnected_since.is_none() {
                                    disconnected_since = Some(Instant::now());
                                }
                            }
                            _ => {}
                        },
                        Event::KeyframeRequest(_) => {
                            slot_rt.force_keyframe.store(true, Ordering::SeqCst);
                        }
                        Event::Closed => {
                            peer_closed = true;
                        }
                        _ => {}
                    },
                    Err(_) => {
                        rtc.disconnect();
                        peer_closed = true;
                        break Instant::now();
                    }
                }
            };

            if peer_closed || !rtc.is_alive() {
                break;
            }

            // Watchdogs: prevent orphaned UDP sockets if client network drops or blocks UDP
            if !ever_connected && created_at.elapsed() > Duration::from_secs(12) {
                let _ = rtc.close();
                drain_close_outputs(&mut rtc, &udp).await;
                break;
            }
            if let Some(since) = disconnected_since {
                if since.elapsed() > Duration::from_secs(6) {
                    let _ = rtc.close();
                    drain_close_outputs(&mut rtc, &udp).await;
                    break;
                }
            }

            // H2 FIX: When str0m schedules an immediate packetization timeout (next_timeout <= now),
            // fire Input::Timeout IMMEDIATELY with zero 15.6ms Windows sleep stall!
            let now = Instant::now();
            if next_timeout <= now {
                immediate_timeout_streak = immediate_timeout_streak.saturating_add(1);
                if immediate_timeout_streak >= 4 {
                    immediate_timeout_streak = 0;
                    tokio::task::yield_now().await;
                }
                let _ = rtc.handle_input(Input::Timeout(Instant::now()));
                continue;
            }
            immediate_timeout_streak = 0;

            let wait_dur = (next_timeout - now).min(Duration::from_millis(50));

            // 2. Wait for ONE event -> perform ONE mutation on rtc -> loop back to drain!
            tokio::select! {
                biased;

                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        let _ = rtc.close();
                        drain_close_outputs(&mut rtc, &udp).await;
                        break;
                    }
                }

                recv_res = udp.recv_from(&mut recv_buf) => {
                    if let Ok((n, source)) = recv_res {
                        if let Ok(contents) = (&recv_buf[..n]).try_into() {
                            let local_dest = match_local_dest(source, &local_ipv4s, local_port);
                            let input = Input::Receive(
                                Instant::now(),
                                Receive {
                                    proto: Protocol::Udp,
                                    source,
                                    destination: local_dest,
                                    contents,
                                },
                            );
                            if rtc.accepts(&input) {
                                let _ = rtc.handle_input(input);
                            }
                        }
                    }
                }

                // C3 FIX: Bounded broadcast channel preserves P-frame chains; on Lagged or seq gap, request clean IDR!
                frame_res = h264_rx.recv(), if rtc.is_connected() => {
                    match frame_res {
                        Ok(frame) => {
                            if h264_pt.is_none() {
                                h264_pt = pick_h264_pt(&mut rtc, mid);
                            }
                            if let Some(pt) = h264_pt {
                                if !sent_first_keyframe {
                                    if frame.is_keyframe {
                                        sent_first_keyframe = true;
                                        last_sent_seq = frame.frame_seq;
                                    } else {
                                        slot_rt.force_keyframe.store(true, Ordering::SeqCst);
                                        continue;
                                    }
                                } else if !frame.is_keyframe && frame.frame_seq != last_sent_seq.saturating_add(1) {
                                    // Reference chain broken: drop orphaned P-frame and trigger instant IDR recovery
                                    sent_first_keyframe = false;
                                    slot_rt.force_keyframe.store(true, Ordering::SeqCst);
                                    continue;
                                } else {
                                    last_sent_seq = frame.frame_seq;
                                }

                                if let Some(writer) = rtc.writer(mid) {
                                    let mtime = MediaTime::new(frame.pts_90khz, Frequency::NINETY_KHZ);
                                    let _ = writer
                                        .playout_delay(MediaTime::ZERO, MediaTime::ZERO)
                                        .write(pt, Instant::now(), mtime, frame.nal_annex_b.as_slice());
                                }
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => {
                            sent_first_keyframe = false;
                            slot_rt.force_keyframe.store(true, Ordering::SeqCst);
                        }
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }

                _ = tokio::time::sleep(wait_dur) => {
                    let _ = rtc.handle_input(Input::Timeout(Instant::now()));
                }
            }
        }
    });

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bgra_to_i420_and_openh264_encode_keyframe() {
        let w = 320u32;
        let h = 180u32;
        let mut bgra = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let idx = ((y * w + x) * 4) as usize;
                bgra[idx] = ((x * 2) & 0xFF) as u8; // B
                bgra[idx + 1] = ((y * 3) & 0xFF) as u8; // G
                bgra[idx + 2] = 180; // R
                bgra[idx + 3] = 255; // A
            }
        }

        let mut enc = H264StreamEncoder::new();
        let frame = enc
            .encode_bgra(&bgra, w, h, 30, 1_700_000_000_000, true)
            .expect("OpenH264 must encode first IDR keyframe");

        assert!(frame.is_keyframe, "First encoded H.264 frame must be an IDR keyframe");
        assert_eq!(frame.frame_seq, 1, "First encoded H.264 frame must start at frame_seq 1");
        assert!(frame.nal_annex_b.len() > 64, "Encoded H.264 bitstream must be non-empty");
        // Annex-B start code prefix (0x00 0x00 0x00 0x01 or 0x00 0x00 0x01)
        let has_start_code = frame.nal_annex_b.starts_with(&[0, 0, 0, 1])
            || frame.nal_annex_b.starts_with(&[0, 0, 1]);
        assert!(has_start_code, "Encoded H.264 output must use Annex-B NAL start codes");
    }

    #[tokio::test]
    async fn test_str0m_webrtc_offer_generation_h264() {
        let slot_rt = crate::server::stagelink::ensure_default_slot_exists();
        let (offer_sdp, _pending) = create_server_offer(
            slot_rt,
            vec![IpAddr::V4(Ipv4Addr::new(192, 168, 1, 50))],
        )
        .await
        .expect("str0m server SDP offer must succeed");

        assert!(offer_sdp.contains("m=video"), "SDP must contain video m-line");
        assert!(offer_sdp.contains("a=sendonly"), "SDP must offer sendonly video");
        assert!(offer_sdp.contains("H264/90000"), "SDP must negotiate H264/90000 codec");
        assert!(offer_sdp.contains("packetization-mode=1"), "SDP must negotiate packetization-mode=1");
        assert!(!offer_sdp.contains("packetization-mode=0"), "SDP must not negotiate packetization-mode=0");
        assert!(offer_sdp.contains("playout-delay"), "SDP must register PlayoutDelay RTP header extension");
        assert!(offer_sdp.contains("a=ice-lite"), "SDP must enable ice-lite for fast LAN handshake");
        assert!(offer_sdp.contains("192.168.1.50"), "SDP must advertise host LAN candidate");
    }
}
