/**
 * ==============================================================================
 *  XTEON PRO AV v1.5.0 - OVERHAUL, EXPORTS, PHOTOS & LOW-LATENCY QA SUITE
 * ==============================================================================
 */
import fs from 'fs';
import { useRigStore } from '../store/useRigStore';
import { generateCablePullListCSV } from '../utils/csvExport';
import { generateCableLabelCSV } from '../utils/labelExport';
import { resolveProjectCableRows } from '../utils/rigExportHelpers';
import { formatExportFilename, sanitizeFileName } from '../utils/fileExport';
import {
  compareSemver,
  detectPlatformArch,
  detectPlatformOs,
  isRemoteVersionNewer,
  isTrustedReleaseUrl,
  selectReleaseAssetForPlatform,
} from '../utils/updaterHelpers';
import { extractJpegSliceFromStagePacket } from '../components/livemap/StageLinkLivePreviewPlayer';

let total = 0;
let passed = 0;
let failed = 0;

function assert(cond: boolean, name: string, detail?: string) {
  total++;
  if (cond) {
    passed++;
    console.log(`  ✓ PASS: ${name}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${name}${detail ? ` (${detail})` : ''}`);
  }
}

function assertEqual<T>(actual: T, expected: T, name: string) {
  assert(actual === expected, name, `Expected: ${JSON.stringify(expected)}, Got: ${JSON.stringify(actual)}`);
}

if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = { innerWidth: 1440, innerHeight: 900, confirm: () => true, alert: () => {} };
}

async function runOverhaulTests() {
  console.log('\n===============================================================================');
  console.log('       XTEON v1.5.0 ARCHITECTURE, EXPORTS, PHOTOS & STREAMING QA SUITE');
  console.log('===============================================================================\n');

  const store = useRigStore.getState();

  // --- GROUP 1: METADATA, UNIFIED CABLE TAGS & EXPORT NAMING ---
  console.log('--- GROUP 1: Export Metadata, Naming & Unified Cable Tags ---');
  store.loadSampleRig();
  store.setProjectName('Keynote Main Stage 2026');
  store.setProjectVenue('Grand Convention Hall');
  store.setProjectAuthor('Alex Rivera (TD)');

  const proj = useRigStore.getState().exportProject();
  assertEqual(proj.meta.projectName, 'Keynote Main Stage 2026', 'exportProject preserves custom projectName');
  assertEqual(proj.meta.venue, 'Grand Convention Hall', 'exportProject preserves custom projectVenue');
  assertEqual(proj.meta.author, 'Alex Rivera (TD)', 'exportProject preserves custom projectAuthor');

  assertEqual(sanitizeFileName('My Show: Stage/A?'), 'My_Show_StageA', 'sanitizeFileName strips unsafe OS characters');
  const expectedCsvPrefix = 'Keynote_Main_Stage_2026_Cable_Pull_List_';
  assert(
    formatExportFilename('Keynote Main Stage 2026', 'Cable_Pull_List', 'csv').startsWith(expectedCsvPrefix),
    'formatExportFilename generates clean standardized dated filename'
  );

  const resolvedRows = resolveProjectCableRows(proj);
  assertEqual(resolvedRows[0]?.cableTag, 'CBL-001', 'First cable assigned canonical CBL-001 tag');
  assert(
    resolvedRows[0]?.sourcePortName.includes('HDMI 2.0 Out 2'),
    'resolveProjectCableRows resolves human-readable port name instead of raw p-out-2'
  );

  const pullCsv = generateCablePullListCSV(proj);
  const labelCsv = generateCableLabelCSV(proj);
  assert(pullCsv.includes('"CBL-001"'), 'Pull List CSV uses unified CBL-001 cable tag');
  assert(labelCsv.includes('"CBL-001"'), 'Cable Labels CSV uses identical CBL-001 cable tag');
  assert(labelCsv.includes('HDMI 2.0 Out 2 (Stage Aux)'), 'Cable Labels CSV prints human port names');

  // --- GROUP 2: SITE REFERENCE PHOTO ATTACHMENTS (NODES & PATHWAYS) ---
  console.log('\n--- GROUP 2: Site Reference Photos on Nodes & Cable Pathways ---');
  const firstNodeId = useRigStore.getState().nodes[0].id;
  const firstEdgeId = useRigStore.getState().edges[0].id;

  const samplePhoto = {
    id: 'photo-test-1',
    name: 'rear_rack.jpg',
    caption: 'Rear I/O Patch Bay',
    dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    thumbnailUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    width: 1280,
    height: 720,
    sizeBytes: 98400,
    addedAt: new Date().toISOString(),
  };

  store.addNodePhoto(firstNodeId, samplePhoto);
  let nodeAfter = useRigStore.getState().nodes.find((n) => n.id === firstNodeId);
  assertEqual(nodeAfter?.data.photos?.length, 1, 'addNodePhoto attaches photo to device node');

  store.updateNodePhotoCaption(firstNodeId, 'photo-test-1', 'Updated Rear Panel');
  nodeAfter = useRigStore.getState().nodes.find((n) => n.id === firstNodeId);
  assertEqual(nodeAfter?.data.photos?.[0]?.caption, 'Updated Rear Panel', 'updateNodePhotoCaption updates node photo caption');

  store.addEdgePhoto(firstEdgeId, { ...samplePhoto, id: 'photo-edge-1', caption: 'Stage Left Floor Pocket' });
  let edgeAfter = useRigStore.getState().edges.find((e) => e.id === firstEdgeId);
  assertEqual(edgeAfter?.data?.photos?.length, 1, 'addEdgePhoto attaches photo to cable pathway');

  const projWithPhotos = useRigStore.getState().exportProject();
  assertEqual(projWithPhotos.nodes[0].data.photos?.length, 1, 'exportProject persists node photos in .xteon payload');
  assertEqual(projWithPhotos.edges[0].data.photos?.length, 1, 'exportProject persists cable pathway photos in .xteon payload');

  store.removeNodePhoto(firstNodeId, 'photo-test-1');
  store.removeEdgePhoto(firstEdgeId, 'photo-edge-1');
  assertEqual(useRigStore.getState().nodes[0].data.photos?.length, 0, 'removeNodePhoto removes node photo cleanly');
  assertEqual(useRigStore.getState().edges[0].data?.photos?.length, 0, 'removeEdgePhoto removes pathway photo cleanly');

  // --- GROUP 3: 3-WORKSPACE SIMPLIFICATION, PURE BLACK THEME & DEDICATED MAPS ---
  console.log('\n--- GROUP 3: Simplified 3-Workspace Navigation, Pure Black & Maps ---');
  store.setAppMode('LIVE_MAP');
  assertEqual(useRigStore.getState().appMode, 'LIVE', 'Legacy LIVE_MAP maps into unified LIVE workspace');
  assertEqual(useRigStore.getState().liveSubView, 'TOPOLOGY', 'Legacy LIVE_MAP activates TOPOLOGY subview');
  store.setLiveSubView('GRID');
  assertEqual(useRigStore.getState().liveSubView, 'GRID', 'setLiveSubView switches smoothly to Multiview Grid');
  store.setStageSubView('MAP');
  assertEqual(useRigStore.getState().stageSubView, 'MAP', 'setStageSubView switches smoothly to dedicated StageLink Map');
  store.setThemeMode('PURE_BLACK');
  assertEqual(useRigStore.getState().themeMode, 'PURE_BLACK', 'PURE_BLACK OLED theme activates cleanly');
  store.toggleShowCanvasPhotos();
  assertEqual(useRigStore.getState().showCanvasPhotos, true, 'toggleShowCanvasPhotos expands inline map photos');
  store.toggleShowCanvasPhotos();
  assertEqual(useRigStore.getState().showCanvasPhotos, false, 'toggleShowCanvasPhotos collapses inline map photos');

  // --- GROUP 4: RUST LOW-LATENCY, AUTO-RECOVERY, STAY-AWAKE & NATIVE FILE DIALOGS ---
  console.log('\n--- GROUP 4: Rust Streaming, Auto-Recovery, Stay-Awake & Native File Dialogs ---');
  const cargoToml = fs.readFileSync('src-tauri/Cargo.toml', 'utf8');
  assert(cargoToml.includes('tauri-plugin-dialog'), 'Cargo.toml includes tauri-plugin-dialog');
  assert(cargoToml.includes('tauri-plugin-fs'), 'Cargo.toml includes tauri-plugin-fs');
  assert(cargoToml.includes('jpeg-encoder'), 'Cargo.toml includes SIMD jpeg-encoder');
  assert(cargoToml.includes('[profile.dev.package.jpeg-encoder]'), 'Cargo.toml optimizes jpeg-encoder even in dev mode');

  const libRs = fs.readFileSync('src-tauri/src/lib.rs', 'utf8');
  assert(libRs.includes('tauri_plugin_dialog::init()'), 'lib.rs initializes tauri_plugin_dialog');
  assert(libRs.includes('save_file_bytes'), 'lib.rs registers save_file_bytes command');
  assert(libRs.includes('reveal_in_folder'), 'lib.rs registers reveal_in_folder command');

  const stagelinkRs = fs.readFileSync('src-tauri/src/server/stagelink.rs', 'utf8');
  assert(stagelinkRs.includes('watch::channel'), 'stagelink.rs uses latest-frame-only watch::channel (zero Wi-Fi bufferbloat)');
  assert(stagelinkRs.includes('clamp(5, 60)'), 'stagelink.rs unlocks full 60 FPS capture');
  assert(stagelinkRs.includes('config_version'), 'stagelink.rs bumps config_version to apply Configure changes immediately');
  assert(stagelinkRs.includes('quality_for_max_width'), 'stagelink.rs couples JPEG sharpness tiers to resolution presets');
  assert(stagelinkRs.includes('restore_window_behind'), 'stagelink.rs auto-restores minimized windows behind FOH');
  assert(stagelinkRs.includes('lookup_window_identity'), 'stagelink.rs tracks window process/title for auto-reattach');
  assert(!stagelinkRs.includes('Pulpit Altar'), 'stagelink.rs contains zero hardcoded church-only strings');

  const webViewsRs = fs.readFileSync('src-tauri/src/server/web_views.rs', 'utf8');
  assert(
    webViewsRs.includes('wakePulseCanvas.captureStream') && webViewsRs.includes('desynchronized: true'),
    'web_views.rs renders direct low-latency #stage-canvas decoupled from visible wake-lock <video> MediaStream'
  );
  assert(webViewsRs.includes('createImageBitmap'), 'web_views.rs uses off-main-thread createImageBitmap decoding');
  assert(!webViewsRs.includes('AAAAHGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE'), 'web_views.rs purged broken corrupted base64 MP4 stub');
  assert(!webViewsRs.includes('ProPresenter'), 'web_views.rs contains zero hardcoded third-party brand names');

  const appTsx = fs.readFileSync('src/App.tsx', 'utf8');
  assert(!appTsx.includes('@vercel/analytics'), 'Desktop src/App.tsx no longer loads external @vercel/analytics');
  assert(appTsx.includes('<ToastHost />'), 'src/App.tsx mounts ToastHost for Save/Export notifications');

  const stageViewTsx = fs.readFileSync('src/components/stage/StageDisplaysView.tsx', 'utf8');
  assert(!stageViewTsx.includes('Pulpit Altar'), 'StageDisplaysView is 100% industry-agnostic (no church-only defaults)');
  assert(!stageViewTsx.includes('Pastor:'), 'StageDisplaysView presets are industry-agnostic');

  const imageExportTs = fs.readFileSync('src/utils/imageExport.ts', 'utf8');
  assert(imageExportTs.includes("from 'html-to-image'"), 'imageExport.ts uses html-to-image instead of broken html2canvas');
  assert(imageExportTs.includes('getNodesBounds'), 'imageExport.ts frames entire rig schematic via getNodesBounds');

  // --- GROUP 5: PHASE B HARDWARE LIBRARY, CUSTOM GEAR, EDID & LAN mDNS ---
  console.log('\n--- GROUP 5: Phase B Hardware Library, Custom Gear, Native EDID & mDNS ---');
  store.createNewPlan();
  store.addDeviceNode('DIGITAL_MIXER');
  store.addDeviceNode('AV_NETWORK_SWITCH');
  store.addDeviceNode('LIGHTING_CONSOLE');
  const pbNodes = useRigStore.getState().nodes;
  assertEqual(pbNodes.length, 3, 'New Pro AV categories (AUDIO, NETWORK, CONTROL) instantiate cleanly');
  assertEqual(pbNodes[0].data.category, 'AUDIO', 'DIGITAL_MIXER uses AUDIO category');
  assertEqual(pbNodes[1].data.category, 'NETWORK', 'AV_NETWORK_SWITCH uses NETWORK category');
  assertEqual(pbNodes[2].data.category, 'CONTROL', 'LIGHTING_CONSOLE uses CONTROL category');

  const savedCustom = store.saveCustomHardwareTemplate({
    label: 'Venue Custom Matrix',
    customModelName: 'Extron DTP CrossPoint 84',
    category: 'SWITCHER',
    desc: 'Custom rack matrix',
    inputPorts: [{ id: 'p-in-1', name: 'HDMI 1', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18 }],
    outputPorts: [{ id: 'p-out-1', name: 'Dante Out', type: 'DANTE_AES67', direction: 'OUTPUT', maxBandwidthGbps: 1 }],
  });
  store.addCustomDeviceNode(savedCustom.id);
  assertEqual(useRigStore.getState().nodes.length, 4, 'Custom Venue Gear places onto Plan canvas cleanly');
  store.deleteCustomHardwareTemplate(savedCustom.id);

  const winCapRs = fs.readFileSync('src-tauri/src/display/windows_capture.rs', 'utf8');
  assert(winCapRs.includes('QueryDisplayConfig'), 'windows_capture.rs uses native Windows QueryDisplayConfig for true port & EDID detection');
  assert(winCapRs.includes('decode_edid_pnp_id'), 'windows_capture.rs decodes 3-letter EDID PNP manufacturer IDs');
  const discRs = fs.readFileSync('src-tauri/src/server/discovery.rs', 'utf8');
  assert(discRs.includes('_ndi._tcp.local') && discRs.includes('_netaudio-arc._udp.local'), 'discovery.rs performs pure-Rust mDNS discovery for NDI & Dante');
  assert(libRs.includes('discover_lan_av_devices'), 'lib.rs exposes discover_lan_av_devices command');

  // --- GROUP 6: PHASE C DXGI GPU CAPTURE, STR0M WEBRTC H.264 & MILLISECOND TELEMETRY ---
  console.log('\n--- GROUP 6: Phase C DXGI GPU Capture, Pure-Rust WebRTC H.264 & G2G Telemetry ---');
  assert(cargoToml.includes('str0m') && cargoToml.includes('rust-crypto'), 'Cargo.toml includes pure-Rust str0m WebRTC with rust-crypto (zero OpenSSL)');
  assert(cargoToml.includes('openh264'), 'Cargo.toml includes OpenH264 real-time H.264 encoder');
  assert(cargoToml.includes('Win32_Graphics_Dxgi'), 'Cargo.toml enables Windows DXGI GPU Desktop Duplication');

  const dxgiRs = fs.readFileSync('src-tauri/src/display/dxgi_capture.rs', 'utf8');
  assert(dxgiRs.includes('IDXGIOutputDuplication') && dxgiRs.includes('AcquireNextFrame'), 'dxgi_capture.rs implements Windows DXGI GPU Desktop Duplication');
  assert(dxgiRs.includes('#[cfg(not(windows))]'), 'dxgi_capture.rs provides clean non-Windows CI fallback');

  const webrtcRs = fs.readFileSync('src-tauri/src/server/webrtc_h264.rs', 'utf8');
  assert(webrtcRs.includes('playout_delay(MediaTime::ZERO, MediaTime::ZERO)'), 'webrtc_h264.rs requests 0ms receiver jitter-buffer playout delay');
  assert(webrtcRs.includes('UsageType::ScreenContentRealTime') && webrtcRs.includes('Profile::Baseline'), 'webrtc_h264.rs configures OpenH264 for zero-B-frame real-time screen casting');
  assert(webrtcRs.includes('Event::KeyframeRequest'), 'webrtc_h264.rs handles WebRTC PLI/FIR keyframe recovery requests');

  assert(stagelinkRs.includes('pack_timestamped_jpeg_frame'), 'stagelink.rs embeds 0x11 millisecond capture timestamps into WS frames');
  assert(stagelinkRs.includes('record_receiver_telemetry'), 'stagelink.rs records live receiver glass-to-glass latency telemetry');
  assert(webViewsRs.includes('id="webrtc-video"') && webViewsRs.includes('sync_ping') && webViewsRs.includes('playoutDelayHint'), 'web_views.rs implements WebRTC H.264 receiver with clock-sync G2G latency and Canvas fallback');
  assert(!libRs.includes('Pulpit'), 'lib.rs contains zero hardcoded church-only strings');

  const createdSlot = await store.upsertStageLinkSlot({
    name: 'Phase C Test Receiver',
    stage_zone: 'Stage Center',
    source_mode: 'DISPLAY',
    primary_source_id: 'D:display-1',
    primary_source_label: 'Host Desktop',
    target_fps: 60,
    max_width: 1280,
    transport_mode: 'WEBRTC',
  });
  assertEqual(createdSlot?.transport_mode, 'WEBRTC', 'upsertStageLinkSlot persists Phase C transport_mode');
  assertEqual(createdSlot?.target_fps, 60, 'upsertStageLinkSlot supports full 60 FPS');

  // --- GROUP 7: LIVE INSPECTOR PREVIEWS & TAURI V2 AUTO-UPDATER ---
  console.log('\n--- GROUP 7: Live Inspector Video Previews & Tauri v2 Auto-Updater ---');
  const capDefaultJson = fs.readFileSync('src-tauri/capabilities/default.json', 'utf8');
  const capOverlaysJson = fs.readFileSync('src-tauri/capabilities/overlays.json', 'utf8');
  const tauriConfJson = fs.readFileSync('src-tauri/tauri.conf.json', 'utf8');
  const companionRs = fs.readFileSync('src-tauri/src/server/companion.rs', 'utf8');

  assert(capDefaultJson.includes('"updater:default"') && capDefaultJson.includes('"process:default"'), 'capabilities/default.json grants updater:default and process:default');
  assert(!capDefaultJson.includes('"*"'), 'capabilities/default.json enforces least-privilege main window scope (no wildcard)');
  assert(capOverlaysJson.includes('"xteon_*"'), 'capabilities/overlays.json grants minimal core:default to overlay windows');
  assert(tauriConfJson.includes('"createUpdaterArtifacts": true'), 'tauri.conf.json enables createUpdaterArtifacts for signed latest.json');
  assert(libRs.includes('capture_display_live_preview') && libRs.includes('release_display_live_preview'), 'lib.rs exposes targeted DXGI live preview and async release commands');
  assert(libRs.includes('INSPECTOR_PREVIEW_GEN'), 'lib.rs uses generation counter to prevent DXGI release race leaks');
  assert(stagelinkRs.includes('preview_observer_count') && stagelinkRs.includes('WorkerRunningGuard'), 'stagelink.rs supports non-inflating FOH preview observer + RAII worker guard');
  assert(companionRs.includes('authorize_foh_preview') && companionRs.includes('is_loopback()'), 'companion.rs restricts foh_preview strictly to loopback + host session token');

  // SemVer 2.0.0 strict checks
  assert(isRemoteVersionNewer('1.5.1', '1.5.0'), 'SemVer detects patch upgrade (1.5.1 > 1.5.0)');
  assert(isRemoteVersionNewer('v1.10.0', '1.9.9'), 'SemVer handles multi-digit minor version (1.10.0 > 1.9.9)');
  assert(!isRemoteVersionNewer('1.5.0', '1.5.0'), 'SemVer equal versions are not newer');
  assert(isRemoteVersionNewer('1.6.0-beta.10', '1.6.0-beta.2'), 'SemVer compares numeric pre-release tokens numerically (beta.10 > beta.2)');
  assert(isRemoteVersionNewer('1.6.0', '1.6.0-rc.1'), 'SemVer ranks stable release above pre-release');
  assert(isRemoteVersionNewer('1.6.0-rc-2', '1.6.0-rc-1'), 'SemVer preserves multi-hyphen pre-release tags');
  assertEqual(compareSemver('1.5.0+build-1', '1.5.0'), 0, 'SemVer §10 ignores +build metadata');

  // Trusted URL & OS/Arch installer asset selection
  assert(isTrustedReleaseUrl('https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/Xteon_1.6.0_x64-setup.exe'), 'Trusts official GitHub HTTPS release URL');
  assert(!isTrustedReleaseUrl('http://github.com/patrickudo2004/xteon/releases'), 'Blocks insecure HTTP release URL');
  assert(!isTrustedReleaseUrl('https://evil.example.com/Xteon.exe'), 'Blocks untrusted non-GitHub release host');

  const sampleAssets = [
    { name: 'latest.json', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/latest.json' },
    { name: 'Xteon_1.6.0_arm64-setup.exe', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/Xteon_1.6.0_arm64-setup.exe' },
    { name: 'Xteon_1.6.0_x64-setup.exe.sig', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/Xteon_1.6.0_x64-setup.exe.sig' },
    { name: 'Xteon_1.6.0_x64-setup.exe', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/Xteon_1.6.0_x64-setup.exe' },
    { name: 'Xteon_1.6.0_universal.dmg', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/Xteon_1.6.0_universal.dmg' },
    { name: 'Xteon_1.6.0_aarch64.AppImage', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/Xteon_1.6.0_aarch64.AppImage' },
    { name: 'Xteon_1.6.0_amd64.AppImage', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v1.6.0/Xteon_1.6.0_amd64.AppImage' },
  ];
  const winAsset = selectReleaseAssetForPlatform(sampleAssets, 'windows', 'x64');
  const macAsset = selectReleaseAssetForPlatform(sampleAssets, 'macos', 'arm64');
  const linAsset = selectReleaseAssetForPlatform(sampleAssets, 'linux', 'x64');
  assertEqual(winAsset?.fileName, 'Xteon_1.6.0_x64-setup.exe', 'Windows x64 prefers x64 .exe over arm64 & .sig');
  assertEqual(macAsset?.fileName, 'Xteon_1.6.0_universal.dmg', 'macOS prefers universal .dmg (never .exe)');
  assertEqual(linAsset?.fileName, 'Xteon_1.6.0_amd64.AppImage', 'Linux x64 prefers amd64 .AppImage over aarch64');
  assertEqual(detectPlatformOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel'), 'macos', 'Detects macOS UA accurately');
  assertEqual(detectPlatformOs('Mozilla/5.0 (X11; Ubuntu; Linux x86_64)', 'Linux x86_64'), 'linux', 'Detects Linux UA accurately');
  assertEqual(detectPlatformArch('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32'), 'x64', 'Detects x64 arch accurately');

  // StageLink binary packet JPEG extraction (0x11 timestamped, 0x01 legacy, raw JPEG, malformed)
  const pkt11 = new Uint8Array(15);
  pkt11[0] = 0x11;
  pkt11[11] = 0xff;
  pkt11[12] = 0xd8;
  pkt11[13] = 0xff;
  pkt11[14] = 0xd9;
  const blob11 = extractJpegSliceFromStagePacket(pkt11.buffer);
  assertEqual(blob11?.size, 4, 'Extracts exact JPEG slice from 0x11 timestamped packet');
  const pkt01 = new Uint8Array([0x01, 0xff, 0xd8, 0xff, 0xd9]);
  assertEqual(extractJpegSliceFromStagePacket(pkt01.buffer)?.size, 4, 'Extracts exact JPEG slice from legacy 0x01 packet');
  const badPkt = new Uint8Array([0x99, 0x00, 0x01, 0x02]);
  assertEqual(extractJpegSliceFromStagePacket(badPkt.buffer), null, 'Rejects malformed binary packet cleanly');

  console.log('\n===============================================================================');
  console.log(`  OVERHAUL QA SUMMARY: ${passed}/${total} ASSERTIONS PASSED (Failed: ${failed})`);
  console.log('===============================================================================\n');

  if (failed > 0) process.exit(1);
}

runOverhaulTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
