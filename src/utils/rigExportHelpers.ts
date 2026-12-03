import { CableEdgeData, DeviceNodeData, PortType, RigProject } from '../types';

export interface ResolvedCableRow {
  index: number;
  cableTag: string;
  sourceLabel: string;
  sourcePortName: string;
  sourceZone: string;
  targetLabel: string;
  targetPortName: string;
  targetZone: string;
  cableType: PortType;
  cableTypeLabel: string;
  signalStandard: string;
  colorFlag: string;
  lengthMeters: number;
  lengthFeet: number;
  bandwidthGbps: number;
  maxBandwidthGbps: number;
  signalFormat: string;
  status: 'VALID' | 'WARNING_DISTANCE' | 'ERROR_BANDWIDTH';
  statusLabel: string;
  notes: string;
  photoCount: number;
}

export function getDefaultCableTag(index: number, customTag?: string): string {
  const trimmed = customTag?.trim();
  if (trimmed) return trimmed;
  return `CBL-${String(index + 1).padStart(3, '0')}`;
}

export function getSignalStandardLabel(cableType: string): string {
  switch (cableType) {
    case 'INTERNAL_DISPLAY':
      return 'Internal Bus eDP (40 Gbps)';
    case 'HDMI_2_0':
      return 'HDMI 2.0 4K60 UHD (18 Gbps)';
    case 'HDMI_2_1':
      return 'HDMI 2.1 Ultra (48 Gbps)';
    case 'DP_1_4':
      return 'DisplayPort 1.4 (32.4 Gbps)';
    case 'DP_2_0':
      return 'DisplayPort 2.0 (80 Gbps)';
    case 'SDI_3G':
      return '3G-SDI 1080p60 (2.97 Gbps)';
    case 'SDI_12G':
      return '12G-SDI 4K60 (11.88 Gbps)';
    case 'HDBASET_CAT6':
      return 'HDBaseT Cat6A (18 Gbps)';
    case 'FIBER_HDMI':
      return 'Optical Fiber AOC (48 Gbps)';
    case 'USB_C_DP':
      return 'USB-C / DP Alt Mode (20 Gbps)';
    case 'NDI_GBE':
      return 'NDI / Gigabit IP (1 Gbps)';
    case 'WIRELESS':
      return 'Wireless 5GHz / 6GHz (12 Gbps)';
    default:
      return cableType.replace(/_/g, ' ');
  }
}

export function getWireColorFlag(cableType: string): string {
  switch (cableType) {
    case 'INTERNAL_DISPLAY':
    case 'WIRELESS':
      return 'CYAN';
    case 'HDMI_2_0':
    case 'HDMI_2_1':
    case 'FIBER_HDMI':
      return 'ORANGE';
    case 'DP_1_4':
    case 'DP_2_0':
    case 'USB_C_DP':
      return 'YELLOW';
    case 'SDI_3G':
    case 'SDI_12G':
      return 'PURPLE';
    case 'HDBASET_CAT6':
    case 'NDI_GBE':
      return 'BLUE';
    default:
      return 'WHITE';
  }
}

export function resolveCableRows(
  nodes: Array<{ id: string; data: DeviceNodeData }>,
  edges: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: CableEdgeData;
  }>
): ResolvedCableRow[] {
  return edges.map((edge, index) => {
    const data = edge.data;
    const sourceNode = nodes.find((n) => n.id === edge.source);
    const targetNode = nodes.find((n) => n.id === edge.target);

    const srcPortId = edge.sourceHandle || data?.sourcePortId;
    const tgtPortId = edge.targetHandle || data?.targetPortId;

    const sourcePort = sourceNode?.data?.outputPorts?.find((p) => p.id === srcPortId);
    const targetPort = targetNode?.data?.inputPorts?.find((p) => p.id === tgtPortId);

    const cableType: PortType = data?.cableType || sourcePort?.type || 'HDMI_2_0';
    const lengthMeters = data?.lengthMeters ?? 10;
    const lengthFeet = Number((lengthMeters * 3.28084).toFixed(1));
    const bandwidthGbps = Number((data?.calculatedBandwidthGbps ?? 4.5).toFixed(2));
    const maxBandwidthGbps = sourcePort?.maxBandwidthGbps ?? 18.0;

    const resW = sourceNode?.data?.resolution?.width || 1920;
    const resH = sourceNode?.data?.resolution?.height || 1080;
    const fps = sourceNode?.data?.refreshRateHz || 60;

    const status = data?.status || 'VALID';
    const statusLabel =
      status === 'VALID' ? 'OPTIMAL' : status === 'WARNING_DISTANCE' ? 'DIST. RISK' : 'BW ERROR';

    const noteParts: string[] = [];
    if (data?.notes?.trim()) noteParts.push(data.notes.trim());
    if (data?.warningMessage?.trim()) noteParts.push(data.warningMessage.trim());

    return {
      index,
      cableTag: getDefaultCableTag(index, data?.cableTag),
      sourceLabel: sourceNode?.data?.label || edge.source,
      sourcePortName: sourcePort?.name || srcPortId || 'Output',
      sourceZone: sourceNode?.data?.stageZone || 'FOH Booth',
      targetLabel: targetNode?.data?.label || edge.target,
      targetPortName: targetPort?.name || tgtPortId || 'Input',
      targetZone: targetNode?.data?.stageZone || 'Stage Area',
      cableType,
      cableTypeLabel: cableType.replace(/_/g, ' '),
      signalStandard: getSignalStandardLabel(cableType),
      colorFlag: getWireColorFlag(cableType),
      lengthMeters,
      lengthFeet,
      bandwidthGbps,
      maxBandwidthGbps,
      signalFormat: `${resW}x${resH} @ ${fps}Hz`,
      status,
      statusLabel,
      notes: noteParts.join(' — ') || 'Signal nominal',
      photoCount: data?.photos?.length || 0,
    };
  });
}

export function resolveProjectCableRows(project: RigProject): ResolvedCableRow[] {
  return resolveCableRows(project.nodes, project.edges);
}
