import React, { useEffect, useRef, useState } from 'react';
import { StageLinkSlot } from '../../types';
import { useRigStore } from '../../store/useRigStore';
import { Play, Pause, Radio, EyeOff, Snowflake } from 'lucide-react';

interface StageLinkLivePreviewPlayerProps {
  slot: StageLinkSlot;
}

/**
 * Extracts raw JPEG bytes from a StageLink binary frame packet:
 * - 0x11 header: [0x11][8-byte capture_epoch_ms][2-byte host_ms][JPEG...]
 * - 0x01 legacy: [0x01][JPEG...]
 * - Raw JPEG:    [0xFF][0xD8]...
 */
export function extractJpegSliceFromStagePacket(buf: ArrayBuffer): Blob | null {
  const bytes = new Uint8Array(buf);
  if (bytes.length < 4) return null;
  if (bytes[0] === 0x11 && bytes.length > 13 && bytes[11] === 0xff && bytes[12] === 0xd8) {
    return new Blob([bytes.subarray(11)], { type: 'image/jpeg' });
  }
  if (bytes[0] === 0x01 && bytes.length > 3 && bytes[1] === 0xff && bytes[2] === 0xd8) {
    return new Blob([bytes.subarray(1)], { type: 'image/jpeg' });
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return new Blob([bytes], { type: 'image/jpeg' });
  }
  return null;
}

/**
 * Smooth Live Confidence Monitor for the StageLink Map Inspector.
 * Connects directly to the local loopback StageLink WebSocket (`mode=foh_preview`) when running on desktop
 * so FOH sees real-time smooth motion without inflating remote `connected_clients` counts.
 * Seamlessly falls back to `slot.preview_data_url` (or Web Demo simulation canvas) when unavailable.
 */
export const StageLinkLivePreviewPlayer: React.FC<StageLinkLivePreviewPlayerProps> = ({ slot }) => {
  const { companionStatus, liveMapInspectorDockState } = useRigStore();
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [hasLiveCanvasFrame, setHasLiveCanvasFrame] = useState<boolean>(false);
  const [streamFps, setStreamFps] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameTimestampsRef = useRef<number[]>([]);
  const isTauri = typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__);

  // M3 FIX: Close loopback preview WS cleanly when app window is minimized/hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      setIsPageVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // H7 FIX: Clear live canvas state cleanly on slot switch, stopped source, or blackout
  useEffect(() => {
    setHasLiveCanvasFrame(false);
    setWsConnected(false);
    setStreamFps(0);
    frameTimestampsRef.current = [];
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [slot.id]);

  useEffect(() => {
    if (!slot.primary_source_id || slot.is_blackout) {
      setHasLiveCanvasFrame(false);
      setStreamFps(0);
      frameTimestampsRef.current = [];
    }
  }, [slot.primary_source_id, slot.is_blackout]);

  const effectiveActive =
    isPlaying &&
    isPageVisible &&
    !slot.is_frozen &&
    !slot.is_blackout &&
    liveMapInspectorDockState !== 'COLLAPSED' &&
    Boolean(slot.primary_source_id);

  // L1 FIX: Decay streamFps cleanly to 0 if captured source pauses/minimizes and stops emitting frames
  useEffect(() => {
    if (!effectiveActive) return;
    const decayId = window.setInterval(() => {
      const now = performance.now();
      while (frameTimestampsRef.current.length > 0 && now - frameTimestampsRef.current[0] > 1000) {
        frameTimestampsRef.current.shift();
      }
      setStreamFps(frameTimestampsRef.current.length);
    }, 1000);
    return () => window.clearInterval(decayId);
  }, [effectiveActive]);

  // Local Loopback WebSocket Live Stream (Desktop Tauri runtime)
  useEffect(() => {
    if (!isTauri || !effectiveActive) {
      setWsConnected(false);
      setStreamFps(0);
      return;
    }

    // H1 alignment: strictly use host session_token for loopback foh_preview auth
    const token = companionStatus?.session_token || '';
    const port = companionStatus?.port || 8765;
    if (!companionStatus?.is_running || !token) {
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;
    let decoding = false;
    let pendingBlob: Blob | null = null;

    const paintBlob = async (blob: Blob) => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      try {
        if (typeof createImageBitmap === 'function') {
          const bmp = await createImageBitmap(blob);
          // L1 FIX: Guarantee bmp.close() runs even if drawImage throws
          try {
            if (cancelled) return;
            if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
              canvas.width = bmp.width;
              canvas.height = bmp.height;
            }
            ctx.drawImage(bmp, 0, 0);
          } finally {
            bmp.close();
          }
        } else {
          // Cross-platform WebKit fallback when createImageBitmap is unavailable
          const objUrl = URL.createObjectURL(blob);
          try {
            await new Promise<void>((resolve, reject) => {
              const img = new Image();
              img.onload = () => {
                if (!cancelled) {
                  if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
                    canvas.width = img.naturalWidth;
                    canvas.height = img.naturalHeight;
                  }
                  ctx.drawImage(img, 0, 0);
                }
                resolve();
              };
              img.onerror = () => reject(new Error('decode error'));
              img.src = objUrl;
            });
          } finally {
            URL.revokeObjectURL(objUrl);
          }
        }

        if (!cancelled) {
          setHasLiveCanvasFrame(true);
          const now = performance.now();
          frameTimestampsRef.current.push(now);
          while (frameTimestampsRef.current.length > 0 && now - frameTimestampsRef.current[0] > 1000) {
            frameTimestampsRef.current.shift();
          }
          setStreamFps(frameTimestampsRef.current.length);
        }
      } catch {
        // Ignore transient malformed frame
      }
    };

    const enqueueDecode = (blob: Blob) => {
      if (decoding) {
        // Latest-frame-only: overwrite stale queued blob so latency never drifts
        pendingBlob = blob;
        return;
      }
      decoding = true;
      void (async () => {
        let next: Blob | null = blob;
        while (next && !cancelled) {
          await paintBlob(next);
          next = pendingBlob;
          pendingBlob = null;
        }
        decoding = false;
      })();
    };

    const connect = () => {
      if (cancelled) return;
      const url = `ws://127.0.0.1:${port}/ws/stage/${encodeURIComponent(slot.id)}?key=${encodeURIComponent(
        token
      )}&mode=foh_preview&cid=foh-inspector`;

      try {
        ws = new WebSocket(url);
        ws.binaryType = 'arraybuffer';
      } catch {
        return;
      }

      ws.onopen = () => {
        if (cancelled) {
          ws?.close();
          return;
        }
        reconnectAttempt = 0;
        setWsConnected(true);
        if (pingTimer !== null) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'sync_ping', t0: Date.now() }));
          }
        }, 5000);
      };

      ws.onmessage = (evt) => {
        if (cancelled) return;
        if (evt.data instanceof ArrayBuffer) {
          const blob = extractJpegSliceFromStagePacket(evt.data);
          if (blob) enqueueDecode(blob);
        } else if (typeof evt.data === 'string') {
          // M3 FIX: Stop reconnect loop cleanly if the backend notifies this slot was removed
          try {
            const msg = JSON.parse(evt.data);
            if (msg?.type === 'slot_removed') {
              cancelled = true;
              setWsConnected(false);
              setHasLiveCanvasFrame(false);
              ws?.close();
            }
          } catch {}
        }
      };

      ws.onerror = () => {
        // Handled in onclose
      };

      ws.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!cancelled) {
          setWsConnected(false);
          setStreamFps(0);
          // M3 FIX: Capped exponential backoff (1.5s -> 3s -> 6s)
          const backoffMs = Math.min(6000, 1500 * Math.pow(2, reconnectAttempt));
          reconnectAttempt = Math.min(reconnectAttempt + 1, 3);
          reconnectTimer = window.setTimeout(connect, backoffMs);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      pendingBlob = null;
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {}
      }
    };
  }, [
    isTauri,
    effectiveActive,
    slot.id,
    companionStatus?.is_running,
    companionStatus?.port,
    companionStatus?.session_token,
  ]);

  // Web / Browser Demo Mode smooth preview animation when no snapshot URL is present
  useEffect(() => {
    if (isTauri || slot.preview_data_url) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    const targetFps = Math.max(5, Math.min(30, slot.target_fps || 30));
    const minFrameMs = 1000 / targetFps;

    const drawDemo = (ts: number) => {
      if (effectiveActive && ts - lastDraw >= minFrameMs) {
        lastDraw = ts;
        const w = canvas.width;
        const h = canvas.height;
        ctx.fillStyle = '#090b12';
        ctx.fillRect(0, 0, w, h);

        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(
          Math.floor(now.getMilliseconds() / 10)
        )}`;

        ctx.fillStyle = '#10b981';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`STAGELINK LIVE • ${slot.stage_zone.toUpperCase()}`, w / 2, h * 0.24);

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 34px monospace';
        ctx.fillText(clock, w / 2, h * 0.56);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '11px monospace';
        ctx.fillText((slot.primary_source_label || slot.name).slice(0, 38), w / 2, h * 0.78);

        const perfNow = performance.now();
        frameTimestampsRef.current.push(perfNow);
        while (frameTimestampsRef.current.length > 0 && perfNow - frameTimestampsRef.current[0] > 1000) {
          frameTimestampsRef.current.shift();
        }
        setHasLiveCanvasFrame(true);
        setStreamFps(targetFps);
      }
      if (effectiveActive) {
        rafId = window.requestAnimationFrame(drawDemo);
      }
    };

    if (effectiveActive) {
      rafId = window.requestAnimationFrame(drawDemo);
    } else if (!slot.is_frozen) {
      setStreamFps(0);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    isTauri,
    effectiveActive,
    slot.preview_data_url,
    slot.is_frozen,
    slot.stage_zone,
    slot.name,
    slot.primary_source_label,
    slot.target_fps,
  ]);

  // H7 FIX: Keep showing the fresher decoded canvas across Freeze/Pause, and clear cleanly when stopped or blacked out
  const showCanvas = Boolean(slot.primary_source_id) && !slot.is_blackout && hasLiveCanvasFrame;

  return (
    <div
      className="shrink-0 w-full rounded-xl overflow-hidden bg-black border border-[var(--border-color)] flex flex-col"
      data-testid="stagelink-inspector-live-preview"
    >
      <div className="relative aspect-video min-h-[160px] w-full shrink-0 bg-black flex items-center justify-center overflow-hidden">
        {/* Keep canvas mounted across Blackout transitions so its ref is never lost */}
        <canvas
          ref={canvasRef}
          width={480}
          height={270}
          className={`w-full h-full object-contain transition-opacity duration-150 ${
            showCanvas ? 'block' : 'hidden'
          } ${!isPlaying && !slot.is_frozen ? 'opacity-35' : 'opacity-100'}`}
        />

        {slot.is_blackout ? (
          <div className="absolute inset-0 bg-black flex flex-col items-center justify-center text-[11px] text-rose-300/90 p-4 text-center space-y-1.5">
            <EyeOff className="w-6 h-6 mx-auto text-rose-400" />
            <div className="font-bold uppercase">Stage Blackout Active</div>
          </div>
        ) : (
          !showCanvas &&
          (slot.primary_source_id && slot.preview_data_url ? (
            <img
              src={slot.preview_data_url}
              alt={slot.name}
              className={`w-full h-full object-contain ${
                !isPlaying && !slot.is_frozen ? 'opacity-35' : 'opacity-100'
              }`}
            />
          ) : (
            <div className="text-[11px] text-slate-400 p-4 text-center">
              {slot.primary_source_id
                ? 'Connecting to live StageLink preview stream…'
                : 'Assign a source window or display to begin live preview'}
            </div>
          ))
        )}

        {/* Top-Left Live Telemetry Pill */}
        <div
          className={`absolute top-2 left-2 px-2 py-0.5 rounded bg-black/80 border text-[9px] font-bold flex items-center gap-1.5 ${
            slot.is_blackout
              ? 'border-rose-500/50 text-rose-300'
              : slot.is_frozen
              ? 'border-sky-400/50 text-sky-300'
              : effectiveActive && (wsConnected || !isTauri)
              ? 'border-emerald-500/40 text-emerald-300'
              : 'border-slate-600/60 text-slate-300'
          }`}
          data-testid="stagelink-preview-status-badge"
        >
          {slot.is_blackout ? (
            <span>⬛ BLACKOUT</span>
          ) : slot.is_frozen ? (
            <span className="flex items-center gap-1">
              <Snowflake className="w-2.5 h-2.5" />
              <span>FROZEN</span>
            </span>
          ) : !slot.primary_source_id ? (
            <span>NO SOURCE</span>
          ) : !isPlaying ? (
            <span>⏸ PAUSED</span>
          ) : wsConnected ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>LIVE STREAM • {streamFps} FPS</span>
            </>
          ) : !isTauri && hasLiveCanvasFrame ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>LIVE SIM • {streamFps} FPS</span>
            </>
          ) : (
            <span>SNAPSHOT • {slot.live_fps || 0} FPS</span>
          )}
        </div>

        {/* Paused Overlay */}
        {!isPlaying && !slot.is_frozen && !slot.is_blackout && Boolean(slot.primary_source_id) && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] flex flex-col items-center justify-center p-3 gap-2">
            <div className="text-[10px] font-bold uppercase text-slate-200">FOH Preview Paused</div>
            <button
              onClick={() => setIsPlaying(true)}
              data-testid="stagelink-preview-resume-btn"
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Resume Live Stream</span>
            </button>
          </div>
        )}
      </div>

      {/* Compact Control Bar */}
      <div className="px-2.5 py-1.5 bg-[var(--bg-subcard)] border-t border-[var(--border-color)] flex items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5 min-w-0 text-[var(--text-muted)]">
          <Radio
            className={`w-3 h-3 shrink-0 ${
              effectiveActive && (wsConnected || !isTauri) ? 'text-emerald-400' : 'text-slate-500'
            }`}
          />
          <span className="truncate">
            {wsConnected
              ? 'Local FOH Confidence Feed'
              : slot.primary_source_label || 'StageLink Preview'}
          </span>
        </div>

        <button
          onClick={() => setIsPlaying((prev) => !prev)}
          disabled={slot.is_frozen || slot.is_blackout || !slot.primary_source_id}
          data-testid="stagelink-preview-toggle-btn"
          className={`px-2 py-0.5 rounded border text-[9px] font-bold flex items-center gap-1 cursor-pointer transition shrink-0 disabled:opacity-40 ${
            isPlaying
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
              : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-header)]'
          }`}
          title={
            isPlaying
              ? 'Pause local FOH preview stream (does not pause stage receivers)'
              : 'Resume local FOH preview stream'
          }
        >
          {isPlaying ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
          <span>{isPlaying ? 'Pause' : 'Live'}</span>
        </button>
      </div>
    </div>
  );
};
