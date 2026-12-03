import React, { useState } from 'react';
import { useRigStore } from '../../store/useRigStore';
import { LiveDisplay, LiveCamera, StageLinkSlot } from '../../types';
import { getPortIcon, StatusShapeIcon } from '../common/SvgIcons';
import { CameraStreamPlayer } from './CameraStreamPlayer';
import { CameraIngestModal } from './CameraIngestModal';
import {
  Zap,
  Sliders,
  Volume2,
  Snowflake,
  Play,
  Pause,
  Sparkles,
  RefreshCw,
  MonitorCheck,
  MousePointer,
  Mic,
  Camera,
  Tv,
  Edit2,
  EyeOff,
  ShieldCheck,
  Radio,
  Plus,
  QrCode,
  Trash2,
  MessageSquare,
  Send,
  X,
  AppWindow,
  Pin,
  CornerUpLeft,
  Maximize2,
  AlertTriangle,
  Users,
  Eye,
} from 'lucide-react';

export const LiveMonitorView: React.FC = () => {
  const {
    liveDisplays,
    liveCameras,
    stageLinkSlots,
    osWindows,
    flashDisplay,
    openTestPatternModal,
    toggleDisplayFreeze,
    toggleLiveFeed,
    setAllLiveFeeds,
    updateDisplayAlias,
    updateCameraAlias,
    toggleCameraLiveFeed,
    toggleCameraFreeze,
    toggleHideCamera,
    showHiddenCameras,
    setCameraIngestModalOpen,
    setReconciliationModalOpen,
    setMobileModalOpen,
    refreshLiveDisplays,
    refreshLiveCameras,
    refreshOsWindows,
    refreshStageLinkSlots,
    openStageLinkModal,
    openQrForStageSlot,
    deleteStageLinkSlot,
    setStageLinkSlotFreeze,
    setStageLinkSlotBlackout,
    flashStageLinkSlot,
    sendStageLinkWhisper,
    clearStageLinkWhisper,
    routeOsWindow,
    unrouteOsWindow,
    setOsWindowPinned,
    restoreOsWindowBehind,
    recallStrayOsWindows,
    audioMonitoringAllowed,
    isLiveAudioActive,
    startSystemAudioCapture,
    stopSystemAudioCapture,
    showCursorInPreviews,
    setShowCursorInPreviews,
    discoveredLanDevices,
    isScanningLan,
    scanLanDevices,
    addDeviceNode,
    showToast,
  } = useRigStore();

  const [activeTab, setActiveTab] = useState<'ALL' | 'STAGELINK' | 'DISPLAYS' | 'CAMERAS'>('ALL');
  const [monitorLayout, setMonitorLayout] = useState<'GRID' | 'HERO'>('GRID');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editingCamId, setEditingCamId] = useState<string | null>(null);
  const [editCamValue, setEditCamValue] = useState('');

  // Per-slot Stage Whisper draft state
  const [whisperDrafts, setWhisperDrafts] = useState<Record<string, string>>({});
  const [whisperTones, setWhisperTones] = useState<Record<string, 'INFO' | 'WARN' | 'CRITICAL'>>({});

  // Per-display OS Window Router drawer state
  const [openRouterDisplayId, setOpenRouterDisplayId] = useState<string | null>(null);
  const [selectedWindowByDisp, setSelectedWindowByDisp] = useState<Record<string, string>>({});
  const [borderlessByDisp, setBorderlessByDisp] = useState<Record<string, boolean>>({});
  const [pinByDisp, setPinByDisp] = useState<Record<string, boolean>>({});
  const [recallFeedback, setRecallFeedback] = useState<string | null>(null);

  const handleStartEdit = (disp: LiveDisplay) => {
    setEditingId(disp.id);
    setEditValue(disp.customAlias);
  };

  const handleSaveEdit = (dispId: string) => {
    if (editValue.trim()) {
      updateDisplayAlias(dispId, editValue.trim());
    }
    setEditingId(null);
  };

  const handleStartCamEdit = (cam: LiveCamera) => {
    setEditingCamId(cam.id);
    setEditCamValue(cam.customAlias);
  };

  const handleSaveCamEdit = (camId: string) => {
    if (editCamValue.trim()) {
      updateCameraAlias(camId, editCamValue.trim());
    }
    setEditingCamId(null);
  };

  const handleRecallStray = async () => {
    const count = await recallStrayOsWindows();
    setRecallFeedback(count > 0 ? `Recalled ${count} window${count > 1 ? 's' : ''}` : 'Stage Clean');
    setTimeout(() => setRecallFeedback(null), 2600);
  };

  const extractHwndFromId = (sourceId?: string | null): string | null => {
    if (!sourceId) return null;
    if (sourceId.startsWith('W:')) return sourceId.slice(2);
    if (!sourceId.startsWith('D:')) return sourceId;
    return null;
  };

  const allFeedsPaused = liveDisplays.length > 0 && liveDisplays.every((d) => d.isLiveFeedEnabled === false);
  const visibleCameras = liveCameras.filter((c) => showHiddenCameras || !c.isHidden);
  const hiddenCamerasCount = liveCameras.filter((c) => c.isHidden).length;
  const routableWindows = osWindows.filter((w) => !w.is_xteon_self);

  const showStageLink = activeTab === 'ALL' || activeTab === 'STAGELINK';
  const showDisplays = activeTab === 'ALL' || activeTab === 'DISPLAYS';
  const showCameras = activeTab === 'ALL' || activeTab === 'CAMERAS';

  return (
    <div className="flex-1 flex flex-col h-full bg-[var(--bg-primary)] text-[var(--text-primary)] p-4 sm:p-6 overflow-y-auto select-none">
      {/* Compact Live Hardware Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-3.5 border-b border-[var(--border-color)]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Source / Sink Filter Tabs */}
          <div className="flex flex-wrap items-center bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl p-1 text-xs font-mono gap-0.5">
            <button
              onClick={() => setActiveTab('ALL')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg transition font-bold cursor-pointer ${
                activeTab === 'ALL'
                  ? 'bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              All ({liveDisplays.length + visibleCameras.length})
            </button>
            <button
              onClick={() => setActiveTab('DISPLAYS')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg transition font-bold cursor-pointer ${
                activeTab === 'DISPLAYS'
                  ? 'bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Displays ({liveDisplays.length})
            </button>
            <button
              onClick={() => setActiveTab('CAMERAS')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg transition font-bold cursor-pointer ${
                activeTab === 'CAMERAS'
                  ? 'bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Cameras ({visibleCameras.length})
            </button>
            {stageLinkSlots.length > 0 && (
              <button
                onClick={() => setActiveTab('STAGELINK')}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg transition font-bold cursor-pointer flex items-center gap-1 ${
                  activeTab === 'STAGELINK'
                    ? 'bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Radio className="w-3 h-3" />
                <span>StageLink ({stageLinkSlots.length})</span>
              </button>
            )}
          </div>

          <button
            onClick={() => setMonitorLayout(monitorLayout === 'HERO' ? 'GRID' : 'HERO')}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
              monitorLayout === 'HERO'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-color)] hover:bg-[var(--bg-subcard)]'
            }`}
            title="Toggle between Hero view and Grid view"
          >
            <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
            <span>{monitorLayout === 'HERO' ? 'Hero' : 'Grid'}</span>
          </button>
        </div>

        {/* Focused Live Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={handleRecallStray}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--badge-amber-bg)] hover:opacity-90 border border-[var(--badge-amber-border)] text-[var(--badge-amber-text)] text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer"
            title="Pull stray desktop windows off external stage screens back to FOH"
          >
            <CornerUpLeft className="w-3.5 h-3.5" />
            <span>{recallFeedback || 'Recall Windows'}</span>
          </button>

          <button
            onClick={() => setCameraIngestModalOpen(true)}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono font-bold text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer"
            title="Configure camera ingest & privacy"
          >
            <Sliders className="w-3.5 h-3.5 text-[var(--accent-amber)]" />
            <span>Cameras</span>
            {hiddenCamerasCount > 0 && (
              <span className="px-1.5 rounded-full bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] text-[10px]">
                {hiddenCamerasCount}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              if (isLiveAudioActive) {
                stopSystemAudioCapture();
              } else {
                startSystemAudioCapture();
              }
            }}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
              isLiveAudioActive
                ? 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]'
                : 'bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-color)] hover:bg-[var(--bg-subcard)]'
            }`}
            title="Attach native master audio peak meter"
          >
            {isLiveAudioActive ? <Volume2 className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{isLiveAudioActive ? 'Audio ON' : 'Audio'}</span>
          </button>

          <button
            onClick={() => setAllLiveFeeds(allFeedsPaused)}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer"
            title="Pause or resume live screen capture previews"
          >
            {allFeedsPaused ? (
              <>
                <Play className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5 text-[var(--accent-amber)]" />
                <span>Pause</span>
              </>
            )}
          </button>

          <button
            onClick={() => {
              refreshLiveDisplays();
              refreshLiveCameras();
              refreshOsWindows();
              refreshStageLinkSlots(true);
            }}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer"
            title="Rescan connected hardware"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
            <span>Rescan</span>
          </button>

          <button
            onClick={() => scanLanDevices()}
            disabled={isScanningLan}
            data-testid="live-scan-lan-btn"
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Auto-discover NDI, Dante, AirPlay, OSC & Companion gear over local LAN (zero plugins required)"
          >
            <Radio className={`w-3.5 h-3.5 text-sky-400 ${isScanningLan ? 'animate-spin' : ''}`} />
            <span>{isScanningLan ? 'Scanning LAN...' : `LAN AV (${discoveredLanDevices.length})`}</span>
          </button>

          <button
            onClick={() => setReconciliationModalOpen(true)}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xs font-mono transition flex items-center gap-1.5 shadow-sm cursor-pointer"
            data-testid="live-reconcile-btn"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Reconcile</span>
          </button>
        </div>
      </div>

      {/* --- STAGE DISPLAYS & WIRELESS CONFIDENCE STUDIO BANNER --- */}
      {showStageLink && (
        <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-purple-950/40 via-blue-950/20 to-cyan-950/30 border border-purple-500/30 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 shadow-lg">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-500/40 flex items-center justify-center text-purple-400 shrink-0">
              <Tv className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-purple-300">
                  STAGE DISPLAYS &amp; WIRELESS CONFIDENCE MONITORS
                </span>
                <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 text-[10px] font-mono font-bold">
                  {stageLinkSlots.length} Active Feed{stageLinkSlots.length === 1 ? '' : 's'}
                </span>
              </div>
              <p className="font-mono text-xs text-[var(--text-muted)] mt-0.5">
                Cast any live countdown timer, presentation window, or desktop feed over local Wi-Fi to stage tablets, phones, and confidence monitors.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              onClick={() => openQrForStageSlot('AUTO_STAGE')}
              className="flex-1 sm:flex-none min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-[var(--text-primary)] font-mono text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
              data-testid="live-pair-stage-btn"
              title="Open Pair Stage Receiver (StageLink Port 8765) QR Code"
            >
              <QrCode className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
              <span>Pair Stage Receiver</span>
            </button>
            <button
              onClick={() => useRigStore.getState().setAppMode('STAGE_DISPLAYS')}
              className="flex-1 sm:flex-none min-h-[36px] px-4 py-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-mono text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
            >
              <Tv className="w-3.5 h-3.5" />
              <span>Open Stage Displays Studio →</span>
            </button>
          </div>
        </div>
      )}

      {/* --- AUTO-DISCOVERED LAN PRO AV DEVICES (NDI / DANTE / OSC / AIRPLAY / COMPANION) --- */}
      {discoveredLanDevices.length > 0 && (
        <div className="mb-6 p-4 rounded-2xl bg-[var(--bg-card)] border border-sky-500/35 space-y-3 font-mono">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
              <Radio className="w-4 h-4 animate-pulse" />
              <span>Discovered LAN AV-over-IP Devices ({discoveredLanDevices.length})</span>
            </div>
            <span className="text-[10px] text-[var(--text-muted)]">Zero-Install mDNS / DNS-SD Discovery</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {discoveredLanDevices.map((dev) => (
              <div
                key={dev.id}
                className="p-2.5 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[9px] font-bold shrink-0">
                      {dev.protocol}
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">{dev.name}</span>
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                    {dev.ip}{dev.port ? `:${dev.port}` : ''}
                  </div>
                </div>
                <button
                  onClick={() => {
                    const mappedType =
                      dev.protocol === 'DANTE'
                        ? 'DANTE_STAGEBOX'
                        : dev.protocol === 'NDI'
                        ? 'NDI_ENCODER_DECODER'
                        : dev.protocol === 'COMPANION' || dev.protocol === 'OSC'
                        ? 'STREAM_DECK_CONTROL'
                        : 'WIRELESS_GATEWAY';
                    addDeviceNode(mappedType);
                    showToast({ title: `Added "${dev.name}" to Plan Rig`, tone: 'SUCCESS' });
                  }}
                  className="px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  + Plan
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* --- LIVE CAMERAS SECTION --- */}
      {showCameras && (
        <div className="mb-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[var(--accent-amber)]">
              <Camera className="w-4 h-4" />
              <span>LIVE VIDEO CAMERA INGEST SOURCES ({visibleCameras.length})</span>
            </div>
            {visibleCameras.length > 0 && (
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                DirectShow / MediaFoundation Hardware Video Streams
              </span>
            )}
          </div>

          {visibleCameras.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[var(--bg-card)] border border-dashed border-[var(--border-color)] flex flex-col items-center justify-center text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[var(--badge-amber-bg)] border border-[var(--badge-amber-border)] flex items-center justify-center text-[var(--accent-amber)]">
                <Camera className="w-6 h-6" />
              </div>
              <div>
                <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
                  {hiddenCamerasCount > 0
                    ? `${hiddenCamerasCount} Camera Source${hiddenCamerasCount > 1 ? 's' : ''} Hidden (Internal/Virtual)`
                    : 'No Live Camera Video Sources Detected'}
                </div>
                <div className="font-mono text-xs text-[var(--text-muted)] mt-1 max-w-md">
                  {hiddenCamerasCount > 0 ? (
                    <span>
                      Internal laptop webcams and virtual software drivers are currently hidden for privacy and booth cleanliness.
                    </span>
                  ) : (
                    <span>
                      Connect your phone via <span className="text-[var(--accent-cyan)] font-bold">Iriun 4K Webcam</span>, plug in a USB webcam, or connect an HDMI/SDI capture card.
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={() => refreshLiveCameras()}
                  className="min-h-[36px] px-4 py-1.5 rounded-lg bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border border-[var(--border-color)] font-mono text-xs font-bold text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
                  <span>Scan for Cameras</span>
                </button>
                {hiddenCamerasCount > 0 && (
                  <button
                    onClick={() => setCameraIngestModalOpen(true)}
                    className="min-h-[36px] px-4 py-1.5 rounded-lg bg-[var(--badge-amber-bg)] border border-[var(--badge-amber-border)] font-mono text-xs font-bold text-[var(--badge-amber-text)] transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Manage Ingest ({hiddenCamerasCount} hidden)</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className={monitorLayout === 'HERO' ? 'flex flex-col gap-6' : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-2 gap-6'}>
              {visibleCameras.map((cam, idx) => {
                const isFeedActive = cam.isLiveFeedEnabled === true;

                return (
                  <div
                    key={cam.id}
                    className={`rounded-2xl bg-[var(--bg-card)] border-2 shadow-2xl overflow-hidden transition-all duration-200 ${
                      cam.isFrozen
                        ? 'border-[var(--badge-cyan-border)]'
                        : isFeedActive
                        ? 'border-[var(--badge-emerald-border)]'
                        : 'border-[var(--border-color)]'
                    }`}
                  >
                    {/* Camera Card Header */}
                    <div className="p-3.5 bg-[var(--bg-header)] border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-6 h-6 rounded-lg bg-[var(--badge-amber-bg)] flex items-center justify-center font-mono font-bold text-xs text-[var(--badge-amber-text)] border border-[var(--badge-amber-border)] shrink-0">
                          {idx + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                          {editingCamId === cam.id ? (
                            <input
                              type="text"
                              value={editCamValue}
                              autoFocus
                              onChange={(e) => setEditCamValue(e.target.value)}
                              onBlur={() => handleSaveCamEdit(cam.id)}
                              onKeyDown={(e) => e.key === 'Enter' && handleSaveCamEdit(cam.id)}
                              className="w-full min-w-0 bg-[var(--bg-subcard)] border border-[var(--accent-amber)] rounded px-2 py-0.5 text-xs text-[var(--text-primary)] font-mono focus:outline-none"
                            />
                          ) : (
                            <div
                              onClick={() => handleStartCamEdit(cam)}
                              className="font-mono text-sm font-bold text-[var(--text-primary)] hover:text-[var(--accent-amber)] cursor-pointer flex items-center gap-1.5 min-w-0"
                              title="Click to rename camera alias"
                            >
                              <span className="truncate">{cam.customAlias}</span>
                              <span className="text-[10px] text-[var(--text-muted)] font-normal shrink-0">✎</span>
                            </div>
                          )}
                          <div className="text-[11px] font-mono text-[var(--text-muted)] truncate flex items-center gap-1.5">
                            <span>{cam.vendor}</span>
                            <span>•</span>
                            <span>📍 {cam.stageZone}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => toggleCameraLiveFeed(cam.id)}
                          className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold transition flex items-center gap-1 border cursor-pointer ${
                            isFeedActive
                              ? 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]'
                              : 'bg-[var(--bg-subcard)] text-[var(--text-muted)] border-[var(--border-color)]'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${isFeedActive ? 'bg-[var(--accent-emerald)] animate-pulse' : 'bg-slate-400'}`} />
                          <span>{isFeedActive ? 'STREAMING' : 'STANDBY'}</span>
                        </button>

                        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--bg-subcard)] border border-[var(--border-color)] text-[10px] font-mono text-[var(--text-primary)]">
                          {getPortIcon(cam.portType, 'w-3.5 h-3.5')}
                          <span>{cam.portType.replace('_', ' ')}</span>
                        </div>
                      </div>
                    </div>

                    {/* Camera Video Viewfinder */}
                    <div className={monitorLayout === 'HERO' ? 'relative aspect-video max-h-[580px] w-full bg-black flex items-center justify-center overflow-hidden border-b border-[var(--border-color)]' : 'relative aspect-video max-h-[440px] w-full bg-black flex items-center justify-center overflow-hidden border-b border-[var(--border-color)]'}>
                      <CameraStreamPlayer
                        cameraId={cam.id}
                        cameraName={cam.customAlias || cam.name}
                        isFrozen={cam.isFrozen}
                        isLiveFeedEnabled={isFeedActive}
                        onToggleFeed={() => toggleCameraLiveFeed(cam.id)}
                      />

                      {isFeedActive && (
                        <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/80 border border-slate-800 text-[10px] font-mono text-slate-300 flex items-center gap-2">
                          <span>{cam.resolution.width}x{cam.resolution.height}</span>
                          <span className="opacity-40">•</span>
                          <span>{cam.refreshRateHz} FPS</span>
                          <span className="text-emerald-400 font-bold">SOURCE ACTIVE</span>
                        </div>
                      )}
                    </div>

                    {/* Camera Action Bar */}
                    <div className="p-3.5 bg-[var(--bg-card)] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-muted)] truncate">
                        <span className="truncate">{cam.name}</span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => toggleHideCamera(cam.id)}
                          className="min-h-[34px] py-1.5 px-2.5 rounded-lg bg-[var(--bg-subcard)] hover:bg-[var(--badge-rose-bg)] text-[var(--text-muted)] hover:text-[var(--badge-rose-text)] border border-[var(--border-color)] text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Hide</span>
                        </button>

                        <button
                          onClick={() => toggleCameraFreeze(cam.id)}
                          disabled={!isFeedActive}
                          className={`min-h-[34px] py-1.5 px-3 rounded-lg border text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                            !isFeedActive
                              ? 'opacity-40 cursor-not-allowed bg-[var(--bg-subcard)] border-[var(--border-color)] text-[var(--text-muted)]'
                              : cam.isFrozen
                              ? 'bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)] border-[var(--badge-cyan-border)] font-bold'
                              : 'bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border-[var(--border-color)] text-[var(--text-primary)]'
                          }`}
                        >
                          <Snowflake className="w-3.5 h-3.5" />
                          <span>{cam.isFrozen ? 'FROZEN' : 'FREEZE'}</span>
                        </button>

                        <button
                          onClick={() => toggleCameraLiveFeed(cam.id)}
                          className={`min-h-[34px] p-1.5 rounded-lg border transition cursor-pointer ${
                            !isFeedActive
                              ? 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]'
                              : 'bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border-[var(--border-color)] text-[var(--text-primary)]'
                          }`}
                        >
                          {!isFeedActive ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {hiddenCamerasCount > 0 && visibleCameras.length > 0 && (
            <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-[var(--text-muted)]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--accent-amber)]" />
                <span>
                  {hiddenCamerasCount} camera source{hiddenCamerasCount > 1 ? 's' : ''} hidden (Internal laptop sensor / Virtual OBS drivers muted).
                </span>
              </div>
              <button
                onClick={() => setCameraIngestModalOpen(true)}
                className="text-[var(--accent-cyan)] hover:underline font-bold cursor-pointer"
              >
                Manage Camera Ingest →
              </button>
            </div>
          )}
        </div>
      )}

      {/* --- LIVE DISPLAYS SECTION --- */}
      {showDisplays && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[var(--accent-cyan)]">
              <Tv className="w-4 h-4" />
              <span>LIVE DISPLAY OUTPUT SINKS ({liveDisplays.length})</span>
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              Hardware Outputs + OS Window Director
            </span>
          </div>

          <div className={monitorLayout === 'HERO' ? 'flex flex-col gap-6' : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-2 gap-6'}>
            {liveDisplays.map((disp) => {
              const effectiveAudio = audioMonitoringAllowed ? Math.max(-60, Math.min(0, disp.audioLevelDb)) : -60;
              const audioPercent = audioMonitoringAllowed ? Math.round(((effectiveAudio + 60) / 60) * 100) : 0;
              const displayRatio =
                disp.activeResolution.width > 0 && disp.activeResolution.height > 0
                  ? `${disp.activeResolution.width} / ${disp.activeResolution.height}`
                  : '16 / 9';

              const isFeedActive = disp.isLiveFeedEnabled !== false;
              const isPrimary = disp.osIndex === 1;
              const windowsOnScreen = routableWindows.filter(
                (w) => !w.is_minimized && (w.display_id === disp.id || w.display_os_index === disp.osIndex)
              );
              const isRouterOpen = openRouterDisplayId === disp.id;
              const selectedWinId = selectedWindowByDisp[disp.id] || routableWindows[0]?.hwnd_id || '';
              const useBorderless = borderlessByDisp[disp.id] ?? !isPrimary;
              const usePinned = pinByDisp[disp.id] ?? !isPrimary;

              return (
                <div
                  key={disp.id}
                  className={`rounded-2xl bg-[var(--bg-card)] border-2 shadow-2xl overflow-hidden transition-all duration-200 ${
                    disp.isFrozen
                      ? 'border-[var(--badge-cyan-border)]'
                      : 'border-[var(--border-color)]'
                  }`}
                >
                  {/* Card Header */}
                  <div className="p-3.5 bg-[var(--bg-header)] border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-6 h-6 rounded-lg bg-[var(--bg-subcard)] flex items-center justify-center font-mono font-bold text-xs text-[var(--accent-cyan)] border border-[var(--border-color)] shrink-0">
                        {disp.osIndex}
                      </div>
                      <div className="min-w-0 flex-1">
                        {editingId === disp.id ? (
                          <input
                            type="text"
                            value={editValue}
                            autoFocus
                            onChange={(e) => setEditValue(e.target.value)}
                            onBlur={() => handleSaveEdit(disp.id)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(disp.id)}
                            className="w-full min-w-0 bg-[var(--bg-subcard)] border border-[var(--accent-cyan)] rounded px-2 py-0.5 text-xs text-[var(--text-primary)] font-mono focus:outline-none"
                          />
                        ) : (
                          <div
                            onClick={() => handleStartEdit(disp)}
                            className="font-mono text-sm font-bold text-[var(--text-primary)] hover:text-[var(--accent-cyan)] cursor-pointer flex items-center gap-1.5 min-w-0"
                            title="Click to rename display alias"
                          >
                            <span className="truncate">{disp.customAlias}</span>
                            <span className="text-[10px] text-[var(--text-muted)] font-normal shrink-0">✎</span>
                          </div>
                        )}
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                          {disp.vendor} {disp.model} • 📍 {disp.stageZone}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => toggleLiveFeed(disp.id)}
                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold transition flex items-center gap-1 border cursor-pointer ${
                          isFeedActive
                            ? 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]'
                            : 'bg-[var(--bg-subcard)] text-[var(--text-muted)] border-[var(--border-color)]'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isFeedActive ? 'bg-[var(--accent-emerald)] animate-pulse' : 'bg-slate-400'}`} />
                        <span>{isFeedActive ? 'LIVE VIEW' : 'STANDBY'}</span>
                      </button>

                      <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--bg-subcard)] border border-[var(--border-color)] text-[10px] font-mono text-[var(--text-primary)]">
                        {getPortIcon(disp.portType, 'w-3.5 h-3.5')}
                        <span>{disp.portType === 'INTERNAL_DISPLAY' ? 'INTERNAL (eDP)' : disp.portType.replace('_', ' ')}</span>
                      </div>
                      <StatusShapeIcon status={disp.status} className="w-3.5 h-3.5" />
                    </div>
                  </div>

                  {/* Video Preview Canvas / Raster OR Standby Overlay */}
                  <div
                    style={{ aspectRatio: displayRatio }}
                    className={monitorLayout === 'HERO' ? 'relative max-h-[580px] w-full bg-[#050608] flex items-center justify-center overflow-hidden border-b border-[var(--border-color)]' : 'relative max-h-[440px] w-full bg-[#050608] flex items-center justify-center overflow-hidden border-b border-[var(--border-color)]'}
                  >
                    {!isFeedActive ? (
                      <div className="w-full h-full bg-[var(--bg-subcard)] flex flex-col items-center justify-center p-6 text-center space-y-3">
                        <div className="w-12 h-12 rounded-2xl bg-[var(--badge-cyan-bg)] border border-[var(--badge-cyan-border)] flex items-center justify-center text-[var(--accent-cyan)]">
                          <Tv className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="font-mono text-xs font-bold text-[var(--text-primary)]">
                            {disp.customAlias}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                            {disp.activeResolution.width} × {disp.activeResolution.height} @ {disp.refreshRateHz}Hz
                          </div>
                        </div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-color)] text-[10px] font-mono text-[var(--text-muted)]">
                          <span>⏸️ Live Stream Paused (Zero Lag Mode)</span>
                        </div>
                        <button
                          onClick={() => toggleLiveFeed(disp.id)}
                          className="min-h-[36px] px-4 py-1.5 rounded-lg bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)] font-mono text-xs font-bold transition flex items-center gap-1.5 border border-[var(--badge-cyan-border)] cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Resume Live View</span>
                        </button>
                      </div>
                    ) : disp.liveThumbnailUrl ? (
                      <img
                        src={disp.liveThumbnailUrl}
                        alt={disp.customAlias}
                        className="w-full h-full object-contain bg-black"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#0B0D13] flex flex-col items-center justify-center p-4 text-center">
                        <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 mb-2">
                          {getPortIcon(disp.portType, 'w-6 h-6')}
                        </div>
                        <div className="font-mono text-xs font-bold text-slate-200">
                          {disp.customAlias}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-1">
                          {disp.activeResolution.width} × {disp.activeResolution.height} @ {disp.refreshRateHz}Hz
                        </div>
                      </div>
                    )}

                    {disp.isFrozen && (
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-cyan-950/90 border border-cyan-400 text-cyan-300 font-mono text-[10px] font-bold flex items-center gap-1 shadow-lg">
                        <Snowflake className="w-3 h-3" />
                        <span>FROZEN</span>
                      </div>
                    )}

                    <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/80 border border-slate-800 text-[10px] font-mono text-slate-300 flex items-center gap-2">
                      <span>{disp.activeResolution.width}x{disp.activeResolution.height}</span>
                      <span className="opacity-40">•</span>
                      <span>{disp.refreshRateHz}Hz</span>
                      {disp.isHdr && <span className="text-amber-400 font-bold">HDR10</span>}
                    </div>
                  </div>

                  {/* Audio VU Level Meter, Window Director & Action Bar */}
                  <div className="p-3.5 bg-[var(--bg-card)] space-y-2.5 font-mono">
                    {/* Audio VU Meter */}
                    <div className="flex items-center gap-2">
                      <Volume2 className={`w-3.5 h-3.5 ${isLiveAudioActive ? 'text-[var(--accent-emerald)]' : 'text-[var(--text-muted)]'} shrink-0`} />
                      <div className="flex-1 bg-[var(--bg-subcard)] rounded h-2 overflow-hidden border border-[var(--border-color)] flex">
                        <div
                          className={`h-full transition-all duration-75 ${
                            audioPercent > 85 ? 'bg-rose-500' : audioPercent > 65 ? 'bg-amber-400' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${audioPercent}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-[var(--text-muted)] shrink-0 w-24 text-right">
                        {!isLiveAudioActive
                          ? 'No Audio Feed'
                          : effectiveAudio <= -59
                          ? '-inf dB'
                          : `${effectiveAudio.toFixed(1)} dB`}
                      </span>
                    </div>

                    {/* Active Windows Currently on This Display */}
                    {!isPrimary && windowsOnScreen.length > 0 && (
                      <div className="p-2 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] space-y-1.5">
                        <div className="text-[10px] uppercase font-bold text-[var(--text-muted)] flex items-center justify-between">
                          <span>Windows on This Screen ({windowsOnScreen.length})</span>
                        </div>
                        <div className="space-y-1">
                          {windowsOnScreen.slice(0, 3).map((w) => (
                            <div
                              key={w.hwnd_id}
                              className="flex items-center justify-between gap-2 text-[11px] bg-[var(--bg-card)] px-2 py-1 rounded-lg border border-[var(--border-color)]"
                            >
                              <div className="min-w-0 truncate flex items-center gap-1.5">
                                <AppWindow className="w-3 h-3 text-[var(--accent-cyan)] shrink-0" />
                                <span className="truncate font-bold text-[var(--text-primary)]">{w.title}</span>
                                {w.is_borderless_snapped && (
                                  <span className="text-[8px] px-1 rounded bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] font-bold shrink-0">
                                    STAGE FULL
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  onClick={() => setOsWindowPinned(w.hwnd_id, !w.is_pinned_stage)}
                                  className={`p-1 rounded border cursor-pointer ${
                                    w.is_pinned_stage
                                      ? 'bg-[var(--badge-cyan-bg)] border-[var(--badge-cyan-border)] text-[var(--badge-cyan-text)]'
                                      : 'bg-[var(--bg-subcard)] border-[var(--border-color)] text-[var(--text-muted)]'
                                  }`}
                                  title={w.is_pinned_stage ? 'Pinned to stage (Protected from Recall)' : 'Pin window to stage'}
                                >
                                  <Pin className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={() => unrouteOsWindow(w.hwnd_id)}
                                  className="px-1.5 py-0.5 rounded bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border border-[var(--border-color)] text-[10px] font-bold text-[var(--text-secondary)] flex items-center gap-0.5 cursor-pointer"
                                  title="Pull window back to FOH primary laptop display"
                                >
                                  <CornerUpLeft className="w-2.5 h-2.5" />
                                  <span>FOH</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Expandable OS Window Director Drawer */}
                    {isRouterOpen && (
                      <div className="p-3 rounded-xl bg-[var(--bg-subcard)] border border-[var(--badge-cyan-border)] space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] uppercase font-bold text-[var(--badge-cyan-text)] flex items-center gap-1.5">
                            <AppWindow className="w-3.5 h-3.5" />
                            <span>Route App Window → {disp.customAlias}</span>
                          </span>
                          <button
                            onClick={() => refreshOsWindows()}
                            className="text-[10px] text-[var(--accent-cyan)] hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-2.5 h-2.5" />
                            <span>Refresh</span>
                          </button>
                        </div>

                        {routableWindows.length === 0 ? (
                          <div className="text-[11px] text-[var(--text-muted)]">
                            No open app windows found. Open your presentation, graphics, or media app and click Refresh.
                          </div>
                        ) : (
                          <>
                            <select
                              value={selectedWinId}
                              onChange={(e) =>
                                setSelectedWindowByDisp({ ...selectedWindowByDisp, [disp.id]: e.target.value })
                              }
                              className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs"
                            >
                              {routableWindows.map((w) => (
                                <option key={w.hwnd_id} value={w.hwnd_id}>
                                  {w.title} ({w.process_name})
                                </option>
                              ))}
                            </select>

                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={useBorderless}
                                  onChange={(e) =>
                                    setBorderlessByDisp({ ...borderlessByDisp, [disp.id]: e.target.checked })
                                  }
                                />
                                <Maximize2 className="w-3 h-3 text-[var(--accent-cyan)]" />
                                <span>Borderless Fullscreen</span>
                              </label>

                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={usePinned}
                                  onChange={(e) =>
                                    setPinByDisp({ ...pinByDisp, [disp.id]: e.target.checked })
                                  }
                                />
                                <Pin className="w-3 h-3 text-[var(--accent-cyan)]" />
                                <span>Pin to Stage</span>
                              </label>
                            </div>

                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => setOpenRouterDisplayId(null)}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-muted)] text-[11px] font-bold cursor-pointer"
                              >
                                Close
                              </button>
                              <button
                                disabled={!selectedWinId}
                                onClick={async () => {
                                  if (selectedWinId) {
                                    await routeOsWindow(selectedWinId, disp.id, useBorderless, usePinned);
                                    setOpenRouterDisplayId(null);
                                  }
                                }}
                                className="min-h-[34px] px-3 py-1 rounded-lg bg-[var(--badge-cyan-bg)] border border-[var(--badge-cyan-border)] text-[var(--badge-cyan-text)] text-[11px] font-bold cursor-pointer"
                              >
                                Send Window Here
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-color)]">
                      <button
                        onClick={() => flashDisplay(disp.id)}
                        className="flex-1 min-h-[36px] py-1.5 px-2 rounded-lg bg-[var(--badge-amber-bg)] border border-[var(--badge-amber-border)] text-[var(--badge-amber-text)] text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                        title="Flash high-contrast identifier on physical screen"
                      >
                        <Zap className="w-3.5 h-3.5 text-[var(--accent-amber)]" />
                        <span>Flash</span>
                      </button>

                      <button
                        onClick={() => {
                          refreshOsWindows();
                          setOpenRouterDisplayId(isRouterOpen ? null : disp.id);
                        }}
                        className={`min-h-[36px] py-1.5 px-2.5 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm ${
                          isRouterOpen
                            ? 'bg-[var(--badge-cyan-bg)] border-[var(--badge-cyan-border)] text-[var(--badge-cyan-text)]'
                            : 'bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border-[var(--border-color)] text-[var(--text-primary)]'
                        }`}
                        title="Teleport any open application window (Presentation, Media Player, Browser) onto this display"
                      >
                        <AppWindow className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
                        <span>Route App</span>
                      </button>

                      <button
                        onClick={() => openTestPatternModal(disp.id)}
                        className="min-h-[36px] py-1.5 px-2.5 rounded-lg bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                        title="Send Test Patterns (SMPTE, Grid, Solid RGB)"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Test</span>
                      </button>

                      <button
                        onClick={() => toggleDisplayFreeze(disp.id)}
                        className={`min-h-[36px] p-1.5 rounded-lg border transition cursor-pointer ${
                          disp.isFrozen
                            ? 'bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)] border-[var(--badge-cyan-border)] font-bold'
                            : 'bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border-[var(--border-color)] text-[var(--text-primary)]'
                        }`}
                        title={disp.isFrozen ? 'Unfreeze Live Output' : 'Freeze Live Output'}
                      >
                        <Snowflake className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => toggleLiveFeed(disp.id)}
                        className={`min-h-[36px] p-1.5 rounded-lg border transition cursor-pointer ${
                          disp.isLiveFeedEnabled === false
                            ? 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]'
                            : 'bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border-[var(--border-color)] text-[var(--text-primary)]'
                        }`}
                        title={disp.isLiveFeedEnabled === false ? 'Resume Live Stream' : 'Pause Live Stream (Zero Lag)'}
                      >
                        {disp.isLiveFeedEnabled === false ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Camera Ingest & Privacy Manager Modal */}
      <CameraIngestModal />
    </div>
  );
};
