import { RigProject } from '../types';
import { resolveProjectCableRows } from './rigExportHelpers';
import { formatExportFilename, saveWithNativeDialog, SaveFileResult } from './fileExport';

export function generateCablePullListCSV(project: RigProject): string {
  const headers = [
    'Cable ID',
    'Source Device',
    'Source Port',
    'Source Zone',
    'Destination Device',
    'Destination Port',
    'Destination Zone',
    'Cable Standard',
    'Length (m)',
    'Length (ft)',
    'Bandwidth (Gbps)',
    'Max Port (Gbps)',
    'Signal Format',
    'Signal Status',
    'Photos Attached',
    'Notes',
  ];

  const cleanField = (val: string | number | undefined) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };

  const resolved = resolveProjectCableRows(project);

  const rows = resolved.map((row) =>
    [
      cleanField(row.cableTag),
      cleanField(row.sourceLabel),
      cleanField(row.sourcePortName),
      cleanField(row.sourceZone),
      cleanField(row.targetLabel),
      cleanField(row.targetPortName),
      cleanField(row.targetZone),
      cleanField(row.cableTypeLabel),
      cleanField(row.lengthMeters),
      cleanField(row.lengthFeet),
      cleanField(row.bandwidthGbps.toFixed(2)),
      cleanField(row.maxBandwidthGbps),
      cleanField(row.signalFormat),
      cleanField(row.status),
      cleanField(row.photoCount),
      cleanField(row.notes),
    ].join(',')
  );

  return [headers.join(','), ...rows].join('\r\n');
}

export async function downloadCablePullListCSV(project: RigProject): Promise<SaveFileResult> {
  const csvContent = '\uFEFF' + generateCablePullListCSV(project);
  const projectName = project.meta?.projectName || 'Xteon_Rig_Plan';
  const filename = formatExportFilename(projectName, 'Cable_Pull_List', 'csv');

  return saveWithNativeDialog({
    defaultFileName: filename,
    dialogTitle: 'Export Cable Pull List (CSV)',
    filters: [{ name: 'CSV Spreadsheet', extensions: ['csv'] }],
    content: csvContent,
    mimeType: 'text/csv;charset=utf-8;',
    forceDialog: true,
  });
}
