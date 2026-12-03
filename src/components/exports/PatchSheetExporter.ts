import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DeviceNodeData, CableEdgeData, RigProject, MediaAttachment } from '../../types';
import { Node, Edge } from '@xyflow/react';
import { resolveCableRows } from '../../utils/rigExportHelpers';
import { formatExportFilename, saveWithNativeDialog, SaveFileResult } from '../../utils/fileExport';

export interface ProjectPdfMeta {
  projectName: string;
  venue?: string;
  author?: string;
}

function appendReferencePhotosPages(
  doc: jsPDF,
  nodes: Node<DeviceNodeData>[],
  edges: Edge<CableEdgeData>[]
) {
  const entries: Array<{ title: string; subtitle: string; photo: MediaAttachment }> = [];

  nodes.forEach((n) => {
    (n.data.photos || []).forEach((photo) => {
      entries.push({
        title: `${n.data.label} (${n.data.category})`,
        subtitle: `Zone: ${n.data.stageZone || 'Stage'} • ${photo.caption || photo.name}`,
        photo,
      });
    });
  });

  const resolvedEdges = resolveCableRows(nodes, edges);
  edges.forEach((edge, idx) => {
    const r = resolvedEdges[idx];
    (edge.data?.photos || []).forEach((photo) => {
      entries.push({
        title: `${r.cableTag}: ${r.sourceLabel} → ${r.targetLabel}`,
        subtitle: `${r.cableTypeLabel} (${r.lengthMeters}m) • ${photo.caption || photo.name}`,
        photo,
      });
    });
  });

  if (entries.length === 0) return;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const colGap = 8;
  const cardW = (pageWidth - margin * 2 - colGap) / 2;
  const cardImgH = 58;
  const cardTotalH = cardImgH + 18;

  let cursorY = 30;
  let col = 0;

  const startPhotoPage = (isFirst: boolean) => {
    doc.addPage();
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text(
      isFirst ? 'SITE REFERENCE PHOTOS APPENDIX' : 'SITE REFERENCE PHOTOS APPENDIX (CONT.)',
      margin,
      18
    );
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`${entries.length} attached physical field photograph(s) for load-in & handoff`, margin, 24);
    cursorY = 30;
    col = 0;
  };

  startPhotoPage(true);

  for (const item of entries) {
    if (cursorY + cardTotalH > pageHeight - 14) {
      startPhotoPage(false);
    }

    const x = margin + col * (cardW + colGap);
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, cursorY, cardW, cardTotalH, 2, 2, 'FD');

    try {
      const format = item.photo.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      doc.addImage(item.photo.dataUrl, format, x + 2, cursorY + 2, cardW - 4, cardImgH - 2, undefined, 'FAST');
    } catch {
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text('[Photo preview unavailable]', x + 8, cursorY + cardImgH / 2);
    }

    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(item.title.slice(0, 52), x + 3, cursorY + cardImgH + 6);
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(item.subtitle.slice(0, 68), x + 3, cursorY + cardImgH + 12);

    if (col === 0) {
      col = 1;
    } else {
      col = 0;
      cursorY += cardTotalH + 6;
    }
  }
}

export const exportCablePatchSheetPdf = async (
  nodes: Node<DeviceNodeData>[],
  edges: Edge<CableEdgeData>[],
  metaOrName: string | ProjectPdfMeta = 'Xteon Staging Rig Plan'
): Promise<SaveFileResult> => {
  const meta: ProjectPdfMeta =
    typeof metaOrName === 'string' ? { projectName: metaOrName } : metaOrName;
  const projectName = meta.projectName || 'Xteon Staging Rig Plan';
  const venue = meta.venue || 'Main Venue';
  const author = meta.author || 'Technical Director';

  const doc = new jsPDF({ orientation: 'landscape' });

  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text('XTEON PRO AV — CABLE RUN & PATCH SHEET', 14, 17);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Project: ${projectName}  |  Venue: ${venue}  |  Author: ${author}  |  Generated: ${new Date().toLocaleString()}`,
    14,
    24
  );

  const resolved = resolveCableRows(nodes, edges);
  const tableRows = resolved.map((row) => [
    `#${String(row.index + 1).padStart(2, '0')}`,
    row.cableTag,
    `${row.sourceLabel}\n${row.sourcePortName} (${row.sourceZone})`,
    `${row.cableTypeLabel}\n${row.lengthMeters}m / ${row.lengthFeet}ft`,
    `${row.bandwidthGbps.toFixed(2)} Gbps\n(${row.signalFormat})`,
    `${row.targetLabel}\n${row.targetPortName} (${row.targetZone})`,
    row.statusLabel,
  ]);

  autoTable(doc, {
    startY: 30,
    head: [
      [
        'Patch #',
        'Cable Tag',
        'Source Device, Port & Zone',
        'Cable Spec & Length',
        'Signal Data Rate',
        'Destination Sink & Port',
        'Status',
      ],
    ],
    body: tableRows.length > 0 ? tableRows : [['—', '—', 'No cable runs configured', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 3, valign: 'middle' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  appendReferencePhotosPages(doc, nodes, edges);

  const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
  const filename = formatExportFilename(projectName, 'Patch_Sheet', 'pdf');

  return saveWithNativeDialog({
    defaultFileName: filename,
    dialogTitle: 'Export Stage Patch Sheet (PDF)',
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    content: pdfBytes,
    mimeType: 'application/pdf',
    forceDialog: true,
  });
};

export const exportEquipmentBomPdf = async (
  nodes: Node<DeviceNodeData>[],
  edges: Edge<CableEdgeData>[],
  metaOrName: string | ProjectPdfMeta = 'Xteon Staging Rig Plan'
): Promise<SaveFileResult> => {
  const meta: ProjectPdfMeta =
    typeof metaOrName === 'string' ? { projectName: metaOrName } : metaOrName;
  const projectName = meta.projectName || 'Xteon Staging Rig Plan';
  const venue = meta.venue || 'Main Venue';
  const author = meta.author || 'Technical Director';

  const doc = new jsPDF();

  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text('XTEON PRO AV — EQUIPMENT BILL OF MATERIALS (BOM)', 14, 17);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Project: ${projectName}  |  Venue: ${venue}  |  Author: ${author}`, 14, 24);
  doc.text(`Generated: ${new Date().toLocaleString()}  |  Devices: ${nodes.length}  |  Cable Runs: ${edges.length}`, 14, 29);

  // Group Devices
  const deviceCounts: Record<string, { count: number; category: string; model: string; zones: Set<string> }> = {};
  nodes.forEach((n) => {
    const key = `${n.data.category}::${n.data.customModelName || n.data.label}`;
    if (!deviceCounts[key]) {
      deviceCounts[key] = {
        count: 1,
        category: n.data.category,
        model: n.data.customModelName || n.data.label,
        zones: new Set([n.data.stageZone || 'Stage']),
      };
    } else {
      deviceCounts[key].count++;
      deviceCounts[key].zones.add(n.data.stageZone || 'Stage');
    }
  });

  const deviceRows = Object.values(deviceCounts).map((data, idx) => [
    `#${idx + 1}`,
    data.category,
    data.model,
    Array.from(data.zones).join(', '),
    `${data.count} unit${data.count === 1 ? '' : 's'}`,
  ]);

  autoTable(doc, {
    startY: 35,
    head: [['Item #', 'Category', 'Device Specification / Model', 'Stage Zones', 'Qty']],
    body: deviceRows.length > 0 ? deviceRows : [['—', '—', 'No hardware placed on canvas', '—', '0']],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 3 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // Cable Totals Summary Table
  const cableTotals: Record<string, { count: number; totalM: number }> = {};
  resolveCableRows(nodes, edges).forEach((row) => {
    if (!cableTotals[row.cableTypeLabel]) {
      cableTotals[row.cableTypeLabel] = { count: 0, totalM: 0 };
    }
    cableTotals[row.cableTypeLabel].count++;
    cableTotals[row.cableTypeLabel].totalM += row.lengthMeters;
  });

  const cableSummaryRows = Object.entries(cableTotals).map(([type, info]) => [
    type,
    `${info.count} run${info.count === 1 ? '' : 's'}`,
    `${info.totalM} m (${(info.totalM * 3.28084).toFixed(1)} ft)`,
  ]);

  if (cableSummaryRows.length > 0) {
    const finalY = (doc as any).lastAutoTable?.finalY || 100;
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('CABLE STOCK SUMMARY', 14, finalY + 12);

    autoTable(doc, {
      startY: finalY + 16,
      head: [['Cable Medium', 'Run Count', 'Combined Length']],
      body: cableSummaryRows,
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
      styles: { fontSize: 9, cellPadding: 3 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  }

  appendReferencePhotosPages(doc, nodes, edges);

  const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
  const filename = formatExportFilename(projectName, 'Equipment_BOM', 'pdf');

  return saveWithNativeDialog({
    defaultFileName: filename,
    dialogTitle: 'Export Equipment BOM (PDF)',
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    content: pdfBytes,
    mimeType: 'application/pdf',
    forceDialog: true,
  });
};

export const exportFullBlueprintPdf = async (
  nodes: Node<DeviceNodeData>[],
  edges: Edge<CableEdgeData>[],
  meta: ProjectPdfMeta,
  schematicImageDataUrl?: string | null
): Promise<SaveFileResult> => {
  const projectName = meta.projectName || 'Xteon Staging Rig Plan';
  const venue = meta.venue || 'Main Venue';
  const author = meta.author || 'Technical Director';

  const doc = new jsPDF({ orientation: 'landscape', format: 'a3' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;

  // Engineering Border & Title Block
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.8);
  doc.rect(margin, margin, pageW - margin * 2, 24);

  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(projectName.toUpperCase(), margin + 4, margin + 10);
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Venue: ${venue}  |  Prepared By: ${author}  |  Date: ${new Date().toLocaleDateString()}`, margin + 4, margin + 18);

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('XTEON PRO AV PRODUCTION BLUEPRINT', pageW - margin - 4, margin + 10, { align: 'right' });
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Devices: ${nodes.length}  |  Cables: ${edges.length}  |  SMPTE / CEA-861`, pageW - margin - 4, margin + 18, { align: 'right' });

  let cursorY = margin + 30;

  // Embed Visual Wiring Schematic Diagram if captured
  if (schematicImageDataUrl) {
    const imgBoxW = pageW - margin * 2;
    const imgBoxH = Math.min(145, pageH - cursorY - 22);
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, cursorY, imgBoxW, imgBoxH);
    try {
      doc.addImage(schematicImageDataUrl, 'PNG', margin + 1, cursorY + 1, imgBoxW - 2, imgBoxH - 2, undefined, 'FAST');
      cursorY += imgBoxH + 8;
    } catch {}
  }

  // Page 2: BOM & Cable Schedule Tables
  if (schematicImageDataUrl) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('1. EQUIPMENT BILL OF MATERIALS (BOM)', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 4,
    head: [['Device Label', 'Category', 'Hardware Model', 'Stage Zone', 'Ports']],
    body: nodes.map((n) => [
      n.data.label,
      n.data.category,
      n.data.customModelName || 'Standard Pro AV',
      n.data.stageZone || 'Stage Area',
      `In: ${n.data.inputPorts?.length || 0} / Out: ${n.data.outputPorts?.length || 0}`,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
  });

  const nextY = ((doc as any).lastAutoTable?.finalY || cursorY + 40) + 10;
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('2. CABLE PULL & SIGNAL INTERCONNECT SCHEDULE', margin, nextY);

  const resolved = resolveCableRows(nodes, edges);
  autoTable(doc, {
    startY: nextY + 4,
    head: [['Tag', 'Source (Port)', 'Destination (Port)', 'Medium', 'Length', 'Throughput', 'Status']],
    body: resolved.map((r) => [
      r.cableTag,
      `${r.sourceLabel} (${r.sourcePortName})`,
      `${r.targetLabel} (${r.targetPortName})`,
      r.cableTypeLabel,
      `${r.lengthMeters}m (${r.lengthFeet}ft)`,
      `${r.bandwidthGbps.toFixed(2)} Gbps`,
      r.statusLabel,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
  });

  appendReferencePhotosPages(doc, nodes, edges);

  const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
  const filename = formatExportFilename(projectName, 'Production_Blueprint', 'pdf');

  return saveWithNativeDialog({
    defaultFileName: filename,
    dialogTitle: 'Save Production Blueprint (PDF)',
    filters: [{ name: 'PDF Blueprint', extensions: ['pdf'] }],
    content: pdfBytes,
    mimeType: 'application/pdf',
    forceDialog: true,
  });
};

export const downloadProjectJson = async (projectData: RigProject): Promise<SaveFileResult> => {
  const projectName = projectData.meta?.projectName || 'Xteon_Rig_Plan';
  const filename = formatExportFilename(projectName, '', 'xteon', false);
  return saveWithNativeDialog({
    defaultFileName: filename,
    dialogTitle: 'Save Xteon Rig Plan',
    filters: [{ name: 'Xteon Rig Project', extensions: ['xteon', 'json'] }],
    content: JSON.stringify(projectData, null, 2),
    mimeType: 'application/json',
    forceDialog: true,
  });
};
