export type PlatformOs = 'windows' | 'macos' | 'linux';
export type PlatformArch = 'x64' | 'arm64' | 'unknown';

export interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

const TRUSTED_RELEASE_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

/**
 * Validates that a release or installer download URL uses HTTPS and points to an official GitHub host.
 */
export function isTrustedReleaseUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && TRUSTED_RELEASE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * SemVer 2.0.0 compliant comparison (§10 build metadata ignored, §11.4 pre-release ordering).
 * Returns > 0 if `remote` is newer than `current`, 0 if equal, < 0 if older.
 */
export function compareSemver(remote: string, current: string): number {
  const parse = (raw: string) => {
    const trimmed = (raw || '').trim().replace(/^v/i, '');
    // SemVer §10: strip +build metadata before parsing core & pre-release
    const withoutBuild = trimmed.split('+')[0] || '';
    const dashIdx = withoutBuild.indexOf('-');
    const coreStr = dashIdx === -1 ? withoutBuild : withoutBuild.slice(0, dashIdx);
    const preStr = dashIdx === -1 ? '' : withoutBuild.slice(dashIdx + 1);

    const nums = coreStr.split('.').map((p) => {
      const n = parseInt(p, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
    const preIds = preStr ? preStr.split('.') : [];
    return { nums, preIds };
  };

  const r = parse(remote);
  const c = parse(current);
  const coreLen = Math.max(r.nums.length, c.nums.length, 3);
  for (let i = 0; i < coreLen; i++) {
    const rv = r.nums[i] || 0;
    const cv = c.nums[i] || 0;
    if (rv > cv) return 1;
    if (rv < cv) return -1;
  }

  // SemVer §11.3: A normal version has higher precedence than a pre-release version
  if (r.preIds.length === 0 && c.preIds.length === 0) return 0;
  if (r.preIds.length === 0) return 1;
  if (c.preIds.length === 0) return -1;

  // SemVer §11.4: Compare dot-separated pre-release identifiers left-to-right
  const preLen = Math.max(r.preIds.length, c.preIds.length);
  for (let i = 0; i < preLen; i++) {
    const ri = r.preIds[i];
    const ci = c.preIds[i];
    if (ri === undefined) return -1;
    if (ci === undefined) return 1;
    if (ri === ci) continue;

    const rNum = /^\d+$/.test(ri);
    const cNum = /^\d+$/.test(ci);
    if (rNum && cNum) {
      const diff = Number(ri) - Number(ci);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (rNum !== cNum) {
      // Numeric identifiers always have lower precedence than non-numeric identifiers
      return rNum ? -1 : 1;
    } else {
      // ASCII lexical order (locale-independent)
      return ri < ci ? -1 : 1;
    }
  }
  return 0;
}

export function isRemoteVersionNewer(remote: string, current: string): boolean {
  if (!remote || !remote.trim()) return false;
  return compareSemver(remote, current) > 0;
}

export function detectPlatformOs(userAgent?: string, platform?: string): PlatformOs {
  const ua = (
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  const plat = (
    platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '')
  ).toLowerCase();
  const combined = `${ua} ${plat}`;

  if (combined.includes('mac') || combined.includes('darwin')) return 'macos';
  if (combined.includes('linux') || combined.includes('x11') || combined.includes('ubuntu')) {
    return 'linux';
  }
  return 'windows';
}

export function detectPlatformArch(userAgent?: string, platform?: string): PlatformArch {
  const ua = (
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  const plat = (
    platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '')
  ).toLowerCase();
  const combined = `${ua} ${plat}`;

  if (combined.includes('arm64') || combined.includes('aarch64')) return 'arm64';
  if (
    combined.includes('win64') ||
    combined.includes('x64') ||
    combined.includes('x86_64') ||
    combined.includes('amd64') ||
    combined.includes('wow64')
  ) {
    return 'x64';
  }
  return 'unknown';
}

/**
 * Selects the best standalone installer asset for the user's OS & CPU architecture,
 * enforcing trusted GitHub HTTPS URLs and ignoring detached `.sig` / `latest.json` files.
 */
export function selectReleaseAssetForPlatform(
  assets: GitHubReleaseAsset[],
  os: PlatformOs,
  arch: PlatformArch = 'x64'
): { url: string; label: string; fileName: string } | null {
  const valid = (assets || []).filter(
    (a) =>
      typeof a.name === 'string' &&
      typeof a.browser_download_url === 'string' &&
      isTrustedReleaseUrl(a.browser_download_url) &&
      !a.name.toLowerCase().endsWith('.sig') &&
      a.name.toLowerCase() !== 'latest.json'
  );

  const isArmName = (n: string) => /arm64|aarch64/i.test(n);
  const isX64Name = (n: string) => /x64|x86_64|amd64/i.test(n);
  const isUniversalName = (n: string) => /universal/i.test(n);

  const scoreArch = (name: string): number => {
    if (os === 'macos' && isUniversalName(name)) return 3;
    if (arch === 'arm64') {
      if (isArmName(name)) return 3;
      if (!isX64Name(name)) return 2;
      return 0;
    }
    if (arch === 'x64') {
      if (isX64Name(name)) return 3;
      if (!isArmName(name)) return 2;
      return 0;
    }
    return isUniversalName(name) ? 2 : 1;
  };

  const findBestBySuffix = (suffixes: string[]) => {
    for (const sfx of suffixes) {
      const candidates = valid.filter((a) => a.name!.toLowerCase().endsWith(sfx));
      if (candidates.length > 0) {
        candidates.sort((a, b) => scoreArch(b.name!) - scoreArch(a.name!));
        return candidates[0];
      }
    }
    return null;
  };

  if (os === 'windows') {
    const win = findBestBySuffix(['-setup.exe', '.exe', '.msi']);
    if (win) {
      const ext = win.name!.toLowerCase().endsWith('.msi') ? '.msi' : '.exe';
      return { url: win.browser_download_url!, label: `Windows (${ext})`, fileName: win.name! };
    }
  } else if (os === 'macos') {
    const mac = findBestBySuffix(['.dmg', '.app.tar.gz']);
    if (mac) {
      const ext = mac.name!.toLowerCase().endsWith('.dmg') ? '.dmg' : '.app.tar.gz';
      return { url: mac.browser_download_url!, label: `macOS (${ext})`, fileName: mac.name! };
    }
  } else {
    const lin = findBestBySuffix(['.appimage', '.deb', '.rpm']);
    if (lin) {
      const lower = lin.name!.toLowerCase();
      const ext = lower.endsWith('.appimage')
        ? '.AppImage'
        : lower.endsWith('.deb')
        ? '.deb'
        : '.rpm';
      return { url: lin.browser_download_url!, label: `Linux (${ext})`, fileName: lin.name! };
    }
  }

  return null;
}

/**
 * Opens a trusted HTTPS external URL reliably across Tauri Desktop (via plugin-shell) and Web browsers.
 */
export async function openExternalUrlSafely(url: string): Promise<{ ok: boolean; error?: string }> {
  if (!isTrustedReleaseUrl(url)) {
    return { ok: false, error: 'Blocked untrusted or non-HTTPS download URL.' };
  }
  if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
    try {
      const { open } = await import('@tauri-apps/plugin-shell');
      await open(url);
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Unable to launch system browser for external link.',
      };
    }
  }
  if (typeof window !== 'undefined') {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    return opened ? { ok: true } : { ok: false, error: 'Browser blocked pop-up window.' };
  }
  return { ok: false, error: 'Window environment unavailable.' };
}
