import React, { useEffect, useRef, useState } from 'react';
import { LiveDisplay } from '../../types';
import { useRigStore } from '../../store/useRigStore';
import { Monitor, Play, Pause, MousePointer, Radio, AlertTriangle } from 'lucide-react';

interface LiveDisplayPreviewFrame {
  status: 'FRAME' | 'UNCHANGED' | 'UNAVAILABLE';
  image_url?: string | null;
  checksum?: string | null;
  capture_engine: string;
  capture_ms: number;
  width: number;
  height: number;
}

interface LiveDisplayPreviewPlayerProps {
  display: LiveDisplay;
}

// Tracks active native DXGI preview loops so React 18 StrictMode synthetic double-mounts
// never fire a spurious release_display_live_preview that cancels the real active capture.
let activeNativePreviewSessions = 0;

function scheduleReleaseGpuHandleIfIdle() {
  window.setTimeout(() => {
    if (activeNativePreviewSessions === 0) {
      import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('release_display_live_preview'))
        .catch(() => {});
    }
  }, 0);
}

/**
 * Targeted Single-Display Live Confidence Monitor for the Signal Topology Map Inspector.
 * - External/stage displays (Screen 2+) auto-play live video immediately via 1-3ms DXGI GPU capture.
 * - Host Primary Display (Screen 1) defaults to clean Standby with a 1-click "Preview Host Screen"
 *   button to prevent the distracting "Hall of Mirrors" recursive tunnel.
 * - Releases GPU duplication handles immediately when paused, frozen, hidden/minimized, or unmounted.
 */
export const LiveDisplayPreviewPlayer: React.FC<LiveDisplayPreviewPlayerProps> = ({ display }) => {
  const { appSettings, liveMapInspectorDockState } = useRigStore();
  const isHostPrimary = display.osIndex === 1;
  const isTauri = typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__);
  const hasValidBounds = Boolean(
    display.bounds && display.bounds.width > 1 && display.bounds.height > 1
  );

  // Screen 1 defaults to Standby; Screen 2+ auto-play immediately (mounted with key={display.id})
  const [isPlaying, setIsPlaying] = useState<boolean>(() => !isHostPrimary);
  const [includeCursor, setIncludeCursor] = useState<boolean>(false);
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );
  const [frameUrl, setFrameUrl] = useState<string | null>(display.liveThumbnailUrl || null);
  const [hasCanvasFrame, setHasCanvasFrame] = useState<boolean>(false);
  const [captureEngine, setCaptureEngine] = useState<string>(isTauri ? 'DXGI_GPU' : 'DEMO_SIM');
  const [captureMs, setCaptureMs] = useState<number>(0);
  const [liveFps, setLiveFps] = useState<number>(0);
  const [isStaticSignal, setIsStaticSignal] = useState<boolean>(false);
  const [isUnavailable, setIsUnavailable] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameUrlRef = useRef<string | null>(display.liveThumbnailUrl || null);
  const lastChecksumRef = useRef<string | null>(null);
  const frameTimestampsRef = useRef<number[]>([]);

  // L3 FIX: Track document visibility so minimizing Xteon releases the DXGI duplication slot immediately
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      setIsPageVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Defense-in-depth canvas wipe on display change (even alongside key={display.id})
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasCanvasFrame(false);
    setIsUnavailable(false);
    frameUrlRef.current = display.liveThumbnailUrl || null;
    lastChecksumRef.current = null;
    frameTimestampsRef.current = [];
  }, [display.id]);

  // Accept cached thumbnail if store updates externally (e.g. from Multiview Grid)
  useEffect(() => {
    if (display.liveThumbnailUrl && !frameUrl) {
      frameUrlRef.current = display.liveThumbnailUrl;
      setFrameUrl(display.liveThumbnailUrl);
    }
  }, [display.liveThumbnailUrl, frameUrl]);

  // Reset cached checksum whenever unfreezing or toggling cursor mode so next tick paints immediately
  useEffect(() => {
    if (!display.isFrozen) {
      lastChecksumRef.current = null;
    }
  }, [display.isFrozen, includeCursor]);

  // M4 FIX: Gate effectiveActive with valid display bounds in Tauri + page visibility
  const effectiveActive =
    isPlaying &&
    !display.isFrozen &&
    isPageVisible &&
    liveMapInspectorDockState !== 'COLLAPSED' &&
    (!isTauri || hasValidBounds);

  // Native Tauri DXGI / DWM targeted single-screen capture loop
  useEffect(() => {
    if (!isTauri) return;

    if (!effectiveActive || !hasValidBounds) {
      setLiveFps(0);
      scheduleReleaseGpuHandleIfIdle();
      return;
    }

    activeNativePreviewSessions += 1;
    let cancelled = false;
    let timerId: number | null = null;
    let invokeFn: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null = null;
    let unavailableStreak = 0;
    const targetFps = Math.max(5, Math.min(30, appSettings.previewFps || 20));
    const intervalMs = Math.round(1000 / targetFps);

    const scheduleNext = (delay: number) => {
      if (cancelled) return;
      timerId = window.setTimeout(runTick, delay);
    };

    const runTick = async () => {
      if (cancelled) return;

      const tickStart = performance.now();
      let nextDelay = intervalMs;

      try {
        if (!invokeFn) {
          const core = await import('@tauri-apps/api/core');
          invokeFn = core.invoke;
        }
        const res = (await invokeFn('capture_display_live_preview', {
          x: display.bounds!.x,
          y: display.bounds!.y,
          width: display.bounds!.width,
          height: display.bounds!.height,
          maxWidth: 960,
          showCursor: includeCursor,
          lastChecksum: frameUrlRef.current ? lastChecksumRef.current : null,
        })) as LiveDisplayPreviewFrame;

        if (cancelled) return;

        const now = performance.now();
        if (res.status === 'FRAME' && res.image_url) {
          unavailableStreak = 0;
          setIsUnavailable(false);
          frameUrlRef.current = res.image_url;
          setFrameUrl(res.image_url);
          if (res.checksum) lastChecksumRef.current = res.checksum;
          setCaptureEngine(res.capture_engine || 'DXGI_GPU');
          setCaptureMs(res.capture_ms || 0);
          setIsStaticSignal(false);

          frameTimestampsRef.current.push(now);
          while (frameTimestampsRef.current.length > 0 && now - frameTimestampsRef.current[0] > 1000) {
            frameTimestampsRef.current.shift();
          }
          setLiveFps(frameTimestampsRef.current.length);
        } else if (res.status === 'UNCHANGED') {
          unavailableStreak = 0;
          setIsUnavailable(false);
          if (!frameUrlRef.current) {
            // Force a concrete frame if we don't have one painted yet
            lastChecksumRef.current = null;
          } else if (res.checksum) {
            lastChecksumRef.current = res.checksum;
          }
          setCaptureEngine(res.capture_engine || 'DXGI_GPU');
          setCaptureMs(res.capture_ms || 0);
          setIsStaticSignal(true);
          while (frameTimestampsRef.current.length > 0 && now - frameTimestampsRef.current[0] > 1000) {
            frameTimestampsRef.current.shift();
          }
          setLiveFps(frameTimestampsRef.current.length);
        } else {
          // H5 FIX: Explicitly handle UNAVAILABLE (macOS/Linux or locked Windows session) with exponential backoff
          unavailableStreak = Math.min(unavailableStreak + 1, 6);
          setIsUnavailable(true);
          setCaptureEngine(res.capture_engine || 'FALLBACK');
          setLiveFps(0);
          nextDelay = Math.min(5000, 1500 * unavailableStreak);
        }
      } catch {
        unavailableStreak = Math.min(unavailableStreak + 1, 6);
        setIsUnavailable(true);
        setLiveFps(0);
        nextDelay = Math.min(5000, 1500 * unavailableStreak);
      }

      const elapsed = performance.now() - tickStart;
      scheduleNext(Math.max(16, nextDelay - elapsed));
    };

    void runTick();

    return () => {
      cancelled = true;
      activeNativePreviewSessions = Math.max(0, activeNativePreviewSessions - 1);
      if (timerId !== null) window.clearTimeout(timerId);
      scheduleReleaseGpuHandleIfIdle();
    };
  }, [
    isTauri,
    effectiveActive,
    hasValidBounds,
    display.id,
    display.bounds?.x,
    display.bounds?.y,
    display.bounds?.width,
    display.bounds?.height,
    includeCursor,
    appSettings.previewFps,
  ]);

  // Web / Browser Demo Mode live animated broadcast confidence monitor canvas
  useEffect(() => {
    if (isTauri) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    const targetFps = Math.max(5, Math.min(30, appSettings.previewFps || 20));
    const minFrameMs = 1000 / targetFps;
    let phase = 0;

    const drawFrame = (ts: number) => {
      if (effectiveActive && ts - lastDraw >= minFrameMs) {
        lastDraw = ts;
        phase += 0.08;
        const w = canvas.width;
        const h = canvas.height;

        ctx.fillStyle = '#070b12';
        ctx.fillRect(0, 0, w, h);

        const barColors = ['#e2e8f0', '#facc15', '#22d3ee', '#4ade80', '#e879f9', '#f43f5e', '#3b82f6'];
        const barW = w / barColors.length;
        barColors.forEach((col, i) => {
          ctx.fillStyle = col;
          ctx.fillRect(i * barW, 0, barW + 1, 14);
        });

        ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
          const y = h * 0.72 + Math.sin(x * 0.03 + phase) * 14 + Math.cos(x * 0.015 - phase * 0.6) * 8;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        const now = new Date();
        const pad = (n: number, len = 2) => String(n).padStart(len, '0');
        const tc = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(
          Math.floor(now.getMilliseconds() / 10)
        )}`;

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 28px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(tc, w / 2, h * 0.44);

        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(
          `OUT ${display.osIndex} • ${(display.customAlias || display.name).slice(0, 34)}`,
          w / 2,
          h * 0.58
        );

        ctx.fillStyle = '#94a3b8';
        ctx.font = '11px monospace';
        ctx.fillText(
          `${display.activeResolution.width}×${display.activeResolution.height} @ ${display.refreshRateHz}Hz • ${display.portType.replace(/_/g, ' ')}`,
          w / 2,
          h * 0.88
        );

        if (includeCursor) {
          const cx = w * 0.5 + Math.cos(phase * 0.7) * (w * 0.25);
          const cy = h * 0.5 + Math.sin(phase * 0.5) * (h * 0.18);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + 12, cy + 10);
          ctx.lineTo(cx + 5, cy + 11);
          ctx.lineTo(cx + 8, cy + 18);
          ctx.lineTo(cx + 4, cy + 19);
          ctx.lineTo(cx + 1, cy + 12);
          ctx.lineTo(cx, cy + 16);
          ctx.closePath();
          ctx.fill();
        }

        setHasCanvasFrame(true);
        setLiveFps(targetFps);
        setCaptureEngine('DEMO_SIM');
      }
      if (effectiveActive) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    if (effectiveActive) {
      rafId = window.requestAnimationFrame(drawFrame);
    } else if (!display.isFrozen) {
      setLiveFps(0);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    isTauri,
    effectiveActive,
    display.isFrozen,
    display.osIndex,
    display.customAlias,
    display.name,
    display.activeResolution.width,
    display.activeResolution.height,
    display.refreshRateHz,
    display.portType,
    includeCursor,
    appSettings.previewFps,
  ]);

  const engineLabel =
    captureEngine === 'DXGI_GPU'
      ? 'DXGI'
      : captureEngine === 'DWM_GDI'
      ? 'GDI'
      : captureEngine === 'DEMO_SIM'
      ? 'LIVE SIM'
      : 'CAP';

  const hasCapturedFrame = isTauri ? Boolean(frameUrl) : hasCanvasFrame;
  const boundsMissing = isTauri && !hasValidBounds;

  return (
    <div
      className="shrink-0 w-full rounded-xl overflow-hidden bg-black border border-[var(--border-color)] flex flex-col"
      data-testid="signal-topology-display-preview"
    >
      {/* 16:9 Live Video Viewport — explicit min-h prevents flexbox squishing on any viewport height */}
      <div className="relative aspect-video min-h-[160px] w-full shrink-0 bg-black flex items-center justify-center overflow-hidden">
        {isTauri ? (
          frameUrl ? (
            <img
              src={frameUrl}
              alt={display.customAlias || display.name}
              className={`w-full h-full object-contain transition-opacity duration-150 ${
                !isPlaying && !display.isFrozen ? 'opacity-35' : 'opacity-100'
              }`}
            />
          ) : (
            <div className="text-[11px] text-slate-400 p-4 text-center space-y-1.5">
              {boundsMissing || isUnavailable ? (
                <>
                  <AlertTriangle className="w-6 h-6 mx-auto text-amber-400/80" />
                  <div>
                    {boundsMissing
                      ? 'Display coordinates unavailable — click Rescan'
                      : 'Live desktop capture unavailable on this session/OS'}
                  </div>
                </>
              ) : (
                <>
                  <Monitor className="w-6 h-6 mx-auto opacity-40 text-cyan-400" />
                  <div>
                    {display.isFrozen
                      ? 'Frozen (no frame captured yet — unfreeze to engage)'
                      : effectiveActive
                      ? 'Acquiring live GPU output…'
                      : 'Live hardware output preview'}
                  </div>
                </>
              )}
            </div>
          )
        ) : (
          <>
            <canvas
              ref={canvasRef}
              width={480}
              height={270}
              className={`w-full h-full object-contain transition-opacity duration-150 ${
                hasCanvasFrame ? 'block' : 'hidden'
              } ${!isPlaying && !display.isFrozen ? 'opacity-30' : 'opacity-100'}`}
            />
            {!hasCanvasFrame && (
              <div className="text-[11px] text-slate-400 p-4 text-center space-y-1.5">
                <Monitor className="w-6 h-6 mx-auto opacity-40 text-cyan-400" />
                <div>
                  {display.isFrozen
                    ? 'Frozen (no frame captured yet — unfreeze to preview)'
                    : 'Live hardware output preview'}
                </div>
              </div>
            )}
          </>
        )}

        {/* Top-Left Live Status Telemetry Pill */}
        <div
          className={`absolute top-2 left-2 px-2 py-0.5 rounded bg-black/80 border text-[9px] font-bold flex items-center gap-1.5 ${
            display.isFrozen
              ? 'border-sky-400/50 text-sky-300'
              : boundsMissing || isUnavailable
              ? 'border-amber-500/50 text-amber-300'
              : effectiveActive
              ? 'border-emerald-500/40 text-emerald-300'
              : 'border-slate-600/60 text-slate-300'
          }`}
          data-testid="topology-preview-status-badge"
        >
          {display.isFrozen ? (
            <span>❄️ FROZEN</span>
          ) : boundsMissing ? (
            <span>⚠ NO BOUNDS • SCREEN {display.osIndex}</span>
          ) : isUnavailable ? (
            <span>⚠ CAPTURE UNAVAILABLE</span>
          ) : effectiveActive ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>
                {isStaticSignal
                  ? `LIVE • STATIC • ${engineLabel}`
                  : `LIVE • ${liveFps > 0 ? `${liveFps} FPS` : 'SYNC'} • ${engineLabel}`}
                {captureMs > 0 && isTauri ? ` (${captureMs}ms)` : ''}
              </span>
            </>
          ) : (
            <span>⏸ STANDBY • SCREEN {display.osIndex}</span>
          )}
        </div>

        {/* Standby Overlay (clean on Screen 1 to avoid Hall-of-Mirrors tunnel) */}
        {!isPlaying && !display.isFrozen && !boundsMissing && (
          <div className="absolute inset-0 bg-black/65 backdrop-blur-[1px] flex flex-col items-center justify-center p-3 text-center gap-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-200">
              {isHostPrimary ? 'Host Primary Display (Standby)' : `Screen ${display.osIndex} Preview Paused`}
            </div>
            {isHostPrimary && (
              <div className="text-[10px] text-slate-400 max-w-[230px] leading-snug">
                Paused by default to avoid Xteon-inside-Xteon mirror feedback.
              </div>
            )}
            <button
              onClick={() => setIsPlaying(true)}
              data-testid="topology-preview-engage-btn"
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{isHostPrimary ? 'Preview Host Screen' : 'Resume Live Preview'}</span>
            </button>
          </div>
        )}

        {/* Frozen-without-frame hint overlay */}
        {display.isFrozen && !hasCapturedFrame && (
          <div className="absolute bottom-2 inset-x-2 text-center text-[9px] text-sky-300/90 bg-black/70 rounded px-2 py-1">
            Unfreeze display to capture a live frame
          </div>
        )}
      </div>

      {/* Compact Control Strip Underneath Preview */}
      <div className="px-2.5 py-1.5 bg-[var(--bg-subcard)] border-t border-[var(--border-color)] flex items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5 min-w-0 text-[var(--text-muted)]">
          <Radio
            className={`w-3 h-3 shrink-0 ${
              effectiveActive && !isUnavailable ? 'text-emerald-400' : 'text-slate-500'
            }`}
          />
          <span className="truncate">
            SCREEN {display.osIndex} • {display.portType.replace(/_/g, ' ')}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setIncludeCursor((prev) => !prev)}
            data-testid="topology-preview-cursor-btn"
            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold flex items-center gap-1 cursor-pointer transition ${
              includeCursor
                ? 'bg-[var(--badge-cyan-bg)] border-[var(--badge-cyan-border)] text-[var(--badge-cyan-text)]'
                : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title={
              includeCursor
                ? 'Mouse cursor visible (DWM GDI mode) — click to hide for ultra-fast DXGI GPU capture'
                : 'Mouse cursor hidden (1-3ms DXGI GPU mode) — click to show live cursor'
            }
          >
            <MousePointer className="w-2.5 h-2.5" />
            <span>Cursor</span>
          </button>

          <button
            onClick={() => setIsPlaying((prev) => !prev)}
            disabled={display.isFrozen || boundsMissing}
            data-testid="topology-preview-toggle-btn"
            className={`px-2 py-0.5 rounded border text-[9px] font-bold flex items-center gap-1 cursor-pointer transition disabled:opacity-40 ${
              isPlaying
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-header)]'
            }`}
            title={isPlaying ? 'Pause live display preview' : 'Start live display preview'}
          >
            {isPlaying ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
            <span>{isPlaying ? 'Pause' : 'Live'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
