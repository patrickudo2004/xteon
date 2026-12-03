/**
 * ==============================================================================
 *  XTEON PRO AV v1.5.0 - FULL AUTOMATED BROWSER E2E VERIFICATION SUITE
 * ==============================================================================
 *  Drives the real production Vite bundle in headless Chromium (Edge/Chrome)
 *  across Desktop, Laptop, Tablet, and Mobile Receiver viewports.
 * ==============================================================================
 */
import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';

const PREVIEW_PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

let total = 0;
let passed = 0;
let failed = 0;

function assert(cond, label, detail = '') {
  total++;
  if (cond) {
    passed++;
    console.log(`  ✓ E2E PASS: ${label}`);
  } else {
    failed++;
    console.error(`  ✗ E2E FAIL: ${label}${detail ? ` (${detail})` : ''}`);
  }
}

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

// Valid 4x4 bright cyan PNG bytes for testing photo uploads
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGNg+M/ABMUMDAwMAA4mAQF/8i6TAAAAAElFTkSuQmCC';

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function extractStageReceiverHtml() {
  const src = fs.readFileSync('src-tauri/src/server/web_views.rs', 'utf8').replace(/\r\n/g, '\n');
  const startMarker = 'let template = r##"';
  const endMarker = '"##;\n\n    template.replace';
  const sIdx = src.indexOf(startMarker);
  const eIdx = src.indexOf(endMarker, sIdx);
  if (sIdx < 0 || eIdx < 0) return null;
  return src.slice(sIdx + startMarker.length, eIdx).replace(/__SLOT_ID__/g, 'stage-1');
}

async function runE2E() {
  console.log('\n===============================================================================');
  console.log('       XTEON PRO AV v1.5.0 - PLAYWRIGHT END-TO-END BROWSER SUITE');
  console.log('===============================================================================\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xteon-e2e-'));
  const samplePhotoPath = path.join(tmpDir, 'rack_rear_patch.png');
  fs.writeFileSync(samplePhotoPath, Buffer.from(SAMPLE_PNG_BASE64, 'base64'));

  // Start Vite preview serving real dist/ build directly via Node (clean shutdown on all OSes)
  const viteBin = path.resolve('node_modules', 'vite', 'bin', 'vite.js');
  const serverProc = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1', '--strictPort'],
    { stdio: 'pipe' }
  );

  let browser;
  try {
    const ready = await waitForServer(BASE_URL);
    assert(ready, `Production preview server started at ${BASE_URL}`);
    if (!ready) throw new Error('Vite preview server failed to start');

    const executablePath = findBrowserExecutable();
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${BASE_URL}/?demo=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="nav-tab-plan"]', { timeout: 10000 });

    // -------------------------------------------------------------------------
    // 1. WORKSPACE NAVIGATION & PROJECT RENAMING
    // -------------------------------------------------------------------------
    console.log('--- E2E 1: 3-Workspace Navigation & Project Renaming ---');
    assert(await page.isVisible('[data-testid="nav-tab-plan"]'), 'PLAN workspace tab visible');
    assert(await page.isVisible('[data-testid="nav-tab-live"]'), 'LIVE workspace tab visible');
    assert(await page.isVisible('[data-testid="nav-tab-stage"]'), 'STAGE workspace tab visible');
    assert(await page.isVisible('[data-testid="nav-mobile-companion"]'), 'Mobile Tester button visible in top bar');

    // Rename Project inline
    await page.click('[data-testid="project-name-display"]');
    await page.fill('[data-testid="project-name-input"]', 'Keynote Arena 2026');
    await page.press('[data-testid="project-name-input"]', 'Enter');
    const displayedTitle = await page.textContent('[data-testid="project-name-display"]');
    assert(displayedTitle?.includes('Keynote Arena 2026'), 'Inline project rename applied cleanly');

    // -------------------------------------------------------------------------
    // 2. PLANNER: SAMPLE RIG, NODE & PATHWAY PHOTO UPLOADS, LIGHTBOX, TAGS
    // -------------------------------------------------------------------------
    console.log('\n--- E2E 2: Planner Rig, Node Photos, Pathway Photos & Lightbox ---');
    await page.click('text=Load Sample Rig Template');
    await page.waitForSelector('.react-flow__node', { timeout: 5000 });
    const nodeCount = await page.locator('.react-flow__node').count();
    assert(nodeCount >= 5, `Sample rig rendered ${nodeCount} interactive nodes`);

    // Select first node & upload site photo
    await page.locator('.react-flow__node').first().click({ force: true });
    await page.waitForSelector('[data-testid="photo-file-input"]', { state: 'attached', timeout: 5000 });
    await page.setInputFiles('[data-testid="photo-file-input"]', samplePhotoPath);
    await page.waitForSelector('text=Device Photos (1)', { timeout: 5000 });
    assert(await page.isVisible('text=Device Photos (1)'), 'Photo uploaded & compressed onto Device Node');

    // Verify lightbox opens and closes
    await page.locator('img[alt="rack rear patch"]').first().click();
    await page.waitForSelector('text=Photo 1 of 1', { timeout: 3000 });
    assert(await page.isVisible('text=Photo 1 of 1'), 'Site photo Lightbox viewer opened');
    await page.click('button[aria-label="Close lightbox"]');

    // Select Cable Edge pill (CBL-001) -> edit tag -> upload pathway photo
    await page.locator('text=CBL-001').first().click({ force: true });
    await page.waitForSelector('text=Pathway Inspector', { timeout: 5000 });
    assert(await page.isVisible('text=Pathway Inspector'), 'Clicking CBL-001 pill opens Pathway Inspector');

    const tagInput = page.locator('input[placeholder="CBL-001"]');
    await tagInput.fill('VID-MAIN-01');
    await page.setInputFiles('[data-testid="photo-file-input"]', samplePhotoPath);
    await page.waitForSelector('text=Pathway Photos (1)', { timeout: 5000 });
    assert(await page.isVisible('text=Pathway Photos (1)'), 'Photo uploaded onto Cable Pathway');
    assert(await page.isVisible('text=VID-MAIN-01'), 'Custom Cable Tag VID-MAIN-01 updates live on canvas pill');

    // Verify collapsible inline site photos directly on Plan canvas (nodes + cables)
    await page.waitForSelector('[data-testid="canvas-toggle-photos-btn"]', { timeout: 5000 });
    await page.click('[data-testid="canvas-toggle-photos-btn"]');
    await page.waitForSelector('[data-testid^="node-inline-photos-"]', { timeout: 4000 });
    await page.waitForSelector('[data-testid^="edge-inline-photos-"]', { timeout: 4000 });
    assert(await page.isVisible('[data-testid^="node-inline-photos-"]'), 'Inline site photos expanded directly inside Plan Device Node');
    assert(await page.isVisible('[data-testid^="edge-inline-photos-"]'), 'Inline pathway photos expanded directly on Plan Cable Edge');
    // Click inline photo to verify global Lightbox opens cleanly
    await page.locator('[data-testid^="node-inline-photos-"] img').first().click();
    await page.waitForSelector('button[aria-label="Close canvas photo lightbox"]', { timeout: 3000 });
    assert(await page.isVisible('button[aria-label="Close canvas photo lightbox"]'), 'Global Lightbox opened from inline canvas photo');
    await page.click('button[aria-label="Close canvas photo lightbox"]');
    // Collapse all canvas photos back down cleanly
    await page.click('[data-testid="canvas-toggle-photos-btn"]');
    await page.locator('[data-testid^="node-inline-photos-"]').first().waitFor({ state: 'detached', timeout: 2500 }).catch(() => {});
    assert((await page.locator('[data-testid^="node-inline-photos-"]').count()) === 0, 'Inline canvas photos collapsed cleanly on toggle');

    // Phase B E2E: Expanded Pro AV Library (Audio/Network/Control) + Custom Venue Gear Creator
    await page.fill('[data-testid="palette-search-input"]', 'Dante');
    await page.waitForSelector('[data-testid="palette-item-digital_mixer"]', { timeout: 3000 });
    await page.click('[data-testid="palette-item-digital_mixer"]');
    assert(await page.isVisible('text=FOH Digital Mixing Console'), 'Expanded Hardware Library places AUDIO console onto Plan canvas');
    await page.fill('[data-testid="palette-search-input"]', '');

    await page.click('[data-testid="palette-add-custom-gear-btn"]');
    await page.waitForSelector('[data-testid="custom-gear-name-input"]', { timeout: 4000 });
    await page.fill('[data-testid="custom-gear-name-input"]', 'Yamaha DM7 Custom');
    await page.click('[data-testid="custom-gear-save-place-btn"]');
    await page.waitForSelector('text=Yamaha DM7 Custom', { timeout: 4000 });
    assert(await page.isVisible('text=Yamaha DM7 Custom'), 'Custom Venue Gear modal creates & places custom hardware onto Plan canvas');

    // -------------------------------------------------------------------------
    // 3. EXPORTS & SAVE VERIFICATION (.xteon, CSV, Labels, PDFs, PNG, Blueprint)
    // -------------------------------------------------------------------------
    console.log('\n--- E2E 3: Save Plan & All Export Deliverables ---');

    // Helper to trigger menu item and capture download
    async function triggerFileExport(testId) {
      await page.click('[data-testid="nav-file-menu"]');
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }),
        page.click(`[data-testid="${testId}"]`),
      ]);
      const target = path.join(tmpDir, download.suggestedFilename());
      await download.saveAs(target);
      return { name: download.suggestedFilename(), path: target, buf: fs.readFileSync(target) };
    }

    const xteonDl = await triggerFileExport('menu-save-plan');
    assert(xteonDl.name === 'Keynote_Arena_2026.xteon', `Saved .xteon filename matches project (${xteonDl.name})`);
    const parsedXteon = JSON.parse(xteonDl.buf.toString('utf8'));
    assert(parsedXteon.meta.projectName === 'Keynote Arena 2026', '.xteon JSON persists real projectName');
    assert(parsedXteon.nodes[0].data.photos.length === 1, '.xteon JSON persists embedded node photo');
    assert(parsedXteon.edges[0].data.photos.length === 1, '.xteon JSON persists embedded pathway photo');

    const csvDl = await triggerFileExport('menu-export-csv');
    assert(csvDl.name.startsWith('Keynote_Arena_2026_Cable_Pull_List_'), `Pull List CSV filename clean (${csvDl.name})`);
    const csvText = csvDl.buf.toString('utf8');
    assert(csvText.includes('"VID-MAIN-01"'), 'Pull List CSV uses custom cable tag VID-MAIN-01');
    assert(csvText.includes('HDMI 2.0 Out 2 (Stage Aux)'), 'Pull List CSV prints human port names');

    const labelDl = await triggerFileExport('menu-export-labels');
    assert(labelDl.name.startsWith('Keynote_Arena_2026_Cable_Labels_'), `Cable Labels CSV filename clean (${labelDl.name})`);
    assert(labelDl.buf.toString('utf8').includes('"VID-MAIN-01"'), 'Cable Labels CSV matches VID-MAIN-01 tag');

    const patchPdf = await triggerFileExport('menu-export-patch-pdf');
    assert(patchPdf.name.startsWith('Keynote_Arena_2026_Patch_Sheet_'), `Patch Sheet PDF filename clean (${patchPdf.name})`);
    assert(patchPdf.buf.subarray(0, 5).toString('ascii') === '%PDF-', 'Patch Sheet PDF is valid binary PDF');

    const bomPdf = await triggerFileExport('menu-export-bom-pdf');
    assert(bomPdf.name.startsWith('Keynote_Arena_2026_Equipment_BOM_'), `BOM PDF filename clean (${bomPdf.name})`);
    assert(bomPdf.buf.subarray(0, 5).toString('ascii') === '%PDF-', 'Equipment BOM PDF is valid binary PDF');

    const pngDl = await triggerFileExport('menu-export-png');
    assert(pngDl.name.startsWith('Keynote_Arena_2026_Schematic_Diagram_'), `Schematic PNG filename clean (${pngDl.name})`);
    const isPngMagic =
      pngDl.buf.length > 2000 &&
      pngDl.buf[0] === 0x89 &&
      pngDl.buf[1] === 0x50 &&
      pngDl.buf[2] === 0x4e &&
      pngDl.buf[3] === 0x47;
    assert(isPngMagic, `Schematic Diagram PNG rendered valid high-res image (${pngDl.buf.length} bytes)`);

    // Open Blueprint Modal and verify visual schematic + photos render inside it
    await page.click('[data-testid="nav-file-menu"]');
    await page.click('[data-testid="menu-export-blueprint"]');
    await page.waitForSelector('img[alt="Rig Signal Schematic"]', { timeout: 8000 });
    assert(await page.isVisible('img[alt="Rig Signal Schematic"]'), 'Blueprint Modal embeds visual schematic diagram');
    assert(await page.isVisible('text=4. Site Reference Photos (2)'), 'Blueprint Modal renders attached site photos section');
    await page.click('button[aria-label="Close blueprint modal"]');

    // -------------------------------------------------------------------------
    // 4. LIVE WORKSPACE (MULTIVIEW + HARDWARE TOPOLOGY MAP + RIGHT INSPECTOR)
    // -------------------------------------------------------------------------
    console.log('\n--- E2E 4: Unified LIVE Workspace (Grid + Hardware Topology Map + Pair Fix) ---');
    await page.click('[data-testid="nav-tab-live"]');
    await page.waitForSelector('[data-testid="live-subview-grid"]', { timeout: 4000 });
    assert(await page.isVisible('[data-testid="live-subview-grid"]'), 'LIVE Multiview Grid button visible');
    assert(await page.isVisible('[data-testid="live-subview-topology"]'), 'LIVE Signal Topology Map button visible');

    // Point #1: Pair Stage Receiver button in LIVE opens StageLink QR modal (NOT Mobile Companion 8766)
    await page.click('[data-testid="live-pair-stage-btn"]');
    await page.waitForSelector('text=Pair Stage Receiver (StageLink)', { timeout: 4000 });
    assert(await page.isVisible('text=Pair Stage Receiver (StageLink)'), 'LIVE Pair button opens StageLink QR modal (Port 8765)');

    // Point #4: Automated geometry audit — New Slot button MUST be fully visible inside modal & viewport!
    const pairClipAudit = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="pair-modal-new-slot-btn"]');
      if (!btn) return { ok: false, reason: 'button missing' };
      const modal = btn.closest('.rounded-2xl');
      const br = btn.getBoundingClientRect();
      const mr = modal ? modal.getBoundingClientRect() : { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
      const insideModal = br.left >= mr.left - 1 && br.right <= mr.right + 1 && br.width > 40 && br.height > 20;
      const insideViewport = br.right <= window.innerWidth + 1 && br.bottom <= window.innerHeight + 1;
      return { ok: insideModal && insideViewport, br, mr };
    });
    assert(pairClipAudit.ok, 'Pair Stage Receiver "+ New Slot" button is 100% inside modal & viewport bounds');
    await page.keyboard.press('Escape');

    // Point #5: Hardware Signal Topology Map has its docked Right Inspector & zero StageLink nodes
    await page.click('[data-testid="live-subview-topology"]');
    await page.waitForSelector('.react-flow', { timeout: 4000 });
    await page.waitForSelector('[data-testid="hardware-map-inspector"]', { timeout: 4000 });
    assert(await page.isVisible('.react-flow'), 'Signal Topology Map renders React Flow canvas cleanly');
    assert(await page.isVisible('[data-testid="hardware-map-inspector"]'), 'Signal Topology Map displays Right Hardware Inspector by default');
    const stageNodesInHardwareMap = await page.locator('text=STAGELINK WIRELESS HUB').count();
    assert(stageNodesInHardwareMap === 0, 'Signal Topology Map keeps hardware connections separate from StageLink');

    // Live Display Video Preview Scenario:
    // 1) Multi-display rig defaults to External Display (Screen 2+) -> Auto-Live immediately with full >=160px video box (zero flex collapse!)
    // 2) Freeze/Unfreeze -> Click Host PC (Screen 1) -> Standby (anti-Hall-of-Mirrors) -> 1-click Engage -> Cursor/Pause
    await page.waitForSelector('[data-testid="signal-topology-display-preview"]', { timeout: 4000 });
    await page.waitForTimeout(220);
    const previewBoxRect = await page.locator('[data-testid="signal-topology-display-preview"]').boundingBox();
    assert(
      Boolean(previewBoxRect && previewBoxRect.height >= 160 && previewBoxRect.width >= 200),
      `Signal Topology preview renders at full uncollapsed 16:9 height (${Math.round(previewBoxRect?.width || 0)}x${Math.round(previewBoxRect?.height || 0)}px)`
    );

    const extStatus = await page.locator('[data-testid="topology-preview-status-badge"]').textContent();
    assert(extStatus?.includes('LIVE'), `External display (Screen 2+) auto-plays LIVE preview by default (got "${extStatus}")`);

    // Freeze -> Verify Frozen badge -> Unfreeze -> Verify LIVE resumes
    await page.locator('[data-testid="hardware-map-inspector"] button:has-text("Freeze")').click();
    await page.waitForTimeout(120);
    const frozenStatus = await page.locator('[data-testid="topology-preview-status-badge"]').textContent();
    assert(frozenStatus?.includes('FROZEN'), `Display preview reflects FROZEN state immediately (got "${frozenStatus}")`);
    await page.locator('[data-testid="hardware-map-inspector"] button:has-text("Unfrz")').click();
    await page.waitForTimeout(180);
    const resumedStatus = await page.locator('[data-testid="topology-preview-status-badge"]').textContent();
    assert(resumedStatus?.includes('LIVE'), `Display preview resumes LIVE cleanly after Unfreeze (got "${resumedStatus}")`);

    // Click Host PC node (Screen 1) -> must default to clean Standby (anti-Hall-of-Mirrors) with 1-click Engage
    await page.locator('.react-flow__node[data-id="host-pc"]').click();
    await page.waitForTimeout(180);
    const s1StatusInitial = await page.locator('[data-testid="topology-preview-status-badge"]').textContent();
    assert(s1StatusInitial?.includes('STANDBY'), `Screen 1 defaults to clean Standby (got "${s1StatusInitial}")`);
    assert(await page.isVisible('[data-testid="topology-preview-engage-btn"]'), 'Screen 1 shows 1-click "Preview Host Screen" engage button');

    await page.click('[data-testid="topology-preview-engage-btn"]');
    await page.waitForTimeout(200);
    const s1StatusLive = await page.locator('[data-testid="topology-preview-status-badge"]').textContent();
    assert(s1StatusLive?.includes('LIVE'), `Screen 1 engages into LIVE video preview on click (got "${s1StatusLive}")`);
    await page.click('[data-testid="topology-preview-cursor-btn"]');
    await page.click('[data-testid="topology-preview-toggle-btn"]');
    const s1StatusPaused = await page.locator('[data-testid="topology-preview-status-badge"]').textContent();
    assert(s1StatusPaused?.includes('STANDBY'), `Screen 1 pauses cleanly via toggle button (got "${s1StatusPaused}")`);

    await page.click('[data-testid="live-subview-grid"]');
    await page.click('[data-testid="live-reconcile-btn"]');
    await page.waitForSelector('text=Reconciliation', { timeout: 4000 }).catch(() => {});
    await page.keyboard.press('Escape');
    const closeRec = page.locator('button:has-text("Close")').first();
    if (await closeRec.isVisible().catch(() => false)) await closeRec.click();

    // -------------------------------------------------------------------------
    // 5. STAGE WORKSPACE (STAGE DECKS + DEDICATED STAGELINK MAP + INSPECTOR)
    // -------------------------------------------------------------------------
    console.log('\n--- E2E 5: STAGE Workspace (Decks + StageLink Map + Modals) ---');
    await page.click('[data-testid="nav-tab-stage"]');
    await page.waitForSelector('[data-testid="stage-subview-decks"]', { timeout: 4000 });
    assert(await page.isVisible('[data-testid="stage-subview-decks"]'), 'STAGE Decks sub-view button visible');
    assert(await page.isVisible('[data-testid="stage-subview-map"]'), 'STAGE StageLink Map sub-view button visible');
    await page.waitForSelector('text=Active Broadcast Source Caster', { timeout: 4000 });
    assert(await page.isVisible('text=Active Broadcast Source Caster'), 'Stage Source Caster card visible');

    const whisperInputs = await page.locator('[data-testid="stage-whisper-input"]').count();
    assert(whisperInputs === 1, `Exactly 1 unified Stage Whisper composer (got ${whisperInputs}, zero duplicates)`);

    // Verify dedicated StageLink Map & its right-panel StageLink Inspector with live confidence preview
    await page.click('[data-testid="stage-subview-map"]');
    await page.waitForSelector('text=STAGELINK WIRELESS MAP', { timeout: 4000 });
    await page.waitForSelector('[data-testid="stagelink-map-inspector"]', { timeout: 4000 });
    assert(await page.isVisible('text=STAGELINK WIRELESS MAP'), 'Dedicated StageLink Wireless Map renders in STAGE tab');
    assert(await page.isVisible('[data-testid="stagelink-map-inspector"]'), 'StageLink Map displays Right StageLink Inspector by default');

    await page.click('[data-testid="stage-subview-decks"]');

    // Open QR Pair modal
    await page.click('[data-testid="stage-pair-qr-btn"]');
    await page.waitForSelector('img[alt="StageLink QR"]', { timeout: 5000 });
    assert(await page.isVisible('img[alt="StageLink QR"]'), 'Stage Receiver Pairing QR renders cleanly');
    await page.click('button:has-text("Done")');

    // Phase C E2E: Add Stage Receiver -> Open Configure Drawer -> Test Millisecond WebRTC Transport Selector
    await page.click('[data-testid="stage-add-receiver-btn"]');
    // Add Receiver opens QR modal automatically; close it cleanly
    const qrDoneBtn = page.locator('button:has-text("Done")');
    if (await qrDoneBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
      await qrDoneBtn.click();
    }
    const cfgBtn = page.locator('[data-testid^="stage-configure-btn-"]').first();
    await cfgBtn.waitFor({ state: 'visible', timeout: 4000 });
    await cfgBtn.click();
    await page.waitForSelector('[data-testid="configure-transport-select"]', { timeout: 4000 });
    assert(await page.isVisible('[data-testid="configure-transport-select"]'), 'Phase C Millisecond WebRTC Transport selector visible in Configure Drawer');
    const cfgClipAudit = await page.evaluate(() => {
      const sel = document.querySelector('[data-testid="configure-transport-select"]');
      const saveBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Save Changes'));
      if (!sel || !saveBtn) return false;
      const sr = sel.getBoundingClientRect();
      const br = saveBtn.getBoundingClientRect();
      return sr.right <= window.innerWidth + 1 && br.bottom <= window.innerHeight + 1 && br.right <= window.innerWidth + 1;
    });
    assert(cfgClipAudit, 'Configure Receiver drawer transport selector & Save Changes button fit cleanly in viewport');
    await page.selectOption('[data-testid="configure-transport-select"]', 'CANVAS_WS');
    await page.selectOption('[data-testid="configure-transport-select"]', 'AUTO');
    await page.click('button:has-text("Save Changes")');
    await page.waitForSelector('text=WebRTC Auto', { timeout: 4000 });
    assert(await page.isVisible('text=WebRTC Auto'), 'Stage Receiver card renders Phase C WebRTC transport badge');

    // StageLink Map Live Stream Preview E2E (with active configured slot)
    await page.click('[data-testid="stage-subview-map"]');
    await page.waitForSelector('[data-testid="stagelink-inspector-live-preview"]', { timeout: 4000 });
    await page.waitForTimeout(220);
    const slBoxRect = await page.locator('[data-testid="stagelink-inspector-live-preview"]').boundingBox();
    assert(
      Boolean(slBoxRect && slBoxRect.height >= 160 && slBoxRect.width >= 200),
      `StageLink preview renders at full uncollapsed 16:9 height (${Math.round(slBoxRect?.width || 0)}x${Math.round(slBoxRect?.height || 0)}px)`
    );
    const slLiveBadge = await page.locator('[data-testid="stagelink-preview-status-badge"]').textContent();
    assert(slLiveBadge?.includes('LIVE'), `StageLink Map Inspector streams smooth LIVE confidence preview (got "${slLiveBadge}")`);
    await page.click('[data-testid="stagelink-preview-toggle-btn"]');
    await page.waitForTimeout(120);
    const slPausedBadge = await page.locator('[data-testid="stagelink-preview-status-badge"]').textContent();
    assert(slPausedBadge?.includes('PAUSED'), `StageLink preview pauses cleanly (got "${slPausedBadge}")`);
    await page.click('[data-testid="stagelink-preview-resume-btn"]');
    await page.waitForTimeout(180);
    const slResumedBadge = await page.locator('[data-testid="stagelink-preview-status-badge"]').textContent();
    assert(slResumedBadge?.includes('LIVE'), `StageLink preview resumes cleanly (got "${slResumedBadge}")`);
    await page.locator('[data-testid="stagelink-map-inspector"] button:has-text("Black")').click();
    await page.waitForTimeout(120);
    const slBlackBadge = await page.locator('[data-testid="stagelink-preview-status-badge"]').textContent();
    assert(slBlackBadge?.includes('BLACKOUT'), `StageLink preview reflects BLACKOUT state cleanly (got "${slBlackBadge}")`);
    await page.locator('[data-testid="stagelink-map-inspector"] button:has-text("Show")').click();
    await page.click('[data-testid="stage-subview-decks"]');

    // Open Source Window Picker modal & verify Apply/Footer is visible within viewport
    await page.click('[data-testid="stage-select-source-btn"]');
    await page.waitForSelector('text=Cast to Stage Device', { timeout: 4000 });
    assert(await page.isVisible('text=Cast to Stage Device'), 'App Window Picker Modal opens cleanly');
    await page.keyboard.press('Escape');

    // -------------------------------------------------------------------------
    // 6. TOOLS MENU, MOBILE TESTER, PURE BLACK THEME & BOUNDING-BOX AUDIT
    // -------------------------------------------------------------------------
    console.log('\n--- E2E 6: Tools Menu, Mobile Tester, Pure Black Theme & Viewport Clipping Audit ---');
    await page.click('[data-testid="nav-mobile-companion"]');
    await page.waitForSelector('img[alt="Mobile Screen Tester QR"]', { timeout: 5000 });
    assert(await page.isVisible('img[alt="Mobile Screen Tester QR"]'), 'Mobile Companion (Port 8766) QR renders');
    await page.keyboard.press('Escape');

    await page.click('[data-testid="nav-tools-menu"]');
    await page.click('[data-testid="tools-audio-delay"]');
    await page.waitForSelector('text=Acoustic', { timeout: 4000 });
    assert(await page.isVisible('text=Acoustic'), 'Acoustic Delay Calculator modal opens');
    await page.keyboard.press('Escape');

    // Theme switching test including new Pure Black (OLED) mode
    await page.click('[data-testid="nav-tools-menu"]');
    await page.click('[data-testid="theme-pure_black"]');
    const hasPureBlackTheme = await page.locator('.theme-black').count();
    const blackBg = await page.evaluate(() => getComputedStyle(document.querySelector('.theme-black')).backgroundColor);
    assert(hasPureBlackTheme === 1 && blackBg === 'rgb(0, 0, 0)', `Pure Black (OLED) theme active (${blackBg})`);
    await page.click('[data-testid="theme-broadcast"]');
    const hasBroadcastTheme = await page.locator('.theme-broadcast').count();
    assert(hasBroadcastTheme === 1, 'Broadcast Graphite theme switches cleanly');
    await page.click('[data-testid="theme-daylight"]');
    const hasDaylightTheme = await page.locator('.theme-daylight').count();
    assert(hasDaylightTheme === 1, 'Daylight Outdoor theme switches cleanly');
    await page.click('[data-testid="theme-dark_foh"]');
    await page.keyboard.press('Escape');

    // E2E 6B: Auto-Updater Modal Scenarios (New Release Available, Honest Offline State, Up-to-Date)
    console.log('\n--- E2E 6B: Auto-Updater Modal Scenarios (Available, Offline & Up-to-Date) ---');
    let updaterMockMode = 'UPDATE';
    await page.route('https://api.github.com/repos/patrickudo2004/xteon/releases/latest', (route) => {
      if (updaterMockMode === 'OFFLINE') {
        return route.abort('internetdisconnected');
      }
      if (updaterMockMode === 'CURRENT') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            tag_name: 'v1.5.0',
            html_url: 'https://github.com/patrickudo2004/xteon/releases/tag/v1.5.0',
            body: 'Current production release.',
            assets: [],
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tag_name: 'v9.9.9',
          html_url: 'https://github.com/patrickudo2004/xteon/releases/tag/v9.9.9',
          body: 'Simulated future release notes.',
          assets: [
            { name: 'Xteon_9.9.9_x64-setup.exe.sig', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v9.9.9/Xteon_9.9.9_x64-setup.exe.sig' },
            { name: 'Xteon_9.9.9_x64-setup.exe', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v9.9.9/Xteon_9.9.9_x64-setup.exe' },
            { name: 'Xteon_9.9.9_universal.dmg', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v9.9.9/Xteon_9.9.9_universal.dmg' },
            { name: 'Xteon_9.9.9_amd64.AppImage', browser_download_url: 'https://github.com/patrickudo2004/xteon/releases/download/v9.9.9/Xteon_9.9.9_amd64.AppImage' },
          ],
        }),
      });
    });

    await page.click('[data-testid="nav-tools-menu"]');
    await page.click('[data-testid="tools-check-updates"]');
    await page.waitForSelector('[data-testid="update-available-state"]', { timeout: 5000 });
    assert(await page.isVisible('[data-testid="update-available-state"]'), 'UpdateModal detects newer release (v9.9.9)');
    const dlBtnText = await page.locator('[data-testid="update-manual-download-btn"]').textContent();
    assert(dlBtnText?.includes('v9.9.9') && !dlBtnText?.includes('.sig'), `UpdateModal picks valid OS installer (got "${dlBtnText}")`);

    // Switch to OFFLINE -> must show honest offline state (NEVER false "Up to Date!")
    updaterMockMode = 'OFFLINE';
    await page.keyboard.press('Escape');
    await page.click('[data-testid="nav-tools-menu"]');
    await page.click('[data-testid="tools-check-updates"]');
    await page.waitForSelector('[data-testid="update-offline-state"]', { timeout: 5000 });
    assert(await page.isVisible('[data-testid="update-offline-state"]'), 'UpdateModal shows honest Offline state when GitHub is unreachable');

    // Switch to CURRENT -> Click Check Again -> Up to Date
    updaterMockMode = 'CURRENT';
    await page.click('[data-testid="update-check-again-btn"]');
    await page.waitForSelector('[data-testid="update-uptodate-state"]', { timeout: 5000 });
    assert(await page.isVisible('[data-testid="update-uptodate-state"]'), 'UpdateModal confirms Up to Date cleanly after Retry');
    await page.keyboard.press('Escape');
    await page.unroute('https://api.github.com/repos/patrickudo2004/xteon/releases/latest');

    // Responsive + Automated Clipping Audit across Desktop, Laptop, Compact & Tablet
    for (const vp of [
      { name: 'Desktop 1440x900', width: 1440, height: 900 },
      { name: 'Laptop 1280x720', width: 1280, height: 720 },
      { name: 'Compact 1024x768', width: 1024, height: 768 },
      { name: 'Tablet 768x1024', width: 768, height: 1024 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const layoutAudit = await page.evaluate(() => {
        const overflowPx = document.documentElement.scrollWidth - window.innerWidth;
        const header = document.querySelector('header');
        const headerRect = header ? header.getBoundingClientRect() : null;
        const clippedNavBtns = [];
        if (header && headerRect) {
          header.querySelectorAll('button').forEach((b) => {
            const r = b.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && (r.right > window.innerWidth + 2 || r.left < -2)) {
              clippedNavBtns.push((b.textContent || b.getAttribute('title') || 'btn').trim());
            }
          });
        }
        return { overflowPx, clippedNavBtns };
      });
      assert(
        layoutAudit.overflowPx <= 2 && layoutAudit.clippedNavBtns.length === 0,
        `No overflow or clipped nav controls on ${vp.name} (delta=${layoutAudit.overflowPx}px)`,
        layoutAudit.clippedNavBtns.join(', ')
      );
    }

    // -------------------------------------------------------------------------
    // 7. MOBILE STAGELINK RECEIVER STAY-AWAKE ENGINE VERIFICATION
    // -------------------------------------------------------------------------
    console.log('\n--- E2E 7: Mobile Receiver Real-Video Stay-Awake Verification ---');
    const receiverHtml = extractStageReceiverHtml();
    assert(Boolean(receiverHtml), 'Extracted StageLink receiver HTML from web_views.rs');

    if (receiverHtml) {
      const mobilePage = await context.newPage();
      await mobilePage.setViewportSize({ width: 390, height: 844 });
      const mobileErrors = [];
      mobilePage.on('pageerror', (e) => mobileErrors.push(e.message));

      // Serve StageLink receiver over real plain HTTP origin (matching LAN Wi-Fi behavior)
      await mobilePage.route(`${BASE_URL}/stage/stage-1*`, (route) =>
        route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: receiverHtml })
      );
      await mobilePage.route('**/api/auth/check*', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{"authorized":true}' })
      );

      await mobilePage.goto(`${BASE_URL}/stage/stage-1`, { waitUntil: 'domcontentloaded' });
      await mobilePage.waitForSelector('#stayawake-splash', { timeout: 3000 });
      await mobilePage.click('#stayawake-splash');
      await mobilePage.waitForTimeout(700);

      const awakeDiag = await mobilePage.evaluate(() => {
        const vid = document.getElementById('nosleep-video');
        const webrtcVid = document.getElementById('webrtc-video');
        const canvas = document.getElementById('stage-canvas');
        const splash = document.getElementById('stayawake-splash');
        const ind = document.getElementById('stayawake-indicator');
        return {
          splashHidden: splash && splash.style.display === 'none',
          hasStream: Boolean(vid && vid.srcObject),
          isVisible: Boolean(vid && vid.classList.contains('video-active')),
          isPlaying: Boolean(vid && !vid.paused && vid.readyState >= 2),
          mediaError: vid && vid.error ? vid.error.code : null,
          badgeText: ind ? ind.textContent.trim() : '',
          hasWebRtcVideoEl: Boolean(webrtcVid),
          hasDirectCanvasEl: Boolean(canvas),
        };
      });

      assert(awakeDiag.splashHidden, 'Stay-Awake splash dismissed on user tap');
      assert(awakeDiag.hasStream && awakeDiag.isVisible, 'Real live MediaStream attached to visible <video id="nosleep-video">');
      assert(awakeDiag.isPlaying, 'Hardware Stay-Awake <video> is actively playing (readyState >= 2)');
      assert(awakeDiag.mediaError === null, 'Zero MP4/media decode errors on Stay-Awake video');
      assert(awakeDiag.hasWebRtcVideoEl && awakeDiag.hasDirectCanvasEl, 'Receiver mounts dual WebRTC H.264 <video> + Direct-Canvas <canvas> surfaces');
      assert(
        awakeDiag.badgeText.includes('AWAKE') && !awakeDiag.badgeText.includes('TAP TO LOCK'),
        `Honest Awake badge verified active ("${awakeDiag.badgeText}")`
      );
      assert(
        mobileErrors.length === 0,
        `Zero JS errors on mobile StageLink receiver (got ${mobileErrors.length})`,
        mobileErrors.join(' | ')
      );
      await mobilePage.close();
    }

    assert(pageErrors.length === 0, `Zero uncaught runtime errors across full desktop E2E (got ${pageErrors.length})`, pageErrors.join('; '));
  } finally {
    if (browser) await browser.close();
    serverProc.kill();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }

  console.log('\n===============================================================================');
  console.log(`  PLAYWRIGHT E2E SUMMARY: ${passed}/${total} ASSERTIONS PASSED (Failed: ${failed})`);
  console.log('===============================================================================\n');

  if (failed > 0) process.exit(1);
}

runE2E().catch((err) => {
  console.error('Fatal E2E runner error:', err);
  process.exit(1);
});
