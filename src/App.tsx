import React, { useEffect, useState } from 'react';
import { useRigStore } from './store/useRigStore';
import { Navbar } from './components/layout/Navbar';
import { ComponentPalette } from './components/palette/ComponentPalette';
import { PlannerCanvas } from './components/canvas/PlannerCanvas';
import { InspectorPanel } from './components/inspector/InspectorPanel';
import { LiveMonitorView } from './components/live/LiveMonitorView';
import { LiveMapCanvas } from './components/livemap/LiveMapCanvas';
import { StageDisplaysView } from './components/stage/StageDisplaysView';
import { FullscreenOverlayView } from './components/overlays/FullscreenOverlayView';
import { TestPatternModal } from './components/modals/TestPatternModal';
import { ReconciliationModal } from './components/modals/ReconciliationModal';
import { MobileCompanionModal } from './components/modals/MobileCompanionModal';
import { StageReceiverPairModal } from './components/modals/StageReceiverPairModal';
import { StageLinkModal } from './components/modals/StageLinkModal';
import { AudioConsentModal } from './components/modals/AudioConsentModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { VirtualBranchModal } from './components/modals/VirtualBranchModal';
import { SmartTvGuideModal } from './components/modals/SmartTvGuideModal';
import { EventLogDrawer } from './components/modals/EventLogDrawer';
import { VirtualStageDisplayView } from './components/stage/VirtualStageDisplayView';
import { FloatingPanelWrapper } from './components/common/FloatingPanelWrapper';
import { ToastHost } from './components/common/ToastHost';
import {
  PanelLeftOpen,
  PanelRightOpen,
  AlertTriangle,
  Volume2,
  X,
  LayoutGrid,
  GitBranch,
  Layers,
  Tv,
  Radio,
  QrCode,
} from 'lucide-react';

export const App: React.FC = () => {
  const {
    appMode,
    liveSubView,
    setLiveSubView,
    stageSubView,
    setStageSubView,
    themeMode,
    paletteDockState,
    setPaletteDockState,
    inspectorDockState,
    setInspectorDockState,
    isMirroringDetected,
    dismissMirroringAlert,
    appSettings,
    audioNotification,
    dismissAudioNotification,
    setSettingsModalOpen,
    presentationKeepAwake,
    setHostSleepInhibit,
    forkLiveRigToPlanner,
    liveDisplays,
    liveCameras,
    stageLinkSlots,
    openQrForStageSlot,
    activeLightboxPhoto,
    setActiveLightboxPhoto,
  } = useRigStore();

  const [leftWidth, setLeftWidth] = useState(292);
  const [rightWidth, setRightWidth] = useState(336);
  const [isDraggingLeft, setIsDraggingLeft] = useState(false);
  const [isDraggingRight, setIsDraggingRight] = useState(false);

  const [overlayRoute, setOverlayRoute] = useState<{
    type: 'flash' | 'pattern' | 'virtual_display';
    patternType?: string;
    displayId?: string;
  } | null>(null);

  // Keep host display awake in OS whenever Caffeine Shield is enabled
  useEffect(() => {
    setHostSleepInhibit(presentationKeepAwake).catch(() => {});
  }, [presentationKeepAwake, setHostSleepInhibit]);

  // Check Tauri Native Window Label and Search/Hash Parameters
  useEffect(() => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      import('@tauri-apps/api/webviewWindow')
        .then(({ getCurrentWebviewWindow }) => {
          try {
            const label = getCurrentWebviewWindow().label;
            if (label === 'xteon_virtual_display' || label.startsWith('xteon_virtual_')) {
              setOverlayRoute({ type: 'virtual_display' });
            } else if (label.startsWith('xteon_pattern_')) {
              const parts = label.replace('xteon_pattern_', '').split('_');
              const pattern = parts[0] || 'smpte';
              const disp = parts.slice(1).join('_');
              setOverlayRoute({ type: 'pattern', patternType: pattern, displayId: disp });
            } else if (label.startsWith('xteon_flash_')) {
              const disp = label.replace('xteon_flash_', '');
              setOverlayRoute({ type: 'flash', displayId: disp });
            }
          } catch (e) {}
        })
        .catch(() => {});
    }

    let rawQuery = window.location.search;
    if (!rawQuery && window.location.hash) {
      const hash = window.location.hash.replace(/^#\??/, '');
      rawQuery = hash.includes('?') ? hash.substring(hash.indexOf('?')) : `?${hash}`;
    }
    const params = new URLSearchParams(rawQuery);
    const overlay = params.get('overlay');
    if (overlay === 'virtual_display') {
      setOverlayRoute({ type: 'virtual_display' });
    } else if (overlay === 'flash' || overlay === 'pattern') {
      setOverlayRoute({
        type: overlay,
        patternType: params.get('type') || 'smpte',
        displayId: params.get('disp') || '',
      });
    }
  }, []);

  // Resizable Panels Mouse Drag Engine
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingLeft) {
        setLeftWidth(Math.max(220, Math.min(480, e.clientX)));
      }
      if (isDraggingRight) {
        setRightWidth(Math.max(260, Math.min(560, window.innerWidth - e.clientX)));
      }
    };

    const handleMouseUp = () => {
      setIsDraggingLeft(false);
      setIsDraggingRight(false);
    };

    if (isDraggingLeft || isDraggingRight) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingLeft, isDraggingRight]);

  // Global Keyboard Shortcuts (Toggle Panels Ctrl+B)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setPaletteDockState(paletteDockState === 'DOCKED' ? 'COLLAPSED' : 'DOCKED');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [paletteDockState, setPaletteDockState]);

  if (overlayRoute) {
    if (overlayRoute.type === 'virtual_display') {
      return <VirtualStageDisplayView />;
    }
    return (
      <FullscreenOverlayView
        type={overlayRoute.type}
        patternType={overlayRoute.patternType}
        displayId={overlayRoute.displayId}
      />
    );
  }

  const getThemeClass = () => {
    switch (themeMode) {
      case 'PURE_BLACK':
        return 'theme-black';
      case 'DAYLIGHT':
        return 'theme-daylight';
      case 'BROADCAST':
        return 'theme-broadcast';
      case 'DARK_FOH':
      default:
        return 'theme-dark';
    }
  };

  const isLiveWorkspace = appMode === 'LIVE' || appMode === 'LIVE_MAP';
  const activeLiveView = appMode === 'LIVE_MAP' ? 'TOPOLOGY' : liveSubView;
  const isHostedWebDemo =
    typeof window !== 'undefined' &&
    !(window as any).__TAURI_INTERNALS__ &&
    (import.meta.env?.MODE === 'demo' || window.location?.pathname?.startsWith('/demo'));

  return (
    <div className={`w-screen h-screen h-dvh flex flex-col overflow-hidden select-none font-sans bg-[var(--bg-primary)] text-[var(--text-primary)] ${getThemeClass()}`}>
      {/* Slim Browser Demo Banner (only visible on xteon.app/demo — never shown in Desktop app) */}
      {isHostedWebDemo && (
        <div className="bg-gradient-to-r from-cyan-950 via-slate-950 to-indigo-950 border-b border-cyan-500/35 px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-cyan-100 z-40 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="font-bold text-cyan-300 shrink-0">INTERACTIVE WEB DEMO (v1.5.0)</span>
            <span className="hidden md:inline text-slate-300 truncate">
              • Explore the real Xteon workspace with simulated displays &amp; StageLink feeds.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/"
              className="px-2.5 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 transition no-underline"
            >
              ← xteon.app
            </a>
            <a
              href="/#downloads"
              className="px-2.5 py-0.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold transition no-underline"
            >
              Download Desktop App
            </a>
          </div>
        </div>
      )}

      {/* Top Navbar */}
      <Navbar />

      {/* Presentation Privacy Mirroring Alert Banner */}
      {isMirroringDetected && (appSettings.alertOnDisplayMirroring ?? true) && (
        <div className="bg-[var(--badge-amber-bg)] border-b border-[var(--badge-amber-border)] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[var(--badge-amber-text)] z-20 shrink-0 animate-fadeIn">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--badge-amber-text)] shrink-0 animate-pulse" />
            <span>
              <strong>PRIVACY WARNING: Display Mirroring Active.</strong> Internal screen is cloned to an external output.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSettingsModalOpen(true)}
              className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-bold cursor-pointer transition"
            >
              Configure Guard
            </button>
            <button
              onClick={dismissMirroringAlert}
              className="p-1 rounded hover:bg-[var(--bg-subcard)] text-[var(--badge-amber-text)] cursor-pointer transition"
              title="Dismiss alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Audio Hijack Route Alert Banner */}
      {audioNotification?.show && (
        <div className="bg-[var(--badge-cyan-bg)] border-b border-[var(--badge-cyan-border)] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[var(--badge-cyan-text)] z-20 shrink-0 animate-fadeIn">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[var(--badge-cyan-text)] shrink-0" />
            <span>
              <strong>AUDIO ROUTING NOTICE: Audio redirected to "{audioNotification.deviceName}"</strong> via HDMI handshake.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSettingsModalOpen(true)}
              className="px-2.5 py-1 rounded bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--badge-cyan-border)] text-[11px] font-bold cursor-pointer transition text-[var(--badge-cyan-text)]"
            >
              Audio Settings
            </button>
            <button
              onClick={dismissAudioNotification}
              className="p-1 rounded hover:bg-[var(--bg-subcard)] text-[var(--badge-cyan-text)] cursor-pointer transition"
              title="Dismiss alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Body */}
      <main className="flex-1 flex overflow-hidden relative bg-[var(--bg-primary)]">
        {appMode === 'PLANNER' ? (
          <>
            {/* Left Hardware Library (Floating Mode) */}
            {paletteDockState === 'DETACHED' && (
              <FloatingPanelWrapper
                title="Hardware Library"
                initialX={40}
                initialY={70}
                width={320}
                onReattach={() => setPaletteDockState('DOCKED')}
              >
                <ComponentPalette />
              </FloatingPanelWrapper>
            )}

            {/* Left Hardware Library (Collapsed Rail) */}
            {paletteDockState === 'COLLAPSED' && (
              <div className="h-full w-11 bg-[var(--bg-header)] border-r border-[var(--border-color)] flex flex-col items-center py-4 gap-3 shrink-0 z-20">
                <button
                  onClick={() => setPaletteDockState('DOCKED')}
                  className="p-2 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] text-cyan-400 border border-[var(--border-color)] transition cursor-pointer shadow-sm"
                  title="Expand Hardware Library (Ctrl+B)"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                <div className="[writing-mode:vertical-lr] text-[10px] font-mono text-[var(--text-muted)] font-bold uppercase tracking-widest mt-2">
                  Library
                </div>
              </div>
            )}

            {/* Left Hardware Library (Docked & Resizable) */}
            {paletteDockState === 'DOCKED' && (
              <div style={{ width: leftWidth }} className="h-full shrink-0 relative flex">
                <ComponentPalette />
                <div
                  onMouseDown={() => setIsDraggingLeft(true)}
                  onDoubleClick={() => setLeftWidth(292)}
                  title="Drag to resize / Double-click to reset"
                  className={`w-1.5 hover:w-2 hover:bg-cyan-400/80 cursor-col-resize h-full absolute right-0 top-0 z-20 transition-all ${
                    isDraggingLeft ? 'bg-cyan-400 w-2' : 'bg-transparent'
                  }`}
                />
              </div>
            )}

            {/* Center 2D Infinite Canvas */}
            <div className="flex-1 h-full relative overflow-hidden">
              <PlannerCanvas />
            </div>

            {/* Right Telemetry Inspector (Floating Mode) */}
            {inspectorDockState === 'DETACHED' && (
              <FloatingPanelWrapper
                title="Properties Inspector"
                initialX={typeof window !== 'undefined' ? window.innerWidth - 380 : 800}
                initialY={70}
                width={350}
                onReattach={() => setInspectorDockState('DOCKED')}
              >
                <InspectorPanel />
              </FloatingPanelWrapper>
            )}

            {/* Right Telemetry Inspector (Collapsed Rail) */}
            {inspectorDockState === 'COLLAPSED' && (
              <div className="h-full w-11 bg-[var(--bg-header)] border-l border-[var(--border-color)] flex flex-col items-center py-4 gap-3 shrink-0 z-20">
                <button
                  onClick={() => setInspectorDockState('DOCKED')}
                  className="p-2 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] text-cyan-400 border border-[var(--border-color)] transition cursor-pointer shadow-sm"
                  title="Expand Properties Inspector"
                >
                  <PanelRightOpen className="w-4 h-4" />
                </button>
                <div className="[writing-mode:vertical-lr] text-[10px] font-mono text-[var(--text-muted)] font-bold uppercase tracking-widest mt-2">
                  Inspector
                </div>
              </div>
            )}

            {/* Right Telemetry & Properties Inspector (Docked & Resizable) */}
            {inspectorDockState === 'DOCKED' && (
              <div style={{ width: rightWidth }} className="h-full shrink-0 relative flex">
                <div
                  onMouseDown={() => setIsDraggingRight(true)}
                  onDoubleClick={() => setRightWidth(336)}
                  title="Drag to resize / Double-click to reset"
                  className={`w-1.5 hover:w-2 hover:bg-cyan-400/80 cursor-col-resize h-full absolute left-0 top-0 z-20 transition-all ${
                    isDraggingRight ? 'bg-cyan-400 w-2' : 'bg-transparent'
                  }`}
                />
                <InspectorPanel />
              </div>
            )}
          </>
        ) : isLiveWorkspace ? (
          /* Unified Live Hardware Workspace: Multiview Grid | Signal Topology Map */
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            <div className="px-4 sm:px-6 py-2 bg-[var(--bg-header)] border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-0.5 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] inline-flex items-center gap-0.5">
                  <button
                    onClick={() => setLiveSubView('GRID')}
                    className={`px-3 py-1 rounded-md text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      activeLiveView === 'GRID'
                        ? 'bg-emerald-500 text-slate-950 shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                    data-testid="live-subview-grid"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Multiview Grid</span>
                  </button>
                  <button
                    onClick={() => setLiveSubView('TOPOLOGY')}
                    className={`px-3 py-1 rounded-md text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      activeLiveView === 'TOPOLOGY'
                        ? 'bg-blue-500 text-slate-950 shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                    data-testid="live-subview-topology"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>Signal Topology Map</span>
                  </button>
                </div>

                <span className="hidden md:inline text-[11px] font-mono text-[var(--text-muted)]">
                  {liveDisplays.length} Display{liveDisplays.length === 1 ? '' : 's'} • {liveCameras.filter((c) => !c.isHidden).length} Camera{liveCameras.filter((c) => !c.isHidden).length === 1 ? '' : 's'}
                </span>
              </div>

              <button
                onClick={forkLiveRigToPlanner}
                className="px-3 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer"
                title="Snapshot live physical displays, cameras, and StageLink endpoints into an editable Plan"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Fork Live Rig to Plan</span>
              </button>
            </div>

            <div className="flex-1 flex overflow-hidden relative">
              {activeLiveView === 'TOPOLOGY' ? <LiveMapCanvas mode="HARDWARE" /> : <LiveMonitorView />}
            </div>
          </div>
        ) : (
          /* Dedicated StageLink Wireless Displays Workspace: Stage Decks | StageLink Map */
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            <div className="px-4 sm:px-6 py-2 bg-[var(--bg-header)] border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-0.5 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] inline-flex items-center gap-0.5">
                  <button
                    onClick={() => setStageSubView('DECKS')}
                    className={`px-3 py-1 rounded-md text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      stageSubView === 'DECKS'
                        ? 'bg-purple-500 text-slate-950 shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                    data-testid="stage-subview-decks"
                  >
                    <Tv className="w-3.5 h-3.5" />
                    <span>Stage Decks</span>
                  </button>
                  <button
                    onClick={() => setStageSubView('MAP')}
                    className={`px-3 py-1 rounded-md text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      stageSubView === 'MAP'
                        ? 'bg-cyan-500 text-slate-950 shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                    data-testid="stage-subview-map"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>StageLink Map</span>
                  </button>
                </div>

                <span className="hidden md:inline text-[11px] font-mono text-[var(--text-muted)]">
                  {stageLinkSlots.length} Stage Slot{stageLinkSlots.length === 1 ? '' : 's'} • {stageLinkSlots.reduce((acc, s) => acc + (s.connected_clients || 0), 0)} Wireless Receiver{stageLinkSlots.reduce((acc, s) => acc + (s.connected_clients || 0), 0) === 1 ? '' : 's'} Live
                </span>
              </div>

              <button
                onClick={() => openQrForStageSlot('AUTO_STAGE')}
                className="px-3 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer"
                data-testid="stage-bar-pair-qr-btn"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Pair Stage Receiver (QR)</span>
              </button>
            </div>

            <div className="flex-1 flex overflow-hidden relative">
              {stageSubView === 'MAP' ? <LiveMapCanvas mode="STAGELINK" /> : <StageDisplaysView />}
            </div>
          </div>
        )}
      </main>

      {/* Global Canvas Photo Lightbox Modal */}
      {activeLightboxPhoto && (
        <div
          onClick={() => setActiveLightboxPhoto(null)}
          className="fixed inset-0 z-[110] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[92vh] bg-slate-950 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  {activeLightboxPhoto.caption || activeLightboxPhoto.name}
                </div>
                <div className="text-[10px] text-slate-400 font-mono">
                  {activeLightboxPhoto.width && activeLightboxPhoto.height
                    ? `${activeLightboxPhoto.width}×${activeLightboxPhoto.height}`
                    : 'Site Reference Photo'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveLightboxPhoto(null)}
                aria-label="Close canvas photo lightbox"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto flex items-center justify-center p-4 bg-black">
              <img
                src={activeLightboxPhoto.dataUrl}
                alt={activeLightboxPhoto.caption || activeLightboxPhoto.name}
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Global Modals */}
      <TestPatternModal />
      <ReconciliationModal />
      <MobileCompanionModal />
      <StageReceiverPairModal />
      <StageLinkModal />
      <AudioConsentModal />
      <SettingsModal />
      <VirtualBranchModal />
      <SmartTvGuideModal />
      <EventLogDrawer />

      {/* Global Save / Export Notification Toast Host */}
      <ToastHost />
    </div>
  );
};

export default App;
