import React, { useState, useEffect, useMemo } from 'react';
import { useRigStore } from '../../store/useRigStore';
import { AppWindowPickerModal } from '../modals/AppWindowPickerModal';
import { NetworkAdapterInfo, StageLinkSlot } from '../../types';
import {
  Tv,
  Monitor,
  AppWindow,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  Send,
  Zap,
  Snowflake,
  EyeOff,
  ExternalLink,
  Laptop,
  Maximize2,
  RotateCcw,
  Trash2,
  Smartphone,
  Tablet,
  Wifi,
  Cable,
  Sliders,
  Copy,
  Check,
  X,
  Plus,
  Square,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';

const ZONE_PRESETS = [
  'Stage Center / Lectern',
  'Downstage Left',
  'Downstage Right',
  'FOH Control Booth',
  'Backstage / Green Room',
];

const WHISPER_PRESETS = [
  '2 minutes remaining',
  'Wrap up cue',
  'Next presenter ready',
  'Check microphone level',
];

export const StageDisplaysView: React.FC = () => {
  const {
    stageLinkSlots,
    osWindows,
    liveDisplays,
    refreshStageLinkSlots,
    refreshOsWindows,
    refreshCompanionStatus,
    openQrForStageSlot,
    setStageLinkSlotFreeze,
    setStageLinkSlotBlackout,
    flashStageLinkSlot,
    sendStageLinkWhisper,
    clearStageLinkWhisper,
    broadcastStageLinkWhisper,
    clearAllStageLinkWhispers,
    companionStatus,
    routeOsWindow,
    restoreOsWindowBehind,
    recallStrayOsWindows,
    openOsDisplaySettings,
    stopStageLinkStream,
    deleteStageLinkSlot,
    upsertStageLinkSlot,
    closeVirtualExtendedDisplay,
    showToast,
  } = useRigStore();

  const [pickerModalOpen, setPickerModalOpen] = useState(false);
  const [pickerTargetSlotId, setPickerTargetSlotId] = useState<string | undefined>(undefined);
  const [whisperInput, setWhisperInput] = useState('');
  const [whisperTone, setWhisperTone] = useState<'INFO' | 'WARN' | 'CRITICAL'>('WARN');
  const [whisperDuration, setWhisperDuration] = useState<number>(15);
  const [whisperTargetId, setWhisperTargetId] = useState<string>('ALL');
  const [copiedLinkSlotId, setCopiedLinkSlotId] = useState<string | null>(null);

  // Device Configuration Drawer State
  const [editingSlotForDrawer, setEditingSlotForDrawer] = useState<StageLinkSlot | null>(null);
  const [drawerName, setDrawerName] = useState('');
  const [drawerZone, setDrawerZone] = useState('');
  const [drawerMode, setDrawerMode] = useState<'WINDOW' | 'DISPLAY'>('WINDOW');
  const [drawerFps, setDrawerFps] = useState<number>(30);
  const [drawerMaxWidth, setDrawerMaxWidth] = useState<number>(1280);
  const [drawerTransportMode, setDrawerTransportMode] = useState<'AUTO' | 'WEBRTC' | 'CANVAS_WS'>('AUTO');
  const [drawerPrimarySourceId, setDrawerPrimarySourceId] = useState('');
  const [drawerPrimarySourceLabel, setDrawerPrimarySourceLabel] = useState('');

  const liveEditingSlot = useMemo(
    () =>
      editingSlotForDrawer
        ? stageLinkSlots.find((s) => s.id === editingSlotForDrawer.id) || editingSlotForDrawer
        : null,
    [editingSlotForDrawer, stageLinkSlots]
  );

  const primarySlot = useMemo(() => stageLinkSlots[0] || null, [stageLinkSlots]);

  useEffect(() => {
    closeVirtualExtendedDisplay().catch(() => {});
    refreshStageLinkSlots(true);
    refreshOsWindows();
    refreshCompanionStatus();
  }, []);

  useEffect(() => {
    if (!editingSlotForDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingSlotForDrawer(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingSlotForDrawer]);

  const wiredDisplays = useMemo(
    () => liveDisplays.filter((d) => d.osIndex > 1 && d.id !== 'display-virtual-stage'),
    [liveDisplays]
  );

  const secondaryDisplay = wiredDisplays[0] || null;

  const preferredInterface = useMemo(() => {
    const ifaces = companionStatus?.interfaces || [];
    return ifaces.find((i: NetworkAdapterInfo) => i.is_preferred) || ifaces[0] || null;
  }, [companionStatus]);

  const totalConnectedClients = useMemo(
    () => stageLinkSlots.reduce((acc, s) => acc + (s.connected_clients || 0), 0),
    [stageLinkSlots]
  );

  const notify = (title: string, tone: 'SUCCESS' | 'INFO' | 'WARN' = 'SUCCESS') => {
    showToast({ title, tone }, 3200);
  };

  const handleStreamDesktop = async (slotId?: string) => {
    const targetSlotId = slotId || primarySlot?.id || 'stage-1';
    const currentSlot = stageLinkSlots.find((s) => s.id === targetSlotId) || primarySlot;
    await upsertStageLinkSlot({
      id: targetSlotId,
      name: currentSlot?.name || 'Stage Confidence Monitor',
      stage_zone: currentSlot?.stage_zone || 'Stage Center / Lectern',
      source_mode: 'DISPLAY',
      primary_source_id: 'D:display-1',
      primary_source_label: 'Desktop Screen (Host Laptop)',
      target_fps: currentSlot?.target_fps || 30,
      max_width: currentSlot?.max_width || 1280,
    });
    await refreshStageLinkSlots(true);
    notify('Streaming Host Desktop to Stage Receiver');
  };

  const handleStreamProjectorScreen = async (slotId?: string) => {
    if (!secondaryDisplay) {
      notify('No secondary physical display detected', 'WARN');
      return;
    }
    const targetSlotId = slotId || primarySlot?.id || 'stage-1';
    const currentSlot = stageLinkSlots.find((s) => s.id === targetSlotId) || primarySlot;
    await upsertStageLinkSlot({
      id: targetSlotId,
      name: currentSlot?.name || 'Stage Confidence Monitor',
      stage_zone: currentSlot?.stage_zone || 'Stage Center / Lectern',
      source_mode: 'DISPLAY',
      primary_source_id: `D:${secondaryDisplay.id}`,
      primary_source_label: `Display ${secondaryDisplay.osIndex}: ${secondaryDisplay.customAlias || secondaryDisplay.name}`,
      target_fps: currentSlot?.target_fps || 30,
      max_width: currentSlot?.max_width || 1280,
    });
    await refreshStageLinkSlots(true);
    notify(`Streaming Display ${secondaryDisplay.osIndex} to Stage Receiver`);
  };

  const handleRestoreMinimizedSource = async (sourceId: string) => {
    const hwnd = sourceId.replace(/^W:/, '');
    await restoreOsWindowBehind(hwnd);
    await refreshStageLinkSlots(true);
    notify('Restored source window quietly behind FOH');
  };

  const formatResTier = (maxWidth?: number) => {
    const w = maxWidth || 1280;
    if (w <= 960) return '540p';
    if (w <= 1280) return '720p HD';
    return '1080p HD';
  };

  const handleTeleportToDisplay = async (targetDisp = secondaryDisplay) => {
    if (!targetDisp) return;
    const targetWin = osWindows.find((w) => !w.is_xteon_self);
    if (!targetWin) return;
    await routeOsWindow(targetWin.hwnd_id, targetDisp.id, true, true);
    notify(`Snapped "${targetWin.title}" to Display ${targetDisp.osIndex}`);
  };

  const handleRecallWindows = async () => {
    const rescued = await recallStrayOsWindows();
    notify(rescued > 0 ? `Rescued ${rescued} window(s) back to primary screen` : 'All stage displays clear', 'INFO');
  };

  const handleSendWhisper = async (overrideText?: string) => {
    const text = (overrideText ?? whisperInput).trim();
    if (!text) return;

    if (whisperTargetId === 'ALL') {
      await broadcastStageLinkWhisper(text, whisperTone, whisperDuration);
      notify(`Broadcasted cue to all screens: "${text}"`);
    } else {
      await sendStageLinkWhisper(whisperTargetId, text, whisperTone, whisperDuration);
      const targetSlot = stageLinkSlots.find((s) => s.id === whisperTargetId);
      notify(`Sent cue to ${targetSlot?.name || whisperTargetId}: "${text}"`);
    }
    if (!overrideText) setWhisperInput('');
  };

  const handleClearWhisper = async () => {
    if (whisperTargetId === 'ALL') {
      await clearAllStageLinkWhispers();
      notify('Cleared cues on all stage screens', 'INFO');
    } else {
      await clearStageLinkWhisper(whisperTargetId);
      notify('Cleared active cue', 'INFO');
    }
  };

  const handleOpenDrawer = (slot: StageLinkSlot) => {
    setEditingSlotForDrawer(slot);
    setDrawerName(slot.name || 'Stage Confidence Monitor');
    setDrawerZone(slot.stage_zone || 'Stage Center / Lectern');
    setDrawerMode(slot.source_mode === 'DISPLAY' ? 'DISPLAY' : 'WINDOW');
    setDrawerFps(slot.target_fps || 30);
    setDrawerMaxWidth(slot.max_width || 1280);
    setDrawerTransportMode(
      slot.transport_mode === 'WEBRTC' || slot.transport_mode === 'CANVAS_WS' ? slot.transport_mode : 'AUTO'
    );
    setDrawerPrimarySourceId(slot.primary_source_id || '');
    setDrawerPrimarySourceLabel(slot.primary_source_label || '');
  };

  const handleSaveDrawer = async () => {
    if (!editingSlotForDrawer) return;
    await upsertStageLinkSlot({
      id: editingSlotForDrawer.id,
      name: drawerName.trim() || 'Stage Confidence Monitor',
      stage_zone: drawerZone.trim() || 'Stage Center / Lectern',
      source_mode: drawerMode,
      primary_source_id: drawerPrimarySourceId,
      primary_source_label: drawerPrimarySourceLabel,
      secondary_source_id: null,
      secondary_source_label: null,
      split_layout: null,
      target_fps: drawerFps,
      max_width: drawerMaxWidth,
      transport_mode: drawerTransportMode,
    });
    setEditingSlotForDrawer(null);
    notify(`Saved settings for "${drawerName.trim() || editingSlotForDrawer.name}"`);
    await refreshStageLinkSlots(true);
  };

  const handleDeleteFromDrawer = async () => {
    if (!editingSlotForDrawer) return;
    await deleteStageLinkSlot(editingSlotForDrawer.id);
    setEditingSlotForDrawer(null);
    notify('Stage receiver removed', 'INFO');
    await refreshStageLinkSlots(true);
  };

  const handleAddStageReceiver = async () => {
    const slotCount = stageLinkSlots.length;
    const newSlot = await upsertStageLinkSlot({
      name: slotCount === 0 ? 'Stage Confidence Monitor' : `Stage Receiver ${slotCount + 1}`,
      stage_zone: ZONE_PRESETS[slotCount % ZONE_PRESETS.length],
      source_mode: 'DISPLAY',
      primary_source_id: 'D:display-1',
      primary_source_label: 'Desktop Screen (Host Laptop)',
      target_fps: 30,
      max_width: 1280,
    });
    await refreshStageLinkSlots(true);
    if (newSlot) {
      openQrForStageSlot(newSlot.id);
    }
  };

  const handleCopySlotLink = (slotId: string) => {
    const ip = preferredInterface?.ip || companionStatus?.host || 'localhost';
    const key = companionStatus?.session_token ? `?key=${encodeURIComponent(companionStatus.session_token)}` : '';
    const url = `http://${ip}:8765/stage/${encodeURIComponent(slotId)}${key}`;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(url);
    }
    setCopiedLinkSlotId(slotId);
    notify('Copied receiver link to clipboard', 'INFO');
    setTimeout(() => setCopiedLinkSlotId(null), 2000);
  };

  const handleStopSharing = async (slotId?: string) => {
    await stopStageLinkStream(slotId);
    notify('Feed stopped — receiver in standby', 'INFO');
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--bg-primary)] p-4 sm:p-6 space-y-5">
      {/* Compact Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 pb-4 border-b border-[var(--border-color)]">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-400 shrink-0">
            <Tv className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black font-mono tracking-tight text-[var(--text-primary)]">
              STAGE DISPLAYS &amp; WIRELESS MONITORS
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Cast any live application window or display feed to stage tablets, phones, and external monitors over local Wi-Fi.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {preferredInterface && (
            <div className="px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-xs font-mono flex items-center gap-2">
              {preferredInterface.kind === 'USB_TETHER' ? (
                <Cable className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-cyan-400" />
              )}
              <span className="font-bold text-[var(--text-primary)]">{preferredInterface.ip}:8765</span>
            </div>
          )}

          <button
            onClick={() => openQrForStageSlot('AUTO_STAGE')}
            className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold font-mono text-xs transition flex items-center gap-1.5 shadow-sm cursor-pointer ml-auto md:ml-0 min-h-[36px]"
            data-testid="stage-pair-qr-btn"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Pair Stage Device (QR)</span>
          </button>
        </div>
      </div>

      {/* Section 1: Active Broadcast Source Caster (Primary Control Deck) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 shrink-0">
              <AppWindow className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold font-mono text-sm sm:text-base text-[var(--text-primary)]">
                  Active Broadcast Source Caster
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono font-bold">
                  LOW-LATENCY LIVE STREAM
                </span>
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                Auto-recovers minimized windows behind FOH &amp; auto-reattaches if your timer or app restarts
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {primarySlot?.is_frozen ? (
              <span className="px-2.5 py-1 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/40 text-[11px] font-mono font-bold flex items-center gap-1.5">
                <Snowflake className="w-3 h-3" />
                <span>FROZEN</span>
              </span>
            ) : primarySlot?.is_blackout ? (
              <span className="px-2.5 py-1 rounded-full bg-red-500/20 text-red-300 border border-red-500/40 text-[11px] font-mono font-bold flex items-center gap-1.5">
                <Square className="w-3 h-3 fill-current" />
                <span>BLACKOUT</span>
              </span>
            ) : primarySlot?.primary_source_label ? (
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[11px] font-mono font-bold flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>LIVE • {primarySlot.live_fps || 0} FPS</span>
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-[var(--bg-subcard)] text-[var(--text-muted)] border border-[var(--border-color)] text-[11px] font-mono font-bold">
                STANDBY
              </span>
            )}
          </div>
        </div>

        {/* Source Warning Alert if Minimized or Closed */}
        {primarySlot?.source_minimized && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-mono flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Source window minimized — Auto-Keep-Alive restoring behind FOH so your stage display stays live.</span>
            </span>
            <button
              onClick={() => handleRestoreMinimizedSource(primarySlot.primary_source_id)}
              className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Restore Behind Now
            </button>
          </div>
        )}

        {primarySlot?.source_missing && primarySlot.primary_source_id && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-mono flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>Source app "{primarySlot.primary_source_label}" was closed — reopen it to auto-resume, or select another source.</span>
            </span>
            <button
              onClick={() => {
                setPickerTargetSlotId(primarySlot.id);
                setPickerModalOpen(true);
              }}
              className="px-3 py-1 rounded-lg bg-rose-500 text-white font-bold text-xs cursor-pointer"
            >
              Change Source
            </button>
          </div>
        )}

        {/* Active Source Row */}
        <div className="p-3.5 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-lg shrink-0">
              {primarySlot?.source_mode === 'DISPLAY' ? '🖥️' : '🪟'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                {primarySlot?.primary_source_label || 'Standby — Select an application window or screen'}
              </div>
              <div className="text-xs text-[var(--text-muted)] font-mono flex flex-wrap items-center gap-2">
                <span>Mode: {primarySlot?.source_mode || 'WINDOW'}</span>
                <span>•</span>
                <span>Target: {primarySlot?.target_fps || 30} FPS</span>
                <span>•</span>
                <span>Quality: {formatResTier(primarySlot?.max_width)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setPickerTargetSlotId(primarySlot?.id);
                setPickerModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer min-h-[36px]"
              data-testid="stage-select-source-btn"
            >
              <AppWindow className="w-3.5 h-3.5 text-amber-400" />
              <span>{primarySlot?.primary_source_label ? 'Change Source...' : 'Select Source Window...'}</span>
            </button>

            <button
              onClick={() => handleStreamDesktop()}
              className="px-3 py-2 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--border-color)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-mono font-medium transition flex items-center gap-1.5 cursor-pointer min-h-[36px]"
            >
              <Laptop className="w-3.5 h-3.5" />
              <span>Stream Desktop</span>
            </button>

            {secondaryDisplay && (
              <button
                onClick={() => handleStreamProjectorScreen(primarySlot?.id)}
                className="px-3 py-2 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/40 text-blue-300 text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer min-h-[36px]"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Stream Display {secondaryDisplay.osIndex}</span>
              </button>
            )}

            {primarySlot?.primary_source_label && (
              <button
                onClick={() => handleStopSharing(primarySlot.id)}
                className="px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-mono font-bold transition cursor-pointer flex items-center gap-1.5 min-h-[36px]"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>

        {/* Single-Row Operator Broadcast Controls */}
        {primarySlot && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-color)]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => flashStageLinkSlot(primarySlot.id)}
                className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Flash</span>
              </button>

              <button
                onClick={() => setStageLinkSlotFreeze(primarySlot.id, !primarySlot.is_frozen)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  primarySlot.is_frozen
                    ? 'bg-blue-500 text-slate-950 border-blue-400'
                    : 'bg-[var(--bg-subcard)] hover:bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-color)]'
                }`}
              >
                <Snowflake className="w-3.5 h-3.5" />
                <span>{primarySlot.is_frozen ? 'Unfreeze' : 'Freeze Frame'}</span>
              </button>

              <button
                onClick={() => setStageLinkSlotBlackout(primarySlot.id, !primarySlot.is_blackout)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  primarySlot.is_blackout
                    ? 'bg-red-500 text-white border-red-400'
                    : 'bg-[var(--bg-subcard)] hover:bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-color)]'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>{primarySlot.is_blackout ? 'Restore Feed' : 'Blackout'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {secondaryDisplay && (
                <button
                  onClick={() => handleTeleportToDisplay(secondaryDisplay)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-subcard)] hover:bg-[var(--bg-card)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)] transition flex items-center gap-1 cursor-pointer"
                >
                  <Maximize2 className="w-3 h-3 text-blue-400" />
                  <span>Snap to Display {secondaryDisplay.osIndex}</span>
                </button>
              )}

              <button
                onClick={handleRecallWindows}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-subcard)] hover:bg-[var(--bg-card)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] transition flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3 text-amber-400" />
                <span>Recall Stray Windows</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Unified Single Stage Whisper Bar (Replaces 3 Duplicate Whisper UIs) */}
      <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-amber-400 font-mono text-xs font-bold uppercase tracking-wider">
            <MessageSquare className="w-4 h-4" />
            <span>Stage Whisper (Silent Cue Messenger)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {WHISPER_PRESETS.map((preset) => (
              <button
                key={preset}
                onClick={() => handleSendWhisper(preset)}
                className="px-2 py-0.5 rounded-md bg-[var(--bg-subcard)] hover:bg-amber-500/15 border border-[var(--border-color)] hover:border-amber-500/40 text-[10px] font-mono text-[var(--text-muted)] hover:text-amber-300 transition cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:flex-wrap items-stretch md:items-center gap-2">
          <select
            value={whisperTargetId}
            onChange={(e) => setWhisperTargetId(e.target.value)}
            className="min-w-0 px-2.5 py-2 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono font-bold text-[var(--text-primary)] focus:outline-none md:max-w-[190px]"
            aria-label="Whisper target receiver"
          >
            <option value="ALL">All Receivers</option>
            {stageLinkSlots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={whisperInput}
            onChange={(e) => setWhisperInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSendWhisper()}
            placeholder="Send a silent banner cue to stage monitors..."
            className="flex-1 min-w-[160px] px-3 py-2 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-amber-400"
            data-testid="stage-whisper-input"
          />

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <select
              value={whisperTone}
              onChange={(e) => setWhisperTone(e.target.value as 'INFO' | 'WARN' | 'CRITICAL')}
              className="px-2 py-2 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)]"
              aria-label="Whisper severity"
            >
              <option value="INFO">Info</option>
              <option value="WARN">Warn</option>
              <option value="CRITICAL">Alert</option>
            </select>

            <select
              value={whisperDuration}
              onChange={(e) => setWhisperDuration(Number(e.target.value))}
              className="px-2 py-2 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)]"
              aria-label="Whisper duration"
            >
              <option value={10}>10s</option>
              <option value={15}>15s</option>
              <option value={30}>30s</option>
              <option value={0}>Hold</option>
            </select>

            <button
              onClick={() => handleSendWhisper()}
              disabled={!whisperInput.trim()}
              className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold font-mono text-xs flex items-center gap-1.5 transition cursor-pointer"
              data-testid="stage-whisper-send-btn"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>

            <button
              onClick={handleClearWhisper}
              className="px-2.5 py-2 rounded-lg bg-[var(--bg-subcard)] hover:bg-red-500/20 text-[var(--text-muted)] hover:text-red-400 border border-[var(--border-color)] text-xs font-mono flex items-center gap-1 transition cursor-pointer"
              title="Clear active cues"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Section 3: Connected Stage Receivers & Wired Monitors Grid */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="font-bold font-mono text-sm sm:text-base text-[var(--text-primary)]">
                Connected Stage Receivers ({totalConnectedClients + wiredDisplays.length} Active)
              </h2>
              <div className="text-[11px] text-[var(--text-muted)]">
                {stageLinkSlots.length} Wireless Slot{stageLinkSlots.length === 1 ? '' : 's'} • {wiredDisplays.length} Wired Monitor{wiredDisplays.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <button
            onClick={handleAddStageReceiver}
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border border-[var(--border-color)] text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]"
            data-testid="stage-add-receiver-btn"
          >
            <Plus className="w-3.5 h-3.5 text-cyan-400" />
            <span>Add Receiver</span>
          </button>
        </div>

        {stageLinkSlots.length > 0 || wiredDisplays.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {stageLinkSlots.map((slot, index) => {
              const isLive = slot.connected_clients > 0;
              return (
                <div
                  key={slot.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] hover:border-cyan-500/40 transition flex flex-col justify-between gap-3 shadow-sm"
                >
                  <div className="space-y-2.5">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400 shrink-0">
                          {slot.name.toLowerCase().includes('phone') || slot.name.toLowerCase().includes('mobile') ? (
                            <Smartphone className="w-4 h-4" />
                          ) : slot.name.toLowerCase().includes('monitor') ? (
                            <Monitor className="w-4 h-4" />
                          ) : (
                            <Tablet className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-[var(--text-primary)] truncate">
                            {slot.name || `Stage Device ${index + 1}`}
                          </div>
                          <div className="text-[10px] text-cyan-400 font-mono truncate">
                            {slot.stage_zone || 'Stage Center'}
                          </div>
                        </div>
                      </div>

                      {isLive ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[9px] font-mono font-bold flex items-center gap-1 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          LIVE ({slot.connected_clients})
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-400 border border-slate-500/30 text-[9px] font-mono shrink-0">
                          STANDBY
                        </span>
                      )}
                    </div>

                    {/* 16:9 Live Preview */}
                    <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-slate-950 border border-[var(--border-color)] flex items-center justify-center">
                      {slot.preview_data_url ? (
                        <img
                          src={slot.preview_data_url}
                          alt={slot.name}
                          className="w-full h-full object-contain"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex flex-col items-center text-[var(--text-muted)] gap-1 p-2 text-center">
                          <Monitor className="w-6 h-6 opacity-30 text-cyan-400" />
                          <span className="font-mono text-[10px]">
                            {isLive ? 'Streaming...' : 'Scan QR to Connect'}
                          </span>
                        </div>
                      )}

                      <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-black/75 text-cyan-300 text-[9px] font-mono font-bold shrink-0">
                            {slot.live_fps || 0}/{slot.target_fps} FPS
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-black/75 text-slate-300 text-[9px] font-mono truncate">
                            {slot.output_width && slot.output_height
                              ? `${slot.output_width}×${slot.output_height}`
                              : formatResTier(slot.max_width)}
                          </span>
                        </div>
                        {slot.glass_latency_ms && slot.glass_latency_ms > 0 ? (
                          <span className="px-1.5 py-0.5 rounded bg-black/75 text-emerald-300 text-[9px] font-mono font-bold shrink-0">
                            {slot.glass_latency_ms}ms G2G
                          </span>
                        ) : typeof slot.capture_ms === 'number' && slot.capture_ms > 0 ? (
                          <span className="px-1.5 py-0.5 rounded bg-black/75 text-emerald-300 text-[9px] font-mono shrink-0">
                            {slot.capture_ms + (slot.encode_ms || 0)}ms host
                          </span>
                        ) : null}
                      </div>

                      <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                            slot.active_transport === 'WEBRTC_H264'
                              ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/40'
                              : 'bg-black/75 text-cyan-200'
                          }`}
                        >
                          {slot.active_transport === 'WEBRTC_H264'
                            ? '⚡ WebRTC H.264'
                            : slot.active_transport === 'WS_CANVAS'
                            ? 'Canvas WS'
                            : slot.transport_mode === 'CANVAS_WS'
                            ? 'Canvas WS'
                            : 'WebRTC Auto'}
                        </span>
                        {slot.capture_engine && slot.capture_engine !== 'STANDBY' && (
                          <span className="px-1.5 py-0.5 rounded bg-black/75 text-slate-300 text-[9px] font-mono">
                            {slot.capture_engine === 'DXGI_GPU' ? 'DXGI GPU' : slot.capture_engine === 'DWM_WINDOW' ? 'DWM Win' : 'DWM GDI'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Minimized / Missing Quick Recovery */}
                    {slot.source_minimized && (
                      <button
                        onClick={() => handleRestoreMinimizedSource(slot.primary_source_id)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Minimized — Restore Behind FOH</span>
                      </button>
                    )}

                    {/* Source Quick Switch */}
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono">
                      <button
                        onClick={() => handleStreamDesktop(slot.id)}
                        className={`px-2 py-1.5 rounded-lg border flex items-center justify-center gap-1 transition cursor-pointer ${
                          slot.source_mode === 'DISPLAY'
                            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 font-bold'
                            : 'bg-[var(--bg-card)] hover:bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-muted)]'
                        }`}
                      >
                        <Laptop className="w-3 h-3" />
                        <span>Desktop</span>
                      </button>

                      <button
                        onClick={() => {
                          setPickerTargetSlotId(slot.id);
                          setPickerModalOpen(true);
                        }}
                        className={`px-2 py-1.5 rounded-lg border flex items-center justify-center gap-1 transition cursor-pointer ${
                          slot.source_mode === 'WINDOW'
                            ? 'bg-purple-500/15 border-purple-500/50 text-purple-300 font-bold'
                            : 'bg-[var(--bg-card)] hover:bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-muted)]'
                        }`}
                      >
                        <AppWindow className="w-3 h-3" />
                        <span>Cast App</span>
                      </button>
                    </div>

                    {/* Active Whisper Chip (Only shown when a cue is active on this screen) */}
                    {slot.active_whisper && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-[10px] text-amber-200 flex items-center justify-between gap-2 font-mono">
                        <span className="truncate">💬 "{slot.active_whisper.message}"</span>
                        <button
                          onClick={() => clearStageLinkWhisper(slot.id)}
                          className="text-red-300 hover:text-red-200 font-bold cursor-pointer shrink-0"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Compact Action Footer */}
                  <div className="flex items-center gap-1.5 pt-2 border-t border-[var(--border-color)]">
                    <button
                      onClick={() => handleOpenDrawer(slot)}
                      data-testid={`stage-configure-btn-${slot.id}`}
                      className="px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Sliders className="w-3 h-3" />
                      <span>Configure</span>
                    </button>

                    <button
                      onClick={() => flashStageLinkSlot(slot.id)}
                      className="p-1.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-400 cursor-pointer"
                      title="Flash screen attention"
                    >
                      <Zap className="w-3 h-3" />
                    </button>

                    <button
                      onClick={() => openQrForStageSlot(slot.id)}
                      className="p-1.5 rounded-md bg-[var(--bg-card)] hover:bg-[var(--bg-primary)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      title="Pairing QR"
                    >
                      <QrCode className="w-3 h-3" />
                    </button>

                    <button
                      onClick={() => handleCopySlotLink(slot.id)}
                      className="p-1.5 rounded-md bg-[var(--bg-card)] hover:bg-[var(--bg-primary)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      title="Copy receiver link"
                    >
                      {copiedLinkSlotId === slot.id ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>

                    <button
                      onClick={() => deleteStageLinkSlot(slot.id)}
                      className="p-1.5 rounded-md bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 cursor-pointer ml-auto"
                      title="Remove receiver"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Wired External Displays */}
            {wiredDisplays.map((disp) => (
              <div
                key={disp.id}
                className="p-3.5 rounded-xl bg-[var(--bg-subcard)] border border-blue-500/30 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="p-2 rounded-lg bg-blue-500/15 text-blue-400 shrink-0">
                        <Monitor className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-[var(--text-primary)] truncate">
                          Display {disp.osIndex}: {disp.customAlias || disp.name}
                        </div>
                        <div className="text-[10px] text-blue-400 font-mono">
                          {disp.activeResolution.width}×{disp.activeResolution.height} @ {disp.refreshRateHz}Hz
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/40 text-[9px] font-mono font-bold shrink-0">
                      WIRED
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-color)]">
                  <button
                    onClick={() => handleTeleportToDisplay(disp)}
                    className="px-2.5 py-1 rounded-md bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Snap Window</span>
                  </button>
                  <button
                    onClick={() => openOsDisplaySettings().catch(() => {})}
                    className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-primary)] text-[10px] font-mono flex items-center gap-1 cursor-pointer ml-auto"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>OS Settings</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-8 text-center border border-dashed border-[var(--border-color)] rounded-xl space-y-2.5">
            <Smartphone className="w-8 h-8 mx-auto text-[var(--text-muted)] opacity-40" />
            <div className="text-xs font-bold text-[var(--text-primary)]">
              No wireless stage receivers connected yet
            </div>
            <p className="text-[11px] text-[var(--text-muted)] max-w-md mx-auto">
              Scan the QR code with any tablet, phone, or browser on the same Wi-Fi to turn it into a zero-install live confidence monitor.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                onClick={handleAddStageReceiver}
                className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold font-mono transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Primary Receiver</span>
              </button>
              <button
                onClick={() => openQrForStageSlot('AUTO_STAGE')}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold font-mono transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Show Pairing QR</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Device Configuration Modal Drawer */}
      {editingSlotForDrawer && (
        <div
          onClick={() => setEditingSlotForDrawer(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between gap-3 shrink-0 bg-[var(--bg-header)]">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold font-mono text-[var(--text-primary)] truncate">
                  Configure Receiver: {editingSlotForDrawer.name}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                  Slot ID: {editingSlotForDrawer.id}
                </p>
              </div>
              <button
                onClick={() => setEditingSlotForDrawer(null)}
                aria-label="Close configure drawer"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subcard)] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto min-h-0 space-y-4 font-mono text-xs flex-1">
              <div className="space-y-1.5">
                <label className="block font-bold text-[var(--text-primary)]">Device Name</label>
                <input
                  type="text"
                  value={drawerName}
                  onChange={(e) => setDrawerName(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-[var(--text-primary)]">Stage Zone</label>
                <input
                  type="text"
                  value={drawerZone}
                  onChange={(e) => setDrawerZone(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ZONE_PRESETS.map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => setDrawerZone(loc)}
                      className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer transition ${
                        drawerZone === loc
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                          : 'bg-[var(--bg-subcard)] text-[var(--text-muted)] border-[var(--border-color)]'
                      }`}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-color)]">
                <div className="space-y-1.5">
                  <label className="block font-bold text-[var(--text-primary)]">Target Framerate</label>
                  <select
                    value={drawerFps}
                    onChange={(e) => setDrawerFps(Number(e.target.value))}
                    className="w-full p-2 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)]"
                  >
                    <option value={15}>15 FPS (Slides / Timers)</option>
                    <option value={30}>30 FPS (Balanced Low-Latency)</option>
                    <option value={60}>60 FPS (Ultra-Smooth Motion)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-bold text-[var(--text-primary)]">Stream Resolution &amp; Sharpness</label>
                  <select
                    value={drawerMaxWidth}
                    onChange={(e) => setDrawerMaxWidth(Number(e.target.value))}
                    className="w-full p-2 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)]"
                  >
                    <option value={960}>540p • Q66 (Lowest Bandwidth)</option>
                    <option value={1280}>720p HD • Q78 (Fastest Latency)</option>
                    <option value={1920}>1080p Full HD • Q88 (Sharpest Text)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[var(--border-color)]">
                <label className="block font-bold text-[var(--text-primary)]">
                  Streaming Transport Engine (Millisecond Mode)
                </label>
                <select
                  value={drawerTransportMode}
                  onChange={(e) => setDrawerTransportMode(e.target.value as 'AUTO' | 'WEBRTC' | 'CANVAS_WS')}
                  data-testid="configure-transport-select"
                  className="w-full p-2.5 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)]"
                >
                  <option value="AUTO">⚡ Ultra-Low-Latency WebRTC H.264 (Auto-Fallback to Canvas)</option>
                  <option value="WEBRTC">WebRTC H.264 UDP Priority (Lowest Millisecond Latency)</option>
                  <option value="CANVAS_WS">Universal Direct Canvas (WebSocket Compatibility)</option>
                </select>
                <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
                  Uses DXGI GPU capture + zero-jitter-buffer WebRTC H.264 over UDP for sub-30ms glass-to-glass latency, with instant fallback to Direct Canvas if a venue Wi-Fi blocks UDP.
                </p>
              </div>

              {/* Live Applied Telemetry Proof */}
              {liveEditingSlot && (
                <div className="p-3 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div>
                    <div className="text-[9px] uppercase text-[var(--text-muted)]">Measured FPS</div>
                    <div className="text-xs font-bold text-cyan-400">
                      {liveEditingSlot.rx_fps || liveEditingSlot.live_fps || 0} / {liveEditingSlot.target_fps}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-[var(--text-muted)]">Actual Output</div>
                    <div className="text-xs font-bold text-[var(--text-primary)]">
                      {liveEditingSlot.output_width && liveEditingSlot.output_height
                        ? `${liveEditingSlot.output_width}×${liveEditingSlot.output_height}`
                        : `${liveEditingSlot.max_width}w`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-[var(--text-muted)]">Host Pipeline</div>
                    <div className="text-xs font-bold text-emerald-400">
                      {(liveEditingSlot.capture_ms || 0) + (liveEditingSlot.encode_ms || 0)}ms •{' '}
                      {liveEditingSlot.capture_engine === 'DXGI_GPU'
                        ? 'DXGI'
                        : liveEditingSlot.capture_engine === 'DWM_WINDOW'
                        ? 'DWM'
                        : liveEditingSlot.capture_engine === 'DWM_GDI'
                        ? 'GDI'
                        : 'Idle'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-[var(--text-muted)]">Glass-to-Glass</div>
                    <div className="text-xs font-bold text-purple-300">
                      {liveEditingSlot.glass_latency_ms && liveEditingSlot.glass_latency_ms > 0
                        ? `${liveEditingSlot.glass_latency_ms}ms`
                        : `${liveEditingSlot.last_frame_kb || 0}KB/f`}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-[var(--border-color)] bg-[var(--bg-header)] flex items-center justify-between gap-2 shrink-0">
              <button
                onClick={handleDeleteFromDrawer}
                className="px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 text-xs font-mono font-bold cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditingSlotForDrawer(null)}
                  className="px-3.5 py-2 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveDrawer}
                  className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs font-mono cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Save Changes</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Source Window Picker Modal */}
      <AppWindowPickerModal
        isOpen={pickerModalOpen}
        onClose={() => setPickerModalOpen(false)}
        targetSlotId={pickerTargetSlotId}
      />
    </div>
  );
};
