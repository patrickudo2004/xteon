import React, { useState, useEffect, useRef } from 'react';
import { useRigStore } from '../../store/useRigStore';
import { ThemeMode } from '../../types';
import { exportCablePatchSheetPdf, exportEquipmentBomPdf } from '../exports/PatchSheetExporter';
import { downloadCablePullListCSV } from '../../utils/csvExport';
import { downloadCableLabelCSV } from '../../utils/labelExport';
import { exportCanvasToPNG } from '../../utils/imageExport';
import { INDUSTRY_TEMPLATES } from '../../utils/industryTemplates';
import { UpdateModal } from '../common/UpdateModal';
import { AudioDelayModal } from '../modals/AudioDelayModal';
import { PrintableBlueprintModal } from '../exports/PrintableBlueprintModal';
import { SaveFileResult } from '../../utils/fileExport';
import {
  Layers,
  Monitor,
  Download,
  Sun,
  Moon,
  Tv,
  Smartphone,
  ChevronDown,
  ChevronRight,
  Sparkles,
  FileText,
  Package,
  MousePointer,
  FilePlus2,
  FolderOpen,
  Save,
  Clock,
  FileSpreadsheet,
  Image as ImageIcon,
  Check,
  Edit2,
  ArrowUpCircle,
  Coffee,
  Settings,
  AlertTriangle,
  Tag,
  Printer,
  Wrench,
  SaveAll,
} from 'lucide-react';

export const Navbar: React.FC = () => {
  const {
    appMode,
    setAppMode,
    themeMode,
    setThemeMode,
    nodes,
    edges,
    exportProject,
    projectName,
    projectVenue,
    projectAuthor,
    currentFilePath,
    setProjectName,
    isDirty,
    recentProjects,
    openRecentProject,
    createNewPlan,
    savePlanToFile,
    loadPlanFromFile,
    loadTemplate,
    setMobileModalOpen,
    showCursorInPreviews,
    setShowCursorInPreviews,
    presentationKeepAwake,
    toggleKeepAwake,
    setSettingsModalOpen,
    eventLogs,
    setEventLogDrawerOpen,
    isMirroringDetected,
    audioDelayModalOpen,
    setAudioDelayModalOpen,
    printableBlueprintModalOpen,
    setPrintableBlueprintModalOpen,
    stageLinkSlots,
    showToast,
  } = useRigStore();

  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [templatesExpanded, setTemplatesExpanded] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [appVersion, setAppVersion] = useState<string>('1.5.0');

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(projectName);

  const fileMenuRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTitleInput(projectName);
  }, [projectName]);

  // Read live app version from Tauri metadata so badge is never stale
  useEffect(() => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      import('@tauri-apps/api/app')
        .then(({ getVersion }) => getVersion())
        .then((v) => {
          if (v) setAppVersion(v);
        })
        .catch(() => {});
    }
  }, []);

  // Close menus reliably on outside click or Escape key
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFileMenuOpen(false);
        setToolsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  // Global Keyboard Shortcuts (Ctrl+S, Ctrl+Shift+S, Ctrl+O, Ctrl+N)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 's' && e.shiftKey) {
        e.preventDefault();
        savePlanToFile(true);
      } else if (key === 's') {
        e.preventDefault();
        savePlanToFile(false);
      } else if (key === 'o') {
        e.preventDefault();
        loadPlanFromFile();
      } else if (key === 'n') {
        e.preventDefault();
        if (!isDirty || window.confirm('Start a new blank plan? All unsaved canvas nodes will be cleared.')) {
          createNewPlan();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDirty, savePlanToFile, loadPlanFromFile, createNewPlan]);

  const handleTitleSubmit = () => {
    if (titleInput.trim()) {
      setProjectName(titleInput.trim());
    }
    setIsEditingTitle(false);
  };

  const notifyExportResult = (res: SaveFileResult, label: string) => {
    if (res.cancelled) return;
    if (res.saved) {
      showToast({
        title: `Exported "${res.fileName}"`,
        message: res.path || `${label} downloaded`,
        tone: 'SUCCESS',
        filePath: res.path,
      });
    } else if (res.error) {
      showToast({
        title: `${label} export failed`,
        message: res.error,
        tone: 'ERROR',
      });
    }
  };

  const handleExportSchematicPng = async () => {
    setFileMenuOpen(false);
    if (appMode !== 'PLANNER') {
      setAppMode('PLANNER');
      // Wait for React Flow canvas to mount before capturing
      await new Promise((r) => setTimeout(r, 350));
    }
    const res = await exportCanvasToPNG(projectName, nodes, {
      projectName,
      venue: projectVenue,
      author: projectAuthor,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    });
    notifyExportResult(res, 'Schematic PNG');
  };

  const handleExportPatchPdf = async () => {
    setFileMenuOpen(false);
    const res = await exportCablePatchSheetPdf(nodes, edges, {
      projectName,
      venue: projectVenue,
      author: projectAuthor,
    });
    notifyExportResult(res, 'Stage Patch Sheet PDF');
  };

  const handleExportBomPdf = async () => {
    setFileMenuOpen(false);
    const res = await exportEquipmentBomPdf(nodes, edges, {
      projectName,
      venue: projectVenue,
      author: projectAuthor,
    });
    notifyExportResult(res, 'Equipment BOM PDF');
  };

  const handleExportPullCsv = async () => {
    setFileMenuOpen(false);
    const res = await downloadCablePullListCSV(exportProject());
    notifyExportResult(res, 'Cable Pull List CSV');
  };

  const handleExportLabelCsv = async () => {
    setFileMenuOpen(false);
    const res = await downloadCableLabelCSV(exportProject());
    notifyExportResult(res, 'Cable Labels CSV');
  };

  const isLiveWorkspace = appMode === 'LIVE' || appMode === 'LIVE_MAP';
  const activeStageClients = stageLinkSlots.reduce((acc, s) => acc + (s.connected_clients || 0), 0);
  const hasWarnLogs = eventLogs.some((l) => l.level === 'CRITICAL' || l.level === 'WARN');

  return (
    <header className="h-14 bg-[var(--bg-header)] border-b border-[var(--border-color)] px-3 sm:px-4 flex items-center justify-between gap-2 select-none z-30 shrink-0 text-[var(--text-primary)]">
      {/* LEFT: Brand, File Menu, Project Title */}
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
        {/* Brand Logo */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-cyan-600 via-blue-600 to-indigo-600 flex items-center justify-center font-mono font-black text-white text-sm shadow-[0_0_12px_rgba(6,182,212,0.35)] border border-cyan-400/40">
            XT
          </div>
          <div className="hidden sm:flex items-center gap-1.5 font-mono text-sm font-black tracking-wider">
            <span>XTEON</span>
            <span
              className="text-[9px] px-1.5 py-0.5 rounded bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border border-[var(--badge-emerald-border)] font-mono font-bold"
              title={`Xteon Pro AV v${appVersion}`}
            >
              v{appVersion}
            </span>
          </div>
        </div>

        {/* Click-Based File & Export Menu */}
        <div className="relative" ref={fileMenuRef}>
          <button
            onClick={() => {
              setFileMenuOpen(!fileMenuOpen);
              setToolsMenuOpen(false);
            }}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-1.5 transition cursor-pointer ${
              fileMenuOpen
                ? 'bg-[var(--badge-cyan-bg)] border-[var(--badge-cyan-border)] text-[var(--badge-cyan-text)]'
                : 'bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border-[var(--border-color)] text-[var(--text-primary)]'
            }`}
            data-testid="nav-file-menu"
          >
            <span className="font-bold">File</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {fileMenuOpen && (
            <div className="absolute left-0 mt-2 w-72 max-h-[82vh] overflow-y-auto rounded-xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-2xl p-2 space-y-1 font-mono text-xs z-50 text-[var(--text-primary)]">
              <div className="px-2 py-1 text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider">
                Project
              </div>

              <button
                onClick={() => {
                  if (!isDirty || window.confirm('Start a new blank plan? All unsaved canvas nodes will be cleared.')) {
                    createNewPlan();
                  }
                  setFileMenuOpen(false);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
                data-testid="menu-new-plan"
              >
                <span className="flex items-center gap-2">
                  <FilePlus2 className="w-3.5 h-3.5 text-cyan-400" />
                  <span>New Blank Plan</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">Ctrl+N</span>
              </button>

              <button
                onClick={() => {
                  setFileMenuOpen(false);
                  loadPlanFromFile();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
                data-testid="menu-open-plan"
              >
                <span className="flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5 text-blue-400" />
                  <span>Open Plan (.xteon)...</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">Ctrl+O</span>
              </button>

              <button
                onClick={() => {
                  setFileMenuOpen(false);
                  savePlanToFile(false);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
                data-testid="menu-save-plan"
              >
                <span className="flex items-center gap-2">
                  <Save className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{currentFilePath ? 'Save Plan' : 'Save Plan...'}</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">Ctrl+S</span>
              </button>

              <button
                onClick={() => {
                  setFileMenuOpen(false);
                  savePlanToFile(true);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
                data-testid="menu-save-as-plan"
              >
                <span className="flex items-center gap-2">
                  <SaveAll className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Save Plan As...</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">Ctrl+⇧+S</span>
              </button>

              {/* Inline Expandable Starter Templates */}
              <button
                onClick={() => setTemplatesExpanded(!templatesExpanded)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
                data-testid="menu-templates-toggle"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                  <span>Starter Templates</span>
                </span>
                {templatesExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
              </button>

              {templatesExpanded && (
                <div className="pl-3 space-y-1 border-l border-[var(--border-color)] ml-3 my-1">
                  {INDUSTRY_TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        loadTemplate(t.id);
                        setAppMode('PLANNER');
                        setFileMenuOpen(false);
                      }}
                      className="w-full px-2 py-1.5 rounded-md hover:bg-[var(--bg-subcard)] text-left transition cursor-pointer"
                    >
                      <div className="font-bold text-[11px] text-[var(--text-primary)] truncate">{t.name}</div>
                      <div className="text-[10px] text-[var(--text-muted)] truncate">{t.description}</div>
                    </button>
                  ))}
                </div>
              )}

              {/* Inline Expandable Recent Projects */}
              <button
                onClick={() => setRecentExpanded(!recentExpanded)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Recent Projects ({recentProjects.length})</span>
                </span>
                {recentExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
              </button>

              {recentExpanded && (
                <div className="pl-3 space-y-1 border-l border-[var(--border-color)] ml-3 my-1">
                  {recentProjects.length === 0 ? (
                    <div className="px-2 py-1.5 text-[10px] text-[var(--text-muted)]">No recent projects yet</div>
                  ) : (
                    recentProjects.map((p, idx) => (
                      <button
                        key={`${p.name}-${idx}`}
                        onClick={() => {
                          openRecentProject(idx);
                          setAppMode('PLANNER');
                          setFileMenuOpen(false);
                        }}
                        className="w-full px-2 py-1.5 rounded-md hover:bg-[var(--bg-subcard)] text-left transition cursor-pointer"
                      >
                        <div className="font-bold text-[11px] text-[var(--text-primary)] truncate">{p.name}</div>
                        <div className="text-[10px] text-[var(--text-muted)] truncate">
                          {p.date} • {p.nodeCount} devices
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div className="h-px bg-[var(--border-color)] my-1.5" />

              <div className="px-2 py-1 text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider flex items-center gap-1.5">
                <Download className="w-3 h-3 text-cyan-400" />
                <span>Export Outputs</span>
              </div>

              <button
                onClick={() => {
                  setPrintableBlueprintModalOpen(true);
                  setFileMenuOpen(false);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="menu-export-blueprint"
              >
                <Printer className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Production Blueprint (PDF / Print)...</span>
              </button>

              <button
                onClick={handleExportSchematicPng}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="menu-export-png"
              >
                <ImageIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                <span>Schematic Diagram (PNG)...</span>
              </button>

              <button
                onClick={handleExportPatchPdf}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="menu-export-patch-pdf"
              >
                <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>Stage Patch Sheet (PDF)...</span>
              </button>

              <button
                onClick={handleExportBomPdf}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="menu-export-bom-pdf"
              >
                <Package className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                <span>Equipment BOM (PDF)...</span>
              </button>

              <button
                onClick={handleExportPullCsv}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="menu-export-csv"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Cable Pull List (CSV)...</span>
              </button>

              <button
                onClick={handleExportLabelCsv}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="menu-export-labels"
              >
                <Tag className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Cable Labels (Brady / P-Touch CSV)...</span>
              </button>
            </div>
          )}
        </div>

        {/* Editable Project Name Pill */}
        <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono min-w-0">
          {isEditingTitle ? (
            <div className="flex items-center gap-1 min-w-0">
              <input
                type="text"
                value={titleInput}
                autoFocus
                onChange={(e) => setTitleInput(e.target.value)}
                onBlur={handleTitleSubmit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleTitleSubmit();
                  if (e.key === 'Escape') {
                    setTitleInput(projectName);
                    setIsEditingTitle(false);
                  }
                }}
                className="bg-transparent border-b border-cyan-400 text-[var(--text-primary)] font-bold text-xs focus:outline-none w-28 xl:w-44 min-w-0"
                data-testid="project-name-input"
              />
              <button onClick={handleTitleSubmit} className="text-emerald-400 hover:text-emerald-300 cursor-pointer shrink-0">
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div
              onClick={() => setIsEditingTitle(true)}
              className="flex items-center gap-1 cursor-pointer hover:text-cyan-400 transition min-w-0"
              title={currentFilePath ? `Saved at: ${currentFilePath} (Click to rename)` : 'Click to rename project'}
              data-testid="project-name-display"
            >
              <span className="font-bold max-w-36 xl:max-w-48 truncate">{projectName}</span>
              {isDirty && (
                <span className="text-amber-400 font-black" title="Unsaved changes">
                  •
                </span>
              )}
              <Edit2 className="w-2.5 h-2.5 text-[var(--text-muted)] ml-0.5 opacity-60 shrink-0" />
            </div>
          )}
        </div>
      </div>

      {/* CENTER: Clean 3-Workspace Switcher (PLAN | LIVE | STAGE) */}
      <nav
        aria-label="Primary Workspaces"
        className="p-0.5 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] flex items-center gap-0.5 shrink-0"
      >
        <button
          onClick={() => setAppMode('PLANNER')}
          className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
            appMode === 'PLANNER'
              ? 'bg-cyan-500 text-slate-950 shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card)]'
          }`}
          data-testid="nav-tab-plan"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>PLAN</span>
        </button>

        <button
          onClick={() => setAppMode('LIVE')}
          className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
            isLiveWorkspace
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card)]'
          }`}
          data-testid="nav-tab-live"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>LIVE</span>
        </button>

        <button
          onClick={() => setAppMode('STAGE_DISPLAYS')}
          className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
            appMode === 'STAGE_DISPLAYS'
              ? 'bg-purple-500 text-slate-950 shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card)]'
          }`}
          title="Wireless StageLink Confidence Displays"
          data-testid="nav-tab-stage"
        >
          <Tv className="w-3.5 h-3.5" />
          <span>STAGE</span>
          {activeStageClients > 0 && (
            <span
              className={`text-[10px] px-1.5 py-0 rounded-full font-black ${
                appMode === 'STAGE_DISPLAYS'
                  ? 'bg-slate-950/25 text-slate-950'
                  : 'bg-emerald-500/20 text-emerald-400'
              }`}
            >
              {activeStageClients}
            </span>
          )}
        </button>
      </nav>

      {/* RIGHT: Compact Utility Cluster */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {isMirroringDetected && (
          <div
            className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border border-[var(--badge-amber-border)] text-[10px] font-mono font-bold animate-pulse"
            title="Display Mirroring Active"
          >
            <AlertTriangle className="w-3 h-3" />
            <span>MIRRORED</span>
          </div>
        )}

        {/* Host Keep-Awake Toggle */}
        <button
          onClick={toggleKeepAwake}
          className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer ${
            presentationKeepAwake
              ? 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]'
              : 'bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)] border-[var(--border-color)]'
          }`}
          title={
            presentationKeepAwake
              ? 'Host Keep-Awake ON: Laptop display & OS sleep inhibited'
              : 'Host Keep-Awake OFF: Click to prevent laptop sleep during shows'
          }
          data-testid="nav-keep-awake"
        >
          <Coffee className={`w-3.5 h-3.5 ${presentationKeepAwake ? 'text-amber-400' : ''}`} />
          <span className="hidden xl:inline">Awake</span>
        </button>

        {/* Mobile Companion (Dedicated Walk-the-Room Screen Tester on Port 8766) */}
        <button
          onClick={() => setMobileModalOpen(true)}
          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono font-bold text-[var(--text-primary)] flex items-center gap-1.5 transition cursor-pointer"
          title="Open Mobile Companion (Walk-the-Room Screen Tester on Port 8766)"
          data-testid="nav-mobile-companion"
        >
          <Smartphone className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden lg:inline">Mobile Tester</span>
        </button>

        {/* Consolidated Tools Dropdown (Delay, Logs, Cursor, Theme, Updates) */}
        <div className="relative" ref={toolsMenuRef}>
          <button
            onClick={() => {
              setToolsMenuOpen(!toolsMenuOpen);
              setFileMenuOpen(false);
            }}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono font-bold flex items-center gap-1.5 transition cursor-pointer relative ${
              toolsMenuOpen
                ? 'bg-[var(--badge-cyan-bg)] border-[var(--badge-cyan-border)] text-[var(--badge-cyan-text)]'
                : 'bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border-[var(--border-color)] text-[var(--text-primary)]'
            }`}
            title="Engineering Tools, Logs, Theme & Updates"
            data-testid="nav-tools-menu"
          >
            <Wrench className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden lg:inline">Tools</span>
            {hasWarnLogs && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {toolsMenuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-2xl p-2 space-y-1 font-mono text-xs z-50 text-[var(--text-primary)]">
              <div className="px-2 py-1 text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider">
                Field Utilities
              </div>

              <button
                onClick={() => {
                  setAudioDelayModalOpen(true);
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="tools-audio-delay"
              >
                <Clock className="w-3.5 h-3.5 text-indigo-400" />
                <span>Acoustic Delay Calculator</span>
              </button>

              <button
                onClick={() => {
                  setEventLogDrawerOpen(true);
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
                data-testid="tools-event-logs"
              >
                <span className="flex items-center gap-2">
                  <FileText className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Flight Recorder Logs</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">{eventLogs.length}</span>
              </button>

              <button
                onClick={() => setShowCursorInPreviews(!showCursorInPreviews)}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center justify-between transition cursor-pointer"
                data-testid="tools-cursor-toggle"
              >
                <span className="flex items-center gap-2">
                  <MousePointer className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Show Cursor in Previews</span>
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                    showCursorInPreviews ? 'bg-cyan-500/20 text-cyan-300' : 'bg-[var(--bg-subcard)] text-[var(--text-muted)]'
                  }`}
                >
                  {showCursorInPreviews ? 'ON' : 'OFF'}
                </span>
              </button>

              <div className="h-px bg-[var(--border-color)] my-1.5" />

              <div className="px-2 py-1 text-[10px] uppercase font-bold text-[var(--text-muted)] tracking-wider">
                Interface Theme
              </div>

              {(
                [
                  { id: 'DARK_FOH' as ThemeMode, label: 'FOH Stage Dark', icon: <Moon className="w-3.5 h-3.5 text-purple-400" /> },
                  { id: 'PURE_BLACK' as ThemeMode, label: 'Pure Black (OLED)', icon: <span className="w-3.5 h-3.5 rounded-full bg-black border border-slate-500 inline-block shrink-0" /> },
                  { id: 'BROADCAST' as ThemeMode, label: 'Broadcast Graphite', icon: <Tv className="w-3.5 h-3.5 text-cyan-400" /> },
                  { id: 'DAYLIGHT' as ThemeMode, label: 'Daylight Outdoor', icon: <Sun className="w-3.5 h-3.5 text-amber-500" /> },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setThemeMode(t.id)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between transition cursor-pointer ${
                    themeMode === t.id
                      ? 'bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)] font-bold'
                      : 'hover:bg-[var(--bg-subcard)]'
                  }`}
                  data-testid={`theme-${t.id.toLowerCase()}`}
                >
                  <span className="flex items-center gap-2">
                    {t.icon}
                    <span>{t.label}</span>
                  </span>
                  {themeMode === t.id && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}

              <div className="h-px bg-[var(--border-color)] my-1.5" />

              <button
                onClick={() => {
                  setUpdateModalOpen(true);
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-left flex items-center gap-2 transition cursor-pointer"
                data-testid="tools-check-updates"
              >
                <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-400" />
                <span>Check for Updates (v{appVersion})</span>
              </button>
            </div>
          )}
        </div>

        {/* Settings Button */}
        <button
          onClick={() => setSettingsModalOpen(true)}
          className="p-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-[var(--text-primary)] hover:text-cyan-400 transition cursor-pointer"
          title="Preferences & Show-Day Settings"
          data-testid="nav-settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      {/* Modals */}
      <UpdateModal isOpen={updateModalOpen} onClose={() => setUpdateModalOpen(false)} />
      <AudioDelayModal isOpen={audioDelayModalOpen} onClose={() => setAudioDelayModalOpen(false)} />
      <PrintableBlueprintModal
        isOpen={printableBlueprintModalOpen}
        onClose={() => setPrintableBlueprintModalOpen(false)}
      />
    </header>
  );
};
