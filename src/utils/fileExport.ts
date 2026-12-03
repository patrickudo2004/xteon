export interface DialogFileFilter {
  name: string;
  extensions: string[];
}

export interface SaveFileOptions {
  defaultFileName: string;
  filters: DialogFileFilter[];
  content: string | Uint8Array;
  mimeType: string;
  existingPath?: string | null;
  forceDialog?: boolean;
  dialogTitle?: string;
}

export interface SaveFileResult {
  saved: boolean;
  cancelled?: boolean;
  path?: string;
  fileName: string;
  error?: string;
}

export interface OpenFileResult {
  opened: boolean;
  cancelled?: boolean;
  path?: string;
  fileName?: string;
  content?: string;
  error?: string;
}

const LAST_DIR_STORAGE_KEY = 'xteon_last_file_dir';

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__);
}

export function sanitizeFileName(name: string, fallback = 'Xteon_Rig_Plan'): string {
  const cleaned = (name || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 80) : fallback;
}

export function formatExportFilename(
  projectName: string,
  docSuffix: string,
  extension: string,
  includeDate = true
): string {
  const safeBase = sanitizeFileName(projectName, 'Xteon_Rig_Plan');
  const safeSuffix = docSuffix ? `_${sanitizeFileName(docSuffix, '')}` : '';
  const datePart = includeDate ? `_${new Date().toISOString().slice(0, 10)}` : '';
  const cleanExt = extension.replace(/^\./, '');
  return `${safeBase}${safeSuffix}${datePart}.${cleanExt}`;
}

function getParentDirectory(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  if (idx <= 0) return '';
  return filePath.slice(0, idx);
}

function getBaseFileName(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export function getLastSavedDirectory(): string {
  try {
    return localStorage.getItem(LAST_DIR_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setLastSavedDirectory(dir: string): void {
  if (!dir) return;
  try {
    localStorage.setItem(LAST_DIR_STORAGE_KEY, dir);
  } catch {}
}

function joinDirAndFile(dir: string, fileName: string): string {
  if (!dir) return fileName;
  const sep = dir.includes('\\') ? '\\' : '/';
  const cleanDir = dir.replace(/[\\/]+$/, '');
  return `${cleanDir}${sep}${fileName}`;
}

export async function revealFileInFolder(filePath: string): Promise<boolean> {
  if (!filePath || !isTauriDesktop()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('reveal_in_folder', { path: filePath });
  } catch (err) {
    console.warn('reveal_in_folder error:', err);
    return false;
  }
}

function triggerBrowserBlobDownload(
  content: string | Uint8Array,
  fileName: string,
  mimeType: string
): void {
  const blobPart: BlobPart =
    typeof content === 'string'
      ? content
      : Uint8Array.from(content).buffer;
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Unified desktop-first file saver.
 * - On Tauri desktop: opens native OS Save As dialog (or saves in place if existingPath && !forceDialog),
 *   remembers last folder, and writes raw bytes directly via Rust backend.
 * - On web/browser fallback: downloads cleanly via Blob anchor.
 */
export async function saveWithNativeDialog(options: SaveFileOptions): Promise<SaveFileResult> {
  const {
    defaultFileName,
    filters,
    content,
    mimeType,
    existingPath,
    forceDialog = false,
    dialogTitle,
  } = options;

  const bytes: Uint8Array =
    typeof content === 'string' ? new TextEncoder().encode(content) : content;

  if (isTauriDesktop()) {
    try {
      let targetPath = !forceDialog && existingPath ? existingPath : null;

      if (!targetPath) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const lastDir = getLastSavedDirectory();
        const defaultPath = lastDir ? joinDirAndFile(lastDir, defaultFileName) : defaultFileName;

        const chosen = await save({
          title: dialogTitle || `Save ${defaultFileName}`,
          defaultPath,
          filters,
        });

        if (!chosen) {
          return { saved: false, cancelled: true, fileName: defaultFileName };
        }
        targetPath = chosen;
      }

      const { invoke } = await import('@tauri-apps/api/core');
      await invoke<string>('save_file_bytes', {
        path: targetPath,
        data: Array.from(bytes),
      });

      const parentDir = getParentDirectory(targetPath);
      if (parentDir) setLastSavedDirectory(parentDir);

      return {
        saved: true,
        path: targetPath,
        fileName: getBaseFileName(targetPath),
      };
    } catch (err: any) {
      console.error('Native save failed, falling back to browser download:', err);
      // Graceful fallback if dialog plugin unavailable in a mock/dev harness
      triggerBrowserBlobDownload(content, defaultFileName, mimeType);
      return {
        saved: true,
        fileName: defaultFileName,
      };
    }
  }

  // Browser / Web fallback (also supports E2E testing)
  triggerBrowserBlobDownload(content, defaultFileName, mimeType);
  return {
    saved: true,
    fileName: defaultFileName,
  };
}

/**
 * Unified desktop-first file opener.
 * - On Tauri desktop: opens native OS Open dialog and reads UTF-8 text via Rust backend.
 * - On web/browser fallback: opens hidden <input type="file">.
 */
export async function openTextFileWithNativeDialog(
  filters: DialogFileFilter[],
  acceptAttr = '.xteon,.json',
  dialogTitle = 'Open Xteon Rig Plan'
): Promise<OpenFileResult> {
  if (isTauriDesktop()) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const lastDir = getLastSavedDirectory();
      const selected = await open({
        title: dialogTitle,
        multiple: false,
        directory: false,
        defaultPath: lastDir || undefined,
        filters,
      });

      if (!selected || Array.isArray(selected)) {
        return { opened: false, cancelled: true };
      }

      const { invoke } = await import('@tauri-apps/api/core');
      const content = await invoke<string>('read_file_text', { path: selected });
      const parentDir = getParentDirectory(selected);
      if (parentDir) setLastSavedDirectory(parentDir);

      return {
        opened: true,
        path: selected,
        fileName: getBaseFileName(selected),
        content,
      };
    } catch (err: any) {
      return { opened: false, error: err?.message || 'Failed to open file' };
    }
  }

  // Browser fallback
  return new Promise<OpenFileResult>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = acceptAttr;
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (!file) {
        resolve({ opened: false, cancelled: true });
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        resolve({
          opened: true,
          fileName: file.name,
          content: String(ev.target?.result || ''),
        });
      };
      reader.onerror = () => resolve({ opened: false, error: 'Failed to read selected file' });
      reader.readAsText(file);
    };
    input.click();
  });
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binaryStr = atob(base64);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}
