import { RigProject } from '../types';
import { resolveProjectCableRows } from './rigExportHelpers';
import { formatExportFilename, saveWithNativeDialog, SaveFileResult } from './fileExport';

/**
 * Generates an RFC 4180-compliant CSV formatted for industrial cable label printers:
 * - Brother P-Touch Editor (PT-E550W, PT-D600)
 * - Brady Workstation (BMP21-PLUS, M210, M611)
 * - DYMO Rhino (4200, 5200)
 */
export const generateCableLabelCSV = (project: RigProject): string => {
  const headers = [
    'Line_1_Header',
    'Line_2_Routing',
    'Cable_ID',
    'Source_Device',
    'Source_Port',
    'Target_Device',
    'Target_Port',
    'Signal_Standard',
    'Length_M',
    'Length_FT',
    'Stage_Zone',
    'Wire_Color_Flag',
    'Legal_Notice',
  ];

  const escapeCSV = (val: string | number | undefined | null): string => {
    if (val === undefined || val === null) return '""';
    const s = String(val).replace(/"/g, '""');
    return `"${s}"`;
  };

  const resolved = resolveProjectCableRows(project);

  const rows = resolved.map((row) => {
    const line1 = `${row.cableTag} [${row.cableType.replace(/_/g, '.')}]`;
    const line2 = `${row.sourceLabel} -> ${row.targetLabel}`;

    return [
      escapeCSV(line1),
      escapeCSV(line2),
      escapeCSV(row.cableTag),
      escapeCSV(row.sourceLabel),
      escapeCSV(row.sourcePortName),
      escapeCSV(row.targetLabel),
      escapeCSV(row.targetPortName),
      escapeCSV(row.signalStandard),
      escapeCSV(row.lengthMeters),
      escapeCSV(row.lengthFeet),
      escapeCSV(row.targetZone),
      escapeCSV(row.colorFlag),
      escapeCSV('Xteon Pro AV CAD (xteon.app)'),
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\r\n');
};

export const downloadCableLabelCSV = async (project: RigProject): Promise<SaveFileResult> => {
  const csvContent = '\uFEFF' + generateCableLabelCSV(project);
  const projectName = project.meta?.projectName || 'Xteon_Rig_Plan';
  const filename = formatExportFilename(projectName, 'Cable_Labels', 'csv');

  return saveWithNativeDialog({
    defaultFileName: filename,
    dialogTitle: 'Export Cable Labels (P-Touch / Brady CSV)',
    filters: [{ name: 'CSV Label File', extensions: ['csv'] }],
    content: csvContent,
    mimeType: 'text/csv;charset=utf-8;',
    forceDialog: true,
  });
};
