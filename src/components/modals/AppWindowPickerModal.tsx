import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useRigStore } from '../../store/useRigStore';
import {
  X,
  Search,
  AppWindow,
  Monitor,
  CheckCircle2,
  Square,
  ArrowRight,
} from 'lucide-react';

interface AppWindowPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetSlotId?: string | null;
}

export const AppWindowPickerModal: React.FC<AppWindowPickerModalProps> = ({
  isOpen,
  onClose,
  targetSlotId,
}) => {
  const {
    osWindows,
    liveDisplays,
    refreshOsWindows,
    restoreOsWindowBehind,
    stageLinkSlots,
    refreshStageLinkSlots,
    upsertStageLinkSlot,
    getWindowThumbnails,
    stopStageLinkStream,
  } = useRigStore();

  const [activeTab, setActiveTab] = useState<'WINDOW' | 'DISPLAY'>('WINDOW');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPrimId, setSelectedPrimId] = useState('');
  const [selectedPrimLabel, setSelectedPrimLabel] = useState('');
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const hasInitializedRef = useRef(false);

  // Filter out Xteon itself so operators don't mirror the controls inside itself
  const selectableWindows = useMemo(
    () => osWindows.filter((w) => !w.is_xteon_self),
    [osWindows]
  );

  const activeSlot = useMemo(
    () => stageLinkSlots.find((s) => s.id === targetSlotId) || stageLinkSlots[0] || null,
    [stageLinkSlots, targetSlotId]
  );

  useEffect(() => {
    if (isOpen) {
      if (!hasInitializedRef.current) {
        hasInitializedRef.current = true;
        refreshOsWindows();
        if (activeSlot) {
          setSelectedPrimId(activeSlot.primary_source_id);
          setSelectedPrimLabel(activeSlot.primary_source_label);
          setActiveTab(activeSlot.source_mode === 'DISPLAY' ? 'DISPLAY' : 'WINDOW');
        } else if (selectableWindows.length > 0) {
          setSelectedPrimId(`W:${selectableWindows[0].hwnd_id}`);
          setSelectedPrimLabel(selectableWindows[0].title);
        } else if (liveDisplays.length > 0) {
          setSelectedPrimId(`D:${liveDisplays[0].id}`);
          setSelectedPrimLabel(`Screen ${liveDisplays[0].osIndex}: ${liveDisplays[0].customAlias || liveDisplays[0].name}`);
        }
      }

      // Grab live window thumbnails for Google Meet / Teams style visual cards
      const hwndIds = selectableWindows.map((w) => w.hwnd_id);
      if (hwndIds.length > 0) {
        getWindowThumbnails(hwndIds).then((res) => {
          if (res && Object.keys(res).length > 0) {
            setThumbnails((prev) => ({ ...prev, ...res }));
          }
        });
      }
    } else {
      hasInitializedRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const filteredWindows = useMemo(() => {
    if (!searchQuery.trim()) return selectableWindows;
    const q = searchQuery.toLowerCase();
    return selectableWindows.filter(
      (w) =>
        w.title.toLowerCase().includes(q) ||
        w.process_name.toLowerCase().includes(q)
    );
  }, [selectableWindows, searchQuery]);

  if (!isOpen) return null;

  const getProcessIcon = (processName: string) => {
    const p = processName.toLowerCase();
    if (p.includes('powerpnt') || p.includes('keynote') || p.includes('presenter')) return '📊';
    if (p.includes('kairon') || p.includes('timer') || p.includes('clock')) return '⏱️';
    if (p.includes('chrome') || p.includes('msedge') || p.includes('firefox') || p.includes('browser')) return '🌐';
    if (p.includes('vlc') || p.includes('media') || p.includes('player') || p.includes('mpv')) return '🎬';
    if (p.includes('obs') || p.includes('vmix') || p.includes('stream')) return '📹';
    if (p.includes('word') || p.includes('notes') || p.includes('text') || p.includes('notepad')) return '📝';
    if (p.includes('spotify') || p.includes('audio') || p.includes('sound')) return '🎵';
    return '🪟';
  };

  const handleApply = async () => {
    const slotId = activeSlot?.id || 'stage-1';
    const slotName = activeSlot?.name || 'Stage Confidence Monitor';
    const stageZone = activeSlot?.stage_zone || 'Stage Center';

    await upsertStageLinkSlot({
      id: slotId,
      name: slotName,
      stage_zone: stageZone,
      source_mode: activeTab,
      primary_source_id: selectedPrimId,
      primary_source_label: selectedPrimLabel || 'Selected Source',
      secondary_source_id: null,
      secondary_source_label: null,
      split_layout: null,
      target_fps: activeSlot?.target_fps || 30,
      max_width: activeSlot?.max_width || 1280,
    });

    await refreshStageLinkSlots(true);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fadeIn"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden text-[var(--text-primary)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-center justify-between gap-3 bg-[var(--bg-header)] shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shrink-0" />
              <h3 className="font-bold text-base sm:text-lg truncate">Cast to Stage Device</h3>
              {activeSlot && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 font-mono shrink-0">
                  Target: {activeSlot.name}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
              Select what will be transmitted in real time to connected stage tablets, phones, and confidence monitors.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close source window picker"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-5 pt-3 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)] shrink-0">
          <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto whitespace-nowrap">
            <button
              onClick={() => setActiveTab('WINDOW')}
              className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-t-lg transition flex items-center gap-2 border-b-2 cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === 'WINDOW'
                  ? 'border-cyan-400 text-cyan-400 bg-cyan-500/10'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <AppWindow className="w-4 h-4" />
              <span>Application Window</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[var(--bg-subcard)]">
                {selectableWindows.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('DISPLAY')}
              className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-t-lg transition flex items-center gap-2 border-b-2 cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === 'DISPLAY'
                  ? 'border-blue-400 text-blue-400 bg-blue-500/10'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Monitor className="w-4 h-4" />
              <span>Entire Desktop Screen</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[var(--bg-subcard)]">
                {liveDisplays.length}
              </span>
            </button>
          </div>

          {activeTab === 'WINDOW' && (
            <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs mb-2 min-w-0">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <input
                type="text"
                placeholder="Filter apps..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-transparent border-none outline-none text-xs w-28 min-w-0 text-[var(--text-primary)] placeholder-[var(--text-muted)]"
              />
            </div>
          )}
        </div>

        {/* Modal Body / Selection Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* TAB 1: APPLICATION WINDOWS */}
          {activeTab === 'WINDOW' && (
            <div>
              {filteredWindows.length === 0 ? (
                <div className="p-8 text-center text-[var(--text-muted)] border border-dashed border-[var(--border-color)] rounded-xl">
                  <AppWindow className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <div className="font-bold">No capturable application windows detected</div>
                  <div className="text-xs mt-1">Open your countdown timer, presentation, or browser window to see it here.</div>
                  <button
                    onClick={() => refreshOsWindows()}
                    className="mt-3 px-3 py-1.5 rounded-lg bg-cyan-500/20 text-cyan-400 hover:bg-cyan-500/30 text-xs font-semibold transition cursor-pointer"
                  >
                    Refresh Windows List
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {filteredWindows.map((win) => {
                    const isSelected = selectedPrimId === `W:${win.hwnd_id}`;
                    return (
                      <div
                        key={win.hwnd_id}
                        onClick={() => {
                          setSelectedPrimId(`W:${win.hwnd_id}`);
                          setSelectedPrimLabel(win.title);
                        }}
                        className={`p-3 rounded-xl border transition-all cursor-pointer relative flex flex-col justify-between gap-2.5 text-left ${
                          isSelected
                            ? 'bg-cyan-500/10 border-cyan-400 shadow-md ring-1 ring-cyan-400/50'
                            : 'bg-[var(--bg-subcard)] border-[var(--border-color)] hover:border-cyan-500/40 hover:bg-[var(--bg-card)]'
                        }`}
                      >
                        {/* Live Thumbnail Preview */}
                        <div className="relative w-full h-28 rounded-lg overflow-hidden bg-slate-950/80 border border-[var(--border-color)] flex items-center justify-center">
                          {thumbnails[win.hwnd_id] ? (
                            <img
                              src={thumbnails[win.hwnd_id]}
                              alt={win.title}
                              className="w-full h-full object-contain"
                              loading="lazy"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-1 text-[var(--text-muted)]">
                              <span className="text-3xl">{getProcessIcon(win.process_name)}</span>
                              <span className="text-[10px] font-mono">{win.process_name}</span>
                            </div>
                          )}
                          {win.is_minimized && (
                            <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-xs flex flex-col items-center justify-center p-2 text-center">
                              <span className="text-amber-400 text-xs font-bold font-mono">TASKBAR MINIMIZED</span>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  restoreOsWindowBehind(win.hwnd_id);
                                }}
                                className="mt-1.5 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30 hover:bg-amber-500/30 cursor-pointer"
                              >
                                Restore Window
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-start gap-2 min-w-0">
                          <span className="text-base shrink-0">
                            {getProcessIcon(win.process_name)}
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-xs truncate" title={win.title}>
                              {win.title}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] font-mono truncate">
                              {win.process_name} • {win.width}×{win.height}
                            </div>
                          </div>
                        </div>

                        {/* Status Badges */}
                        <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-color)]/60 text-[10px]">
                          {win.is_minimized ? (
                            <span className="text-amber-400 font-mono">⚠️ Minimized</span>
                          ) : (
                            <span className="text-emerald-400 font-mono">● Ready to Stream</span>
                          )}

                          {isSelected && (
                            <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ENTIRE DESKTOP / DISPLAY */}
          {activeTab === 'DISPLAY' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {liveDisplays.map((disp) => {
                const isSelected = selectedPrimId === `D:${disp.id}`;
                return (
                  <div
                    key={disp.id}
                    onClick={() => {
                      setSelectedPrimId(`D:${disp.id}`);
                      setSelectedPrimLabel(
                        `Screen ${disp.osIndex}: ${disp.customAlias || disp.name}`
                      );
                    }}
                    className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-3 text-left ${
                      isSelected
                        ? 'bg-blue-500/10 border-blue-400 shadow-md ring-1 ring-blue-400/50'
                        : 'bg-[var(--bg-subcard)] border-[var(--border-color)] hover:border-blue-500/40 hover:bg-[var(--bg-card)]'
                    }`}
                  >
                    <div className="relative w-full h-32 rounded-lg overflow-hidden bg-slate-950/80 border border-[var(--border-color)] flex items-center justify-center">
                      <div className="flex flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
                        <Monitor className="w-8 h-8 text-cyan-400" />
                        <span className="text-[10px] font-mono">{disp.activeResolution.width}×{disp.activeResolution.height}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-sm truncate">
                          Screen {disp.osIndex}: {disp.customAlias || disp.name}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] font-mono mt-0.5">
                          {disp.activeResolution.width}×{disp.activeResolution.height} @ {disp.refreshRateHz}Hz
                        </div>
                        <div className="text-[10px] text-cyan-400 font-mono mt-1">
                          {disp.portType} • {disp.stageZone}
                        </div>
                      </div>
                      {isSelected && <CheckCircle2 className="w-5 h-5 text-blue-400 shrink-0 ml-2" />}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions with Locked Anchoring & Guaranteed Button Visibility */}
        <div className="px-5 py-3.5 border-t border-[var(--border-color)] bg-[var(--bg-header)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {activeSlot && (
              <button
                type="button"
                onClick={async () => {
                  await stopStageLinkStream(activeSlot.id);
                  onClose();
                }}
                className="px-3.5 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-bold font-mono transition flex items-center gap-1.5 cursor-pointer shrink-0"
                title="Stop current broadcast feed"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Sharing</span>
              </button>
            )}
            <div className="text-xs text-[var(--text-muted)] truncate min-w-0 flex-1 hidden sm:block">
              Selected: <span className="font-bold text-[var(--text-primary)] truncate">{selectedPrimLabel || 'None'}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[var(--border-color)] hover:bg-[var(--bg-subcard)] text-xs font-semibold transition cursor-pointer shrink-0"
            >
              Cancel
            </button>
            <button
              onClick={handleApply}
              disabled={!selectedPrimId}
              className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-bold font-mono transition flex items-center gap-1.5 shadow-md cursor-pointer shrink-0"
            >
              <span>Apply to Stage Screen</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
