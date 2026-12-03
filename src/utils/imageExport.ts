import { toPng } from 'html-to-image';
import { getNodesBounds, getViewportForBounds, Node } from '@xyflow/react';
import { DeviceNodeData } from '../types';
import {
  dataUrlToUint8Array,
  formatExportFilename,
  saveWithNativeDialog,
  SaveFileResult,
} from './fileExport';

export interface SchematicExportMeta {
  projectName: string;
  venue?: string;
  author?: string;
  nodeCount?: number;
  edgeCount?: number;
}

function resolveCanvasBgColor(): string {
  try {
    const themedEl =
      (document.querySelector('.theme-dark, .theme-daylight, .theme-broadcast') as HTMLElement) ||
      document.documentElement;
    const computed = getComputedStyle(themedEl).getPropertyValue('--bg-primary').trim();
    if (computed) return computed;
  } catch {}
  return '#07090E';
}

function isLightThemeActive(): boolean {
  return Boolean(document.querySelector('.theme-daylight'));
}

/**
 * Captures the complete React Flow schematic diagram (all nodes & vector cables cleanly framed,
 * independent of current zoom/pan) using html-to-image, and composites an engineering title block.
 */
export async function captureSchematicDataUrl(
  nodes: Node<DeviceNodeData>[],
  meta: SchematicExportMeta
): Promise<string | null> {
  const viewportEl = document.querySelector('.react-flow__viewport') as HTMLElement | null;
  if (!viewportEl) {
    return null;
  }

  const imageWidth = 1920;
  const imageHeight = 1080;
  const bgColor = resolveCanvasBgColor();
  const isLight = isLightThemeActive();

  let transformStyle = viewportEl.style.transform;
  if (nodes.length > 0) {
    try {
      const bounds = getNodesBounds(nodes);
      const viewport = getViewportForBounds(
        bounds,
        imageWidth,
        imageHeight,
        0.25,
        1.5,
        0.12
      );
      transformStyle = `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`;
    } catch {
      // Fallback to active viewport transform
    }
  }

  const rawDiagramDataUrl = await toPng(viewportEl, {
    backgroundColor: bgColor,
    width: imageWidth,
    height: imageHeight,
    pixelRatio: 2,
    cacheBust: true,
    filter: (domNode) => {
      if (!(domNode instanceof HTMLElement)) return true;
      const cls = domNode.classList;
      return !cls.contains('react-flow__controls') && !cls.contains('react-flow__minimap');
    },
    style: {
      width: `${imageWidth}px`,
      height: `${imageHeight}px`,
      transform: transformStyle,
    },
  });

  // Composite onto a clean presentation canvas with an Engineering Title Block
  const headerH = 96;
  const footerH = 48;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = imageWidth;
  outCanvas.height = imageHeight + headerH + footerH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return rawDiagramDataUrl;

  const headerBg = isLight ? '#F1F5F9' : '#0D111A';
  const borderCol = isLight ? '#CBD5E1' : '#232B3E';
  const primaryText = isLight ? '#0F172A' : '#F8FAFC';
  const mutedText = isLight ? '#475569' : '#94A3B8';

  // Background fill
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  // Draw diagram body
  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, headerH, imageWidth, imageHeight);
      resolve();
    };
    img.onerror = reject;
    img.src = rawDiagramDataUrl;
  });

  // Header Title Block
  ctx.fillStyle = headerBg;
  ctx.fillRect(0, 0, imageWidth, headerH);
  ctx.fillStyle = borderCol;
  ctx.fillRect(0, headerH - 2, imageWidth, 2);

  // Brand Accent Pill
  ctx.fillStyle = '#06B6D4';
  ctx.fillRect(28, 22, 6, 52);

  ctx.fillStyle = primaryText;
  ctx.font = 'bold 28px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillText((meta.projectName || 'Xteon Rig Schematic').toUpperCase(), 48, 50);

  ctx.fillStyle = mutedText;
  ctx.font = '15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  const subLine = `Venue: ${meta.venue || 'Main Venue'}   •   Prepared By: ${meta.author || 'Technical Director'}   •   Date: ${new Date().toLocaleDateString()}`;
  ctx.fillText(subLine, 48, 76);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#06B6D4';
  ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillText('XTEON PRO AV CAD', imageWidth - 32, 46);
  ctx.fillStyle = mutedText;
  ctx.font = '14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillText(
    `${meta.nodeCount ?? nodes.length} Devices  •  ${meta.edgeCount ?? 0} Cable Runs`,
    imageWidth - 32,
    72
  );

  // Footer Legend Bar
  ctx.textAlign = 'left';
  ctx.fillStyle = headerBg;
  ctx.fillRect(0, imageHeight + headerH, imageWidth, footerH);
  ctx.fillStyle = borderCol;
  ctx.fillRect(0, imageHeight + headerH, imageWidth, 2);

  const legendItems = [
    { color: '#10B981', label: 'OPTIMAL SIGNAL LOCK' },
    { color: '#F59E0B', label: 'DISTANCE RISK (> SPEC)' },
    { color: '#EF4444', label: 'BANDWIDTH SATURATED' },
  ];
  let lx = 32;
  const ly = imageHeight + headerH + 29;
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  for (const item of legendItems) {
    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.arc(lx + 6, ly - 4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = mutedText;
    ctx.fillText(item.label, lx + 18, ly);
    lx += 245;
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = mutedText;
  ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillText('Logical signal schematic — verify physical rigging & power on-site', imageWidth - 32, ly);

  return outCanvas.toDataURL('image/png');
}

export async function exportCanvasToPNG(
  projectName: string = 'Xteon_Rig_Schematic',
  nodes: Node<DeviceNodeData>[] = [],
  meta?: Partial<SchematicExportMeta>
): Promise<SaveFileResult> {
  const fullMeta: SchematicExportMeta = {
    projectName,
    venue: meta?.venue,
    author: meta?.author,
    nodeCount: meta?.nodeCount ?? nodes.length,
    edgeCount: meta?.edgeCount ?? 0,
  };

  try {
    const dataUrl = await captureSchematicDataUrl(nodes, fullMeta);
    if (!dataUrl) {
      return {
        saved: false,
        fileName: '',
        error: 'Switch to PLAN workspace first so the rig schematic canvas is active.',
      };
    }

    const bytes = dataUrlToUint8Array(dataUrl);
    const filename = formatExportFilename(projectName, 'Schematic_Diagram', 'png');

    return await saveWithNativeDialog({
      defaultFileName: filename,
      dialogTitle: 'Export Schematic Diagram (PNG)',
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
      content: bytes,
      mimeType: 'image/png',
      forceDialog: true,
    });
  } catch (err: any) {
    console.error('Failed to export schematic PNG:', err);
    return {
      saved: false,
      fileName: '',
      error: err?.message || 'Could not render schematic diagram image.',
    };
  }
}
