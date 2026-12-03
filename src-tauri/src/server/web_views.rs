pub fn render_stage_receiver_html(initial_slot_id: &str) -> String {
    let safe_slot: String = initial_slot_id
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .collect();

    let template = r##"<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <title>Xteon StageLink Receiver</title>
  <style>
    :root, [data-theme="dark"] {
      --stage-bg: #000000;
      --hud-bg: rgba(12, 16, 26, 0.92);
      --hud-card: #121726;
      --hud-border: rgba(148, 163, 184, 0.24);
      --text-main: #F8FAFC;
      --text-sub: #94A3B8;
      --btn-bg: rgba(30, 41, 59, 0.85);
      --btn-hover: rgba(51, 65, 85, 0.95);
      --cyan: #06B6D4;
      --cyan-soft: rgba(6, 182, 212, 0.18);
      --amber: #F59E0B;
      --amber-soft: rgba(245, 158, 11, 0.2);
      --emerald: #10B981;
      --emerald-soft: rgba(16, 185, 129, 0.2);
      --rose: #F43F5E;
      --rose-soft: rgba(244, 63, 94, 0.22);
    }
    [data-theme="light"] {
      --stage-bg: #F1F5F9;
      --hud-bg: rgba(255, 255, 255, 0.95);
      --hud-card: #FFFFFF;
      --hud-border: #CBD5E1;
      --text-main: #0F172A;
      --text-sub: #475569;
      --btn-bg: #E2E8F0;
      --btn-hover: #CBD5E1;
      --cyan: #0284C7;
      --cyan-soft: #E0F2FE;
      --amber: #B45309;
      --amber-soft: #FEF3C7;
      --emerald: #047857;
      --emerald-soft: #D1FAE5;
      --rose: #BE123C;
      --rose-soft: #FFE4E6;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html, body {
      width: 100vw;
      height: 100vh;
      height: 100dvh;
      overflow: hidden;
      background: var(--stage-bg);
      color: var(--text-main);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      user-select: none;
    }

    /* Viewport & Rotation Container */
    #viewport-root {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--stage-bg);
      overflow: hidden;
    }
    #stage-rotator {
      width: 100%;
      height: 100%;
      display: flex;
      flex-shrink: 0;
      position: relative;
      transition: transform 0.2s ease;
      background: #000;
    }

    /* Stream Layout Modes */
    .layout-single #pane-secondary { display: none !important; }
    .layout-single #pane-primary { width: 100%; height: 100%; }

    .layout-side-70-30 { flex-direction: row; }
    .layout-side-70-30 #pane-primary { width: 70%; height: 100%; border-right: 2px solid #1E293B; }
    .layout-side-70-30 #pane-secondary { width: 30%; height: 100%; display: flex; }

    .layout-side-50-50 { flex-direction: row; }
    .layout-side-50-50 #pane-primary { width: 50%; height: 100%; border-right: 2px solid #1E293B; }
    .layout-side-50-50 #pane-secondary { width: 50%; height: 100%; display: flex; }

    .layout-top-bottom { flex-direction: column; }
    .layout-top-bottom #pane-primary { width: 100%; height: 65%; border-bottom: 2px solid #1E293B; }
    .layout-top-bottom #pane-secondary { width: 100%; height: 35%; display: flex; }

    /* Auto-stack side-by-side splits on narrow portrait phones so timer/slides never squish */
    @media (max-width: 560px) and (orientation: portrait) {
      .layout-side-70-30, .layout-side-50-50 { flex-direction: column; }
      .layout-side-70-30 #pane-primary { width: 100%; height: 64%; border-right: none; border-bottom: 2px solid #1E293B; }
      .layout-side-70-30 #pane-secondary { width: 100%; height: 36%; }
      .layout-side-50-50 #pane-primary { width: 100%; height: 50%; border-right: none; border-bottom: 2px solid #1E293B; }
      .layout-side-50-50 #pane-secondary { width: 100%; height: 50%; }
    }

    .layout-pip #pane-primary { width: 100%; height: 100%; }
    .layout-pip #pane-secondary {
      position: absolute;
      width: clamp(160px, 32%, 420px);
      aspect-ratio: 16 / 9;
      border: 2px solid var(--cyan);
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 12px 32px rgba(0,0,0,0.85);
      z-index: 15;
      background: #000;
      display: flex;
      cursor: pointer;
    }
    .pip-br #pane-secondary { bottom: max(16px, env(safe-area-inset-bottom)); right: max(16px, env(safe-area-inset-right)); }
    .pip-bl #pane-secondary { bottom: max(16px, env(safe-area-inset-bottom)); left: max(16px, env(safe-area-inset-left)); }
    .pip-tr #pane-secondary { top: max(16px, env(safe-area-inset-top)); right: max(16px, env(safe-area-inset-right)); }
    .pip-tl #pane-secondary { top: max(16px, env(safe-area-inset-top)); left: max(16px, env(safe-area-inset-left)); }

    .stream-pane {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #000;
      overflow: hidden;
    }
    .stream-surface {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
    #nosleep-video {
      position: fixed;
      left: max(10px, env(safe-area-inset-left));
      bottom: max(10px, env(safe-area-inset-bottom));
      width: 10px;
      height: 10px;
      border-radius: 999px;
      object-fit: cover;
      z-index: 33;
      pointer-events: none;
      opacity: 0.72;
      box-shadow: 0 0 8px rgba(16, 185, 129, 0.55);
      background: #064E3B;
      display: none;
    }
    #nosleep-video.video-active {
      display: block;
    }
    .fit-cover .stream-surface { object-fit: cover; }

    /* Stage Brightness Dimmer Veil */
    #dimmer-veil {
      position: fixed;
      inset: 0;
      background: #000;
      opacity: 0;
      pointer-events: none;
      z-index: 20;
      transition: opacity 0.2s ease;
    }

    /* Blackout Curtain */
    #blackout-curtain {
      position: fixed;
      inset: 0;
      background: #000000;
      z-index: 25;
      display: none;
    }

    /* Flash Identify Overlay */
    #flash-overlay {
      position: fixed;
      inset: 0;
      z-index: 45;
      background: linear-gradient(135deg, #06B6D4, #1D4ED8);
      color: #FFFFFF;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 24px;
      animation: flashPulse 0.6s infinite alternate;
    }
    @keyframes flashPulse { from { filter: brightness(1); } to { filter: brightness(1.2); } }

    /* FOH Stage Whisper Banner */
    #whisper-banner {
      position: fixed;
      top: max(14px, env(safe-area-inset-top));
      left: 50%;
      transform: translateX(-50%);
      width: min(92vw, 760px);
      z-index: 40;
      border-radius: 16px;
      padding: 14px 18px;
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7);
      -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
    }
    .whisper-INFO { background: rgba(8, 51, 68, 0.96); border: 2px solid #22D3EE; color: #ECFEFF; }
    .whisper-WARN { background: rgba(69, 26, 3, 0.96); border: 2px solid #FBBF24; color: #FEF3C7; }
    .whisper-CRITICAL { background: rgba(76, 5, 25, 0.96); border: 2px solid #FB7185; color: #FFE4E6; animation: critPulse 0.8s infinite alternate; }
    @keyframes critPulse { from { transform: translateX(-50%) scale(1); } to { transform: translateX(-50%) scale(1.02); } }
    #whisper-text { font-size: clamp(16px, 2.8vw, 26px); font-weight: 800; line-height: 1.3; flex: 1; }
    #whisper-ack {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.35);
      background: rgba(0,0,0,0.3);
      color: #FFF;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      flex-shrink: 0;
    }

    /* Standby / Minimized Notice */
    #standby-card {
      position: absolute;
      z-index: 12;
      max-width: min(90vw, 440px);
      background: var(--hud-card);
      border: 1px solid var(--hud-border);
      border-radius: 18px;
      padding: 22px;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.4px;
      background: var(--cyan-soft);
      color: var(--cyan);
      margin-bottom: 10px;
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }

    /* Subtle Always-Reachable Corner Trigger When HUD Is Auto-Hidden */
    #hud-trigger-pill {
      position: fixed;
      right: max(12px, env(safe-area-inset-right));
      bottom: max(12px, env(safe-area-inset-bottom));
      z-index: 32;
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.75);
      border: 1px solid rgba(148, 163, 184, 0.3);
      color: #E2E8F0;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      opacity: 0.35;
      transition: opacity 0.2s ease, transform 0.15s ease;
      display: none;
      align-items: center;
      gap: 6px;
      -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
    }
    #hud-trigger-pill:hover, #hud-trigger-pill:active { opacity: 1; }

    /* Top Status Strip & Bottom Ergonomic Control Dock */
    #hud-top {
      position: fixed;
      top: 0; left: 0; right: 0;
      padding: max(10px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) 10px max(14px, env(safe-area-inset-left));
      background: var(--hud-bg);
      border-bottom: 1px solid var(--hud-border);
      z-index: 35;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
      transition: transform 0.22s ease, opacity 0.22s ease;
    }
    #hud-bottom {
      position: fixed;
      bottom: 0; left: 0; right: 0;
      padding: 10px max(14px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
      background: var(--hud-bg);
      border-top: 1px solid var(--hud-border);
      z-index: 35;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 8px;
      -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
      transition: transform 0.22s ease, opacity 0.22s ease;
    }
    .hud-hidden #hud-top { transform: translateY(-110%); opacity: 0; pointer-events: none; }
    .hud-hidden #hud-bottom { transform: translateY(110%); opacity: 0; pointer-events: none; }
    .hud-hidden #hud-trigger-pill { display: inline-flex; }

    .ctrl-btn {
      min-height: 44px;
      padding: 0 13px;
      border-radius: 11px;
      border: 1px solid var(--hud-border);
      background: var(--btn-bg);
      color: var(--text-main);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
      transition: background 0.15s, border-color 0.15s;
    }
    .ctrl-btn:hover { background: var(--btn-hover); }
    .ctrl-btn:active { transform: scale(0.97); }
    .ctrl-btn.primary {
      background: var(--cyan-soft);
      color: var(--cyan);
      border-color: var(--cyan);
    }
    .ctrl-btn.active-ok {
      background: var(--emerald-soft);
      color: var(--emerald);
      border-color: var(--emerald);
    }

    /* PIN Authentication Gate Modal */
    #pin-gate {
      position: fixed;
      inset: 0;
      z-index: 60;
      background: var(--stage-bg);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .pin-card {
      width: min(92vw, 380px);
      background: var(--hud-card);
      border: 1px solid var(--hud-border);
      border-radius: 20px;
      padding: 24px;
      text-align: center;
      box-shadow: 0 24px 60px rgba(0,0,0,0.55);
    }
    .pin-input {
      width: 100%;
      min-height: 50px;
      margin: 16px 0 12px;
      border-radius: 12px;
      border: 2px solid var(--hud-border);
      background: var(--btn-bg);
      color: var(--text-main);
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 3px;
      text-align: center;
      outline: none;
    }
    .pin-input:focus { border-color: var(--cyan); }

    /* Minimized Source Warning Badge */
    #min-banner {
      position: fixed;
      bottom: 74px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 30;
      background: rgba(69, 26, 3, 0.94);
      border: 1px solid #F59E0B;
      color: #FDE68A;
      padding: 8px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      display: none;
      align-items: center;
      gap: 8px;
    }
  </style>
</head>
<body>
  <div id="viewport-root" onclick="handleCanvasTap(event)">
    <div id="stage-rotator" class="layout-single">
      <div id="pane-primary" class="stream-pane">
        <video id="webrtc-video" class="stream-surface" playsinline webkit-playsinline muted autoplay style="display:none;"></video>
        <canvas id="stage-canvas" class="stream-surface" width="1280" height="720"></canvas>
      </div>
    </div>
    <canvas id="wake-pulse-canvas" width="24" height="24" style="position:fixed;left:-9999px;top:-9999px;width:24px;height:24px;"></canvas>
    <video id="nosleep-video" playsinline webkit-playsinline muted autoplay></video>

    <div id="standby-card">
      <div id="conn-pill" class="status-pill"><span class="dot"></span><span id="conn-label">CONNECTING STAGELINK...</span></div>
      <h2 id="standby-title" style="font-size:18px;font-weight:800;margin-bottom:6px;">Preparing Stage Receiver</h2>
      <p id="standby-sub" style="font-size:13px;color:var(--text-sub);line-height:1.45;">Waiting for live video frames from Xteon FOH Workstation.</p>
    </div>
  </div>

  <!-- Mandatory User Gesture Stay-Awake Splash Screen -->
  <div id="stayawake-splash" onclick="dismissStayAwakeSplash(event)" style="position:fixed;inset:0;z-index:9999;background:rgba(7,9,14,0.96);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);cursor:pointer;">
    <div style="width:min(92vw,400px);background:#121726;border:2px solid #06B6D4;border-radius:24px;padding:28px 24px;text-align:center;box-shadow:0 24px 64px rgba(0,0,0,0.8),0 0 32px rgba(6,182,212,0.25);display:flex;flex-direction:column;align-items:center;gap:14px;">
      <div style="width:58px;height:58px;border-radius:18px;background:rgba(6,182,212,0.15);border:1.5px solid #06B6D4;display:flex;align-items:center;justify-content:center;font-size:28px;">📱</div>
      <div style="font-size:18px;font-weight:900;color:#F8FAFC;letter-spacing:0.5px;">LOCK STAGE DISPLAY</div>
      <div style="font-size:12px;color:#94A3B8;line-height:1.5;">Tap anywhere to start real-time hardware video playback &amp; keep this screen awake during your live event.</div>
      <button style="width:100%;min-height:50px;border-radius:14px;background:linear-gradient(135deg,#06B6D4,#2563EB);border:none;color:#000;font-size:14px;font-weight:900;letter-spacing:0.5px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 8px 24px rgba(6,182,212,0.4);">
        ⚡ TAP TO ACTIVATE STAY-AWAKE
      </button>
      <div style="font-size:10px;font-family:ui-monospace,monospace;color:#64748B;">LIVE VIDEO STREAM WAKE ENGINE • ZERO INSTALL</div>
    </div>
  </div>

  <div id="dimmer-veil"></div>
  <div id="blackout-curtain" onclick="handleCanvasTap(event)"></div>

  <div id="flash-overlay">
    <div style="font-size:14px;font-weight:800;letter-spacing:2px;opacity:0.9;">⚡ XTEON STAGELINK IDENTIFIER</div>
    <div id="flash-slot-title" style="font-size:clamp(28px,6vw,54px);font-weight:900;margin:10px 0;">STAGE MONITOR</div>
    <div id="flash-slot-zone" style="font-size:16px;font-weight:700;opacity:0.9;">📍 Stage Area</div>
  </div>

  <div id="whisper-banner" class="whisper-INFO">
    <div id="whisper-text"></div>
    <button id="whisper-ack" onclick="ackWhisper(event)">✓ Got It</button>
  </div>

  <div id="min-banner">
    <span>⚠️ Source window minimized at FOH — Holding last clean frame</span>
  </div>

  <!-- Top HUD Header -->
  <header id="hud-top" onclick="event.stopPropagation()">
    <div style="display:flex;align-items:center;gap:10px;min-width:0;">
      <div style="width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#06B6D4,#2563EB);color:#000;font-weight:900;font-size:12px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">XT</div>
      <div style="min-width:0;">
        <div id="slot-title-bar" style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">StageLink Slot</div>
        <div id="slot-meta-bar" style="font-size:11px;color:var(--text-sub);">Connecting...</div>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:6px;">
      <div id="stayawake-indicator" style="font-size:10px;font-family:ui-monospace,monospace;font-weight:bold;color:#F59E0B;background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);padding:3px 8px;border-radius:999px;display:none;align-items:center;gap:5px;">
        <span style="width:6px;height:6px;border-radius:50%;background:#F59E0B;"></span>
        <span>TAP TO LOCK AWAKE</span>
      </div>
      <button class="ctrl-btn" onclick="toggleTheme()" id="btn-theme" title="Toggle Light / Dark Mode">🌙 Dark</button>
      <button class="ctrl-btn" onclick="goDirector()" title="Switch to FOH Walk-the-Room Controller">🎛️ FOH Remote</button>
    </div>
  </header>

  <!-- Bottom Ergonomic Control Dock -->
  <nav id="hud-bottom" onclick="event.stopPropagation()">
    <button class="ctrl-btn primary" id="btn-stage-lock" onclick="engageStageMode()">⛶ Fullscreen + Keep Awake</button>
    <button class="ctrl-btn" id="btn-fit" onclick="toggleFitMode()">📐 Fit: Contain</button>
    <button class="ctrl-btn" id="btn-rotate" onclick="cycleRotation()">↻ Rotate: 0°</button>
    <button class="ctrl-btn" id="btn-dimmer" onclick="cycleDimmer()">🔆 Dimmer: 100%</button>
    <button class="ctrl-btn" onclick="hideHudNow()">✕ Hide Bar</button>
  </nav>

  <!-- Persistent Corner Pill When Auto-Hidden -->
  <button id="hud-trigger-pill" onclick="showHud(event)">⚙️ Controls</button>

  <!-- FOH PIN Gate -->
  <div id="pin-gate">
    <div class="pin-card">
      <div style="width:44px;height:44px;margin:0 auto 12px;border-radius:12px;background:var(--cyan-soft);color:var(--cyan);display:flex;align-items:center;justify-content:center;font-weight:900;">🔒</div>
      <h2 style="font-size:18px;font-weight:800;">Xteon FOH Stage Security</h2>
      <p style="font-size:12px;color:var(--text-sub);margin-top:6px;">Scan the QR code in Xteon for instant access, or enter the FOH Companion PIN:</p>
      <input id="pin-field" class="pin-input" type="text" inputmode="numeric" placeholder="000-000" autocomplete="off" onkeydown="if(event.key==='Enter')submitPin()" />
      <div id="pin-err" style="color:var(--rose);font-size:12px;font-weight:700;min-height:18px;margin-bottom:8px;"></div>
      <button class="ctrl-btn primary" style="width:100%;min-height:48px;font-size:14px;" onclick="submitPin()">Unlock Stage Monitor</button>
    </div>
  </div>

  <script>
    const SLOT_ID = "__SLOT_ID__";
    const params = new URLSearchParams(window.location.search);
    function safeStorageGet(k, fallback) {
      try { return localStorage.getItem(k) || fallback; } catch (e) { return fallback; }
    }
    let authKey = params.get('key') || safeStorageGet('xteon_auth_key', '');
    if (params.get('key')) {
      try { localStorage.setItem('xteon_auth_key', authKey); } catch (e) {}
    }

    let clientCid = params.get('cid') || '';
    try {
      if (!clientCid) clientCid = safeStorageGet('xteon_stage_cid', '');
      if (!clientCid) {
        clientCid = 'dev-' + Math.random().toString(36).substring(2, 9);
      }
      localStorage.setItem('xteon_stage_cid', clientCid);
    } catch (e) {}

    let ws = null;
    let reconnectTimer = null;
    let hudTimer = null;
    let wakeLockObj = null;
    let keepAwakeAudioCtx = null;
    let keepAwakeActive = false;
    let rotationDeg = 0;
    let fitCover = false;
    let dimmerIdx = 0;
    const dimmerLevels = [0, 0.30, 0.60];
    const dimmerLabels = ['100%', '70%', '40%'];
    let pipCornerIdx = 0;
    const pipCorners = ['pip-br', 'pip-bl', 'pip-tl', 'pip-tr'];
    let prevUrlA = null;
    let prevUrlB = null;
    let hasFrame = false;

    // Restore saved theme
    (function initTheme() {
      const saved = safeStorageGet('xteon_web_theme', 'dark');
      applyTheme(saved);
    })();

    function applyTheme(theme) {
      document.documentElement.setAttribute('data-theme', theme);
      try { localStorage.setItem('xteon_web_theme', theme); } catch (e) {}
      const btn = document.getElementById('btn-theme');
      if (btn) btn.textContent = theme === 'light' ? '☀️ Light' : '🌙 Dark';
    }

    function toggleTheme() {
      const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(cur);
      scheduleHudAutoHide();
    }

    function goDirector() {
      const q = authKey ? ('?key=' + encodeURIComponent(authKey)) : '';
      window.location.href = '/' + q;
    }

    function showHud(ev) {
      if (ev) ev.stopPropagation();
      document.body.classList.remove('hud-hidden');
      scheduleHudAutoHide();
    }

    function hideHudNow() {
      document.body.classList.add('hud-hidden');
      if (hudTimer) clearTimeout(hudTimer);
    }

    function handleCanvasTap() {
      if (document.body.classList.contains('hud-hidden')) {
        showHud();
      } else if (hasFrame) {
        hideHudNow();
      }
    }

    function scheduleHudAutoHide() {
      if (hudTimer) clearTimeout(hudTimer);
      if (!hasFrame) return;
      hudTimer = setTimeout(() => {
        document.body.classList.add('hud-hidden');
      }, 4500);
    }

    let stageCanvas = document.getElementById('stage-canvas');
    let stageCtx = stageCanvas ? stageCanvas.getContext('2d', { alpha: false, desynchronized: true }) : null;
    let webrtcVideo = document.getElementById('webrtc-video');
    let wakePulseCanvas = document.getElementById('wake-pulse-canvas');
    let wakePulseCtx = wakePulseCanvas ? wakePulseCanvas.getContext('2d') : null;
    let captureMediaStream = null;
    let frameDecoding = false;
    let pendingFramePacket = null;
    let lastFrameDrawTs = 0;
    let rxFramesWindow = 0;
    let rxFpsMeasured = 0;
    let rxWindowStart = Date.now();
    let latestSlotMeta = null;

    // Phase C: Ultra-Low-Latency WebRTC H.264 + Clock-Synced Millisecond Telemetry State
    let pc = null;
    let activeTransport = 'WS_CANVAS'; // 'WEBRTC_H264' | 'WS_CANVAS'
    let desiredTransportMode = 'AUTO'; // 'AUTO' | 'WEBRTC' | 'CANVAS_WS'
    let webrtcNegotiating = false;
    let webrtcFailedForSession = false;
    let permanentlyClosed = false;
    let webrtcWatchdogTimer = null;
    let webrtcDisconnectTimer = null;
    let webrtcStatsTimer = null;
    let clockSyncTimer = null;
    let telemetryReportTimer = null;
    let clockOffsetMs = 0;
    let clockSynced = false;
    let networkRttMs = 0;
    let liveHostCaptureMs = 0;
    let liveHostEncodeMs = 0;
    let glassLatencyMs = 0;
    let prevJitterDelaySum = 0;
    let prevJitterEmitted = 0;
    let prevFramesDecoded = 0;
    let webrtcStallTicks = 0;
    let webrtcDims = '';

    function drawWakePulseFrame(phase) {
      if (!wakePulseCtx || !wakePulseCanvas) return;
      const g = 140 + Math.round(90 * Math.abs(Math.sin(phase)));
      wakePulseCtx.fillStyle = '#064E3B';
      wakePulseCtx.fillRect(0, 0, 24, 24);
      wakePulseCtx.fillStyle = 'rgb(16,' + g + ',129)';
      wakePulseCtx.beginPath();
      wakePulseCtx.arc(12, 12, 8, 0, Math.PI * 2);
      wakePulseCtx.fill();
    }

    function updateAwakeBadgeUI() {
      const vid = document.getElementById('nosleep-video');
      const hasApiLock = Boolean(wakeLockObj && !wakeLockObj.released);
      const hasNoSleepVideoLock = Boolean(vid && vid.srcObject && !vid.paused && vid.readyState >= 2);
      const hasWebRtcVideoLock = Boolean(webrtcVideo && webrtcVideo.srcObject && !webrtcVideo.paused && webrtcVideo.readyState >= 2);
      const hasLiveVideoLock = hasNoSleepVideoLock || hasWebRtcVideoLock;
      keepAwakeActive = hasApiLock || hasLiveVideoLock;

      const ind = document.getElementById('stayawake-indicator');
      const btn = document.getElementById('btn-stage-lock');
      if (ind) {
        ind.style.display = 'flex';
        if (hasApiLock && hasLiveVideoLock) {
          ind.style.color = '#10B981';
          ind.style.background = 'rgba(16,185,129,0.16)';
          ind.style.borderColor = 'rgba(16,185,129,0.35)';
          ind.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:#10B981;"></span><span>AWAKE LOCKED</span>';
        } else if (hasLiveVideoLock) {
          ind.style.color = '#10B981';
          ind.style.background = 'rgba(16,185,129,0.16)';
          ind.style.borderColor = 'rgba(16,185,129,0.35)';
          ind.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:#10B981;"></span><span>AWAKE (LIVE VIDEO)</span>';
        } else if (hasApiLock) {
          ind.style.color = '#10B981';
          ind.style.background = 'rgba(16,185,129,0.16)';
          ind.style.borderColor = 'rgba(16,185,129,0.35)';
          ind.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:#10B981;"></span><span>AWAKE (API)</span>';
        } else {
          ind.style.color = '#F59E0B';
          ind.style.background = 'rgba(245,158,11,0.16)';
          ind.style.borderColor = 'rgba(245,158,11,0.4)';
          ind.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:#F59E0B;"></span><span>TAP TO LOCK AWAKE</span>';
        }
      }
      if (btn) {
        btn.classList.toggle('active-ok', keepAwakeActive);
        btn.textContent = keepAwakeActive ? '🟢 Stay-Awake Verified' : '⚡ Tap to Lock Awake';
      }
    }

    async function requestWakeLockSafe() {
      // 1. W3C Screen Wake Lock API (works on HTTPS / localhost / installed PWA)
      try {
        if ('wakeLock' in navigator && (!wakeLockObj || wakeLockObj.released)) {
          wakeLockObj = await navigator.wakeLock.request('screen');
          wakeLockObj.addEventListener('release', () => {
            wakeLockObj = null;
            updateAwakeBadgeUI();
          });
        }
      } catch (e) {}

      // 2. Decoupled Visible Hardware Wake-Lock <video> (keeps phone/tablet 100% awake over HTTP without adding latency to live #stage-canvas!)
      try {
        const vid = document.getElementById('nosleep-video');
        if (vid && wakePulseCanvas && typeof wakePulseCanvas.captureStream === 'function') {
          drawWakePulseFrame(0.5);
          if (!captureMediaStream) {
            captureMediaStream = wakePulseCanvas.captureStream(6);
          }
          if (vid.srcObject !== captureMediaStream) {
            vid.srcObject = captureMediaStream;
          }
          vid.setAttribute('playsinline', '');
          vid.setAttribute('webkit-playsinline', '');
          vid.muted = true;
          // Make the visible wake-lock dot active BEFORE play() so mobile compositors honor hardware wake lock
          vid.classList.add('video-active');
          const playPromise = vid.play();
          if (playPromise && typeof playPromise.then === 'function') {
            await playPromise.catch(() => {
              vid.classList.remove('video-active');
            });
          }
        }
      } catch (e) {}

      updateAwakeBadgeUI();
    }

    // Re-arm keep-awake & resume autoplay-blocked WebRTC video on user interaction / visibility recovery
    ['touchstart', 'pointerdown', 'click', 'keydown'].forEach(evt => {
      window.addEventListener(evt, () => {
        if (!keepAwakeActive) requestWakeLockSafe();
        if (webrtcVideo && webrtcVideo.srcObject && webrtcVideo.paused) {
          webrtcVideo.play().catch(() => {});
        }
      }, { passive: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        requestWakeLockSafe();
        if (webrtcVideo && webrtcVideo.srcObject && webrtcVideo.paused) {
          webrtcVideo.play().catch(() => {});
        }
      }
    });

    // Periodic Stay-Awake pulse & honest watchdog (runs decoupled from main video canvas!)
    let heartbeatTimer = null;
    let wakePhase = 0;
    function startSurfaceHeartbeat() {
      if (heartbeatTimer) return;
      heartbeatTimer = setInterval(() => {
        wakePhase += 0.45;
        drawWakePulseFrame(wakePhase);
        const vid = document.getElementById('nosleep-video');
        if (vid && vid.srcObject && vid.paused) {
          vid.play().catch(() => {});
        }
        updateAwakeBadgeUI();
      }, 250);
    }

    async function dismissStayAwakeSplash(ev) {
      if (ev) ev.stopPropagation();
      const splash = document.getElementById('stayawake-splash');
      if (splash) splash.style.display = 'none';

      try {
        const el = document.documentElement;
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
          if (el.requestFullscreen) await el.requestFullscreen();
          else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        }
      } catch (err) {}

      if (webrtcVideo && webrtcVideo.srcObject && webrtcVideo.paused) {
        webrtcVideo.play().catch(() => {});
      }
      await requestWakeLockSafe();
      startSurfaceHeartbeat();
    }

    async function engageStageMode() {
      if (webrtcVideo && webrtcVideo.srcObject && webrtcVideo.paused) {
        webrtcVideo.play().catch(() => {});
      }
      await requestWakeLockSafe();
      startSurfaceHeartbeat();
      try {
        const el = document.documentElement;
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
          if (el.requestFullscreen) await el.requestFullscreen();
          else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        } else {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        }
      } catch (e) {}
      updateAwakeBadgeUI();
      scheduleHudAutoHide();
    }

    function toggleFitMode() {
      fitCover = !fitCover;
      const rot = document.getElementById('stage-rotator');
      rot.classList.toggle('fit-cover', fitCover);
      document.getElementById('btn-fit').textContent = fitCover ? '📐 Fit: Fill' : '📐 Fit: Contain';
      scheduleHudAutoHide();
    }

    function applyRotationGeometry() {
      const rot = document.getElementById('stage-rotator');
      if (rotationDeg === 90 || rotationDeg === 270) {
        rot.style.width = window.innerHeight + 'px';
        rot.style.height = window.innerWidth + 'px';
      } else {
        rot.style.width = '100%';
        rot.style.height = '100%';
      }
      rot.style.transform = 'rotate(' + rotationDeg + 'deg)';
      const wb = document.getElementById('whisper-banner');
      if (wb) {
        wb.style.transform = rotationDeg === 180 ? 'translateX(-50%) rotate(180deg)' : 'translateX(-50%)';
      }
    }

    function cycleRotation() {
      rotationDeg = (rotationDeg + 90) % 360;
      applyRotationGeometry();
      document.getElementById('btn-rotate').textContent = '↻ Rotate: ' + rotationDeg + '°';
      scheduleHudAutoHide();
    }
    window.addEventListener('resize', applyRotationGeometry);

    function cycleDimmer() {
      dimmerIdx = (dimmerIdx + 1) % dimmerLevels.length;
      document.getElementById('dimmer-veil').style.opacity = String(dimmerLevels[dimmerIdx]);
      document.getElementById('btn-dimmer').textContent = '🔆 Dimmer: ' + dimmerLabels[dimmerIdx];
      scheduleHudAutoHide();
    }

    function cyclePipCorner(ev) {
      ev.stopPropagation();
      const rot = document.getElementById('stage-rotator');
      if (!rot.classList.contains('layout-pip')) {
        handleCanvasTap();
        return;
      }
      rot.classList.remove(pipCorners[pipCornerIdx]);
      pipCornerIdx = (pipCornerIdx + 1) % pipCorners.length;
      rot.classList.add(pipCorners[pipCornerIdx]);
    }

    function ackWhisper(ev) {
      ev.stopPropagation();
      document.getElementById('whisper-banner').style.display = 'none';
      fetch('/api/stagelink/slots/' + encodeURIComponent(SLOT_ID) + '/whisper/clear?key=' + encodeURIComponent(authKey), { method: 'POST' }).catch(() => {});
    }

    function refreshMetaTelemetryBar() {
      const bar = document.getElementById('slot-meta-bar');
      if (!bar) return;
      const slot = latestSlotMeta;
      const label = slot ? ((slot.is_frozen ? '❄️ FROZEN • ' : '') + (slot.primary_source_label || slot.source_mode)) : 'Live Stream';
      const transportTag = activeTransport === 'WEBRTC_H264' ? '⚡ WebRTC H.264' : 'Direct Canvas';
      const dims = activeTransport === 'WEBRTC_H264' && webrtcDims
        ? webrtcDims
        : (hasFrame && stageCanvas ? (stageCanvas.width + '×' + stageCanvas.height) : (slot ? (slot.max_width + 'w') : ''));
      const fpsStr = rxFpsMeasured > 0 ? (rxFpsMeasured + ' FPS') : (slot ? (slot.target_fps + ' FPS target') : '');
      const latStr = glassLatencyMs > 0
        ? (glassLatencyMs + 'ms G2G')
        : (slot && slot.capture_ms ? (slot.capture_ms + 'ms host') : '');
      bar.textContent = [transportTag, label, dims, fpsStr, latStr].filter(Boolean).join(' • ');
    }

    function sendWsJson(obj) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(obj)); } catch (e) {}
      }
    }

    function teardownWebRtc(notifyServerInactive) {
      if (webrtcWatchdogTimer) { clearTimeout(webrtcWatchdogTimer); webrtcWatchdogTimer = null; }
      if (webrtcDisconnectTimer) { clearTimeout(webrtcDisconnectTimer); webrtcDisconnectTimer = null; }
      if (webrtcStatsTimer) { clearInterval(webrtcStatsTimer); webrtcStatsTimer = null; }
      const hadPc = Boolean(pc);
      const wasNegotiating = webrtcNegotiating;
      const wasWebRtc = activeTransport === 'WEBRTC_H264';
      webrtcNegotiating = false;
      if (pc) {
        try {
          pc.ontrack = null;
          pc.onconnectionstatechange = null;
          pc.oniceconnectionstatechange = null;
          pc.onicegatheringstatechange = null;
          pc.close();
        } catch (e) {}
        pc = null;
      }
      if (webrtcVideo) {
        try {
          webrtcVideo.onplaying = null;
          webrtcVideo.onloadeddata = null;
          webrtcVideo.pause();
          webrtcVideo.srcObject = null;
        } catch (e) {}
        webrtcVideo.style.display = 'none';
      }
      if (stageCanvas) stageCanvas.style.display = 'block';
      activeTransport = 'WS_CANVAS';
      webrtcDims = '';
      if (notifyServerInactive && (hadPc || wasWebRtc || wasNegotiating)) {
        sendWsJson({ type: 'webrtc_active', active: false });
      }
      refreshMetaTelemetryBar();
    }

    function activateWebRtcSurface() {
      if (!webrtcVideo || !pc) return;
      // H5 FIX: Only hide Direct Canvas & pause WS frames once <video> is ACTUALLY playing (not autoplay-paused on iOS Low Power Mode)
      if (webrtcVideo.paused || webrtcVideo.readyState < 2 || webrtcVideo.videoWidth === 0) return;
      if (webrtcWatchdogTimer) { clearTimeout(webrtcWatchdogTimer); webrtcWatchdogTimer = null; }
      webrtcNegotiating = false;
      pendingFramePacket = null;
      activeTransport = 'WEBRTC_H264';
      webrtcDims = webrtcVideo.videoWidth + '×' + webrtcVideo.videoHeight;
      webrtcVideo.style.display = 'block';
      if (stageCanvas) stageCanvas.style.display = 'none';
      if (!hasFrame) {
        hasFrame = true;
        document.getElementById('standby-card').style.display = 'none';
        scheduleHudAutoHide();
        requestWakeLockSafe();
      }
      sendWsJson({ type: 'webrtc_active', active: true });
      refreshMetaTelemetryBar();
      updateAwakeBadgeUI();
      startWebRtcStatsLoop();
    }

    function startWebRtcStatsLoop() {
      if (webrtcStatsTimer) clearInterval(webrtcStatsTimer);
      prevJitterDelaySum = 0;
      prevJitterEmitted = 0;
      prevFramesDecoded = 0;
      webrtcStallTicks = 0;
      webrtcStatsTimer = setInterval(async () => {
        if (!pc || activeTransport !== 'WEBRTC_H264') return;
        // If iOS/browser paused video unexpectedly, try resuming or fall back to Canvas
        if (webrtcVideo && webrtcVideo.paused) {
          webrtcVideo.play().catch(() => {});
          webrtcStallTicks += 1;
          if (webrtcStallTicks >= 4) {
            webrtcFailedForSession = true;
            teardownWebRtc(true);
            return;
          }
        }
        try {
          const stats = await pc.getStats();
          let fps = 0;
          let jbMs = 0;
          let rttMs = networkRttMs || 0;
          let nominatedRttMs = null;
          let framesDecodedNow = prevFramesDecoded;
          stats.forEach((rep) => {
            if (rep.type === 'inbound-rtp' && rep.kind === 'video') {
              if (typeof rep.framesPerSecond === 'number') fps = Math.round(rep.framesPerSecond);
              if (typeof rep.framesDecoded === 'number') framesDecodedNow = rep.framesDecoded;
              if (rep.frameWidth > 0 && rep.frameHeight > 0) {
                webrtcDims = rep.frameWidth + '×' + rep.frameHeight;
              }
              if (typeof rep.jitterBufferDelay === 'number' && typeof rep.jitterBufferEmittedCount === 'number') {
                const dDelay = rep.jitterBufferDelay - prevJitterDelaySum;
                const dCount = rep.jitterBufferEmittedCount - prevJitterEmitted;
                if (dCount > 0 && dDelay >= 0) {
                  jbMs = Math.round((dDelay / dCount) * 1000);
                }
                prevJitterDelaySum = rep.jitterBufferDelay;
                prevJitterEmitted = rep.jitterBufferEmittedCount;
              }
            } else if (rep.type === 'candidate-pair' && rep.state === 'succeeded' && typeof rep.currentRoundTripTime === 'number') {
              const sampleMs = Math.round(rep.currentRoundTripTime * 1000);
              if (rep.nominated || rep.selected) {
                nominatedRttMs = sampleMs;
              } else if (nominatedRttMs === null) {
                rttMs = sampleMs;
              }
            }
          });
          if (nominatedRttMs !== null) rttMs = nominatedRttMs;
          if (framesDecodedNow === 0) {
            webrtcStallTicks += 1;
            if (webrtcStallTicks >= 4) {
              webrtcFailedForSession = true;
              teardownWebRtc(true);
              return;
            }
          } else {
            webrtcStallTicks = 0;
          }
          prevFramesDecoded = framesDecodedNow;
          if (fps > 0) rxFpsMeasured = fps;
          const hostCap = liveHostCaptureMs || ((latestSlotMeta && latestSlotMeta.capture_ms) ? latestSlotMeta.capture_ms : 3);
          const hostEnc = liveHostEncodeMs || ((latestSlotMeta && latestSlotMeta.encode_ms) ? latestSlotMeta.encode_ms : 5);
          glassLatencyMs = Math.max(hostCap + hostEnc, Math.min(2000, Math.round(hostCap + hostEnc + (rttMs / 2) + jbMs + 4)));
          refreshMetaTelemetryBar();
        } catch (e) {}
      }, 1000);
    }

    function maybeStartWebRtc() {
      if (desiredTransportMode === 'CANVAS_WS') {
        teardownWebRtc(true);
        return;
      }
      if (typeof RTCPeerConnection !== 'function') return;
      if (webrtcNegotiating || activeTransport === 'WEBRTC_H264' || webrtcFailedForSession) return;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      webrtcNegotiating = true;
      sendWsJson({ type: 'webrtc_request' });
      if (webrtcWatchdogTimer) clearTimeout(webrtcWatchdogTimer);
      webrtcWatchdogTimer = setTimeout(() => {
        if (activeTransport !== 'WEBRTC_H264') {
          webrtcFailedForSession = true;
          teardownWebRtc(true);
        }
      }, 4500);
    }

    async function handleWebRtcOffer(sdp) {
      if (!sdp || typeof RTCPeerConnection !== 'function' || desiredTransportMode === 'CANVAS_WS') {
        webrtcNegotiating = false;
        return;
      }
      const localPc = new RTCPeerConnection({ iceServers: [] });
      try {
        teardownWebRtc(false);
        pc = localPc;
        webrtcNegotiating = true;

        const handleConnState = (st) => {
          if (pc !== localPc) return;
          if (st === 'failed' || st === 'closed') {
            webrtcFailedForSession = true;
            teardownWebRtc(true);
          } else if (st === 'disconnected') {
            if (webrtcDisconnectTimer) clearTimeout(webrtcDisconnectTimer);
            webrtcDisconnectTimer = setTimeout(() => {
              if (pc === localPc && (localPc.connectionState === 'disconnected' || localPc.connectionState === 'failed' || localPc.iceConnectionState === 'disconnected' || localPc.iceConnectionState === 'failed')) {
                webrtcFailedForSession = true;
                teardownWebRtc(true);
              }
            }, 1800);
          } else if (st === 'connected' || st === 'completed') {
            if (webrtcDisconnectTimer) { clearTimeout(webrtcDisconnectTimer); webrtcDisconnectTimer = null; }
          }
        };

        localPc.ontrack = (ev) => {
          if (pc !== localPc) return;
          try {
            if (ev.receiver) {
              if ('playoutDelayHint' in ev.receiver) ev.receiver.playoutDelayHint = 0;
              if ('jitterBufferTarget' in ev.receiver) ev.receiver.jitterBufferTarget = 0;
            }
          } catch (e) {}
          if (webrtcVideo) {
            const stream = (ev.streams && ev.streams[0]) ? ev.streams[0] : new MediaStream([ev.track]);
            webrtcVideo.srcObject = stream;
            webrtcVideo.muted = true;
            webrtcVideo.playsInline = true;
            webrtcVideo.onplaying = () => {
              if (pc === localPc && webrtcVideo.videoWidth > 0 && !webrtcVideo.paused) {
                activateWebRtcSurface();
              }
            };
            webrtcVideo.play().then(() => {
              if (pc === localPc && webrtcVideo.videoWidth > 0 && !webrtcVideo.paused) {
                activateWebRtcSurface();
              }
            }).catch(() => {});
          }
        };
        localPc.onconnectionstatechange = () => handleConnState(localPc.connectionState);
        localPc.oniceconnectionstatechange = () => handleConnState(localPc.iceConnectionState);

        await localPc.setRemoteDescription({ type: 'offer', sdp });
        if (pc !== localPc) return;
        const answer = await localPc.createAnswer();
        if (pc !== localPc) return;
        await localPc.setLocalDescription(answer);
        if (pc !== localPc) return;

        // Wait briefly (up to 300ms) for LAN host ICE candidates to finish gathering
        if (localPc.iceGatheringState !== 'complete') {
          await new Promise((resolve) => {
            const t = setTimeout(resolve, 300);
            localPc.onicegatheringstatechange = () => {
              if (pc !== localPc || localPc.iceGatheringState === 'complete') {
                clearTimeout(t);
                resolve();
              }
            };
          });
        }
        if (pc !== localPc) return;

        if (localPc.localDescription && localPc.localDescription.sdp) {
          sendWsJson({ type: 'webrtc_answer', sdp: localPc.localDescription.sdp });
        }
        if (webrtcWatchdogTimer) clearTimeout(webrtcWatchdogTimer);
        webrtcWatchdogTimer = setTimeout(() => {
          if (pc !== localPc) return;
          if (activeTransport !== 'WEBRTC_H264') {
            if (webrtcVideo && webrtcVideo.videoWidth > 0 && webrtcVideo.readyState >= 2 && !webrtcVideo.paused) {
              activateWebRtcSurface();
            } else {
              webrtcFailedForSession = true;
              teardownWebRtc(true);
            }
          }
        }, 4000);
      } catch (e) {
        if (pc === localPc) {
          webrtcFailedForSession = true;
          teardownWebRtc(true);
        } else {
          try { localPc.close(); } catch (_) {}
        }
      }
    }

    function startClockSyncAndTelemetryLoops() {
      if (clockSyncTimer) clearInterval(clockSyncTimer);
      if (telemetryReportTimer) clearInterval(telemetryReportTimer);
      sendWsJson({ type: 'sync_ping', t0: Date.now() });
      clockSyncTimer = setInterval(() => {
        sendWsJson({ type: 'sync_ping', t0: Date.now() });
      }, 2500);
      telemetryReportTimer = setInterval(() => {
        if (hasFrame) {
          sendWsJson({
            type: 'rx_telemetry',
            glass_ms: glassLatencyMs || 0,
            rx_fps: rxFpsMeasured || 0,
            transport: activeTransport,
          });
        }
      }, 1200);
    }

    function applySlotMetadata(slot) {
      if (!slot) return;
      const prevMode = desiredTransportMode;
      latestSlotMeta = slot;
      desiredTransportMode = slot.transport_mode || 'AUTO';
      if (desiredTransportMode !== prevMode) {
        webrtcFailedForSession = false;
      }
      // M8 FIX: When FOH stops sharing (primary_source_id cleared), cleanly return to Standby screen
      if (!slot.primary_source_id) {
        teardownWebRtc(true);
        hasFrame = false;
        pendingFramePacket = null;
        if (stageCanvas && stageCtx) {
          stageCtx.fillStyle = '#000000';
          stageCtx.fillRect(0, 0, stageCanvas.width, stageCanvas.height);
        }
      } else if (desiredTransportMode === 'CANVAS_WS') {
        // H6 FIX: Unconditionally tear down WebRTC even mid-negotiation when FOH locks Direct Canvas
        teardownWebRtc(true);
      } else {
        maybeStartWebRtc();
      }
      document.getElementById('slot-title-bar').textContent = (slot.name || SLOT_ID) + ' • 📍 ' + (slot.stage_zone || 'Stage');
      refreshMetaTelemetryBar();

      document.getElementById('flash-slot-title').textContent = slot.name || SLOT_ID;
      document.getElementById('flash-slot-zone').textContent = '📍 ' + (slot.stage_zone || 'Stage');
      document.getElementById('flash-overlay').style.display = slot.is_flashing ? 'flex' : 'none';
      document.getElementById('blackout-curtain').style.display = slot.is_blackout ? 'block' : 'none';
      document.getElementById('min-banner').style.display = slot.source_minimized ? 'inline-flex' : 'none';

      // Always 100% clean full-screen stage layout
      const rot = document.getElementById('stage-rotator');
      rot.classList.remove('layout-side-70-30', 'layout-side-50-50', 'layout-top-bottom', 'layout-pip');
      rot.classList.add('layout-single');

      // Whisper banner
      const wb = document.getElementById('whisper-banner');
      if (slot.active_whisper && slot.active_whisper.message) {
        wb.className = 'whisper-' + (slot.active_whisper.tone || 'INFO');
        document.getElementById('whisper-text').textContent = '💬 ' + slot.active_whisper.message;
        wb.style.display = 'flex';
      } else {
        wb.style.display = 'none';
      }

      if (!hasFrame) {
        document.getElementById('standby-card').style.display = 'block';
        if (!slot.primary_source_id) {
          document.getElementById('standby-title').textContent = 'Live Link Connected';
          document.getElementById('standby-sub').textContent = 'Preparing stage receiver. Waiting for live video frames from XTEON FOH Workstation.';
        } else if (slot.source_missing) {
          document.getElementById('standby-title').textContent = 'Source Window Closed or Unassigned';
          document.getElementById('standby-sub').textContent = 'Select an active window or screen for "' + slot.name + '" in Xteon FOH.';
        } else {
          document.getElementById('standby-title').textContent = 'Connecting Live Stream...';
          document.getElementById('standby-sub').textContent = 'Receiving stream from "' + (slot.primary_source_label || slot.name) + '"...';
        }
      }
    }

    function renderFramePacket(pkt) {
      if (activeTransport === 'WEBRTC_H264') return;
      if (frameDecoding) {
        // Drop stale frames so receiver latency never queues up
        pendingFramePacket = pkt;
        return;
      }
      decodeAndPaintFrame(pkt);
    }

    async function decodeAndPaintFrame(pkt) {
      if (!stageCanvas || !stageCtx || !pkt || !pkt.jpegSlice) return;
      frameDecoding = true;
      try {
        const blob = new Blob([pkt.jpegSlice], { type: 'image/jpeg' });
        if (typeof createImageBitmap === 'function') {
          const bmp = await createImageBitmap(blob);
          if (stageCanvas.width !== bmp.width || stageCanvas.height !== bmp.height) {
            stageCanvas.width = bmp.width;
            stageCanvas.height = bmp.height;
          }
          stageCtx.drawImage(bmp, 0, 0);
          bmp.close();
        } else {
          await new Promise((resolve) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => {
              if (stageCanvas.width !== img.naturalWidth || stageCanvas.height !== img.naturalHeight) {
                stageCanvas.width = img.naturalWidth;
                stageCanvas.height = img.naturalHeight;
              }
              stageCtx.drawImage(img, 0, 0);
              URL.revokeObjectURL(url);
              resolve();
            };
            img.onerror = () => { URL.revokeObjectURL(url); resolve(); };
            img.src = url;
          });
        }
        lastFrameDrawTs = Date.now();
        if (pkt.captureEpochMs > 0 && clockSynced) {
          const measured = Math.round((lastFrameDrawTs + clockOffsetMs) - pkt.captureEpochMs);
          if (measured >= 1 && measured < 2500) {
            glassLatencyMs = Math.max(pkt.hostMs || 1, measured);
          }
        } else if (pkt.hostMs > 0) {
          glassLatencyMs = pkt.hostMs + Math.round((networkRttMs || 8) / 2);
        }
        rxFramesWindow += 1;
        const dt = lastFrameDrawTs - rxWindowStart;
        if (dt >= 1000) {
          rxFpsMeasured = Math.round((rxFramesWindow * 1000) / Math.max(1, dt));
          rxFramesWindow = 0;
          rxWindowStart = lastFrameDrawTs;
          refreshMetaTelemetryBar();
        }
        if (activeTransport !== 'WEBRTC_H264') {
          stageCanvas.style.display = 'block';
        }
        if (!hasFrame) {
          hasFrame = true;
          document.getElementById('standby-card').style.display = 'none';
          refreshMetaTelemetryBar();
          scheduleHudAutoHide();
          requestWakeLockSafe();
        }
      } catch (e) {
      } finally {
        frameDecoding = false;
        if (pendingFramePacket && activeTransport !== 'WEBRTC_H264') {
          const next = pendingFramePacket;
          pendingFramePacket = null;
          decodeAndPaintFrame(next);
        } else {
          pendingFramePacket = null;
        }
      }
    }

    async function checkAuthAndConnect() {
      try {
        const res = await fetch('/api/auth/check?key=' + encodeURIComponent(authKey));
        if (res.status === 401) {
          document.getElementById('pin-gate').style.display = 'flex';
          return;
        }
      } catch (e) {}
      document.getElementById('pin-gate').style.display = 'none';
      connectWebSocket();
    }

    async function submitPin() {
      const val = document.getElementById('pin-field').value.trim();
      const errEl = document.getElementById('pin-err');
      errEl.textContent = '';
      try {
        const res = await fetch('/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: val })
        });
        if (!res.ok) {
          errEl.textContent = 'Invalid PIN. Check Xteon Mobile QR modal.';
          return;
        }
        const data = await res.json();
        authKey = data.session_token || val;
        try { localStorage.setItem('xteon_auth_key', authKey); } catch (e) {}
        permanentlyClosed = false;
        document.getElementById('pin-gate').style.display = 'none';
        connectWebSocket();
      } catch (e) {
        errEl.textContent = 'Network unreachable.';
      }
    }

    function connectWebSocket() {
      if (permanentlyClosed) return;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (ws) {
        try { ws.onclose = null; ws.onerror = null; ws.close(); } catch (e) {}
        ws = null;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = proto + '//' + window.location.host + '/ws/stage/' + encodeURIComponent(SLOT_ID) + '?key=' + encodeURIComponent(authKey) + '&cid=' + encodeURIComponent(clientCid);
      try {
        ws = new WebSocket(wsUrl);
        ws.binaryType = 'arraybuffer';
      } catch (e) {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        webrtcFailedForSession = false;
        const lbl = document.getElementById('conn-label');
        if (lbl) lbl.textContent = 'LIVE LINK CONNECTED';
        if (!hasFrame) {
          document.getElementById('standby-title').textContent = 'Live Link Connected';
          document.getElementById('standby-sub').textContent = 'Preparing stage receiver. Waiting for live video frames from XTEON FOH Workstation.';
        }
        startClockSyncAndTelemetryLoops();
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === 'slot_state') applySlotMetadata(msg.slot);
            else if (msg.type === 'sync_pong' && typeof msg.server_ms === 'number' && typeof msg.t0 === 'number') {
              const nowLocal = Date.now();
              const rtt = Math.max(0, nowLocal - msg.t0);
              networkRttMs = networkRttMs > 0 ? Math.round(networkRttMs * 0.7 + rtt * 0.3) : rtt;
              const sampleOffset = msg.server_ms - (msg.t0 + rtt / 2);
              clockOffsetMs = clockSynced ? (clockOffsetMs * 0.75 + sampleOffset * 0.25) : sampleOffset;
              clockSynced = true;
              if (typeof msg.capture_ms === 'number') liveHostCaptureMs = msg.capture_ms;
              if (typeof msg.encode_ms === 'number') liveHostEncodeMs = msg.encode_ms;
            } else if (msg.type === 'webrtc_offer' && msg.sdp) {
              handleWebRtcOffer(msg.sdp);
            } else if (msg.type === 'webrtc_unavailable') {
              webrtcFailedForSession = true;
              teardownWebRtc(false);
            } else if (msg.type === 'slot_removed') {
              // H4 FIX: Mark permanently closed & detach handlers so ws.close() never triggers a 900ms reconnect storm
              permanentlyClosed = true;
              hasFrame = false;
              pendingFramePacket = null;
              if (clockSyncTimer) { clearInterval(clockSyncTimer); clockSyncTimer = null; }
              if (telemetryReportTimer) { clearInterval(telemetryReportTimer); telemetryReportTimer = null; }
              teardownWebRtc(false);
              if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
              if (ws) { try { ws.onclose = null; ws.onerror = null; ws.close(); } catch(e){} ws = null; }
              document.getElementById('standby-card').style.display = 'block';
              document.getElementById('standby-title').textContent = 'Receiver Disconnected';
              document.getElementById('standby-sub').innerHTML = 'This stage receiver was removed by the FOH operator.<br><br><a href="/stage" style="display:inline-block;padding:8px 16px;background:var(--cyan);color:#000;border-radius:8px;font-weight:bold;text-decoration:none;">Connect Available Screen</a>';
            } else if (msg.type === 'slot_reset') {
              hasFrame = false;
              pendingFramePacket = null;
              teardownWebRtc(false);
              if (ws) { try { ws.onclose = null; ws.onerror = null; ws.close(); } catch(e){} ws = null; }
              document.getElementById('standby-card').style.display = 'block';
              document.getElementById('standby-title').textContent = 'Live Link Connected';
              document.getElementById('standby-sub').textContent = 'Standby. Waiting for FOH operator to share application or screen.';
              scheduleReconnect();
            } else if (msg.type === 'unauthorized') {
              permanentlyClosed = true;
              teardownWebRtc(false);
              if (clockSyncTimer) { clearInterval(clockSyncTimer); clockSyncTimer = null; }
              if (telemetryReportTimer) { clearInterval(telemetryReportTimer); telemetryReportTimer = null; }
              if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
              if (ws) { try { ws.onclose = null; ws.onerror = null; ws.close(); } catch(e){} ws = null; }
              document.getElementById('pin-gate').style.display = 'flex';
            }
          } catch (e) {}
        } else if (ev.data instanceof ArrayBuffer && ev.data.byteLength > 2) {
          const bytes = new Uint8Array(ev.data);
          if (bytes[0] === 0x11 && bytes.byteLength > 11) {
            const dv = new DataView(ev.data);
            const hi = dv.getUint32(1, false);
            const lo = dv.getUint32(5, false);
            const captureEpochMs = hi * 4294967296 + lo;
            const hostMs = dv.getUint16(9, false);
            renderFramePacket({ captureEpochMs, hostMs, jpegSlice: bytes.subarray(11) });
          } else if (bytes[0] === 0x01) {
            renderFramePacket({ captureEpochMs: 0, hostMs: 0, jpegSlice: bytes.subarray(1) });
          }
        }
      };

      ws.onclose = () => {
        pendingFramePacket = null;
        if (clockSyncTimer) { clearInterval(clockSyncTimer); clockSyncTimer = null; }
        if (telemetryReportTimer) { clearInterval(telemetryReportTimer); telemetryReportTimer = null; }
        teardownWebRtc(false);
        if (permanentlyClosed) return;
        // Hold last clean frame on screen (never flash browser error page!)
        const meta = document.getElementById('slot-meta-bar');
        if (meta) meta.textContent = 'Reconnecting to FOH...';
        scheduleReconnect();
      };

      ws.onerror = () => {
        try { if (ws) ws.close(); } catch (e) {}
      };
    }

    function scheduleReconnect() {
      if (permanentlyClosed || reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectWebSocket();
      }, 900);
    }

    checkAuthAndConnect();
  </script>
</body>
</html>"##;

    template.replace("__SLOT_ID__", &safe_slot)
}

pub fn render_screen_tester_html() -> &'static str {
    r##"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <title>⚡ Xteon Screen Tester</title>
  <style>
    :root {
      --bg: #121214;
      --header-bg: rgba(22, 22, 26, 0.96);
      --card: #18181c;
      --card-border: #2a2a32;
      --subcard: #141417;
      --text-main: #f3f4f6;
      --text-muted: #9ca3af;
      --gold: #d4b28c;
      --gold-bg: rgba(212, 178, 140, 0.12);
      --gold-border: rgba(212, 178, 140, 0.35);
      --amber: #f59e0b;
      --amber-bg: rgba(245, 158, 11, 0.15);
      --amber-border: rgba(245, 158, 11, 0.38);
      --emerald: #10b981;
      --emerald-bg: rgba(16, 185, 129, 0.15);
      --emerald-border: rgba(16, 185, 129, 0.35);
      --cyan: #38bdf8;
      --cyan-bg: rgba(56, 189, 248, 0.14);
      --cyan-border: rgba(56, 189, 248, 0.35);
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, sans-serif;
      -webkit-tap-highlight-color: transparent;
    }
    body {
      background: var(--bg);
      color: var(--text-main);
      min-height: 100vh;
      min-height: 100dvh;
      padding: 0 0 calc(40px + env(safe-area-inset-bottom)) 0;
      display: flex;
      flex-direction: column;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 50;
      background: var(--header-bg);
      border-bottom: 1px solid var(--card-border);
      padding: max(12px, env(safe-area-inset-top)) 16px 12px 16px;
      -webkit-backdrop-filter: blur(12px);
      backdrop-filter: blur(12px);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: linear-gradient(135deg, #f59e0b, #d4b28c);
      color: #0b0c0e;
      font-size: 18px;
      font-weight: 900;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(245, 158, 11, 0.25);
    }
    .brand-title {
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.5px;
      color: var(--text-main);
    }
    .brand-subtitle {
      font-size: 11px;
      color: var(--gold);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-weight: 600;
    }
    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .live-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: var(--emerald-bg);
      color: var(--emerald);
      border: 1px solid var(--emerald-border);
    }
    .live-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--emerald);
      box-shadow: 0 0 8px var(--emerald);
      animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.85); }
    }
    .btn-refresh {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      background: var(--subcard);
      border: 1px solid var(--card-border);
      color: var(--text-muted);
      font-size: 16px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s;
    }
    .btn-refresh:active {
      transform: rotate(180deg) scale(0.92);
      color: var(--gold);
    }
    .main-content {
      padding: 16px;
      max-width: 680px;
      margin: 0 auto;
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .status-banner {
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--card);
      border: 1px solid var(--card-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
    }
    .status-text {
      color: var(--text-muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .status-count {
      color: var(--text-main);
      font-weight: 700;
    }
    .awake-indicator {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 600;
      color: var(--gold);
      background: var(--gold-bg);
      border: 1px solid var(--gold-border);
      padding: 2px 7px;
      border-radius: 6px;
    }
    .displays-grid {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .display-card {
      background: var(--card);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
      transition: border-color 0.2s ease;
    }
    .display-card.flashing {
      border-color: var(--amber);
      box-shadow: 0 0 24px rgba(245, 158, 11, 0.4);
    }
    .display-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }
    .display-title-group {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .display-number-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .screen-badge {
      font-size: 11px;
      font-weight: 800;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--amber-bg);
      color: var(--amber);
      border: 1px solid var(--amber-border);
    }
    .primary-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--cyan-bg);
      color: var(--cyan);
      border: 1px solid var(--cyan-border);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .display-name {
      font-size: 16px;
      font-weight: 700;
      color: var(--text-main);
      word-break: break-word;
    }
    .display-specs {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: var(--text-muted);
      display: flex;
      flex-wrap: wrap;
      gap: 8px 12px;
      padding: 8px 12px;
      background: var(--subcard);
      border-radius: 8px;
      border: 1px solid var(--card-border);
    }
    .spec-item {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .btn-flash {
      width: 100%;
      min-height: 52px;
      border-radius: 12px;
      background: linear-gradient(180deg, rgba(245, 158, 11, 0.22), rgba(212, 178, 140, 0.14));
      border: 1.5px solid var(--amber);
      color: #fbbf24;
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.4px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow: 0 4px 14px rgba(245, 158, 11, 0.2);
      transition: all 0.15s ease;
      touch-action: manipulation;
    }
    .btn-flash:active {
      transform: scale(0.97);
      background: rgba(245, 158, 11, 0.4);
      color: #fff;
      box-shadow: 0 0 20px rgba(245, 158, 11, 0.6);
    }
    .btn-flash.flashing-btn {
      background: #f59e0b;
      color: #0b0c0e;
      border-color: #f59e0b;
      box-shadow: 0 0 28px rgba(245, 158, 11, 0.8);
    }
    .help-card {
      background: var(--subcard);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 14px;
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.5;
      display: flex;
      gap: 10px;
    }
    .help-icon {
      color: var(--gold);
      font-size: 16px;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .toast {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(20px);
      background: #18181c;
      color: #f3f4f6;
      border: 1px solid var(--amber);
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.8), 0 0 16px rgba(245, 158, 11, 0.35);
      padding: 10px 18px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 700;
      opacity: 0;
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      pointer-events: none;
      z-index: 100;
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
    }
    .toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
    .empty-state {
      padding: 32px 16px;
      text-align: center;
      color: var(--text-muted);
      font-size: 13px;
      background: var(--card);
      border: 1px dashed var(--card-border);
      border-radius: 16px;
    }
  </style>
</head>
<body>
  <!-- Offscreen generator canvas (never display:none so WebKit captureStream stays active) -->
  <canvas id="awake-pulse-canvas" width="44" height="18" style="position:fixed;left:-9999px;top:-9999px;width:44px;height:18px;"></canvas>

  <header class="topbar">
    <div class="brand">
      <div class="brand-icon">⚡</div>
      <div>
        <div class="brand-title">XTEON COMPANION</div>
        <div class="brand-subtitle">SCREEN TESTER</div>
      </div>
    </div>
    <div class="topbar-actions">
      <div class="live-badge">
        <span class="live-dot"></span>
        <span>CONNECTED</span>
      </div>
      <button id="btn-refresh" class="btn-refresh" title="Refresh Displays" onclick="loadDisplays(true)">↻</button>
    </div>
  </header>

  <main class="main-content">
    <div class="status-banner">
      <div class="status-text">
        <span>Detected: </span>
        <span id="displays-count" class="status-count">Scanning...</span>
      </div>
      <div id="awake-indicator" class="awake-indicator" onclick="initStayAwake()" style="cursor:pointer;">
        <video id="nosleep-video" playsinline webkit-playsinline muted autoplay style="width:22px;height:12px;border-radius:3px;object-fit:cover;background:#0b0c0e;"></video>
        <span id="awake-label">Tap to Lock Awake</span>
      </div>
    </div>

    <div id="displays-list" class="displays-grid">
      <div class="empty-state">Scanning for connected displays...</div>
    </div>

    <div class="help-card">
      <div class="help-icon">💡</div>
      <div>
        <strong>Walk-the-Room Mode:</strong> Tap any <strong>Flash Screen</strong> button to verify cable routing, projector alignment, and display numbering across your venue.
      </div>
    </div>
  </main>

  <div id="toast" class="toast">
    <span style="color:#f59e0b;">⚡</span>
    <span id="toast-text">Flash command sent</span>
  </div>

  <script>
    let displaysCache = [];
    let wakeLock = null;
    let pulseStream = null;
    let pulsePhase = 0;

    function startLivePulseCanvas() {
      const cvs = document.getElementById('awake-pulse-canvas');
      if (!cvs || cvs._started) return;
      cvs._started = true;
      const ctx = cvs.getContext('2d');
      setInterval(() => {
        if (!ctx) return;
        pulsePhase = (pulsePhase + 1) % 44;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 44, 18);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x < 44; x += 2) {
          const y = 9 + Math.sin((x + pulsePhase) * 0.35) * 5;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }, 200);
    }

    function refreshAwakeStatus() {
      const vid = document.getElementById('nosleep-video');
      const lbl = document.getElementById('awake-label');
      const hasApi = Boolean(wakeLock && !wakeLock.released);
      const hasVid = Boolean(vid && vid.srcObject && !vid.paused && vid.readyState >= 2);
      if (lbl) {
        lbl.textContent = (hasApi || hasVid) ? 'Awake Locked' : 'Tap to Lock Awake';
      }
    }

    // Verified Live-Video + WakeLock Stay-Awake Engine (works over plain local HTTP)
    async function initStayAwake() {
      startLivePulseCanvas();
      try {
        if ('wakeLock' in navigator && (!wakeLock || wakeLock.released)) {
          wakeLock = await navigator.wakeLock.request('screen');
          wakeLock.addEventListener('release', () => { wakeLock = null; refreshAwakeStatus(); });
        }
      } catch (e) {}

      try {
        const vid = document.getElementById('nosleep-video');
        const cvs = document.getElementById('awake-pulse-canvas');
        if (vid && cvs && typeof cvs.captureStream === 'function') {
          if (!pulseStream) pulseStream = cvs.captureStream(5);
          if (vid.srcObject !== pulseStream) vid.srcObject = pulseStream;
          vid.setAttribute('playsinline', '');
          vid.setAttribute('webkit-playsinline', '');
          vid.muted = true;
          const p = vid.play();
          if (p && p.then) await p.catch(() => {});
        }
      } catch (e) {}

      refreshAwakeStatus();
    }

    ['click', 'touchstart', 'visibilitychange'].forEach(evt => {
      document.addEventListener(evt, () => {
        if (evt === 'visibilitychange' && document.visibilityState !== 'visible') return;
        initStayAwake();
      }, { passive: true });
    });
    initStayAwake();
    setInterval(refreshAwakeStatus, 3000);

    function showToast(msg) {
      const t = document.getElementById('toast');
      const txt = document.getElementById('toast-text');
      txt.innerText = msg;
      t.classList.add('show');
      setTimeout(() => {
        t.classList.remove('show');
      }, 2200);
    }

    async function flashDisplay(id, osIndex, name) {
      if (navigator.vibrate) {
        try { navigator.vibrate([60, 40, 60]); } catch (e) {}
      }
      const card = document.getElementById('card-' + id);
      const btn = document.getElementById('btn-flash-' + id);
      if (card) card.classList.add('flashing');
      if (btn) {
        btn.classList.add('flashing-btn');
        btn.innerText = '⚡ FLASHING...';
      }
      showToast('⚡ Flashing Screen ' + osIndex + ' (' + name + ')');

      try {
        await fetch('/api/flash/' + encodeURIComponent(id), { method: 'POST' });
      } catch (e) {
        console.error('Flash failed', e);
      }

      setTimeout(() => {
        if (card) card.classList.remove('flashing');
        if (btn) {
          btn.classList.remove('flashing-btn');
          btn.innerText = '⚡ Flash Screen (' + osIndex + ')';
        }
      }, 1400);
    }

    async function loadDisplays(manual = false) {
      const refreshBtn = document.getElementById('btn-refresh');
      if (manual && refreshBtn) refreshBtn.style.transform = 'rotate(360deg)';

      try {
        const res = await fetch('/api/displays');
        if (!res.ok) throw new Error('Status ' + res.status);
        const displays = await res.json();
        displaysCache = displays;

        const countEl = document.getElementById('displays-count');
        if (countEl) {
          countEl.innerText = displays.length + ' Physical Display' + (displays.length === 1 ? '' : 's');
        }

        const container = document.getElementById('displays-list');
        if (!container) return;

        if (!displays || displays.length === 0) {
          container.innerHTML = '<div class="empty-state">No active display outputs detected.<br><span style="font-size:11px;color:#9ca3af;margin-top:6px;display:inline-block;">Connect an HDMI, DisplayPort, or virtual display on the PC to test.</span></div>';
          return;
        }

        container.innerHTML = displays.map(d => {
          const escHtml = (v) => String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
          const safeDomId = String(d.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
          const isPrimary = d.is_primary || d.os_index === 1;
          const alias = d.custom_alias || d.name || ('Display ' + d.os_index);
          const port = d.port_type || (isPrimary ? 'Internal / Primary' : 'External Video Out');
          const resText = (d.width && d.height) ? (d.width + ' × ' + d.height) : 'Unknown Resolution';
          const hzText = d.refresh_rate_hz ? (' @ ' + d.refresh_rate_hz + 'Hz') : '';
          const boundsText = d.bounds ? ('pos: ' + d.bounds.x + ', ' + d.bounds.y) : '';

          return `
            <div id="card-${safeDomId}" class="display-card">
              <div class="display-header">
                <div class="display-title-group">
                  <div class="display-number-row">
                    <span class="screen-badge">SCREEN ${Number(d.os_index) || 0}</span>
                    ${isPrimary ? '<span class="primary-badge">PRIMARY</span>' : ''}
                  </div>
                  <div class="display-name">${escHtml(alias)}</div>
                </div>
              </div>

              <div class="display-specs">
                <div class="spec-item">📐 <strong>${escHtml(resText + hzText)}</strong></div>
                <div class="spec-item">🔌 <span>${escHtml(port)}</span></div>
                ${boundsText ? '<div class="spec-item">📍 <span>' + escHtml(boundsText) + '</span></div>' : ''}
              </div>

              <button
                id="btn-flash-${safeDomId}"
                class="btn-flash"
                data-disp-id="${escHtml(d.id)}"
                data-os-index="${Number(d.os_index) || 0}"
                data-alias="${escHtml(alias)}"
                onclick="flashDisplay(this.dataset.dispId, Number(this.dataset.osIndex), this.dataset.alias)"
              >
                ⚡ Flash Screen (${Number(d.os_index) || 0})
              </button>
            </div>
          `;
        }).join('');
      } catch (err) {
        console.error('Error fetching displays', err);
      } finally {
        if (manual && refreshBtn) {
          setTimeout(() => { refreshBtn.style.transform = 'none'; }, 400);
        }
      }
    }

    loadDisplays();
    setInterval(() => loadDisplays(false), 3000);
  </script>
</body>
</html>"##
}

pub fn render_companion_director_html() -> &'static str {
    r##"<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <title>Xteon Mobile & StageLink Director</title>
  <style>
    :root, [data-theme="dark"] {
      --bg: #07090E;
      --header-bg: rgba(14, 17, 26, 0.94);
      --card: #121622;
      --subcard: #0A0D14;
      --border: #232B3E;
      --text: #F8FAFC;
      --muted: #94A3B8;
      --cyan: #06B6D4;
      --cyan-bg: rgba(6, 182, 212, 0.15);
      --cyan-border: rgba(6, 182, 212, 0.4);
      --amber: #F59E0B;
      --amber-bg: rgba(245, 158, 11, 0.15);
      --amber-border: rgba(245, 158, 11, 0.4);
      --emerald: #10B981;
      --emerald-bg: rgba(16, 185, 129, 0.15);
      --emerald-border: rgba(16, 185, 129, 0.4);
      --rose: #F43F5E;
      --rose-bg: rgba(244, 63, 94, 0.15);
      --rose-border: rgba(244, 63, 94, 0.4);
    }
    [data-theme="light"] {
      --bg: #F8FAFC;
      --header-bg: rgba(255, 255, 255, 0.95);
      --card: #FFFFFF;
      --subcard: #F1F5F9;
      --border: #CBD5E1;
      --text: #0F172A;
      --muted: #475569;
      --cyan: #0284C7;
      --cyan-bg: #E0F2FE;
      --cyan-border: #0284C7;
      --amber: #B45309;
      --amber-bg: #FEF3C7;
      --amber-border: #D97706;
      --emerald: #047857;
      --emerald-bg: #D1FAE5;
      --emerald-border: #059669;
      --rose: #BE123C;
      --rose-bg: #FFE4E6;
      --rose-border: #E11D48;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; -webkit-tap-highlight-color: transparent; }
    body {
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      min-height: 100dvh;
      padding-bottom: calc(80px + env(safe-area-inset-bottom));
    }

    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: var(--header-bg);
      border-bottom: 1px solid var(--border);
      padding: max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 12px max(16px, env(safe-area-inset-left));
      -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
    }
    .topbar-inner {
      max-width: 1180px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .logo { width: 34px; height: 34px; border-radius: 9px; background: linear-gradient(135deg, #06B6D4, #2563EB); color: #000; font-weight: 900; font-size: 13px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .title { font-weight: 800; font-size: 15px; }
    .subtitle { font-size: 11px; color: var(--muted); }

    .container {
      max-width: 1180px;
      margin: 0 auto;
      padding: 16px max(14px, env(safe-area-inset-right)) 24px max(14px, env(safe-area-inset-left));
    }

    .grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 14px;
    }
    @media (min-width: 700px) {
      .grid { grid-template-columns: repeat(2, 1fr); }
    }

    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.08);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 800;
      padding: 4px 9px;
      border-radius: 7px;
      border: 1px solid transparent;
    }
    .b-cyan { background: var(--cyan-bg); color: var(--cyan); border-color: var(--cyan-border); }
    .b-amber { background: var(--amber-bg); color: var(--amber); border-color: var(--amber-border); }
    .b-emerald { background: var(--emerald-bg); color: var(--emerald); border-color: var(--emerald-border); }
    .b-rose { background: var(--rose-bg); color: var(--rose); border-color: var(--rose-border); }

    .btn {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 11px;
      border: 1px solid var(--border);
      background: var(--subcard);
      color: var(--text);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: all 0.15s;
      text-decoration: none;
    }
    .btn:active { transform: scale(0.98); }
    .btn-cyan { background: var(--cyan-bg); color: var(--cyan); border-color: var(--cyan-border); }
    .btn-amber { background: var(--amber-bg); color: var(--amber); border-color: var(--amber-border); }
    .btn-emerald { background: var(--emerald-bg); color: var(--emerald); border-color: var(--emerald-border); }
    .btn-rose { background: var(--rose-bg); color: var(--rose); border-color: var(--rose-border); }

    .btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .btn-row > .btn { flex: 1 1 auto; }

    .spec-box {
      font-size: 12px;
      color: var(--muted);
      background: var(--subcard);
      border: 1px solid var(--border);
      padding: 8px 11px;
      border-radius: 10px;
    }

    .input {
      width: 100%;
      min-height: 44px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--subcard);
      color: var(--text);
      font-size: 16px;
      outline: none;
    }
    .input:focus { border-color: var(--cyan); }

    /* Thumb-Friendly Sticky Bottom Navigation Bar */
    .bottom-nav {
      position: fixed;
      bottom: 0; left: 0; right: 0;
      z-index: 35;
      background: var(--header-bg);
      border-top: 1px solid var(--border);
      padding: 8px max(12px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
      -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
    }
    .bottom-nav-inner {
      max-width: 680px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .tab-btn {
      min-height: 46px;
      border-radius: 11px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }
    .tab-btn.active {
      background: var(--cyan-bg);
      color: var(--cyan);
      border-color: var(--cyan-border);
    }

    /* Modal Sheet for Routing / Slot Creation */
    .sheet-backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      background: rgba(0, 0, 0, 0.72);
      display: none;
      align-items: flex-end;
      justify-content: center;
      padding: 12px;
    }
    @media (min-width: 640px) {
      .sheet-backdrop { align-items: center; }
    }
    .sheet {
      width: min(100%, 500px);
      max-height: 86dvh;
      overflow-y: auto;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    #pin-gate {
      position: fixed;
      inset: 0;
      z-index: 60;
      background: var(--bg);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }

    .toast {
      position: fixed;
      bottom: calc(76px + env(safe-area-inset-bottom));
      left: 50%;
      transform: translateX(-50%);
      background: var(--cyan);
      color: #FFF;
      padding: 10px 18px;
      border-radius: 999px;
      font-weight: 800;
      font-size: 12px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s;
      z-index: 55;
      box-shadow: 0 8px 24px rgba(0,0,0,0.35);
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="logo">XT</div>
        <div>
          <div class="title">XTEON DIRECTOR</div>
          <div class="subtitle" id="conn-sub">Live FOH Companion & StageLink</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <button class="btn" onclick="toggleTheme()" id="btn-theme" style="min-height:38px;padding:0 11px;">🌙 Dark</button>
      </div>
    </div>
  </header>

  <main class="container">
    <!-- Toolbar for current tab -->
    <div id="tab-header" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;"></div>
    <div id="main-grid" class="grid"></div>
  </main>

  <nav class="bottom-nav">
    <div class="bottom-nav-inner">
      <button class="tab-btn active" id="tab-stagelink" onclick="switchTab('STAGELINK')">📡 StageLink</button>
      <button class="tab-btn" id="tab-displays" onclick="switchTab('DISPLAYS')">🖥️ Displays</button>
      <button class="tab-btn" id="tab-windows" onclick="switchTab('WINDOWS')">🪟 Windows</button>
    </div>
  </nav>

  <!-- Create Wireless Slot Modal Sheet -->
  <div id="slot-sheet" class="sheet-backdrop" onclick="if(event.target===this)closeSlotSheet()">
    <div class="sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="font-size:16px;font-weight:800;">+ New Wireless Stage Monitor</h3>
        <button class="btn" style="min-height:36px;padding:0 10px;" onclick="closeSlotSheet()">✕</button>
      </div>
      <label style="font-size:12px;font-weight:700;color:var(--muted);">Monitor Name</label>
      <input id="new-slot-name" class="input" value="Stage Confidence Monitor" />
      <label style="font-size:12px;font-weight:700;color:var(--muted);">Stage Zone</label>
      <input id="new-slot-zone" class="input" value="Stage Center" />
      <label style="font-size:12px;font-weight:700;color:var(--muted);">Source Window or Screen</label>
      <select id="new-slot-src" class="input"></select>
      <div class="btn-row" style="margin-top:6px;">
        <button class="btn" onclick="closeSlotSheet()">Cancel</button>
        <button class="btn btn-cyan" onclick="createSlotAndOpen(false)">Create Slot</button>
        <button class="btn btn-emerald" onclick="createSlotAndOpen(true)">▶️ Create & Open Here</button>
      </div>
    </div>
  </div>

  <!-- Route Window Modal Sheet -->
  <div id="route-sheet" class="sheet-backdrop" onclick="if(event.target===this)closeRouteSheet()">
    <div class="sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 id="route-sheet-title" style="font-size:16px;font-weight:800;">Route Window to Screen</h3>
        <button class="btn" style="min-height:36px;padding:0 10px;" onclick="closeRouteSheet()">✕</button>
      </div>
      <div id="route-win-list" style="display:flex;flex-direction:column;gap:8px;"></div>
    </div>
  </div>

  <!-- FOH PIN Gate -->
  <div id="pin-gate">
    <div class="card" style="width:min(92vw,380px);text-align:center;padding:24px;">
      <h2 style="font-size:18px;font-weight:800;">🔒 FOH Companion Lock</h2>
      <p style="font-size:12px;color:var(--muted);">Enter the active FOH PIN shown in Xteon Desktop (Mobile QR):</p>
      <input id="pin-input" class="input" type="text" inputmode="numeric" placeholder="000-000" style="text-align:center;font-size:20px;font-weight:800;letter-spacing:3px;" onkeydown="if(event.key==='Enter')verifyPin()" />
      <div id="pin-err" style="color:var(--rose);font-size:12px;font-weight:700;min-height:16px;"></div>
      <button class="btn btn-cyan" onclick="verifyPin()">Unlock FOH Companion</button>
    </div>
  </div>

  <div id="toast" class="toast">Action Triggered</div>

  <script>
    const urlParams = new URLSearchParams(window.location.search);
    function safeStorageGet(k, fallback) {
      try { return localStorage.getItem(k) || fallback; } catch (e) { return fallback; }
    }
    let authKey = urlParams.get('key') || safeStorageGet('xteon_auth_key', '');
    if (urlParams.get('key')) {
      try { localStorage.setItem('xteon_auth_key', authKey); } catch (e) {}
    }
    const clientId = safeStorageGet('xteon_cid', '') || ('mob_' + Math.random().toString(36).slice(2, 10));
    try { localStorage.setItem('xteon_cid', clientId); } catch (e) {}

    let activeTab = 'STAGELINK';
    let displaysData = [];
    let slotsData = [];
    let windowsData = [];
    let routeTargetDisplay = null;
    let draftWhispers = {};

    (function initTheme() {
      const saved = safeStorageGet('xteon_web_theme', 'dark');
      setTheme(saved);
    })();

    function setTheme(t) {
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('xteon_web_theme', t); } catch (e) {}
      const btn = document.getElementById('btn-theme');
      if (btn) btn.textContent = t === 'light' ? '☀️ Light' : '🌙 Dark';
    }
    function toggleTheme() {
      setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
    }

    function showToast(msg) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.style.opacity = '1';
      setTimeout(() => { t.style.opacity = '0'; }, 2200);
    }

    function esc(s) {
      return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }

    function apiUrl(path) {
      const sep = path.includes('?') ? '&' : '?';
      return path + sep + 'key=' + encodeURIComponent(authKey) + '&cid=' + encodeURIComponent(clientId);
    }

    async function verifyPin() {
      const pin = document.getElementById('pin-input').value.trim();
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      if (!res.ok) {
        document.getElementById('pin-err').textContent = 'Incorrect PIN.';
        return;
      }
      const d = await res.json();
      authKey = d.session_token || pin;
      try { localStorage.setItem('xteon_auth_key', authKey); } catch (e) {}
      document.getElementById('pin-gate').style.display = 'none';
      syncAll();
    }

    function switchTab(tab) {
      activeTab = tab;
      document.getElementById('tab-stagelink').classList.toggle('active', tab === 'STAGELINK');
      document.getElementById('tab-displays').classList.toggle('active', tab === 'DISPLAYS');
      document.getElementById('tab-windows').classList.toggle('active', tab === 'WINDOWS');
      renderCurrentTab();
    }

    async function syncAll() {
      try {
        const [dRes, sRes, wRes] = await Promise.all([
          fetch(apiUrl('/api/displays')),
          fetch(apiUrl('/api/stagelink/slots')),
          fetch(apiUrl('/api/windows'))
        ]);
        if (dRes.status === 401 || sRes.status === 401) {
          document.getElementById('pin-gate').style.display = 'flex';
          return;
        }
        document.getElementById('pin-gate').style.display = 'none';
        displaysData = await dRes.json();
        slotsData = await sRes.json();
        windowsData = await wRes.json();
        document.getElementById('conn-sub').textContent =
          displaysData.length + ' Screens • ' + slotsData.length + ' Wireless Stage • ' + windowsData.length + ' Windows';
        renderCurrentTab();
      } catch (e) {
        document.getElementById('conn-sub').textContent = 'Reconnecting to Xteon FOH...';
      }
    }

    function renderCurrentTab() {
      const header = document.getElementById('tab-header');
      const grid = document.getElementById('main-grid');

      if (activeTab === 'STAGELINK') {
        header.innerHTML = `
          <div>
            <div style="font-size:15px;font-weight:800;">Wireless StageLink Monitors (${slotsData.length})</div>
            <div style="font-size:12px;color:var(--muted);">Turn this tablet/phone into a live wireless stage screen or send cues</div>
          </div>
          <button class="btn btn-cyan" onclick="openSlotSheet()">+ New Wireless Stage Monitor</button>
        `;
        if (slotsData.length === 0) {
          grid.innerHTML = `
            <div class="card" style="grid-column:1/-1;text-align:center;padding:28px;">
              <div style="font-size:16px;font-weight:800;">No Wireless Stage Monitors Active Yet</div>
              <div style="font-size:13px;color:var(--muted);max-width:440px;margin:4px auto 12px;">Create a Wireless StageLink slot to stream any countdown timer, presentation, or broadcast window directly to this device with zero app install.</div>
              <div><button class="btn btn-cyan" onclick="openSlotSheet()">+ Create First Stage Monitor</button></div>
            </div>
          `;
          return;
        }
        grid.innerHTML = slotsData.map(s => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <div>
                <span class="badge b-cyan">📡 ${esc(s.source_mode)} • ${s.connected_clients} Viewing</span>
                <div style="font-size:16px;font-weight:800;margin-top:6px;">${esc(s.name)}</div>
                <div style="font-size:12px;color:var(--muted);">📍 ${esc(s.stage_zone)}</div>
              </div>
              ${s.is_frozen ? '<span class="badge b-amber">❄️ FROZEN</span>' : ''}
              ${s.is_blackout ? '<span class="badge b-rose">⬛ BLACKOUT</span>' : ''}
            </div>
            <div class="spec-box">
              🎯 Source: <strong>${esc(s.primary_source_label)}</strong>
              ${s.secondary_source_label ? (' + <strong>' + esc(s.secondary_source_label) + '</strong>') : ''}
            </div>
            ${s.source_minimized ? `
              <button class="btn btn-amber" onclick="restoreMin('${esc(s.primary_source_id)}')">⚠️ Source Minimized — Tap to Restore Behind</button>
            ` : ''}
            <a class="btn btn-emerald" href="/stage/${encodeURIComponent(s.id)}?key=${encodeURIComponent(authKey)}">
              ▶️ Use This Device as "${esc(s.name)}"
            </a>
            <div class="btn-row">
              <button class="btn btn-amber" onclick="postAct('/api/stagelink/slots/${encodeURIComponent(s.id)}/flash', '⚡ Flashing tablet')">⚡ Flash</button>
              <button class="btn" onclick="toggleSlotFreeze('${esc(s.id)}', ${!s.is_frozen})">${s.is_frozen ? '▶️ Unfreeze' : '❄️ Freeze'}</button>
              <button class="btn" onclick="toggleSlotBlackout('${esc(s.id)}', ${!s.is_blackout})">${s.is_blackout ? '💡 Unblank' : '⬛ Blackout'}</button>
            </div>
            <div style="display:flex;gap:6px;">
              <input id="whisp-${esc(s.id)}" class="input" placeholder="Stage Whisper (e.g. Wrap up in 2m)..." value="${esc(draftWhispers[s.id] || '')}" oninput="draftWhispers['${esc(s.id)}'] = this.value" onkeydown="if(event.key==='Enter')sendWhisper('${esc(s.id)}')" />
              <button class="btn btn-cyan" onclick="sendWhisper('${esc(s.id)}')">💬 Send</button>
              <button class="btn btn-rose" onclick="deleteSlot('${esc(s.id)}')">🗑️</button>
              ${s.active_whisper ? `<button class="btn btn-rose" onclick="clearWhisper('${esc(s.id)}')">✕</button>` : ''}
            </div>
          </div>
        `).join('');
      } else if (activeTab === 'DISPLAYS') {
        header.innerHTML = `
          <div>
            <div style="font-size:15px;font-weight:800;">Physical Display Outputs (${displaysData.length})</div>
            <div style="font-size:12px;color:var(--muted);">Flash screens, inspect resolution, or route windows remotely</div>
          </div>
          <button class="btn btn-amber" onclick="recallStrayWindows()">🛡️ Recall Stray Windows to FOH</button>
        `;
        grid.innerHTML = displaysData.map(d => {
          const onThis = windowsData.filter(w => w.display_os_index === d.os_index && !w.is_minimized);
          return `
            <div class="card">
              <div>
                <span class="badge ${d.is_primary ? 'b-cyan' : 'b-emerald'}">Screen ${d.os_index} • ${esc(d.port_type)}</span>
                <div style="font-size:16px;font-weight:800;margin-top:6px;">${esc(d.custom_alias || d.name)}</div>
                <div style="font-size:12px;color:var(--muted);">📍 ${esc(d.stage_zone || 'Stage Area')}</div>
              </div>
              <div class="spec-box">
                📐 ${d.width}×${d.height} @ ${d.refresh_rate_hz}Hz
                <div style="margin-top:4px;">🪟 Active Windows: <strong>${onThis.length ? onThis.map(w => esc(w.title)).slice(0,2).join(', ') : 'Desktop Only'}</strong></div>
              </div>
              <div class="btn-row">
                <button class="btn btn-amber" onclick="postAct('/api/flash/${encodeURIComponent(d.id)}', '⚡ Flashing Screen ' + ${d.os_index})">⚡ Flash</button>
                <button class="btn btn-cyan" onclick="openRouteSheet(${d.os_index})">🎯 Route App Here</button>
              </div>
            </div>
          `;
        }).join('');
      } else {
        header.innerHTML = `
          <div>
            <div style="font-size:15px;font-weight:800;">Open Host Application Windows (${windowsData.length})</div>
            <div style="font-size:12px;color:var(--muted);">Restore minimized timers or beam any window to a wireless stage screen</div>
          </div>
          <button class="btn btn-amber" onclick="recallStrayWindows()">🛡️ Recall Stray Windows</button>
        `;
        grid.innerHTML = windowsData.filter(w => !w.is_xteon_self).map(w => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
              <div>
                <span class="badge ${w.is_minimized ? 'b-amber' : 'b-cyan'}">${w.is_minimized ? '⚠️ MINIMIZED' : ('Screen ' + (w.display_os_index || 1))}</span>
                <div style="font-size:15px;font-weight:800;margin-top:6px;word-break:break-word;">${esc(w.title)}</div>
                <div style="font-size:12px;color:var(--muted);">${esc(w.process_name)}</div>
              </div>
              ${w.is_pinned_stage ? '<span class="badge b-emerald">📌 Pinned</span>' : ''}
            </div>
            <div class="btn-row">
              ${w.is_minimized ? `<button class="btn btn-amber" onclick="restoreMin('W:${esc(w.hwnd_id)}')">🔄 Restore Behind</button>` : ''}
              <button class="btn btn-emerald" onclick="quickCastWindow('${esc(w.hwnd_id)}')">📡 Stream Here</button>
            </div>
          </div>
        `).join('');
      }
    }

    async function postAct(path, msg, bodyObj) {
      if (msg) showToast(msg);
      await fetch(apiUrl(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyObj ? JSON.stringify(bodyObj) : '{}'
      });
      syncAll();
    }

    function toggleSlotFreeze(id, freeze) {
      postAct('/api/stagelink/slots/' + encodeURIComponent(id) + '/freeze', freeze ? '❄️ Stage Frozen' : '▶️ Stage Live', { frozen: freeze });
    }
    function toggleSlotBlackout(id, blackout) {
      postAct('/api/stagelink/slots/' + encodeURIComponent(id) + '/blackout', blackout ? '⬛ Blackout Active' : '💡 Stage Unblanked', { blackout });
    }
    function sendWhisper(id) {
      const el = document.getElementById('whisp-' + id);
      if (!el || !el.value.trim()) return;
      postAct('/api/stagelink/slots/' + encodeURIComponent(id) + '/whisper', '💬 Whisper Sent', {
        message: el.value.trim(),
        tone: 'WARN',
        duration_seconds: 12
      });
      el.value = '';
    }
    function clearWhisper(id) {
      postAct('/api/stagelink/slots/' + encodeURIComponent(id) + '/whisper/clear', 'Whisper Cleared');
    }
    async function deleteSlot(id) {
      if (!confirm('Remove this Wireless Stage monitor slot?')) return;
      await fetch(apiUrl('/api/stagelink/slots/' + encodeURIComponent(id)), { method: 'DELETE' });
      showToast('🗑️ Slot Removed');
      syncAll();
    }
    function restoreMin(rawId) {
      const hwnd = rawId.replace(/^W:/, '');
      postAct('/api/windows/restore', '🔄 Restored Window Behind', { hwnd_id: hwnd });
    }
    async function recallStrayWindows() {
      const res = await fetch(apiUrl('/api/windows/recall'), { method: 'POST' });
      if (res.ok) {
        const d = await res.json();
        showToast('🛡️ Rescued ' + (d.rescued || 0) + ' window(s) to FOH');
        syncAll();
      }
    }

    function openSlotSheet() {
      const sel = document.getElementById('new-slot-src');
      const winOpts = windowsData.filter(w => !w.is_xteon_self).map(w => `<option value="WINDOW|||${esc(w.hwnd_id)}|||${esc(w.title)}">🪟 Window: ${esc(w.title)} (${esc(w.process_name)})</option>`).join('');
      const dispOpts = displaysData.map(d => `<option value="DISPLAY|||${esc(d.id)}|||Screen ${d.os_index}: ${esc(d.custom_alias || d.name)}">🖥️ Screen ${d.os_index}: ${esc(d.custom_alias || d.name)}</option>`).join('');
      sel.innerHTML = winOpts + dispOpts;
      document.getElementById('slot-sheet').style.display = 'flex';
    }
    function closeSlotSheet() { document.getElementById('slot-sheet').style.display = 'none'; }

    async function createSlotAndOpen(openHere) {
      const selVal = document.getElementById('new-slot-src').value;
      if (!selVal) return;
      const [mode, srcId, srcLabel] = selVal.split('|||');
      const name = document.getElementById('new-slot-name').value.trim() || 'Stage Confidence Monitor';
      const zone = document.getElementById('new-slot-zone').value.trim() || 'Stage';
      const res = await fetch(apiUrl('/api/stagelink/slots'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          stage_zone: zone,
          source_mode: mode,
          primary_source_id: srcId,
          primary_source_label: srcLabel
        })
      });
      closeSlotSheet();
      if (res.ok) {
        const created = await res.json();
        if (openHere && created.id) {
          window.location.href = '/stage/' + encodeURIComponent(created.id) + '?key=' + encodeURIComponent(authKey);
          return;
        }
        showToast('📡 Stage Slot Created');
        syncAll();
      }
    }

    async function quickCastWindow(hwndId) {
      const win = windowsData.find(w => w.hwnd_id === hwndId);
      const title = win ? win.title : 'Stage Stream';
      const res = await fetch(apiUrl('/api/stagelink/slots'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: title.slice(0, 32),
          stage_zone: 'Mobile Stage',
          source_mode: 'WINDOW',
          primary_source_id: hwndId,
          primary_source_label: title
        })
      });
      if (res.ok) {
        const slot = await res.json();
        window.location.href = '/stage/' + encodeURIComponent(slot.id) + '?key=' + encodeURIComponent(authKey);
      }
    }

    function openRouteSheet(osIdx) {
      routeTargetDisplay = displaysData.find(d => d.os_index === osIdx);
      if (!routeTargetDisplay) return;
      document.getElementById('route-sheet-title').textContent = 'Route App → Screen ' + osIdx;
      const listEl = document.getElementById('route-win-list');
      listEl.innerHTML = windowsData.filter(w => !w.is_xteon_self).map(w => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px;border:1px solid var(--border);border-radius:12px;background:var(--subcard);">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(w.title)}</div>
            <div style="font-size:11px;color:var(--muted);">${esc(w.process_name)}</div>
          </div>
          <button class="btn btn-cyan" style="min-height:38px;" onclick="routeWinNow('${esc(w.hwnd_id)}', true)">Borderless</button>
          <button class="btn" style="min-height:38px;" onclick="routeWinNow('${esc(w.hwnd_id)}', false)">Maximize</button>
        </div>
      `).join('') || '<div style="font-size:13px;color:var(--muted);">No external application windows open.</div>';
      document.getElementById('route-sheet').style.display = 'flex';
    }
    function closeRouteSheet() { document.getElementById('route-sheet').style.display = 'none'; }

    async function routeWinNow(hwndId, borderless) {
      if (!routeTargetDisplay) return;
      closeRouteSheet();
      await postAct('/api/windows/route', '🎯 Window Routed to Screen ' + routeTargetDisplay.os_index, {
        hwnd_id: hwndId,
        display_id: routeTargetDisplay.id,
        borderless_fullscreen: borderless,
        pin_to_stage: true
      });
    }

    syncAll();
    setInterval(syncAll, 2000);
  </script>
</body>
</html>"##
}
