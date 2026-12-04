# Xteon Pro AV
> **The Offline-First Display Topology, Pre-Production Rig Planner & Millisecond StageLink™ Workspace for Pro AV & Live Production**

[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blue.svg)](#)
[![Version](https://img.shields.io/badge/Version-v1.5.0-cyan.svg)](#)
[![Tech Stack](https://img.shields.io/badge/Core-Rust%20%2B%20Tauri%20v2-orange.svg)](#)
[![Streaming](https://img.shields.io/badge/StageLink-DXGI%20%2B%20WebRTC%20H.264-emerald.svg)](#)
[![UI](https://img.shields.io/badge/UI-React%20%2B%20React%20Flow%20v12%20%2B%20Tailwind-61dafb.svg)](#)
[![Tests](https://img.shields.io/badge/Verified-Rust%2011%2F11%20%7C%20QA%205%2F5%20%7C%20E2E%2088%2F88-brightgreen.svg)](#)
[![License](https://img.shields.io/badge/License-Commercial%20%2F%20Proprietary-red.svg)](#)

---

## 1. Executive Summary

**Xteon** is an offline-first desktop engineering suite combining **Pre-Production AV CAD Planning**, **Live Hardware Signal Topology with DXGI Video Previews**, and **Millisecond StageLink™ Wireless Confidence Monitoring** — engineered for live concerts, corporate keynotes, broadcast trucks, houses of worship, and touring AV crews.

**Xteon streamlines the entire show lifecycle into 3 synchronized workspaces:**

1. 🎨 **PLAN — Pre-Production Rig Studio ("CAD for Pro AV"):**
   * **Multi-Discipline Hardware Library:** Video sources, switchers, LED processors, projectors, displays, **Audio consoles & Dante stageboxes**, **AV-over-IP switches & NDI encoders**, **DMX lighting consoles**, and **production intercoms**.
   * **Custom Venue Gear Creator:** Define and save reusable custom devices with custom input/output ports and bandwidth limits.
   * **Inline Site Reference Photos & Global Lightbox:** Attach rack rear photos and cable-run pictures directly onto Plan nodes and cable pathways, toggle them inline on the canvas, inspect full-screen, and embed them in Blueprint PDFs.
   * **Native OS Save-As & Crew Deliverables:** Clean project-named exports for `.xteon` plans, **Brother P-Touch & Brady Cable Labels CSV**, **15-Column Cable Pull Lists**, **Stage Patch Sheet PDF**, **Equipment BOM PDF**, **High-Res Schematic PNG**, and **11×17 Tabloid / A3 Vector Blueprints**.

2. 🔴 **LIVE — Multiview Grid & Hardware Signal Topology Map:**
   * **Dedicated Hardware Map (`Signal Topology Map`):** Visualizes physical GPU ports (HDMI, DisplayPort, USB-C, eDP), OS-wireless displays, cameras, and virtual splitter/DA branches — kept completely separate from StageLink wireless receivers.
   * **Targeted DXGI Live Video Preview (Right Inspector):** Click any output node to see smooth 1–3ms Windows DXGI GPU live video right inside the Hardware Inspector (External screens auto-play live; Host Screen 1 starts in clean Standby with 1-click preview to prevent Hall-of-Mirrors recursion).
   * **Native Windows `QueryDisplayConfig` + EDID OEM Decoding:** Reads real hardware port types and decodes 3-letter PNP manufacturer IDs directly from Windows.
   * **Zero-Install Pure-Rust LAN mDNS Discovery:** Auto-discovers **NDI, Dante, AirPlay, OSC, and Bitfocus Companion** devices on your venue LAN with 1-click `+ Plan`.
   * **Diagnostics & Show Tools:** Momentary Screen Flash, SMPTE/Overscan/PLUGE Test Patterns, OS Window Director (teleport/pin/recall windows), Acoustic Lip-Sync Delay Calculator ($v = 331.3 + 0.606 \times T^\circ\text{C}$), and **Fork Live Rig to Plan**.

3. 📺 **STAGE — StageLink™ Millisecond Wireless Confidence Studio & StageLink Map:**
   * **Pure-Rust `str0m` WebRTC H.264 + Windows DXGI GPU Capture:** Real-time low-latency Baseline H.264 streaming via OpenH264 over UDP (zero OpenSSL, zero third-party plugins) with automatic Direct-Canvas WebSocket fallback and live **glass-to-glass millisecond (`G2G ms`)** telemetry.
   * **Dedicated StageLink Map + Live Confidence Preview:** Monitor every wireless receiver on its own clean topology graph with a smooth local loopback WebSocket video preview in the StageLink Inspector (without inflating remote client counts).
   * **Real-Video Mobile Stay-Awake Engine:** Uses a genuine playing HTML5 canvas `MediaStream` `<video>` lock + W3C WakeLock + visibility re-arming so iOS/Android stage tablets stay awake reliably over local Wi-Fi HTTP.
   * **Brand-Agnostic App & Desktop Caster:** Cast any application window (slides, countdown timers, media players) or full screen at 20 / 30 / 60 FPS with auto-reattach if a window minimizes or restarts.
   * **Silent Stage Whisper & Panic Controls:** Send private visual cues to specific stage tablets or broadcast to all, plus instant Freeze, Blackout, and Flash controls.

---

## 2. Booth Themes & Show-Day Safety Shields

* **4 Booth-Ready Themes:** **FOH Stage Dark**, true `#000000` **Pure Black (OLED)**, **Broadcast Graphite**, and **High-Noon Daylight**.
* **Caffeine Keep-Awake Shield:** Native OS `SetThreadExecutionState` prevents display sleep or lock screens during live shows.
* **Mirroring Privacy Guard:** Instantly alerts if an external output is accidentally cloned/mirrored onto your FOH laptop screen.
* **Smart TV Anti-Dimming Heartbeat & Calibration Guides:** Defeats Samsung/LG eco-dimming on static slides + built-in PC Mode / Just Scan cheat sheets.
* **Internal Camera Sensor Standby:** Built-in laptop webcams and virtual drivers stay detached by default so privacy LEDs never trigger accidentally.
* **Blackbox Flight Recorder:** Chronological hardware audit log of hotplugs, resolution changes, and safety triggers.

---

## 3. Dual-Port Local LAN Architecture (Zero Cloud Required)

| Port | Service | Purpose |
| :--- | :--- | :--- |
| **Port `8765`** | **StageLink™ + Companion API** | QR-paired StageLink wireless receivers (WebRTC H.264 signaling + Direct-Canvas WS), PIN/session-token security, and Bitfocus Companion / Stream Deck HTTP/WS control. |
| **Port `8766`** | **Mobile Screen Tester** | Dedicated zero-PIN walk-the-room smartphone screen tester for triggering physical display identification flashes from anywhere in the venue. |

---

## 4. Multi-Platform Downloads & Installation Matrix (`v1.5.0`)

| Operating System | Architecture | Package Format | Direct Download Link | Instructions |
| :--- | :--- | :--- | :--- | :--- |
| **🪟 Windows 10 / 11** | 64-bit (`x64`) | **NSIS Installer (`.exe`)** | [⬇️ Download `Xteon_1.5.0_x64-setup.exe`](https://github.com/patrickudo2004/xteon/releases/latest/download/Xteon_1.5.0_x64-setup.exe) | Standard installer with Start Menu & desktop shortcuts |
| **🪟 Windows 10 / 11** | 64-bit (`x64`) | **Windows Installer (`.msi`)** | [⬇️ Download `Xteon_1.5.0_x64_en-US.msi`](https://github.com/patrickudo2004/xteon/releases/latest/download/Xteon_1.5.0_x64_en-US.msi) | Enterprise / silent deployment package for AV IT managers |
| **🍏 macOS** | Universal (`Apple Silicon M1–M4 & Intel`) | **Apple Disk Image (`.dmg`)** | [⬇️ Download `Xteon_1.5.0_universal.dmg`](https://github.com/patrickudo2004/xteon/releases/latest/download/Xteon_1.5.0_universal.dmg) | Mount DMG and drag `Xteon.app` to `/Applications` |
| **🍏 macOS** | Universal (`Apple Silicon & Intel`) | **Application Bundle (`.tar.gz`)** | [⬇️ Download `Xteon.app.tar.gz`](https://github.com/patrickudo2004/xteon/releases/latest/download/Xteon.app.tar.gz) | Standalone app bundle for automated deployment / MDM |
| **🐧 Linux (All Distros)** | 64-bit (`x86_64`) | **Universal Linux (`.AppImage`)** | [⬇️ Download `Xteon_1.5.0_amd64.AppImage`](https://github.com/patrickudo2004/xteon/releases/latest/download/Xteon_1.5.0_amd64.AppImage) | Run `chmod +x Xteon_1.5.0_amd64.AppImage && ./Xteon_1.5.0_amd64.AppImage` |
| **🐧 Linux (Debian / Ubuntu)** | 64-bit (`amd64`) | **Debian Package (`.deb`)** | [⬇️ Download `Xteon_1.5.0_amd64.deb`](https://github.com/patrickudo2004/xteon/releases/latest/download/Xteon_1.5.0_amd64.deb) | Install via `sudo dpkg -i Xteon_1.5.0_amd64.deb` |

> [!TIP]
> **Try the real Xteon interface right in your browser before downloading:**  
> Launch the live interactive web demo at [xteon.app/demo](https://xteon.app/demo) (running the actual compiled Xteon app with simulated displays, StageLink feeds, and sample rigs), or read the full operator manual at [xteon.app/guide](https://xteon.app/guide).

> [!NOTE]
> All releases, release notes, and signed updater manifests (`latest.json`) are published on [GitHub Releases](https://github.com/patrickudo2004/xteon/releases).

---

## 5. Signed In-App Auto-Updater

Xteon includes cryptographically verified in-app updates powered by **Tauri v2 Updater** (`Ed25519` minisign verification):
1. Open **Tools → Check for Updates** in the top navigation bar.
2. Xteon verifies `latest.json` from [patrickudo2004/xteon/releases](https://github.com/patrickudo2004/xteon/releases) (with OS & architecture-aware direct installer fallback).
3. Download with live byte telemetry, automatic signature verification, and 1-click **Relaunch Now** — plus honest offline reporting on air-gapped venue networks.

---

## 6. Development & Building from Source

### Prerequisites
* **Node.js:** v20+
* **Rust:** Stable toolchain (`rustup default stable`)
* **NASM:** Required on Linux/macOS/Windows for OpenH264 SIMD assembly (`brew install nasm` on macOS, `apt install nasm` on Ubuntu/Debian)
* **Tauri CLI:** v2.x (`@tauri-apps/cli` included in `devDependencies`)

### Commands
```bash
# Clone & install dependencies
git clone https://github.com/patrickudo2004/xteon.git
cd xteon
npm install

# Run in Development Mode (Vite + Tauri Desktop)
npm run tauri dev

# Run Rust Unit Tests (DXGI, OpenH264, str0m WebRTC, EDID, mDNS, Security)
cargo test --manifest-path src-tauri/Cargo.toml

# Run All 5 TypeScript Automated QA Suites
npm test

# Build Production Frontend & Run Playwright End-to-End Browser Suite (88 Assertions)
npm run build
npm run test:e2e

# Build Hosted Interactive Web Demo into website/demo/
npm run build:demo

# Build Native Desktop Installers for your current OS
npx tauri build
```

---

## 7. Author & License

* **Project Owner & Lead:** Patrick Udoh ([patrickudo2004@gmail.com](mailto:patrickudo2004@gmail.com))
* **Website & Live Demo:** [https://xteon.app](https://xteon.app) • [https://xteon.app/demo](https://xteon.app/demo)
* **GitHub Repository:** [https://github.com/patrickudo2004/xteon](https://github.com/patrickudo2004/xteon)
* **License:** Proprietary / Commercial Pro AV License. All Rights Reserved.
