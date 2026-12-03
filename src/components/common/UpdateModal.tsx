import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Download,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  X,
  ArrowUpCircle,
  ExternalLink,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import pkg from '../../../package.json';
import {
  detectPlatformArch,
  detectPlatformOs,
  isRemoteVersionNewer,
  isTrustedReleaseUrl,
  openExternalUrlSafely,
  selectReleaseAssetForPlatform,
} from '../../utils/updaterHelpers';

interface UpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type CheckPhase = 'IDLE' | 'CHECKING' | 'UP_TO_DATE' | 'UPDATE_AVAILABLE' | 'OFFLINE';

interface NativeUpdateHandle {
  version: string;
  currentVersion?: string;
  body?: string;
  date?: string;
  downloadAndInstall: (onEvent?: (event: any) => void) => Promise<void>;
  close?: () => Promise<void>;
}

const FALLBACK_APP_VERSION = pkg.version || '1.5.0';
const GITHUB_LATEST_API = 'https://api.github.com/repos/patrickudo2004/xteon/releases/latest';
const GITHUB_RELEASES_PAGE = 'https://github.com/patrickudo2004/xteon/releases';

export const UpdateModal: React.FC<UpdateModalProps> = ({ isOpen, onClose }) => {
  const [phase, setPhase] = useState<CheckPhase>('IDLE');
  const [updateInfo, setUpdateInfo] = useState<{
    version: string;
    currentVersion: string;
    body: string;
    date?: string;
    viaNativeUpdater: boolean;
  } | null>(null);
  const [installedVersion, setInstalledVersion] = useState<string>(FALLBACK_APP_VERSION);
  const [manualDownload, setManualDownload] = useState<{ url: string; label: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [verifyingInstall, setVerifyingInstall] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [downloadedBytes, setDownloadedBytes] = useState<number>(0);
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [downloadComplete, setDownloadComplete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineDetail, setOfflineDetail] = useState<string | null>(null);

  const nativeUpdateRef = useRef<NativeUpdateHandle | null>(null);
  const isMountedRef = useRef(true);
  const checkSeqRef = useRef(0);
  const installSeqRef = useRef(0);
  const downloadingRef = useRef(false);
  const downloadCompleteRef = useRef(false);

  useEffect(() => {
    downloadingRef.current = downloading;
  }, [downloading]);

  useEffect(() => {
    downloadCompleteRef.current = downloadComplete;
  }, [downloadComplete]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (nativeUpdateRef.current?.close) {
        nativeUpdateRef.current.close().catch(() => {});
      }
      nativeUpdateRef.current = null;
    };
  }, []);

  const releasePendingNativeUpdate = useCallback(async () => {
    const existing = nativeUpdateRef.current;
    nativeUpdateRef.current = null;
    if (existing?.close) {
      await existing.close().catch(() => {});
    }
  }, []);

  // H2 FIX: Prevent closing modal while download/install is actively running
  const handleSafeClose = useCallback(() => {
    if (downloadingRef.current) return;
    onClose();
  }, [onClose]);

  const handleOpenExternal = async (url: string) => {
    const safeUrl = isTrustedReleaseUrl(url) ? url : GITHUB_RELEASES_PAGE;
    const res = await openExternalUrlSafely(safeUrl);
    if (!res.ok && isMountedRef.current) {
      setErrorMsg(res.error || 'Could not open release URL in system browser.');
    }
  };

  const fetchGitHubLatestRelease = async () => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(GITHUB_LATEST_API, {
        signal: controller.signal,
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) {
        throw new Error(`GitHub Releases responded with HTTP ${res.status}`);
      }
      return await res.json();
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const checkForUpdates = useCallback(async () => {
    // H2 FIX: Never reset active install state if an install is already running
    if (downloadingRef.current) return;

    const mySeq = ++checkSeqRef.current;
    setPhase('CHECKING');
    setErrorMsg(null);
    setOfflineDetail(null);
    setUpdateInfo(null);
    setManualDownload(null);
    setDownloading(false);
    setVerifyingInstall(false);
    setDownloadProgress(0);
    setDownloadComplete(false);
    await releasePendingNativeUpdate();

    // 0. Always read exact live desktop version first (eliminates initial state race condition)
    let currentVer = FALLBACK_APP_VERSION;
    const isTauri = typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__);
    if (isTauri) {
      try {
        const { getVersion } = await import('@tauri-apps/api/app');
        const v = await getVersion();
        if (v) currentVer = v;
      } catch {}
    }
    if (!isMountedRef.current || checkSeqRef.current !== mySeq) return;
    setInstalledVersion(currentVer);

    // Explicit offline fast-path (honest venue/FOH offline status instead of false "Up to Date")
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setOfflineDetail('This computer appears to be offline. Connect to the internet to check GitHub Releases.');
      setPhase('OFFLINE');
      return;
    }

    const platformOs = detectPlatformOs();
    const platformArch = detectPlatformArch();
    let nativeCheckedOk = false;
    let nativeErrorDetail: string | null = null;

    // 1. Tier 1 (Desktop Tauri): Cryptographically signed native Tauri v2 updater (`latest.json`)
    if (isTauri) {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        // M7 FIX: Explicit 8s network timeout prevents 30-120s hangs on venue firewalls
        const update = (await check({ timeout: 8000 })) as NativeUpdateHandle | null;
        if (!isMountedRef.current || checkSeqRef.current !== mySeq) {
          if (update?.close) update.close().catch(() => {});
          return;
        }
        nativeCheckedOk = true;
        if (update && isRemoteVersionNewer(update.version, update.currentVersion || currentVer)) {
          nativeUpdateRef.current = update;
          setUpdateInfo({
            version: update.version,
            currentVersion: update.currentVersion || currentVer,
            body: update.body || 'Production improvements, live capture upgrades, and stability fixes.',
            date: update.date,
            viaNativeUpdater: true,
          });
          // M7 FIX: Seed safe fallback immediately so error paths ALWAYS have a working manual download button
          setManualDownload({ url: GITHUB_RELEASES_PAGE, label: 'GitHub Releases' });
          setPhase('UPDATE_AVAILABLE');

          // Upgrade fallback link to the exact OS/Arch standalone installer if GitHub REST API responds
          fetchGitHubLatestRelease()
            .then((rel) => {
              if (!isMountedRef.current || checkSeqRef.current !== mySeq) return;
              const asset = selectReleaseAssetForPlatform(rel.assets || [], platformOs, platformArch);
              const fallbackPage = isTrustedReleaseUrl(rel.html_url) ? rel.html_url : GITHUB_RELEASES_PAGE;
              setManualDownload(
                asset
                  ? { url: asset.url, label: asset.label }
                  : { url: fallbackPage, label: 'GitHub Releases' }
              );
            })
            .catch(() => {
              // Keeps default GITHUB_RELEASES_PAGE fallback intact
            });
          return;
        } else if (update?.close) {
          // M7 FIX: Prevent native RID leak if server returned an older/equal version
          update.close().catch(() => {});
        }
      } catch (err: any) {
        nativeErrorDetail = err?.message || String(err);
      }
    }

    // 2. Tier 2 (Web Demo + Desktop fallback when latest.json is missing/unsigned on a tag):
    // Direct GitHub Releases REST API with OS & CPU-arch aware installer selection
    try {
      const release = await fetchGitHubLatestRelease();
      if (!isMountedRef.current || checkSeqRef.current !== mySeq) return;

      const remoteVer = String(release.tag_name || '').replace(/^v/i, '');
      if (isRemoteVersionNewer(remoteVer, currentVer)) {
        const asset = selectReleaseAssetForPlatform(release.assets || [], platformOs, platformArch);
        const fallbackPage = isTrustedReleaseUrl(release.html_url)
          ? release.html_url
          : GITHUB_RELEASES_PAGE;
        setManualDownload(
          asset
            ? { url: asset.url, label: asset.label }
            : { url: fallbackPage, label: 'GitHub Releases' }
        );
        setUpdateInfo({
          version: remoteVer,
          currentVersion: currentVer,
          body: release.body || 'Production improvements, bug fixes, and hardware refinements.',
          date: release.published_at,
          viaNativeUpdater: false,
        });
        setPhase('UPDATE_AVAILABLE');
      } else {
        setPhase('UP_TO_DATE');
      }
      return;
    } catch (ghErr: any) {
      if (!isMountedRef.current || checkSeqRef.current !== mySeq) return;
      if (nativeCheckedOk) {
        // Native signed updater succeeded and confirmed no newer version exists
        setPhase('UP_TO_DATE');
        return;
      }
      const detail =
        ghErr?.name === 'AbortError'
          ? 'Connection to GitHub timed out after 8 seconds.'
          : ghErr?.message || nativeErrorDetail || 'Could not reach GitHub Releases.';
      setOfflineDetail(detail);
      setPhase('OFFLINE');
    }
  }, [releasePendingNativeUpdate]);

  useEffect(() => {
    if (isOpen) {
      // H2 FIX: Don't wipe active download or completed-install state when reopening
      if (!downloadingRef.current && !downloadCompleteRef.current) {
        void checkForUpdates();
      }
    } else {
      // Invalidate in-flight checks and free unused native Update RID on normal close
      checkSeqRef.current += 1;
      if (!downloadingRef.current && !downloadCompleteRef.current) {
        void releasePendingNativeUpdate();
      }
    }
  }, [isOpen, checkForUpdates, releasePendingNativeUpdate]);

  const handleDownloadAndInstall = async () => {
    if (downloadingRef.current) return;
    const myInstallSeq = ++installSeqRef.current;
    downloadingRef.current = true;
    setDownloading(true);
    setVerifyingInstall(false);
    setDownloadComplete(false);
    setErrorMsg(null);
    setDownloadProgress(0);
    setDownloadedBytes(0);
    setTotalBytes(0);

    try {
      let handle = nativeUpdateRef.current;
      if (!handle && typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
        const { check } = await import('@tauri-apps/plugin-updater');
        handle = (await check({ timeout: 8000 })) as NativeUpdateHandle | null;
        if (!isMountedRef.current || installSeqRef.current !== myInstallSeq) {
          if (handle?.close) handle.close().catch(() => {});
          return;
        }
        nativeUpdateRef.current = handle;
      }

      if (!handle) {
        if (isMountedRef.current && installSeqRef.current === myInstallSeq) {
          setErrorMsg(
            'Signed auto-update manifest (latest.json) is not available for this release yet. Use the direct OS installer button below.'
          );
          setDownloading(false);
          setVerifyingInstall(false);
          setDownloadComplete(false);
        }
        downloadingRef.current = false;
        return;
      }

      let downloaded = 0;
      let contentLength = 0;

      await handle.downloadAndInstall((event: any) => {
        if (!isMountedRef.current || installSeqRef.current !== myInstallSeq) return;
        switch (event.event) {
          case 'Started':
            contentLength = event.data?.contentLength || 0;
            setTotalBytes(contentLength);
            break;
          case 'Progress':
            downloaded += event.data?.chunkLength || 0;
            setDownloadedBytes(downloaded);
            if (contentLength > 0) {
              setDownloadProgress(Math.min(100, Math.round((downloaded / contentLength) * 100)));
            }
            break;
          case 'Finished':
            // C1 FIX: Download finished, NOT verified/installed yet! Do NOT set downloadComplete here.
            setDownloadProgress(100);
            setVerifyingInstall(true);
            break;
        }
      });

      // C1 FIX: Only mark install complete AFTER downloadAndInstall resolves (post Ed25519 verify + disk install)
      if (isMountedRef.current && installSeqRef.current === myInstallSeq) {
        setDownloadProgress(100);
        setVerifyingInstall(false);
        setDownloadComplete(true);
        setDownloading(false);
      }
      downloadingRef.current = false;
    } catch (err: any) {
      console.error('Download and install error:', err);
      downloadingRef.current = false;
      if (isMountedRef.current && installSeqRef.current === myInstallSeq) {
        // C1 FIX: Explicitly clear downloadComplete so failed verification never shows "Relaunch Now"
        setDownloadComplete(false);
        setVerifyingInstall(false);
        setDownloading(false);
        setErrorMsg(
          err?.message ||
            'Failed to download or verify release signature. You can download the installer manually below.'
        );
      }
    }
  };

  const handleRelaunch = async () => {
    try {
      if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Update installed — please restart Xteon manually to finish applying it.');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleSafeClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleSafeClose]);

  if (!isOpen) return null;

  return (
    <div
      onClick={handleSafeClose}
      data-testid="update-modal-backdrop"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-testid="update-modal"
        className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="p-4 bg-[var(--bg-header)] border-b border-[var(--border-color)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <ArrowUpCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-mono text-sm font-bold text-[var(--text-primary)] truncate">
                XTEON AUTO-UPDATER
              </h2>
              <p className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                Official GitHub Release Channel • v{installedVersion}
              </p>
            </div>
          </div>

          <button
            onClick={handleSafeClose}
            disabled={downloading}
            aria-label="Close updater modal"
            title={downloading ? 'Wait for installation to complete' : 'Close updater modal'}
            className="p-1 rounded-lg hover:bg-[var(--bg-subcard)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 space-y-4 font-mono text-xs overflow-y-auto min-h-0 flex-1">
          {phase === 'CHECKING' && (
            <div className="py-8 flex flex-col items-center justify-center text-center space-y-3" data-testid="update-checking-state">
              <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
              <div className="font-bold text-[var(--text-primary)]">
                Checking for Latest Releases...
              </div>
              <div className="text-[11px] text-[var(--text-muted)] max-w-xs">
                Verifying signed update channel for <span className="text-cyan-400">patrickudo2004/xteon</span>.
              </div>
            </div>
          )}

          {phase === 'UP_TO_DATE' && !errorMsg && (
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-3" data-testid="update-uptodate-state">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-lg">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <div className="font-bold text-sm text-[var(--text-primary)]">
                  You&apos;re Up to Date!
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-1">
                  Xteon v{installedVersion} is the latest available production version.
                </div>
              </div>
              <div className="pt-2 flex items-center gap-1 text-[10px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Verified against GitHub Releases</span>
              </div>
            </div>
          )}

          {phase === 'OFFLINE' && (
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-3" data-testid="update-offline-state">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400 shadow-lg">
                <WifiOff className="w-6 h-6" />
              </div>
              <div>
                <div className="font-bold text-sm text-[var(--text-primary)]">
                  Unable to Check for Updates
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-1 max-w-sm leading-relaxed">
                  {offlineDetail ||
                    'You appear to be offline or behind a restricted venue firewall. Your local Xteon workspace continues working normally.'}
                </div>
              </div>
            </div>
          )}

          {phase === 'UPDATE_AVAILABLE' && updateInfo && (
            <div className="space-y-4" data-testid="update-available-state">
              <div className="p-4 rounded-xl bg-cyan-950/40 border border-cyan-500/40 space-y-2">
                <div className="flex items-center justify-between text-[11px] gap-2">
                  <span className="text-cyan-400 font-bold uppercase">
                    {updateInfo.viaNativeUpdater ? 'Signed In-App Update Ready' : 'New Release Found'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold shrink-0">
                    v{updateInfo.version}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Current installed version:{' '}
                  <span className="text-[var(--text-primary)] font-bold">v{updateInfo.currentVersion}</span>
                </div>
              </div>

              {/* Release Notes */}
              <div>
                <div className="text-[10px] uppercase font-bold text-[var(--text-muted)] mb-1.5">
                  Release Notes &amp; Changelog
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-[11px] text-[var(--text-secondary)] leading-relaxed max-h-32 overflow-y-auto whitespace-pre-wrap">
                  {updateInfo.body}
                </div>
              </div>

              {/* Download & Verification Progress Bar */}
              {(downloading || downloadComplete) && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] gap-2">
                    <span className="text-cyan-400 font-bold">
                      {downloadComplete
                        ? 'Update Verified & Installed — Ready to Relaunch'
                        : verifyingInstall
                        ? 'Verifying Ed25519 Signature & Installing...'
                        : 'Downloading Signed Update Package...'}
                    </span>
                    <span className="font-bold text-[var(--text-primary)] shrink-0">{downloadProgress}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--bg-subcard)] overflow-hidden border border-[var(--border-color)]">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-150"
                      style={{ width: `${downloadProgress}%` }}
                    />
                  </div>
                  {totalBytes > 0 && (
                    <div className="text-[10px] text-[var(--text-muted)] text-right">
                      {(downloadedBytes / (1024 * 1024)).toFixed(1)} MB / {(totalBytes / (1024 * 1024)).toFixed(1)} MB
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/40 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-xs text-rose-300">Update Install Notice</div>
                <div className="text-[11px] text-rose-400/90 mt-1 leading-relaxed">{errorMsg}</div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-[var(--bg-header)] border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2.5 font-mono text-xs shrink-0">
          <button
            type="button"
            onClick={() => void handleOpenExternal(GITHUB_RELEASES_PAGE)}
            className="text-[11px] text-[var(--text-muted)] hover:text-cyan-400 transition flex items-center gap-1 cursor-pointer"
          >
            <span>GitHub Releases</span>
            <ExternalLink className="w-3 h-3" />
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!downloadComplete && phase === 'UPDATE_AVAILABLE' && updateInfo?.viaNativeUpdater && (
              <button
                type="button"
                onClick={handleDownloadAndInstall}
                disabled={downloading}
                data-testid="update-install-native-btn"
                className="px-3.5 py-1.5 rounded-lg bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)] border border-[var(--badge-cyan-border)] font-bold hover:opacity-90 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {verifyingInstall
                    ? 'Verifying...'
                    : downloading
                    ? 'Downloading...'
                    : `Install v${updateInfo.version} Now`}
                </span>
              </button>
            )}

            {!downloadComplete &&
              phase === 'UPDATE_AVAILABLE' &&
              manualDownload &&
              (!updateInfo?.viaNativeUpdater || Boolean(errorMsg)) && (
                <button
                  type="button"
                  onClick={() => void handleOpenExternal(manualDownload.url)}
                  data-testid="update-manual-download-btn"
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--badge-cyan-bg)] text-[var(--badge-cyan-text)] border border-[var(--badge-cyan-border)] font-bold hover:opacity-90 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    Download v{updateInfo?.version} • {manualDownload.label}
                  </span>
                </button>
              )}

            {downloadComplete && (
              <button
                type="button"
                onClick={handleRelaunch}
                data-testid="update-relaunch-btn"
                className="px-4 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold hover:bg-emerald-500/30 transition flex items-center gap-1.5 cursor-pointer shadow-lg animate-pulse"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Relaunch Now</span>
              </button>
            )}

            {(phase === 'UP_TO_DATE' || phase === 'OFFLINE' || Boolean(errorMsg)) &&
              phase !== 'CHECKING' &&
              !downloading && (
                <button
                  type="button"
                  onClick={() => void checkForUpdates()}
                  data-testid="update-check-again-btn"
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-subcard)] hover:bg-[var(--border-color)] border border-[var(--border-color)] text-[var(--text-primary)] font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Check Again</span>
                </button>
              )}

            <button
              type="button"
              onClick={handleSafeClose}
              disabled={downloading}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--border-color)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-primary)] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {downloading ? 'Installing…' : 'Close'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
