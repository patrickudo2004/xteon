import { MediaAttachment } from '../types';

const MAX_FULL_EDGE_PX = 1280;
const MAX_THUMB_EDGE_PX = 320;
const JPEG_QUALITY_FULL = 0.80;
const JPEG_QUALITY_THUMB = 0.70;

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image format'));
    img.src = src;
  });
}

function drawScaledJpeg(
  img: HTMLImageElement,
  maxEdge: number,
  quality: number
): { dataUrl: string; width: number; height: number } {
  let w = img.naturalWidth || img.width || 1;
  let h = img.naturalHeight || img.height || 1;

  if (w > maxEdge || h > maxEdge) {
    if (w >= h) {
      h = Math.max(1, Math.round((h * maxEdge) / w));
      w = maxEdge;
    } else {
      w = Math.max(1, Math.round((w * maxEdge) / h));
      h = maxEdge;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.fillStyle = '#0B0F19';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return { dataUrl, width: w, height: h };
}

function estimateBase64Bytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  return Math.floor((b64.length * 3) / 4);
}

/**
 * Compresses an uploaded image file into a portable, lightweight site-reference MediaAttachment
 * (~80–150 KB full image + ~15 KB thumbnail) so .xteon project files remain fast and shareable.
 */
export async function compressImageToAttachment(
  file: File,
  defaultCaption?: string
): Promise<MediaAttachment> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const full = drawScaledJpeg(img, MAX_FULL_EDGE_PX, JPEG_QUALITY_FULL);
  const thumb = drawScaledJpeg(img, MAX_THUMB_EDGE_PX, JPEG_QUALITY_THUMB);

  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

  return {
    id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    caption: defaultCaption ?? baseName,
    dataUrl: full.dataUrl,
    thumbnailUrl: thumb.dataUrl,
    width: full.width,
    height: full.height,
    sizeBytes: estimateBase64Bytes(full.dataUrl),
    addedAt: new Date().toISOString(),
  };
}
