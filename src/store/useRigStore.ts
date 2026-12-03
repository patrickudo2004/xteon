import { create } from 'zustand';
import { Node, Edge, Connection, addEdge, applyNodeChanges, applyEdgeChanges, NodeChange, EdgeChange } from '@xyflow/react';
import {
  AppMode,
  ThemeMode,
  DeviceCategory,
  DeviceType,
  DeviceNodeData,
  CableEdgeData,
  LiveDisplay,
  LiveCamera,
  CameraCategory,
  PortType,
  RigProject,
  BandwidthValidation,
  PortDefinition,
  LEDWallParams,
  AppSettings,
  ShowEventLogEntry,
  EventLogLevel,
  EventLogCategory,
  EventLogInput,
  VirtualDistributionBranch,
  BranchedDownstreamDisplay,
  NetworkAdapterInfo,
  CompanionServerStatus,
  CapturableWindow,
  StageWhisperPayload,
  StageLinkSourceMode,
  StageSplitLayout,
  StageLinkSlot,
  UpsertStageSlotInput,
  VirtualDriverStatus,
  MediaAttachment,
  AppToast,
  CustomHardwareTemplate,
  DiscoveredLanDevice,
} from '../types';
import { INDUSTRY_TEMPLATES } from '../utils/industryTemplates';
import {
  formatExportFilename,
  openTextFileWithNativeDialog,
  saveWithNativeDialog,
} from '../utils/fileExport';

// Helper for classifying cameras into Pro External Ingest, Internal Sensors, or Virtual Software Bridges
export const classifyCameraDevice = (label: string): CameraCategory => {
  const l = label.toLowerCase();

  // 1. Internal Sensors (Laptop CMOS sensors)
  if (
    l.includes('integrated') ||
    l.includes('built-in') ||
    l.includes('builtin') ||
    l.includes('internal') ||
    l.includes('facetime') ||
    l.includes('front camera') ||
    l.includes('user facing') ||
    l.includes('easycamera') ||
    l.includes('chicony') ||
    l.includes('realtek camera') ||
    l.includes('ov5693')
  ) {
    return 'INTERNAL_WEBCAM';
  }

  // 2. Virtual Software Bridges (OBS, Screen capture drivers, etc.)
  if (
    l.includes('obs') ||
    l.includes('screen-capture') ||
    l.includes('screen capture') ||
    l.includes('screencap') ||
    l.includes('virtual') ||
    l.includes('unity') ||
    l.includes('vmix') ||
    l.includes('manycam') ||
    l.includes('splitcam') ||
    l.includes('snap camera')
  ) {
    return 'VIRTUAL_BRIDGE';
  }

  // 3. Pro / External Ingest Sources (Iriun wireless phone cam, HDMI/SDI capture cards, USB cams, NDI)
  return 'EXTERNAL_PRO';
};

// Helper for detecting protocol, vendor, and friendly alias for connected video cameras
export const detectCameraProtocol = (
  label: string
): { portType: PortType; vendor: string; defaultAlias: string } => {
  const l = label.toLowerCase();
  if (l.includes('iriun')) {
    return { portType: 'WIRELESS', vendor: 'Iriun', defaultAlias: 'Iriun 4K Wireless Phone Cam' };
  }
  if (l.includes('droidcam')) {
    return { portType: 'WIRELESS', vendor: 'Dev47Apps', defaultAlias: 'DroidCam Wireless Mobile Cam' };
  }
  if (l.includes('camo')) {
    return { portType: 'WIRELESS', vendor: 'Reincubate', defaultAlias: 'Camo High-Res Mobile Cam' };
  }
  if (l.includes('epoccam')) {
    return { portType: 'WIRELESS', vendor: 'Elgato', defaultAlias: 'EpocCam Wireless Cam' };
  }
  if (l.includes('ndi')) {
    return { portType: 'NDI_GBE', vendor: 'NewTek / NDI', defaultAlias: 'NDI IP Broadcast Video Source' };
  }
  if (l.includes('obs')) {
    return { portType: 'NDI_GBE', vendor: 'OBS Studio', defaultAlias: 'OBS Virtual Studio Feed' };
  }
  if (l.includes('decklink') || l.includes('blackmagic')) {
    return { portType: 'SDI_3G', vendor: 'Blackmagic Design', defaultAlias: 'Blackmagic SDI Studio Camera' };
  }
  if (l.includes('magewell')) {
    return { portType: 'SDI_3G', vendor: 'Magewell', defaultAlias: 'Magewell SDI Capture Stream' };
  }
  if (l.includes('cam link') || l.includes('elgato')) {
    return { portType: 'HDMI_2_0', vendor: 'Elgato', defaultAlias: 'Elgato 4K HDMI Camera Link' };
  }
  if (l.includes('avermedia')) {
    return { portType: 'HDMI_2_0', vendor: 'AVerMedia', defaultAlias: 'AVerMedia Live Gamer Capture' };
  }
  if (l.includes('logitech') || l.includes('brio') || l.includes('c920') || l.includes('c922')) {
    return { portType: 'USB_C_DP', vendor: 'Logitech', defaultAlias: 'Logitech Pro USB Stage Cam' };
  }
  if (l.includes('razer')) {
    return { portType: 'USB_C_DP', vendor: 'Razer', defaultAlias: 'Razer Kiyo Streaming Cam' };
  }
  if (l.includes('integrated') || l.includes('built-in') || l.includes('internal')) {
    return { portType: 'USB_C_DP', vendor: 'Host Workstation', defaultAlias: 'Laptop Integrated Webcam' };
  }
  return { portType: 'USB_C_DP', vendor: 'DirectShow Video', defaultAlias: label || 'External Video Camera' };
};

// Helper for pushing live normalized displays to the local Mobile Companion server
export const pushDisplaysToCompanion = async (displays: LiveDisplay[]) => {
  if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const payload = displays.map((d, idx) => ({
        id: d.id,
        os_index: d.osIndex || idx + 1,
        name: d.name,
        custom_alias: d.customAlias,
        stage_zone: d.stageZone,
        port_type: d.portType,
        width: d.activeResolution.width,
        height: d.activeResolution.height,
        refresh_rate_hz: d.refreshRateHz,
        is_primary: idx === 0 || d.osIndex === 1,
        is_frozen: d.isFrozen || false,
        bounds_x: d.bounds?.x,
        bounds_y: d.bounds?.y,
      }));
      await invoke('sync_mobile_companion_displays', { displays: payload });
    } catch (_) {}
  }
};

// Helper for generating initial port definitions for any device
export const createDefaultPorts = (
  deviceType: DeviceType
): { inputPorts: PortDefinition[]; outputPorts: PortDefinition[]; label: string; customModelName: string; resolution?: { width: number; height: number }; refreshRateHz?: number; category: DeviceCategory } => {
  switch (deviceType) {
    // --- SOURCES ---
    case 'LAPTOP':
      return {
        category: 'SOURCE',
        label: 'Presentation Laptop',
        customModelName: 'MacBook Pro / Dell XPS (FOH)',
        inputPorts: [],
        outputPorts: [
          { id: 'p-out-1', name: 'HDMI 2.0 Out', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-2', name: 'USB-C / DP Out', type: 'USB_C_DP', direction: 'OUTPUT', maxBandwidthGbps: 20.0 },
        ],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };

    case 'MEDIA_SERVER':
      return {
        category: 'SOURCE',
        label: 'FOH Media Server',
        customModelName: 'Custom RTX 4080 Media Server',
        inputPorts: [],
        outputPorts: [
          { id: 'p-out-1', name: 'DP 1.4 Out 1 (Main Wall)', type: 'DP_1_4', direction: 'OUTPUT', maxBandwidthGbps: 32.4 },
          { id: 'p-out-2', name: 'HDMI 2.0 Out 2 (Stage Aux)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-3', name: 'HDMI 2.0 Out 3 (Prompter)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-4', name: 'DP 1.4 Out 4 (Multiview)', type: 'DP_1_4', direction: 'OUTPUT', maxBandwidthGbps: 32.4 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'CAMERA_PTZ':
    case 'CAMERA_SDI':
      return {
        category: 'SOURCE',
        label: deviceType === 'CAMERA_PTZ' ? 'PTZ Robotic Camera' : 'Studio Broadcast Camera',
        customModelName: deviceType === 'CAMERA_PTZ' ? 'Birddog P4K / Panasonic AW-UE150' : 'Sony FX6 / Blackmagic URSA',
        inputPorts: [],
        outputPorts: [
          { id: 'p-out-1', name: '12G-SDI Program', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-2', name: 'HDMI 2.0 Monitor', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-3', name: 'NDI / IP Video', type: 'NDI_GBE', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'PLAYBACK_RECORDER':
      return {
        category: 'SOURCE',
        label: 'HyperDeck Video Recorder',
        customModelName: 'Blackmagic HyperDeck Studio 4K Pro',
        inputPorts: [
          { id: 'p-in-1', name: '12G-SDI In', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-2', name: 'HDMI 2.0 In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: '12G-SDI Playback', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-2', name: 'HDMI 2.0 Playback', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-3', name: '12G-SDI Loop Out', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'WIRELESS_GATEWAY':
      return {
        category: 'SOURCE',
        label: 'Wireless Presentation Gateway',
        customModelName: 'ASUS GlideX / Barco ClickShare CX-50',
        inputPorts: [
          { id: 'p-in-1', name: 'Wi-Fi 6 / Miracast Stream', type: 'WIRELESS', direction: 'INPUT', maxBandwidthGbps: 5.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'HDMI 2.0 Out', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };

    // --- SWITCHERS & MIXERS ---
    case 'SEAMLESS_SWITCHER':
      return {
        category: 'SWITCHER',
        label: 'Seamless Presentation Switcher',
        customModelName: 'Roland V-160HD / Barco S3-4K',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI In 1 (Presenter)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-2', name: 'HDMI In 2 (Backup PC)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-3', name: '12G-SDI In 3 (Cam 1)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-4', name: '12G-SDI In 4 (Cam 2)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'PGM Out (Main Stage)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-2', name: 'AUX 1 (Confidence)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-3', name: 'Multiview Out', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };

    case 'PRODUCTION_SWITCHER':
      return {
        category: 'SWITCHER',
        label: 'Production Vision Switcher',
        customModelName: 'Blackmagic ATEM Constellation 4K',
        inputPorts: [
          { id: 'p-in-1', name: 'SDI In 1 (Host PC)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-2', name: 'SDI In 2 (Cam 1)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-3', name: 'SDI In 3 (Cam 2)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-4', name: 'SDI In 4 (Graphics)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'PGM 1 Out', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-2', name: 'PGM 2 Out', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-3', name: 'AUX 1 Out', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-4', name: 'Multiview Out', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'MATRIX_4X4':
    case 'MATRIX_8X8':
    case 'MATRIX_16X16':
      const matrixSize = deviceType === 'MATRIX_4X4' ? 4 : deviceType === 'MATRIX_8X8' ? 8 : 16;
      return {
        category: 'SWITCHER',
        label: `${matrixSize}x${matrixSize} Matrix Router`,
        customModelName: `Extron DTP CrossPoint ${matrixSize}x${matrixSize} 4K`,
        inputPorts: Array.from({ length: matrixSize }, (_, i) => ({
          id: `p-in-${i + 1}`,
          name: `Input ${i + 1}`,
          type: 'HDMI_2_0',
          direction: 'INPUT',
          maxBandwidthGbps: 18.0,
        })),
        outputPorts: Array.from({ length: matrixSize }, (_, i) => ({
          id: `p-out-${i + 1}`,
          name: `Output ${i + 1}`,
          type: 'HDMI_2_0',
          direction: 'OUTPUT',
          maxBandwidthGbps: 18.0,
        })),
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    // --- DISTRIBUTION & CONVERTERS ---
    case 'SPLITTER_1X2':
    case 'SPLITTER_1X4':
    case 'SPLITTER_1X8':
    case 'SPLITTER_1X16':
      const splitCount = deviceType === 'SPLITTER_1X2' ? 2 : deviceType === 'SPLITTER_1X4' ? 4 : deviceType === 'SPLITTER_1X8' ? 8 : 16;
      return {
        category: 'DISTRIBUTION',
        label: `1x${splitCount} HDMI Distribution Amp`,
        customModelName: `Kramer VM-${splitCount}H2 4K60`,
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI 2.0 In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: Array.from({ length: splitCount }, (_, i) => ({
          id: `p-out-${i + 1}`,
          name: `Out ${i + 1}`,
          type: 'HDMI_2_0',
          direction: 'OUTPUT',
          maxBandwidthGbps: 18.0,
        })),
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'DECIMATOR_MD_HX':
    case 'DECIMATOR_12G_CROSS':
      return {
        category: 'CONVERTER',
        label: deviceType === 'DECIMATOR_12G_CROSS' ? 'Decimator 12G-CROSS Converter' : 'Decimator MD-HX Cross-Converter',
        customModelName: deviceType === 'DECIMATOR_12G_CROSS' ? 'Decimator 12G-CROSS 4K' : 'Decimator MD-HX Miniature Cross Converter',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-2', name: 'SDI In', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'SDI Out (Pair 1)', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-2', name: 'SDI Out (Pair 2)', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-3', name: 'HDMI Out Scaled', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };

    case 'HDBASET_TX':
    case 'HDBASET_RX':
      return {
        category: 'CONVERTER',
        label: deviceType === 'HDBASET_TX' ? 'HDBaseT 4K Transmitter (TX)' : 'HDBaseT 4K Receiver (RX)',
        customModelName: 'Atlona AT-HDR-EX-70C Extender',
        inputPorts: [
          {
            id: 'p-in-1',
            name: deviceType === 'HDBASET_TX' ? 'HDMI 2.0 In' : 'HDBaseT CAT6 In',
            type: deviceType === 'HDBASET_TX' ? 'HDMI_2_0' : 'HDBASET_CAT6',
            direction: 'INPUT',
            maxBandwidthGbps: 18.0,
          },
        ],
        outputPorts: [
          {
            id: 'p-out-1',
            name: deviceType === 'HDBASET_TX' ? 'HDBaseT CAT6 Link' : 'HDMI 2.0 Out',
            type: deviceType === 'HDBASET_TX' ? 'HDBASET_CAT6' : 'HDMI_2_0',
            direction: 'OUTPUT',
            maxBandwidthGbps: 18.0,
          },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'FIBER_TRANSCEIVER':
      return {
        category: 'CONVERTER',
        label: 'Optical Fiber HDMI Transceiver',
        customModelName: 'AJA FiDO 12G Optical Extender',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI / SDI In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Single-Mode Optical Fiber Out', type: 'FIBER_HDMI', direction: 'OUTPUT', maxBandwidthGbps: 32.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'WIRELESS_VIDEO_TX':
      return {
        category: 'CONVERTER',
        label: 'Zero-Delay Wireless TX/RX',
        customModelName: 'Teradek Bolt 4K LT / Hollyland Mars 4K',
        inputPorts: [
          { id: 'p-in-1', name: '12G-SDI / HDMI In', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Wireless 5GHz/6GHz Beam', type: 'WIRELESS', direction: 'OUTPUT', maxBandwidthGbps: 12.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    // --- PROCESSORS & LED CONTROLLERS ---
    case 'NOVASTAR_VX4S':
    case 'NOVASTAR_MCTRL4K':
    case 'NOVASTAR_MX40_PRO':
      const novaPorts = deviceType === 'NOVASTAR_MX40_PRO' ? 20 : deviceType === 'NOVASTAR_MCTRL4K' ? 16 : 4;
      return {
        category: 'PROCESSOR',
        label: deviceType === 'NOVASTAR_MX40_PRO' ? 'NovaStar MX40 Pro COEX' : deviceType === 'NOVASTAR_MCTRL4K' ? 'NovaStar MCTRL4K UHD' : 'NovaStar VX4S All-in-One',
        customModelName: deviceType === 'NOVASTAR_MX40_PRO' ? 'NovaStar MX40 Pro (8K COEX)' : 'NovaStar MCTRL4K UHD Master',
        inputPorts: [
          { id: 'p-in-1', name: 'DP 1.4 Main In', type: 'DP_1_4', direction: 'INPUT', maxBandwidthGbps: 32.4 },
          { id: 'p-in-2', name: 'HDMI 2.0 In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-3', name: '12G-SDI In', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
        ],
        outputPorts: Array.from({ length: novaPorts }, (_, i) => ({
          id: `p-out-${i + 1}`,
          name: `Port ${i + 1} (Gigabit Link)`,
          type: 'HDBASET_CAT6',
          direction: 'OUTPUT',
          maxBandwidthGbps: 1.0,
        })),
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'BROMPTON_S8':
    case 'BROMPTON_SX40':
      const bromptonOutputs = deviceType === 'BROMPTON_SX40' ? 4 : 8;
      return {
        category: 'PROCESSOR',
        label: deviceType === 'BROMPTON_SX40' ? 'Brompton Tessera SX40 4K' : 'Brompton Tessera S8 Processor',
        customModelName: deviceType === 'BROMPTON_SX40' ? 'Brompton Tessera SX40 4K HDR' : 'Brompton Tessera S8',
        inputPorts: [
          { id: 'p-in-1', name: '12G-SDI In', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-2', name: 'HDMI 2.0 In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: Array.from({ length: bromptonOutputs }, (_, i) => ({
          id: `p-out-${i + 1}`,
          name: `10G Optical Trunk ${i + 1}`,
          type: 'FIBER_HDMI',
          direction: 'OUTPUT',
          maxBandwidthGbps: 10.0,
        })),
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'DATAPATH_FX4':
      return {
        category: 'PROCESSOR',
        label: 'Datapath Fx4 Video Wall Scaler',
        customModelName: 'Datapath Fx4-DisplayPort Multi-Display Controller',
        inputPorts: [
          { id: 'p-in-1', name: 'DP 1.2 4K In', type: 'DP_1_4', direction: 'INPUT', maxBandwidthGbps: 21.6 },
          { id: 'p-in-2', name: 'HDMI 1.4 In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 10.2 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Display 1 Out (Quadrant 1)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-2', name: 'Display 2 Out (Quadrant 2)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-3', name: 'Display 3 Out (Quadrant 3)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-4', name: 'Display 4 Out (Quadrant 4)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    // --- SINKS / OUTPUT DISPLAYS ---
    case 'COMMERCIAL_TV':
    case 'FOYER_DISPLAY':
      return {
        category: 'SINK',
        label: deviceType === 'FOYER_DISPLAY' ? 'Foyer / Overflow Display' : 'Commercial Flat Panel TV',
        customModelName: 'Samsung 65" QM65B Pro 4K UHD',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI In 1 (Primary)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-2', name: 'HDMI In 2 (Backup)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-3', name: 'HDMI In 3 (Wireless Cast)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'HDMI eARC / Loop Out', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'CONFIDENCE_MONITOR':
      return {
        category: 'SINK',
        label: 'Downstage Confidence Monitor (DSM)',
        customModelName: 'LG 55" Commercial Teleprompter',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI In 1 (Speaker Notes)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-2', name: '3G-SDI In (Timer)', type: 'SDI_3G', direction: 'INPUT', maxBandwidthGbps: 2.97 },
        ],
        outputPorts: [],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };

    case 'PROJECTOR':
      return {
        category: 'SINK',
        label: 'Venue Laser Projector',
        customModelName: 'Panasonic PT-MZ20K 20,000 Lumen Laser',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI 2.0 In (Main)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-2', name: '12G-SDI In (Direct Feed)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-3', name: 'HDBaseT / DIGITAL LINK In', type: 'HDBASET_CAT6', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'SDI Monitor Loop Out', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
        ],
        resolution: { width: 1920, height: 1200 },
        refreshRateHz: 60,
      };

    case 'LED_WALL':
      return {
        category: 'SINK',
        label: 'Direct-View LED Video Wall',
        customModelName: 'Unilumin Upad IV 2.6mm High-Refresh Wall',
        inputPorts: [
          { id: 'p-in-1', name: 'Trunk Port 1 (Cols 1-4)', type: 'HDBASET_CAT6', direction: 'INPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-in-2', name: 'Trunk Port 2 (Cols 5-8)', type: 'HDBASET_CAT6', direction: 'INPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-in-3', name: 'Trunk Port 3 (Cols 9-12)', type: 'HDBASET_CAT6', direction: 'INPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-in-4', name: 'Trunk Port 4 (Cols 13-16)', type: 'HDBASET_CAT6', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'STUDIO_MULTIVIEW':
      return {
        category: 'SINK',
        label: 'Studio Multiview Wall Monitor',
        customModelName: 'Dell 43" 4K Multi-Client Ultra HD Monitor',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI 1 (Multiview)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-2', name: 'HDMI 2 (PGM Live)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-3', name: 'DP 1 (Teleprompter)', type: 'DP_1_4', direction: 'INPUT', maxBandwidthGbps: 32.4 },
        ],
        outputPorts: [],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'STREAMING_ENCODER':
      return {
        category: 'SINK',
        label: 'Live Streaming Encoder',
        customModelName: 'AJA HELO Plus H.264 Live Streamer',
        inputPorts: [
          { id: 'p-in-1', name: '12G-SDI PGM Feed', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-2', name: 'HDMI 2.0 Feed', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'RTMP / SRT Cloud Output', type: 'NDI_GBE', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
        ],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };

    case 'CAPTURE_CARD_USB':
      return {
        category: 'SOURCE',
        label: 'USB3 / UVC 4K Capture Card',
        customModelName: 'Magewell USB Capture / Elgato Cam Link 4K',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI 2.0 / 3G-SDI In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'USB 3.2 UVC Host Out', type: 'USB_UVC', direction: 'OUTPUT', maxBandwidthGbps: 5.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'CAPTURE_CARD_PCIE':
      return {
        category: 'SOURCE',
        label: 'Multi-Channel SDI Capture Card',
        customModelName: 'Blackmagic DeckLink Quad 2 / Duo 2',
        inputPorts: [
          { id: 'p-in-1', name: 'SDI In 1 (Camera A)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-2', name: 'SDI In 2 (Camera B)', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'SDI Key Out', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-out-2', name: 'SDI Fill Out', type: 'SDI_12G', direction: 'OUTPUT', maxBandwidthGbps: 11.88 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'STAGE_TIMER_DISPLAY':
      return {
        category: 'SINK',
        label: 'Stage Countdown & Cue Monitor',
        customModelName: 'StageLink Wireless / HDMI Timer Display',
        inputPorts: [
          { id: 'p-in-1', name: 'StageLink Wi-Fi Feed', type: 'WIRELESS', direction: 'INPUT', maxBandwidthGbps: 12.0 },
          { id: 'p-in-2', name: 'HDMI 2.0 Backup In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };

    // --- AUDIO & DSP ---
    case 'DIGITAL_MIXER':
      return {
        category: 'AUDIO',
        label: 'FOH Digital Mixing Console',
        customModelName: 'Behringer Wing / Allen & Heath SQ / Yamaha DM7',
        inputPorts: [
          { id: 'p-in-1', name: 'Dante / AES67 Primary', type: 'DANTE_AES67', direction: 'INPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-in-2', name: 'Local XLR In 1-8', type: 'XLR_AUDIO', direction: 'INPUT', maxBandwidthGbps: 0.01 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Main L/R PA Feed (XLR)', type: 'XLR_AUDIO', direction: 'OUTPUT', maxBandwidthGbps: 0.01 },
          { id: 'p-out-2', name: 'Broadcast Matrix (Dante)', type: 'DANTE_AES67', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-out-3', name: 'FOH Control LAN', type: 'ETHERNET_1G', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
        ],
      };

    case 'DANTE_STAGEBOX':
      return {
        category: 'AUDIO',
        label: 'Dante / AES67 Digital Stagebox',
        customModelName: 'Yamaha Rio3224-D2 / Midas DL32 Stagebox',
        inputPorts: [
          { id: 'p-in-1', name: 'Stage Mic / Line In (XLR)', type: 'XLR_AUDIO', direction: 'INPUT', maxBandwidthGbps: 0.01 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Dante Primary (Cat6A)', type: 'DANTE_AES67', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-out-2', name: 'Dante Secondary (Redundant)', type: 'DANTE_AES67', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
        ],
      };

    case 'AUDIO_INTERFACE':
      return {
        category: 'AUDIO',
        label: 'Broadcast Audio Interface',
        customModelName: 'RME Digiface / Focusrite RedNet PCIe/USB',
        inputPorts: [
          { id: 'p-in-1', name: 'Dante / Balanced In', type: 'DANTE_AES67', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'USB-C Host Audio', type: 'USB_UVC', direction: 'OUTPUT', maxBandwidthGbps: 5.0 },
          { id: 'p-out-2', name: 'Monitor L/R Out (XLR)', type: 'XLR_AUDIO', direction: 'OUTPUT', maxBandwidthGbps: 0.01 },
        ],
      };

    case 'PA_DELAY_TOWER':
      return {
        category: 'AUDIO',
        label: 'Active PA / Delay Speaker Stack',
        customModelName: 'L-Acoustics / d&b / QSC Active Line Array',
        inputPorts: [
          { id: 'p-in-1', name: 'XLR Analog Program In', type: 'XLR_AUDIO', direction: 'INPUT', maxBandwidthGbps: 0.01 },
          { id: 'p-in-2', name: 'Dante / AES67 Audio In', type: 'DANTE_AES67', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'XLR Link Thru', type: 'XLR_AUDIO', direction: 'OUTPUT', maxBandwidthGbps: 0.01 },
        ],
      };

    case 'IEM_WIRELESS_RACK':
      return {
        category: 'AUDIO',
        label: 'Wireless RF Mic & IEM Rack',
        customModelName: 'Shure Axient Digital / Sennheiser EW-DX Rack',
        inputPorts: [
          { id: 'p-in-1', name: 'IEM Mix Feed (Dante)', type: 'DANTE_AES67', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'RF Mic Outputs (Dante)', type: 'DANTE_AES67', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-out-2', name: 'Workbench Control LAN', type: 'ETHERNET_1G', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
        ],
      };

    // --- AV-OVER-IP & NETWORKING ---
    case 'AV_NETWORK_SWITCH':
      return {
        category: 'NETWORK',
        label: 'Managed Pro AV Network Switch',
        customModelName: 'Netgear AV Line M4250 / M4300 (IGMP/PoE+)',
        inputPorts: [
          { id: 'p-in-1', name: '10G SFP+ Fiber Uplink', type: 'ETHERNET_10G', direction: 'INPUT', maxBandwidthGbps: 10.0 },
          { id: 'p-in-2', name: '1GbE Control Trunk', type: 'ETHERNET_1G', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Port 1 (NDI VLAN)', type: 'NDI_GBE', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-out-2', name: 'Port 2 (Dante VLAN)', type: 'DANTE_AES67', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-out-3', name: 'Port 3 (Stage Wi-Fi PoE+)', type: 'ETHERNET_1G', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-out-4', name: 'Port 4 (sACN / Art-Net)', type: 'DMX_ARTNET', direction: 'OUTPUT', maxBandwidthGbps: 0.1 },
        ],
      };

    case 'NDI_ENCODER_DECODER':
      return {
        category: 'NETWORK',
        label: 'NDI 4K Bi-Directional Bridge',
        customModelName: 'Kiloview N60 / BirdDog 4K Converter',
        inputPorts: [
          { id: 'p-in-1', name: '12G-SDI / HDMI In', type: 'SDI_12G', direction: 'INPUT', maxBandwidthGbps: 11.88 },
          { id: 'p-in-2', name: 'NDI GbE PoE In', type: 'NDI_GBE', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'NDI GbE Stream Out', type: 'NDI_GBE', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
          { id: 'p-out-2', name: 'Decoded HDMI 2.0 Out', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      };

    case 'STAGE_WIFI_AP':
      return {
        category: 'NETWORK',
        label: 'Dedicated Stage Wi-Fi 6E AP',
        customModelName: 'Ubiquiti UniFi U6 Pro / Dedicated StageLink AP',
        inputPorts: [
          { id: 'p-in-1', name: 'PoE+ 1GbE LAN Uplink', type: 'ETHERNET_1G', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: '5GHz / 6GHz StageLink SSID', type: 'WIRELESS', direction: 'OUTPUT', maxBandwidthGbps: 12.0 },
        ],
      };

    // --- SHOW CONTROL & COMMS ---
    case 'STREAM_DECK_CONTROL':
      return {
        category: 'CONTROL',
        label: 'FOH Show Controller / Companion',
        customModelName: 'Elgato Stream Deck XL + Bitfocus Companion',
        inputPorts: [
          { id: 'p-in-1', name: 'USB-C Host Link', type: 'USB_UVC', direction: 'INPUT', maxBandwidthGbps: 5.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'OSC / Companion LAN', type: 'ETHERNET_1G', direction: 'OUTPUT', maxBandwidthGbps: 1.0 },
        ],
      };

    case 'LIGHTING_CONSOLE':
      return {
        category: 'CONTROL',
        label: 'Lighting Console (DMX / sACN)',
        customModelName: 'grandMA3 / ChamSys MagicQ / Onyx Desk',
        inputPorts: [
          { id: 'p-in-1', name: 'Timecode / OSC Sync LAN', type: 'ETHERNET_1G', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Art-Net / sACN Universe Out', type: 'DMX_ARTNET', direction: 'OUTPUT', maxBandwidthGbps: 0.1 },
        ],
      };

    case 'INTERCOM_BASE':
      return {
        category: 'CONTROL',
        label: 'Production Intercom Base Station',
        customModelName: 'Clear-Com FreeSpeak II / Hollyland Solidcom',
        inputPorts: [
          { id: 'p-in-1', name: 'Program Audio In (XLR)', type: 'XLR_AUDIO', direction: 'INPUT', maxBandwidthGbps: 0.01 },
          { id: 'p-in-2', name: 'Dante Comms Matrix', type: 'DANTE_AES67', direction: 'INPUT', maxBandwidthGbps: 1.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'DECT / RF Beltpack Link', type: 'WIRELESS', direction: 'OUTPUT', maxBandwidthGbps: 12.0 },
        ],
      };

    default:
      return {
        category: 'DISTRIBUTION',
        label: 'Generic AV Device',
        customModelName: 'Standard Pro AV Interface',
        inputPorts: [{ id: 'p-in-1', name: 'HDMI In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 }],
        outputPorts: [{ id: 'p-out-1', name: 'HDMI Out', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 }],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      };
  }
};

// Cable physics validation
export const validateCableSignal = (
  width: number,
  height: number,
  refreshHz: number,
  colorBits: number,
  cableType: PortType,
  lengthM: number
): BandwidthValidation => {
  const pixelClock = width * height * refreshHz;
  const rawBitsPerSec = pixelClock * colorBits * 3 * 1.25;
  const bandwidthGbps = Number((rawBitsPerSec / 1_000_000_000).toFixed(2));

  let maxPortGbps = 18.0;
  let maxDistanceM = 15;

  switch (cableType) {
    case 'HDMI_2_0':
      maxPortGbps = 18.0;
      maxDistanceM = 10;
      break;
    case 'HDMI_2_1':
      maxPortGbps = 48.0;
      maxDistanceM = 5;
      break;
    case 'DP_1_4':
      maxPortGbps = 32.4;
      maxDistanceM = 3;
      break;
    case 'SDI_3G':
      maxPortGbps = 2.97;
      maxDistanceM = 100;
      break;
    case 'SDI_12G':
      maxPortGbps = 11.88;
      maxDistanceM = 70;
      break;
    case 'HDBASET_CAT6':
      maxPortGbps = 18.0;
      maxDistanceM = 100;
      break;
    case 'FIBER_HDMI':
      maxPortGbps = 48.0;
      maxDistanceM = 300;
      break;
    case 'WIRELESS':
      maxPortGbps = 12.0;
      maxDistanceM = 30;
      break;
    case 'USB_UVC':
      maxPortGbps = 5.0;
      maxDistanceM = 5;
      break;
    case 'NDI_GBE':
    case 'DANTE_AES67':
    case 'ETHERNET_1G':
      maxPortGbps = 1.0;
      maxDistanceM = 100;
      break;
    case 'ETHERNET_10G':
      maxPortGbps = 10.0;
      maxDistanceM = 100;
      break;
    case 'XLR_AUDIO':
      maxPortGbps = 0.05;
      maxDistanceM = 100;
      break;
    case 'DMX_ARTNET':
      maxPortGbps = 0.25;
      maxDistanceM = 100;
      break;
    case 'INTERNAL_DISPLAY':
      maxPortGbps = 40.0;
      maxDistanceM = 0.5;
      break;
    default:
      maxPortGbps = 18.0;
      maxDistanceM = 15;
  }

  // Audio, DMX, and 1G/10G control/Dante links do not carry uncompressed video pixel clocks
  const isNonRawVideoLink =
    cableType === 'XLR_AUDIO' ||
    cableType === 'DANTE_AES67' ||
    cableType === 'ETHERNET_1G' ||
    cableType === 'ETHERNET_10G' ||
    cableType === 'DMX_ARTNET' ||
    cableType === 'NDI_GBE';

  const effectiveBw = isNonRawVideoLink
    ? cableType === 'NDI_GBE'
      ? 0.25
      : cableType === 'DANTE_AES67'
      ? 0.1
      : 0.01
    : bandwidthGbps;

  if (effectiveBw > maxPortGbps) {
    return {
      bandwidthGbps: effectiveBw,
      maxPortGbps,
      maxDistanceMeters: maxDistanceM,
      status: 'ERROR_BANDWIDTH',
      message: `Bandwidth saturated: Requires ${effectiveBw} Gbps, but ${cableType.replace(/_/g, ' ')} caps at ${maxPortGbps} Gbps.`,
    };
  }

  if (lengthM > maxDistanceM) {
    return {
      bandwidthGbps: effectiveBw,
      maxPortGbps,
      maxDistanceMeters: maxDistanceM,
      status: 'WARNING_DISTANCE',
      message: `Distance threshold exceeded (${lengthM}m > ${maxDistanceM}m max). Recommend optical fiber or active repeater.`,
    };
  }

  return {
    bandwidthGbps: effectiveBw,
    maxPortGbps,
    maxDistanceMeters: maxDistanceM,
    status: 'VALID',
    message: `Optimal signal lock (${effectiveBw} Gbps / ${maxPortGbps} Gbps max, ${lengthM}m).`,
  };
};

interface RigState {
  appMode: AppMode;
  liveSubView: 'GRID' | 'TOPOLOGY';
  stageSubView: 'DECKS' | 'MAP';
  themeMode: ThemeMode;
  setAppMode: (mode: AppMode) => void;
  setLiveSubView: (sub: 'GRID' | 'TOPOLOGY') => void;
  setStageSubView: (sub: 'DECKS' | 'MAP') => void;
  setThemeMode: (theme: ThemeMode) => void;

  // Plan Canvas Inline Photo Display & Global Lightbox
  showCanvasPhotos: boolean;
  setShowCanvasPhotos: (show: boolean) => void;
  toggleShowCanvasPhotos: () => void;
  activeLightboxPhoto: MediaAttachment | null;
  setActiveLightboxPhoto: (photo: MediaAttachment | null) => void;

  // Global App Notifications / Save Toasts
  toasts: AppToast[];
  showToast: (toast: Omit<AppToast, 'id'>, durationMs?: number) => void;
  dismissToast: (id: string) => void;

  // Planner Graph state (Blank by default)
  nodes: Node<DeviceNodeData>[];
  edges: Edge<CableEdgeData>[];
  selectedElement: { type: 'node' | 'edge'; id: string } | null;
  createNewPlan: () => void;
  loadSampleRig: () => void;

  onNodesChange: (changes: NodeChange<Node<DeviceNodeData>>[]) => void;
  onEdgesChange: (changes: EdgeChange<Edge<CableEdgeData>>[]) => void;
  onConnect: (connection: Connection) => void;
  addDeviceNode: (type: DeviceType, pos?: { x: number; y: number }) => void;
  updateNodeData: (id: string, partial: Partial<DeviceNodeData>) => void;
  updateEdgeData: (id: string, partial: Partial<CableEdgeData>) => void;
  removeElement: (type: 'node' | 'edge', id: string) => void;
  selectElement: (type: 'node' | 'edge' | null, id: string | null) => void;

  // Dynamic Port Management
  addInputPort: (nodeId: string, port: Partial<PortDefinition>) => void;
  removeInputPort: (nodeId: string, portId: string) => void;
  addOutputPort: (nodeId: string, port: Partial<PortDefinition>) => void;
  removeOutputPort: (nodeId: string, portId: string) => void;
  setSplitterMultiplier: (nodeId: string, count: number) => void;
  setMatrixDimensions: (nodeId: string, inCount: number, outCount: number) => void;
  setTVInputCount: (nodeId: string, count: number) => void;

  // Dynamic Pathway Management
  updateEdgeCableType: (edgeId: string, cableType: PortType) => void;
  updateEdgeLength: (edgeId: string, lengthMeters: number) => void;

  // Site Reference Photo Attachments (Nodes & Cable Pathways)
  addNodePhoto: (nodeId: string, photo: MediaAttachment) => void;
  removeNodePhoto: (nodeId: string, photoId: string) => void;
  updateNodePhotoCaption: (nodeId: string, photoId: string, caption: string) => void;
  addEdgePhoto: (edgeId: string, photo: MediaAttachment) => void;
  removeEdgePhoto: (edgeId: string, photoId: string) => void;
  updateEdgePhotoCaption: (edgeId: string, photoId: string, caption: string) => void;

  // Custom Venue Hardware Library
  customHardwareTemplates: CustomHardwareTemplate[];
  saveCustomHardwareTemplate: (tpl: Omit<CustomHardwareTemplate, 'id' | 'createdAt'>) => CustomHardwareTemplate;
  deleteCustomHardwareTemplate: (id: string) => void;
  addCustomDeviceNode: (templateId: string, pos?: { x: number; y: number }) => void;

  // LAN mDNS / Pro AV Network Auto-Discovery (NDI, Dante, AirPlay, OSC, Companion, PJLink)
  discoveredLanDevices: DiscoveredLanDevice[];
  isScanningLan: boolean;
  scanLanDevices: () => Promise<void>;

  // Live Map Selection & Alias Management
  selectedLiveElement: { type: 'node' | 'edge'; id: string } | null;
  selectLiveElement: (type: 'node' | 'edge' | null, id: string | null) => void;
  resetDisplayToDefault: (displayId: string) => void;
  resetAllDisplaysToDefault: () => void;
  resetCameraToDefault: (cameraId: string) => void;

  // Live Hardware & Convergence state
  liveDisplays: LiveDisplay[];
  liveCameras: LiveCamera[];
  activeFlashingDisplayId: string | null;
  activeTestPattern: string | null;
  activeTestDisplayId: string | null;
  reconciliationModalOpen: boolean;
  mobileModalOpen: boolean;
  audioConsentOpen: boolean;
  audioMonitoringAllowed: boolean;
  isLiveAudioActive: boolean;
  showCursorInPreviews: boolean;

  flashDisplay: (displayId: string) => void;
  setTestPattern: (displayId: string | null, pattern: string | null) => void;
  toggleDisplayFreeze: (displayId: string) => void;
  toggleLiveFeed: (displayId: string) => void;
  setAllLiveFeeds: (enabled: boolean) => void;
  updateDisplayAlias: (displayId: string, alias: string) => void;
  updateDisplayStageZone: (displayId: string, zone: string) => void;

  // Live Camera Controls & Ingest Management
  showHiddenCameras: boolean;
  cameraIngestModalOpen: boolean;
  setShowHiddenCameras: (show: boolean) => void;
  setCameraIngestModalOpen: (open: boolean) => void;
  refreshLiveCameras: () => Promise<void>;
  toggleCameraLiveFeed: (cameraId: string) => void;
  toggleCameraFreeze: (cameraId: string) => void;
  updateCameraAlias: (cameraId: string, alias: string) => void;
  updateCameraStageZone: (cameraId: string, zone: string) => void;
  toggleHideCamera: (cameraId: string) => void;
  toggleMuteCamera: (cameraId: string) => void;
  unhideAllCameras: () => void;
  engageAllProCameras: () => void;
  disengageAllCameras: () => void;
  setCameraCategory: (cameraId: string, category: CameraCategory) => void;

  setReconciliationModalOpen: (open: boolean) => void;
  setMobileModalOpen: (open: boolean) => void;
  setAudioConsentOpen: (open: boolean) => void;
  setAudioMonitoringAllowed: (allowed: boolean) => void;
  startSystemAudioCapture: () => Promise<void>;
  stopSystemAudioCapture: () => void;
  setShowCursorInPreviews: (show: boolean) => void;
  refreshLiveDisplays: () => Promise<void>;
  pollLiveThumbnails: () => Promise<void>;

  testPatternModalOpen: boolean;
  setTestPatternModalOpen: (open: boolean) => void;
  openTestPatternModal: (displayId: string) => void;

  // Panel Dock States (Collapsible & Detachable)
  paletteDockState: 'DOCKED' | 'COLLAPSED' | 'DETACHED';
  setPaletteDockState: (state: 'DOCKED' | 'COLLAPSED' | 'DETACHED') => void;
  inspectorDockState: 'DOCKED' | 'COLLAPSED' | 'DETACHED';
  setInspectorDockState: (state: 'DOCKED' | 'COLLAPSED' | 'DETACHED') => void;
  liveMapInspectorDockState: 'DOCKED' | 'COLLAPSED' | 'DETACHED';
  setLiveMapInspectorDockState: (state: 'DOCKED' | 'COLLAPSED' | 'DETACHED') => void;

  // Project Metadata & File Management
  projectName: string;
  projectVenue: string;
  projectAuthor: string;
  currentFilePath: string | null;
  isDirty: boolean;
  recentProjects: Array<{ name: string; date: string; nodeCount: number; data?: string; filePath?: string }>;
  setProjectName: (name: string) => void;
  setProjectVenue: (venue: string) => void;
  setProjectAuthor: (author: string) => void;
  addRecentProject: (name: string, dataStr: string, filePath?: string) => void;
  openRecentProject: (idx: number) => Promise<void>;
  savePlanToFile: (forceSaveAs?: boolean) => Promise<void>;
  loadPlanFromFile: () => Promise<void>;
  loadTemplate: (templateId: string) => void;
  forkLiveRigToPlanner: () => void;

  // Live Map Resizable Sidebar
  liveMapRightWidth: number;
  setLiveMapRightWidth: (w: number) => void;

  // Project Import/Export
  exportProject: () => RigProject;
  importProject: (proj: RigProject) => void;

  // Centralized Preferences & Settings
  appSettings: AppSettings;
  updateSettings: (partial: Partial<AppSettings>) => void;
  settingsModalOpen: boolean;
  setSettingsModalOpen: (open: boolean) => void;

  // Show Event Blackbox Flight Recorder
  eventLogs: ShowEventLogEntry[];
  addEventLog: (entry: EventLogInput) => void;
  clearEventLogs: () => void;
  eventLogDrawerOpen: boolean;
  setEventLogDrawerOpen: (open: boolean) => void;

  // Audio Route Guard Toast
  audioNotification: { show: boolean; deviceName: string } | null;
  dismissAudioNotification: () => void;

  // Smart TV Pre-Flight Guide Modal
  smartTvGuideModalOpen: boolean;
  setSmartTvGuideModalOpen: (open: boolean) => void;

  // Audio Delay Calculator Modal
  audioDelayModalOpen: boolean;
  setAudioDelayModalOpen: (open: boolean) => void;

  // Printable Blueprint Schematic Modal
  printableBlueprintModalOpen: boolean;
  setPrintableBlueprintModalOpen: (open: boolean) => void;

  // Live Map Virtual Distribution Branching (Splitters & Extenders)
  distributionBranches: Record<string, VirtualDistributionBranch>;
  branchModalOpen: boolean;
  activeBranchDisplayId: string | null;
  openBranchModal: (displayId: string) => void;
  setBranchModalOpen: (open: boolean) => void;
  setDistributionBranch: (branch: VirtualDistributionBranch) => void;
  removeDistributionBranch: (parentDisplayId: string) => void;

  // Privacy & Presentation Shields
  isMirroringDetected: boolean;
  dismissMirroringAlert: () => void;
  presentationKeepAwake: boolean;
  toggleKeepAwake: () => void;

  // Wireless StageLink & OS Window Director
  osWindows: CapturableWindow[];
  stageLinkSlots: StageLinkSlot[];
  companionStatus: CompanionServerStatus | null;
  stageLinkModalOpen: boolean;
  editingStageSlotId: string | null;
  qrStageSlotId: string | null;
  stagePairModalOpen: boolean;
  stagePairSlotId: string | null;

  openStageLinkModal: (slotId?: string | null) => void;
  closeStageLinkModal: () => void;
  openQrForStageSlot: (slotId: string | null) => void;
  setStagePairModalOpen: (open: boolean) => void;
  closeStagePairModal: () => void;

  refreshOsWindows: () => Promise<void>;
  routeOsWindow: (
    hwndId: string,
    targetDisplayId: string,
    borderlessFullscreen?: boolean,
    pinToStage?: boolean
  ) => Promise<boolean>;
  unrouteOsWindow: (hwnd: string) => Promise<boolean>;
  setOsWindowPinned: (hwnd: string, pinned: boolean) => Promise<boolean>;
  restoreOsWindowBehind: (hwnd: string) => Promise<boolean>;
  recallStrayOsWindows: () => Promise<number>;

  refreshCompanionStatus: () => Promise<void>;
  configureCompanionSecurity: (pinLockEnabled: boolean, customPin?: string) => Promise<void>;
  refreshStageLinkSlots: (includePreviews?: boolean) => Promise<void>;
  upsertStageLinkSlot: (input: UpsertStageSlotInput) => Promise<StageLinkSlot | null>;
  deleteStageLinkSlot: (slotId: string) => Promise<void>;
  setStageLinkSlotFreeze: (slotId: string, frozen: boolean) => Promise<void>;
  setStageLinkSlotBlackout: (slotId: string, blackout: boolean) => Promise<void>;
  flashStageLinkSlot: (slotId: string) => Promise<void>;
  sendStageLinkWhisper: (
    slotId: string,
    text: string,
    tone: 'INFO' | 'WARN' | 'CRITICAL',
    durationSecs?: number
  ) => Promise<void>;
  clearStageLinkWhisper: (slotId: string) => Promise<void>;
  broadcastStageLinkWhisper: (
    text: string,
    tone: 'INFO' | 'WARN' | 'CRITICAL',
    durationSecs?: number
  ) => Promise<void>;
  clearAllStageLinkWhispers: () => Promise<void>;
  triggerOsDisplayExtend: () => Promise<string>;
  openOsDisplaySettings: () => Promise<string>;
  getWindowThumbnails: (hwndIds: string[]) => Promise<Record<string, string>>;
  setHostSleepInhibit: (inhibit: boolean) => Promise<boolean>;
  stopStageLinkStream: (slotId?: string) => Promise<void>;
  spawnVirtualExtendedDisplay: (width?: number, height?: number) => Promise<boolean>;
  closeVirtualExtendedDisplay: () => Promise<boolean>;
  virtualDriverStatus: VirtualDriverStatus | null;
  isVirtualDriverBusy: boolean;
  refreshVirtualDriverStatus: () => Promise<VirtualDriverStatus | null>;
  installVirtualDisplayDriver: () => Promise<string>;
  toggleVirtualDisplay: (enable: boolean) => Promise<string>;
  uninstallVirtualDisplayDriver: () => Promise<string>;
}

let isCapturingInProgress = false;
let wasapiAudioInterval: any = null;

// Helper to compute live convergence matching across planned sink nodes
const computeConvergence = (nodes: Node<DeviceNodeData>[], liveDisplays: LiveDisplay[]): Node<DeviceNodeData>[] => {
  const sinks = nodes.filter((n) => n.data.category === 'SINK');
  let displayIndex = 0;

  return nodes.map((node) => {
    if (node.data.category !== 'SINK') return node;

    // Match with available real display sequentially or by alias
    const matchedDisp = liveDisplays[displayIndex];
    if (matchedDisp) {
      displayIndex++;
      const isResMatch = !node.data.resolution || (node.data.resolution.width === matchedDisp.activeResolution.width);
      return {
        ...node,
        data: {
          ...node.data,
          matchedLiveDisplayId: matchedDisp.id,
          convergenceStatus: isResMatch ? 'MATCHED' : 'MISMATCH_RES',
        },
      };
    } else {
      return {
        ...node,
        data: {
          ...node.data,
          matchedLiveDisplayId: undefined,
          convergenceStatus: 'UNLINKED',
        },
      };
    }
  });
};

const DEFAULT_APP_SETTINGS: AppSettings = {
  audioGuardEnabled: false,
  audioGuardMode: 'NOTIFY',
  antiDimmingHeartbeatEnabled: false,
  windowGuardianEnabled: true,
  broadcastTelemetryWarnings: true,
  alertOnDisplayMirroring: true,
  previewFps: 20,
  protectInternalCameras: true,
  presentationKeepAwake: false,
  companionPort: 8765,
  companionPin: '',
  companionPinLockEnabled: true,
  oscEnabled: true,
  oscPort: 8000,
  propresenterSyncEnabled: false,
  propresenterHost: '127.0.0.1',
  propresenterPort: 1025,
  obsWebSocketEnabled: false,
};

const getSavedAppSettings = (): AppSettings => {
  try {
    const raw = localStorage.getItem('xteon_app_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.companionPin === '842-190') {
        parsed.companionPin = '';
      }
      return { ...DEFAULT_APP_SETTINGS, ...parsed };
    }
  } catch {}
  return DEFAULT_APP_SETTINGS;
};

export const useRigStore = create<RigState>((set, get) => ({
  appMode: 'PLANNER',
  liveSubView: 'GRID',
  stageSubView: 'DECKS',
  themeMode: (() => {
    try {
      const saved = localStorage.getItem('xteon_theme_mode') as ThemeMode | null;
      if (saved && ['DARK_FOH', 'PURE_BLACK', 'DAYLIGHT', 'BROADCAST'].includes(saved)) {
        return saved;
      }
    } catch {}
    return 'DARK_FOH';
  })(),
  setAppMode: (mode) => {
    if (mode === 'LIVE_MAP') {
      set({ appMode: 'LIVE', liveSubView: 'TOPOLOGY' });
    } else {
      set({ appMode: mode });
    }
  },
  setLiveSubView: (sub) => set({ liveSubView: sub, appMode: 'LIVE' }),
  setStageSubView: (sub) => set({ stageSubView: sub, appMode: 'STAGE_DISPLAYS' }),
  setThemeMode: (theme) => {
    set({ themeMode: theme });
    try {
      localStorage.setItem('xteon_theme_mode', theme);
    } catch {}
  },

  // Plan Canvas Inline Photo Display & Global Lightbox
  showCanvasPhotos: false,
  setShowCanvasPhotos: (show) => set({ showCanvasPhotos: show }),
  toggleShowCanvasPhotos: () => set({ showCanvasPhotos: !get().showCanvasPhotos }),
  activeLightboxPhoto: null,
  setActiveLightboxPhoto: (photo) => set({ activeLightboxPhoto: photo }),

  // Custom Venue Hardware Templates (Persisted in localStorage with schema validation)
  customHardwareTemplates: (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('xteon_custom_hardware') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })(),
  saveCustomHardwareTemplate: (tpl) => {
    const entry: CustomHardwareTemplate = {
      ...tpl,
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    const next = [entry, ...get().customHardwareTemplates];
    set({ customHardwareTemplates: next });
    try {
      localStorage.setItem('xteon_custom_hardware', JSON.stringify(next));
    } catch {}
    return entry;
  },
  deleteCustomHardwareTemplate: (id) => {
    const next = get().customHardwareTemplates.filter((t) => t.id !== id);
    set({ customHardwareTemplates: next });
    try {
      localStorage.setItem('xteon_custom_hardware', JSON.stringify(next));
    } catch {}
  },
  addCustomDeviceNode: (templateId, pos) => {
    const tpl = get().customHardwareTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    const count = get().nodes.length;
    const newId = `node-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newNode: Node<DeviceNodeData> = {
      id: newId,
      type: 'deviceNode',
      position: pos || { x: 180 + (count % 4) * 340, y: 120 + Math.floor(count / 4) * 260 },
      data: {
        id: newId,
        category: tpl.category,
        deviceType: 'CUSTOM_GEAR',
        label: tpl.label,
        customModelName: tpl.customModelName,
        stageZone: 'FOH Control Booth',
        notes: tpl.desc,
        inputPorts: tpl.inputPorts.map((p) => ({ ...p })),
        outputPorts: tpl.outputPorts.map((p) => ({ ...p })),
      },
    };
    set({
      nodes: [...get().nodes, newNode],
      selectedElement: { type: 'node', id: newId },
      isDirty: true,
    });
  },

  // LAN mDNS / Pro AV Network Auto-Discovery
  discoveredLanDevices: [],
  isScanningLan: false,
  scanLanDevices: async () => {
    set({ isScanningLan: true });
    try {
      if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
        const { invoke } = await import('@tauri-apps/api/core');
        const found = await invoke<DiscoveredLanDevice[]>('discover_lan_av_devices');
        if (Array.isArray(found)) {
          set({ discoveredLanDevices: found });
        }
      }
    } catch (err) {
      console.warn('LAN mDNS scan unavailable:', err);
    } finally {
      set({ isScanningLan: false });
    }
  },

  // Global Toasts
  toasts: [],
  showToast: (toast, durationMs = 5200) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const entry: AppToast = { id, ...toast };
    set({ toasts: [...get().toasts.slice(-3), entry] });
    if (durationMs > 0) {
      setTimeout(() => {
        get().dismissToast(id);
      }, durationMs);
    }
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  // Project Metadata & File State
  projectName: 'Untitled_Rig_Plan',
  projectVenue: 'Main Venue',
  projectAuthor: 'Technical Director',
  currentFilePath: null,
  isDirty: false,
  recentProjects: (() => {
    try {
      return JSON.parse(localStorage.getItem('xteon_recent_projects') || '[]');
    } catch {
      return [];
    }
  })(),
  liveMapRightWidth: 340,
  setLiveMapRightWidth: (w) => set({ liveMapRightWidth: w }),

  // Panel Dock States (Collapsible & Detachable)
  paletteDockState: 'DOCKED',
  setPaletteDockState: (st) => set({ paletteDockState: st }),
  inspectorDockState: 'DOCKED',
  setInspectorDockState: (st) => set({ inspectorDockState: st }),
  liveMapInspectorDockState: 'DOCKED',
  setLiveMapInspectorDockState: (st) => set({ liveMapInspectorDockState: st }),

  testPatternModalOpen: false,
  setTestPatternModalOpen: (open) => set({ testPatternModalOpen: open }),
  openTestPatternModal: (displayId) => set({ activeTestDisplayId: displayId, testPatternModalOpen: true }),

  // Settings & Preferences
  appSettings: getSavedAppSettings(),
  updateSettings: (partial) => {
    const updated = { ...get().appSettings, ...partial };
    set({ appSettings: updated, presentationKeepAwake: updated.presentationKeepAwake });
    try {
      localStorage.setItem('xteon_app_settings', JSON.stringify(updated));
    } catch {}
    get().addEventLog({
      category: 'SYSTEM',
      level: 'INFO',
      severity: 'INFO',
      message: 'User updated application preferences',
    });
  },
  settingsModalOpen: false,
  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),

  // Show Event Blackbox Flight Recorder
  eventLogs: [
    {
      id: 'log-init',
      timestamp: new Date().toISOString(),
      category: 'SYSTEM',
      level: 'INFO',
      severity: 'INFO',
      message: 'Xteon Mission Control initialized. Hardware telemetry active.',
    },
  ],
  addEventLog: (entry) => {
    const rawLevel = (entry as any).level || (entry as any).severity;
    const level: EventLogLevel = rawLevel === 'CRITICAL' || rawLevel === 'ERROR' ? 'CRITICAL' : rawLevel === 'WARN' ? 'WARN' : 'INFO';
    const newEntry: ShowEventLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      category: entry.category,
      level,
      severity: (entry as any).severity || (level === 'CRITICAL' ? 'ERROR' : level),
      message: entry.message,
      details: entry.details,
    };
    set({ eventLogs: [newEntry, ...get().eventLogs].slice(0, 200) });
  },
  clearEventLogs: () => set({ eventLogs: [] }),
  eventLogDrawerOpen: false,
  setEventLogDrawerOpen: (open) => set({ eventLogDrawerOpen: open }),

  // Audio Route Guard Toast
  audioNotification: null,
  dismissAudioNotification: () => set({ audioNotification: null }),

  // Smart TV Pre-Flight Guide Modal
  smartTvGuideModalOpen: false,
  setSmartTvGuideModalOpen: (open) => set({ smartTvGuideModalOpen: open }),

  // Audio Delay Calculator Modal
  audioDelayModalOpen: false,
  setAudioDelayModalOpen: (open) => set({ audioDelayModalOpen: open }),

  // Printable Blueprint Schematic Modal
  printableBlueprintModalOpen: false,
  setPrintableBlueprintModalOpen: (open) => set({ printableBlueprintModalOpen: open }),

  // Live Map Virtual Distribution Branching (Splitters & Extenders)
  distributionBranches: (() => {
    try {
      return JSON.parse(localStorage.getItem('xteon_distribution_branches') || '{}');
    } catch {
      return {};
    }
  })(),
  branchModalOpen: false,
  activeBranchDisplayId: null,
  openBranchModal: (displayId) => set({ activeBranchDisplayId: displayId, branchModalOpen: true }),
  setBranchModalOpen: (open) => set({ branchModalOpen: open }),
  setDistributionBranch: (branch) => {
    const current = { ...get().distributionBranches, [branch.parentDisplayId]: branch };
    set({ distributionBranches: current });
    try {
      localStorage.setItem('xteon_distribution_branches', JSON.stringify(current));
    } catch {}
    get().addEventLog({
      category: 'DISPLAY',
      level: 'INFO',
      severity: 'INFO',
      message: `Added virtual distribution: ${branch.splitterModel} with ${branch.downstreamDisplays.length} outputs.`,
    });
  },
  removeDistributionBranch: (parentDisplayId) => {
    const current = { ...get().distributionBranches };
    delete current[parentDisplayId];
    set({ distributionBranches: current });
    try {
      localStorage.setItem('xteon_distribution_branches', JSON.stringify(current));
    } catch {}
    get().addEventLog({
      category: 'DISPLAY',
      level: 'INFO',
      severity: 'INFO',
      message: `Removed virtual distribution on display ${parentDisplayId}`,
    });
  },

  // Privacy & Presentation Shields
  isMirroringDetected: false,
  dismissMirroringAlert: () => set({ isMirroringDetected: false }),
  presentationKeepAwake: getSavedAppSettings().presentationKeepAwake,
  toggleKeepAwake: () => {
    const next = !get().presentationKeepAwake;
    get().updateSettings({ presentationKeepAwake: next });
    get().addEventLog({
      category: 'SYSTEM',
      level: next ? 'INFO' : 'WARN',
      severity: next ? 'INFO' : 'WARN',
      message: next ? 'Keep-Awake Presentation Shield engaged' : 'Keep-Awake Presentation Shield disengaged',
    });
  },


  setProjectName: (name) => set({ projectName: name, isDirty: true }),
  setProjectVenue: (venue) => set({ projectVenue: venue, isDirty: true }),
  setProjectAuthor: (author) => set({ projectAuthor: author, isDirty: true }),

  addRecentProject: (name, dataStr, filePath) => {
    try {
      const parsed = JSON.parse(dataStr);
      const nodeCount = parsed.nodes?.length || 0;
      // Avoid blowing past 5MB localStorage quota when projects include site photos
      let cachedData: string | undefined = dataStr;
      if (dataStr.length > 350_000) {
        if (filePath) {
          cachedData = undefined; // Desktop opens directly from filePath
        } else {
          // Strip photo dataUrls only in localStorage cache fallback
          const lite = {
            ...parsed,
            nodes: (parsed.nodes || []).map((n: any) => ({
              ...n,
              data: n.data ? { ...n.data, photos: [] } : n.data,
            })),
            edges: (parsed.edges || []).map((e: any) => ({
              ...e,
              data: e.data ? { ...e.data, photos: [] } : e.data,
            })),
          };
          cachedData = JSON.stringify(lite);
        }
      }
      const recent = [
        { name, date: new Date().toLocaleDateString(), nodeCount, data: cachedData, filePath },
        ...get().recentProjects.filter((p) => p.name !== name),
      ].slice(0, 6);
      try {
        localStorage.setItem('xteon_recent_projects', JSON.stringify(recent));
      } catch {
        // Fallback: store metadata/path only if storage is tight
        const metaOnly = recent.map(({ data: _omit, ...rest }) => rest);
        try {
          localStorage.setItem('xteon_recent_projects', JSON.stringify(metaOnly));
        } catch {}
      }
      set({ recentProjects: recent });
    } catch (e) {}
  },

  openRecentProject: async (idx) => {
    const entry = get().recentProjects[idx];
    if (!entry) return;
    try {
      let jsonStr = entry.data;
      if (entry.filePath && typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          jsonStr = await invoke<string>('read_file_text', { path: entry.filePath });
        } catch {
          // Fall back to cached JSON if file was moved
        }
      }
      if (!jsonStr) {
        get().showToast({
          title: 'Project file moved or unavailable',
          message: entry.filePath || 'Use Open Plan to locate the .xteon file.',
          tone: 'WARN',
        });
        return;
      }
      const parsed = JSON.parse(jsonStr);
      get().importProject(parsed);
      set({
        projectName: parsed.meta?.projectName || entry.name,
        projectVenue: parsed.meta?.venue || 'Main Venue',
        projectAuthor: parsed.meta?.author || 'Technical Director',
        currentFilePath: entry.filePath || null,
        isDirty: false,
      });
      get().showToast({
        title: `Opened "${parsed.meta?.projectName || entry.name}"`,
        message: entry.filePath || `${parsed.nodes?.length || 0} devices loaded`,
        tone: 'INFO',
      });
    } catch {
      get().showToast({
        title: 'Could not open recent project',
        message: 'The saved project data may be corrupted.',
        tone: 'ERROR',
      });
    }
  },

  // Pure Blank Canvas by default
  nodes: [],
  edges: [],
  selectedElement: null,
  selectedLiveElement: null,

  selectLiveElement: (type, id) => {
    if (!type || !id) {
      set({ selectedLiveElement: null });
    } else {
      set({ selectedLiveElement: { type, id } });
    }
  },

  resetDisplayToDefault: (displayId) => {
    set({
      liveDisplays: get().liveDisplays.map((disp) => {
        if (disp.id === displayId) {
          return {
            ...disp,
            customAlias: disp.name,
            stageZone: disp.osIndex === 1 ? 'FOH Booth' : 'Stage Area',
          };
        }
        return disp;
      }),
    });
  },

  resetAllDisplaysToDefault: () => {
    set({
      liveDisplays: get().liveDisplays.map((disp) => ({
        ...disp,
        customAlias: disp.name,
        stageZone: disp.osIndex === 1 ? 'FOH Booth' : 'Stage Area',
      })),
    });
  },

  createNewPlan: () => {
    set({
      nodes: [],
      edges: [],
      selectedElement: null,
      projectName: 'Untitled_Rig_Plan',
      currentFilePath: null,
      isDirty: false,
    });
  },

  loadTemplate: (templateId) => {
    const t = INDUSTRY_TEMPLATES.find((item) => item.id === templateId);
    if (t) {
      get().importProject(t.project);
      set({
        projectName: t.project.meta.projectName,
        projectVenue: t.project.meta.venue || 'Main Venue',
        projectAuthor: t.project.meta.author || 'Xteon Pro AV',
        currentFilePath: null,
        isDirty: true,
      });
      get().addRecentProject(t.project.meta.projectName, JSON.stringify(t.project));
    }
  },

  savePlanToFile: async (forceSaveAs = false) => {
    const proj = get().exportProject();
    const jsonStr = JSON.stringify(proj, null, 2);
    const defaultName = formatExportFilename(get().projectName || 'Xteon_Rig_Plan', '', 'xteon', false);

    const res = await saveWithNativeDialog({
      defaultFileName: defaultName,
      dialogTitle: forceSaveAs ? 'Save Xteon Rig Plan As...' : 'Save Xteon Rig Plan',
      filters: [
        { name: 'Xteon Rig Project', extensions: ['xteon'] },
        { name: 'JSON File', extensions: ['json'] },
      ],
      content: jsonStr,
      mimeType: 'application/json',
      existingPath: get().currentFilePath,
      forceDialog: forceSaveAs || !get().currentFilePath,
    });

    if (res.cancelled) return;

    if (res.saved) {
      const savedBaseName = res.fileName.replace(/\.(xteon|json)$/i, '') || get().projectName;
      set({
        currentFilePath: res.path || get().currentFilePath,
        isDirty: false,
      });
      get().addRecentProject(get().projectName || savedBaseName, jsonStr, res.path);
      get().showToast({
        title: `Saved "${res.fileName}"`,
        message: res.path || 'Project saved to Downloads folder',
        tone: 'SUCCESS',
        filePath: res.path,
      });
    } else if (res.error) {
      get().showToast({
        title: 'Save failed',
        message: res.error,
        tone: 'ERROR',
      });
    }
  },

  loadPlanFromFile: async () => {
    const res = await openTextFileWithNativeDialog(
      [
        { name: 'Xteon Rig Project', extensions: ['xteon', 'json'] },
      ],
      '.xteon,.json',
      'Open Xteon Rig Plan'
    );

    if (res.cancelled || !res.opened || !res.content) return;

    try {
      const parsed = JSON.parse(res.content);
      get().importProject(parsed);
      const safeName = (res.fileName || 'Rig_Plan').replace(/\.(xteon|json)$/i, '');
      const resolvedName = parsed.meta?.projectName || parsed.name || safeName;
      set({
        projectName: resolvedName,
        projectVenue: parsed.meta?.venue || parsed.venue || 'Main Venue',
        projectAuthor: parsed.meta?.author || parsed.author || 'Technical Director',
        currentFilePath: res.path || null,
        isDirty: false,
      });
      get().addRecentProject(resolvedName, res.content, res.path);
      get().showToast({
        title: `Opened "${resolvedName}"`,
        message: res.path || `${parsed.nodes?.length || 0} devices restored`,
        tone: 'SUCCESS',
        filePath: res.path,
      });
    } catch {
      get().showToast({
        title: 'Invalid .xteon file format',
        message: 'Could not parse selected rig project file.',
        tone: 'ERROR',
      });
    }
  },

  forkLiveRigToPlanner: () => {
    const displays = get().liveDisplays;
    const cameras = get().liveCameras.filter((c) => !c.isHidden);

    if ((!displays || displays.length === 0) && (!cameras || cameras.length === 0) && get().stageLinkSlots.length === 0) {
      alert('No live displays or active cameras detected to fork.');
      return;
    }

    const hostDisplay = displays.find((d) => d.customAlias.includes('Primary') || d.customAlias.includes('Host') || d.portType === 'INTERNAL_DISPLAY' || d.osIndex === 1) || displays[0] || {
      id: 'disp-host-default',
      osIndex: 1,
      name: 'Host Laptop Built-in Display',
      customAlias: 'Host Laptop (Built-in Screen / eDP)',
      stageZone: 'FOH Control Booth',
      portType: 'INTERNAL_DISPLAY' as PortType,
      vendor: 'Host PC',
      model: 'Primary Display',
      serial: 'HOST-01',
      activeResolution: { width: 1920, height: 1080 },
      nativeResolution: { width: 1920, height: 1080 },
      refreshRateHz: 60,
    };

    const externalDisplays = displays.filter((d) => d.id !== hostDisplay.id);

    // Build Host Workstation Node with input ports for CAMERAS and output ports for EXTERNAL SCREENS
    const hostInputPorts: PortDefinition[] = cameras.map((cam, idx) => ({
      id: `host-in-cam-${cam.id}`,
      name: `Capture In ${idx + 1} (${cam.customAlias || cam.name})`,
      type: cam.portType,
      direction: 'INPUT',
      maxBandwidthGbps: cam.portType === 'SDI_12G' ? 12.0 : cam.portType === 'HDMI_2_0' ? 18.0 : 10.0,
    }));

    const stageSlots = get().stageLinkSlots;
    const hostOutputPorts: PortDefinition[] = [
      ...externalDisplays.map((disp, idx) => ({
        id: `host-out-${disp.id}`,
        name: `GPU Out ${idx + 1} (${disp.portType.replace("_", " ")})`,
        type: disp.portType as PortType,
        direction: "OUTPUT" as const,
        maxBandwidthGbps: disp.portType === "INTERNAL_DISPLAY" ? 40.0 : disp.portType === "DP_1_4" ? 32.4 : disp.portType === "HDMI_2_1" ? 48.0 : disp.portType === "WIRELESS" ? 10.0 : 18.0,
      })),
      ...stageSlots.map((slot) => ({
        id: `host-out-stage-${slot.id}`,
        name: `StageLink Wi-Fi (${slot.name})`,
        type: "WIRELESS" as PortType,
        direction: "OUTPUT" as const,
        maxBandwidthGbps: 12.0,
      })),
    ];

    const hostX = cameras.length > 0 ? 460 : 80;
    const hostY = Math.max(120, Math.max(externalDisplays.length + stageSlots.length, cameras.length) * 90);

    const hostNode: Node<DeviceNodeData> = {
      id: 'forked-host-pc',
      type: 'deviceNode',
      position: { x: hostX, y: hostY },
      data: {
        id: 'forked-host-pc',
        category: 'SOURCE',
        deviceType: 'LAPTOP',
        label: hostDisplay.customAlias || 'Host Laptop & Primary Screen',
        customModelName: `${hostDisplay.vendor} ${hostDisplay.model} (Host PC)`,
        stageZone: hostDisplay.stageZone || 'FOH Control Booth',
        inputPorts: hostInputPorts,
        outputPorts: hostOutputPorts,
        resolution: hostDisplay.activeResolution || { width: (hostDisplay as any).width || 1920, height: (hostDisplay as any).height || 1080 },
        refreshRateHz: hostDisplay.refreshRateHz,
        matchedLiveDisplayId: hostDisplay.id,
        convergenceStatus: 'MATCHED',
      },
    };

    const newNodes: Node<DeviceNodeData>[] = [hostNode];
    const newEdges: Edge<CableEdgeData>[] = [];

    // 1. Create Camera Source Nodes (on the left side)
    cameras.forEach((cam, idx) => {
      const camNodeId = `forked-cam-${cam.id}`;
      const camDeviceType: DeviceType =
        cam.portType === 'SDI_3G' || cam.portType === 'SDI_12G'
          ? 'CAMERA_SDI'
          : cam.portType === 'WIRELESS'
          ? 'WIRELESS_GATEWAY'
          : 'CAMERA_PTZ';

      const outputPort: PortDefinition = {
        id: `cam-out-${cam.id}`,
        name: `${cam.portType.replace('_', ' ')} Out`,
        type: cam.portType,
        direction: 'OUTPUT',
        maxBandwidthGbps: 18.0,
      };

      newNodes.push({
        id: camNodeId,
        type: 'deviceNode',
        position: { x: 60, y: 80 + idx * 190 },
        data: {
          id: camNodeId,
          category: 'SOURCE',
          deviceType: camDeviceType,
          label: cam.customAlias || cam.name,
          customModelName: `${cam.vendor} (${cam.name})`,
          stageZone: cam.stageZone,
          inputPorts: [],
          outputPorts: [outputPort],
          resolution: cam.resolution,
          refreshRateHz: cam.refreshRateHz,
          convergenceStatus: 'MATCHED',
        },
      });

      const cableType: PortType = cam.portType;
      const lengthM = cam.portType === 'WIRELESS' ? 15 : 5;
      const val = validateCableSignal(
        cam.resolution.width,
        cam.resolution.height,
        cam.refreshRateHz,
        8,
        cableType,
        lengthM
      );

      newEdges.push({
        id: `edge-fork-cam-${cam.id}`,
        source: camNodeId,
        target: 'forked-host-pc',
        sourceHandle: `cam-out-${cam.id}`,
        targetHandle: `host-in-cam-${cam.id}`,
        type: 'customCable',
        data: {
          id: `edge-fork-cam-${cam.id}`,
          sourceNodeId: camNodeId,
          sourcePortId: `cam-out-${cam.id}`,
          targetNodeId: 'forked-host-pc',
          targetPortId: `host-in-cam-${cam.id}`,
          cableType,
          lengthMeters: lengthM,
          calculatedBandwidthGbps: val.bandwidthGbps,
          status: val.status,
          warningMessage: val.message,
        },
      });
    });

    // 2. Create Sink Nodes for External Displays (on the right side)
    externalDisplays.forEach((disp, idx) => {
      const sinkNodeId = `forked-disp-${disp.id}`;
      const inputPort: PortDefinition = {
        id: `sink-in-${disp.id}`,
        name: `${disp.portType.replace('_', ' ')} In`,
        type: disp.portType as PortType,
        direction: 'INPUT',
        maxBandwidthGbps: 18.0,
      };

      const sinkX = cameras.length > 0 ? 880 : 580;

      newNodes.push({
        id: sinkNodeId,
        type: 'deviceNode',
        position: { x: sinkX, y: 80 + idx * 190 },
        data: {
          id: sinkNodeId,
          category: 'SINK',
          deviceType: disp.portType === 'WIRELESS' ? 'CONFIDENCE_MONITOR' : 'COMMERCIAL_TV',
          label: disp.customAlias,
          customModelName: `${disp.vendor} ${disp.model}`,
          stageZone: disp.stageZone,
          inputPorts: [inputPort],
          outputPorts: [],
          resolution: disp.activeResolution || { width: (disp as any).width || 1920, height: (disp as any).height || 1080 },
          refreshRateHz: disp.refreshRateHz,
          matchedLiveDisplayId: disp.id,
          convergenceStatus: 'MATCHED',
        },
      });

      const cableType: PortType = disp.portType as PortType;
      const lengthM = disp.portType === 'WIRELESS' ? 15 : 10;
      const dispW = disp.activeResolution?.width || (disp as any).width || 1920;
      const dispH = disp.activeResolution?.height || (disp as any).height || 1080;
      const val = validateCableSignal(
        dispW,
        dispH,
        disp.refreshRateHz || 60,
        8,
        cableType,
        lengthM
      );

      newEdges.push({
        id: `edge-fork-${disp.id}`,
        source: 'forked-host-pc',
        target: sinkNodeId,
        sourceHandle: `host-out-${disp.id}`,
        targetHandle: `sink-in-${disp.id}`,
        type: 'customCable',
        data: {
          id: `edge-fork-${disp.id}`,
          sourceNodeId: 'forked-host-pc',
          sourcePortId: `host-out-${disp.id}`,
          targetNodeId: sinkNodeId,
          targetPortId: `sink-in-${disp.id}`,
          cableType,
          lengthMeters: lengthM,
          calculatedBandwidthGbps: val.bandwidthGbps,
          status: val.status,
          warningMessage: val.message,
        },
      });
    });

    set({
      nodes: [
        ...newNodes,
        ...stageSlots.map((slot, sIdx) => ({
          id: `forked-stage-${slot.id}`,
          type: 'deviceNode',
          position: { x: cameras.length > 0 ? 880 : 580, y: 80 + (externalDisplays.length + sIdx) * 190 },
          data: {
            id: `forked-stage-${slot.id}`,
            category: 'SINK' as DeviceCategory,
            deviceType: 'CONFIDENCE_MONITOR' as DeviceType,
            label: slot.name,
            customModelName: `Xteon Wireless StageLink (${slot.source_mode})`,
            stageZone: slot.stage_zone || 'Main Stage',
            inputPorts: [
              {
                id: `sink-in-stage-${slot.id}`,
                name: 'StageLink Wi-Fi Stream',
                type: 'WIRELESS' as PortType,
                direction: 'INPUT' as const,
                maxBandwidthGbps: 12.0,
              },
            ],
            outputPorts: [],
            resolution: { width: slot.max_width || 1280, height: (slot.max_width || 1280) >= 1920 ? 1080 : 720 },
            refreshRateHz: slot.target_fps || 20,
            convergenceStatus: 'MATCHED' as const,
          },
        })),
      ],
      edges: [
        ...newEdges,
        ...stageSlots.map((slot) => {
          const w = slot.max_width || 1280;
          const h = w >= 1920 ? 1080 : 720;
          const fps = slot.target_fps || 20;
          const val = validateCableSignal(w, h, fps, 8, 'WIRELESS', 15);
          return {
            id: `edge-fork-stage-${slot.id}`,
            source: 'forked-host-pc',
            target: `forked-stage-${slot.id}`,
            sourceHandle: `host-out-stage-${slot.id}`,
            targetHandle: `sink-in-stage-${slot.id}`,
            type: 'customCable',
            data: {
              id: `edge-fork-stage-${slot.id}`,
              sourceNodeId: 'forked-host-pc',
              sourcePortId: `host-out-stage-${slot.id}`,
              targetNodeId: `forked-stage-${slot.id}`,
              targetPortId: `sink-in-stage-${slot.id}`,
              cableType: 'WIRELESS' as PortType,
              lengthMeters: 15,
              calculatedBandwidthGbps: val.bandwidthGbps,
              status: val.status,
              warningMessage: val.message,
            },
          };
        }),
      ],
      appMode: 'PLANNER',
      selectedElement: null,
      isDirty: true,
      projectName: `Forked_Live_Rig_${new Date().toISOString().split('T')[0]}`,
    });
  },

  loadSampleRig: () => {
    const serverNode: Node<DeviceNodeData> = {
      id: 'node-server-1',
      type: 'deviceNode',
      position: { x: 80, y: 150 },
      data: {
        id: 'node-server-1',
        category: 'SOURCE',
        deviceType: 'MEDIA_SERVER',
        label: 'FOH Media Server',
        customModelName: 'Custom RTX 4080 Media Server',
        stageZone: 'FOH Control Booth',
        inputPorts: [],
        outputPorts: [
          { id: 'p-out-1', name: 'DP 1.4 Out 1 (Main Wall)', type: 'DP_1_4', direction: 'OUTPUT', maxBandwidthGbps: 32.4 },
          { id: 'p-out-2', name: 'HDMI 2.0 Out 2 (Stage Aux)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-3', name: 'HDMI 2.0 Out 3 (Prompter)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      },
    };

    const splitterNode: Node<DeviceNodeData> = {
      id: 'node-splitter-1',
      type: 'deviceNode',
      position: { x: 480, y: 180 },
      data: {
        id: 'node-splitter-1',
        category: 'DISTRIBUTION',
        deviceType: 'SPLITTER_1X4',
        label: '1x4 HDMI Distribution Amp',
        customModelName: 'Kramer VM-4H2 4K60',
        stageZone: 'FOH Rack 1',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI 2.0 In', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [
          { id: 'p-out-1', name: 'Out 1 (Main Stage TV)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-2', name: 'Out 2 (Stage Left IMAG)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-3', name: 'Out 3 (Stage Right IMAG)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-out-4', name: 'Out 4 (DSM Confidence)', type: 'HDMI_2_0', direction: 'OUTPUT', maxBandwidthGbps: 18.0 },
        ],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      },
    };

    const mainTvNode: Node<DeviceNodeData> = {
      id: 'node-tv-1',
      type: 'deviceNode',
      position: { x: 880, y: 40 },
      data: {
        id: 'node-tv-1',
        category: 'SINK',
        deviceType: 'COMMERCIAL_TV',
        label: 'Main Stage Center TV',
        customModelName: 'Samsung 75" QM75B Pro 4K',
        stageZone: 'Upstage Center',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI In 1 (Primary)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
          { id: 'p-in-2', name: 'HDMI In 2 (Backup)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [],
        resolution: { width: 3840, height: 2160 },
        refreshRateHz: 60,
      },
    };

    const sideTvNode: Node<DeviceNodeData> = {
      id: 'node-tv-2',
      type: 'deviceNode',
      position: { x: 880, y: 220 },
      data: {
        id: 'node-tv-2',
        category: 'SINK',
        deviceType: 'COMMERCIAL_TV',
        label: 'Stage Left IMAG TV',
        customModelName: 'Samsung 65" QM65B Pro 4K',
        stageZone: 'Stage Left',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI In 1 (Primary)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      },
    };

    const confidenceNode: Node<DeviceNodeData> = {
      id: 'node-conf-1',
      type: 'deviceNode',
      position: { x: 880, y: 400 },
      data: {
        id: 'node-conf-1',
        category: 'SINK',
        deviceType: 'CONFIDENCE_MONITOR',
        label: 'Downstage Confidence DSM',
        customModelName: 'Commercial 55" Stage Confidence Monitor',
        stageZone: 'Downstage Center',
        inputPorts: [
          { id: 'p-in-1', name: 'HDMI In 1 (Speaker Notes)', type: 'HDMI_2_0', direction: 'INPUT', maxBandwidthGbps: 18.0 },
        ],
        outputPorts: [],
        resolution: { width: 1920, height: 1080 },
        refreshRateHz: 60,
      },
    };

    const sampleEdges: Edge<CableEdgeData>[] = [
      {
        id: 'edge-1',
        source: 'node-server-1',
        target: 'node-splitter-1',
        sourceHandle: 'p-out-2',
        targetHandle: 'p-in-1',
        type: 'customCable',
        data: {
          id: 'edge-1',
          sourceNodeId: 'node-server-1',
          sourcePortId: 'p-out-2',
          targetNodeId: 'node-splitter-1',
          targetPortId: 'p-in-1',
          cableType: 'HDMI_2_0',
          lengthMeters: 5,
          calculatedBandwidthGbps: 4.5,
          status: 'VALID',
        },
      },
      {
        id: 'edge-2',
        source: 'node-splitter-1',
        target: 'node-tv-1',
        sourceHandle: 'p-out-1',
        targetHandle: 'p-in-1',
        type: 'customCable',
        data: {
          id: 'edge-2',
          sourceNodeId: 'node-splitter-1',
          sourcePortId: 'p-out-1',
          targetNodeId: 'node-tv-1',
          targetPortId: 'p-in-1',
          cableType: 'FIBER_HDMI',
          lengthMeters: 30,
          calculatedBandwidthGbps: 15.68,
          status: 'VALID',
        },
      },
      {
        id: 'edge-3',
        source: 'node-splitter-1',
        target: 'node-tv-2',
        sourceHandle: 'p-out-2',
        targetHandle: 'p-in-1',
        type: 'customCable',
        data: {
          id: 'edge-3',
          sourceNodeId: 'node-splitter-1',
          sourcePortId: 'p-out-2',
          targetNodeId: 'node-tv-2',
          targetPortId: 'p-in-1',
          cableType: 'HDBASET_CAT6',
          lengthMeters: 45,
          calculatedBandwidthGbps: 4.5,
          status: 'VALID',
        },
      },
      {
        id: 'edge-4',
        source: 'node-splitter-1',
        target: 'node-conf-1',
        sourceHandle: 'p-out-4',
        targetHandle: 'p-in-1',
        type: 'customCable',
        data: {
          id: 'edge-4',
          sourceNodeId: 'node-splitter-1',
          sourcePortId: 'p-out-4',
          targetNodeId: 'node-conf-1',
          targetPortId: 'p-in-1',
          cableType: 'HDMI_2_0',
          lengthMeters: 12,
          calculatedBandwidthGbps: 4.5,
          status: 'VALID',
        },
      },
    ];

    const rawNodes = [serverNode, splitterNode, mainTvNode, sideTvNode, confidenceNode];
    const converged = computeConvergence(rawNodes, get().liveDisplays);

    set({
      nodes: converged,
      edges: sampleEdges,
      selectedElement: null,
    });
  },

  onNodesChange: (changes) => {
    set({
      nodes: applyNodeChanges(changes, get().nodes),
    });
  },

  onEdgesChange: (changes) => {
    set({
      edges: applyEdgeChanges(changes, get().edges),
    });
  },

  onConnect: (connection) => {
    const newEdgeId = `edge-${Date.now()}`;
    const sourceNode = get().nodes.find((n) => n.id === connection.source);
    const targetNode = get().nodes.find((n) => n.id === connection.target);

    const sourcePort = sourceNode?.data.outputPorts.find((p) => p.id === connection.sourceHandle);
    const cableType: PortType = sourcePort?.type || 'HDMI_2_0';

    const val = validateCableSignal(
      sourceNode?.data.resolution?.width || 1920,
      sourceNode?.data.resolution?.height || 1080,
      sourceNode?.data.refreshRateHz || 60,
      sourceNode?.data.colorDepthBits || 8,
      cableType,
      10
    );

    const nextCableNum = get().edges.length + 1;
    const newEdge: Edge<CableEdgeData> = {
      id: newEdgeId,
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle,
      targetHandle: connection.targetHandle,
      type: 'customCable',
      data: {
        id: newEdgeId,
        cableTag: `CBL-${String(nextCableNum).padStart(3, '0')}`,
        sourceNodeId: connection.source,
        sourcePortId: connection.sourceHandle || 'p-out-1',
        targetNodeId: connection.target,
        targetPortId: connection.targetHandle || 'p-in-1',
        cableType,
        lengthMeters: 10,
        calculatedBandwidthGbps: val.bandwidthGbps,
        status: val.status,
        warningMessage: val.message,
      },
    };

    set({
      edges: addEdge(newEdge, get().edges),
      selectedElement: { type: 'edge', id: newEdgeId },
      isDirty: true,
    });
  },

  addDeviceNode: (type, pos = { x: 400, y: 250 }) => {
    const id = `node-${type.toLowerCase()}-${Date.now().toString().slice(-4)}`;
    const defaults = createDefaultPorts(type);

    const newNode: Node<DeviceNodeData> = {
      id,
      type: 'deviceNode',
      position: pos,
      data: {
        id,
        category: defaults.category,
        deviceType: type,
        label: defaults.label,
        customModelName: defaults.customModelName,
        stageZone: 'Stage Area',
        inputPorts: defaults.inputPorts,
        outputPorts: defaults.outputPorts,
        resolution: defaults.resolution,
        refreshRateHz: defaults.refreshRateHz,
        colorDepthBits: 8,
      },
    };

    const updatedNodes = computeConvergence([...get().nodes, newNode], get().liveDisplays);
    set({
      nodes: updatedNodes,
      selectedElement: { type: 'node', id },
    });
  },

  updateNodeData: (id, partial) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === id) {
          return {
            ...node,
            data: { ...node.data, ...partial },
          };
        }
        return node;
      }),
    });
  },

  updateEdgeData: (id, partial) => {
    set({
      edges: get().edges.map((edge) => {
        if (edge.id === id) {
          const updatedData = { ...edge.data, ...partial } as CableEdgeData;
          const sourceNode = get().nodes.find((n) => n.id === edge.source);
          const validation = validateCableSignal(
            sourceNode?.data.resolution?.width || 1920,
            sourceNode?.data.resolution?.height || 1080,
            sourceNode?.data.refreshRateHz || 60,
            sourceNode?.data.colorDepthBits || 8,
            updatedData.cableType,
            updatedData.lengthMeters
          );
          updatedData.calculatedBandwidthGbps = validation.bandwidthGbps;
          updatedData.status = validation.status;
          updatedData.warningMessage = validation.message;

          return {
            ...edge,
            data: updatedData,
          };
        }
        return edge;
      }),
    });
  },

  removeElement: (type, id) => {
    if (type === 'node') {
      const remainingNodes = get().nodes.filter((n) => n.id !== id);
      set({
        nodes: computeConvergence(remainingNodes, get().liveDisplays),
        edges: get().edges.filter((e) => e.source !== id && e.target !== id),
        selectedElement: null,
      });
    } else {
      set({
        edges: get().edges.filter((e) => e.id !== id),
        selectedElement: null,
      });
    }
  },

  selectElement: (type, id) => {
    if (!type || !id) {
      set({ selectedElement: null });
    } else {
      set({ selectedElement: { type, id } });
    }
  },

  // Dynamic Port Management
  addInputPort: (nodeId, port) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          const portIndex = node.data.inputPorts.length + 1;
          const newPort: PortDefinition = {
            id: `p-in-${Date.now().toString().slice(-4)}`,
            name: port.name || `HDMI In ${portIndex}`,
            type: port.type || 'HDMI_2_0',
            direction: 'INPUT',
            maxBandwidthGbps: port.maxBandwidthGbps || 18.0,
          };
          return {
            ...node,
            data: {
              ...node.data,
              inputPorts: [...node.data.inputPorts, newPort],
            },
          };
        }
        return node;
      }),
    });
  },

  removeInputPort: (nodeId, portId) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              inputPorts: node.data.inputPorts.filter((p) => p.id !== portId),
            },
          };
        }
        return node;
      }),
      edges: get().edges.filter((e) => e.target !== nodeId || e.targetHandle !== portId),
    });
  },

  addOutputPort: (nodeId, port) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          const portIndex = node.data.outputPorts.length + 1;
          const newPort: PortDefinition = {
            id: `p-out-${Date.now().toString().slice(-4)}`,
            name: port.name || `Out ${portIndex}`,
            type: port.type || 'HDMI_2_0',
            direction: 'OUTPUT',
            maxBandwidthGbps: port.maxBandwidthGbps || 18.0,
          };
          return {
            ...node,
            data: {
              ...node.data,
              outputPorts: [...node.data.outputPorts, newPort],
            },
          };
        }
        return node;
      }),
    });
  },

  removeOutputPort: (nodeId, portId) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              outputPorts: node.data.outputPorts.filter((p) => p.id !== portId),
            },
          };
        }
        return node;
      }),
      edges: get().edges.filter((e) => e.source !== nodeId || e.sourceHandle !== portId),
    });
  },

  setSplitterMultiplier: (nodeId, count) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          const newOutputs: PortDefinition[] = Array.from({ length: count }, (_, i) => ({
            id: `p-out-${i + 1}`,
            name: `Out ${i + 1}`,
            type: 'HDMI_2_0',
            direction: 'OUTPUT',
            maxBandwidthGbps: 18.0,
          }));
          return {
            ...node,
            data: {
              ...node.data,
              deviceType: `SPLITTER_1X${count}` as DeviceType,
              label: `1x${count} HDMI Distribution Amp`,
              outputPorts: newOutputs,
            },
          };
        }
        return node;
      }),
    });
  },

  setMatrixDimensions: (nodeId, inCount, outCount) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          const newInputs: PortDefinition[] = Array.from({ length: inCount }, (_, i) => ({
            id: `p-in-${i + 1}`,
            name: `Input ${i + 1}`,
            type: 'HDMI_2_0',
            direction: 'INPUT',
            maxBandwidthGbps: 18.0,
          }));
          const newOutputs: PortDefinition[] = Array.from({ length: outCount }, (_, i) => ({
            id: `p-out-${i + 1}`,
            name: `Output ${i + 1}`,
            type: 'HDMI_2_0',
            direction: 'OUTPUT',
            maxBandwidthGbps: 18.0,
          }));
          return {
            ...node,
            data: {
              ...node.data,
              label: `${inCount}x${outCount} Matrix Router`,
              inputPorts: newInputs,
              outputPorts: newOutputs,
            },
          };
        }
        return node;
      }),
    });
  },

  setTVInputCount: (nodeId, count) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          const newInputs: PortDefinition[] = Array.from({ length: count }, (_, i) => ({
            id: `p-in-${i + 1}`,
            name: i === 0 ? 'HDMI In 1 (Primary)' : i === 1 ? 'HDMI In 2 (Backup)' : `HDMI In ${i + 1}`,
            type: 'HDMI_2_0',
            direction: 'INPUT',
            maxBandwidthGbps: 18.0,
          }));
          return {
            ...node,
            data: {
              ...node.data,
              inputPorts: newInputs,
            },
          };
        }
        return node;
      }),
    });
  },

  updateEdgeCableType: (edgeId, cableType) => {
    get().updateEdgeData(edgeId, { cableType });
  },

  updateEdgeLength: (edgeId, lengthMeters) => {
    get().updateEdgeData(edgeId, { lengthMeters });
  },

  addNodePhoto: (nodeId, photo) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id !== nodeId) return node;
        const existing = node.data.photos || [];
        return {
          ...node,
          data: { ...node.data, photos: [...existing, photo] },
        };
      }),
      isDirty: true,
    });
  },

  removeNodePhoto: (nodeId, photoId) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id !== nodeId) return node;
        return {
          ...node,
          data: {
            ...node.data,
            photos: (node.data.photos || []).filter((p) => p.id !== photoId),
          },
        };
      }),
      isDirty: true,
    });
  },

  updateNodePhotoCaption: (nodeId, photoId, caption) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id !== nodeId) return node;
        return {
          ...node,
          data: {
            ...node.data,
            photos: (node.data.photos || []).map((p) =>
              p.id === photoId ? { ...p, caption } : p
            ),
          },
        };
      }),
      isDirty: true,
    });
  },

  addEdgePhoto: (edgeId, photo) => {
    set({
      edges: get().edges.map((edge) => {
        if (edge.id !== edgeId || !edge.data) return edge;
        const existing = edge.data.photos || [];
        return {
          ...edge,
          data: { ...edge.data, photos: [...existing, photo] },
        };
      }),
      isDirty: true,
    });
  },

  removeEdgePhoto: (edgeId, photoId) => {
    set({
      edges: get().edges.map((edge) => {
        if (edge.id !== edgeId || !edge.data) return edge;
        return {
          ...edge,
          data: {
            ...edge.data,
            photos: (edge.data.photos || []).filter((p) => p.id !== photoId),
          },
        };
      }),
      isDirty: true,
    });
  },

  updateEdgePhotoCaption: (edgeId, photoId, caption) => {
    set({
      edges: get().edges.map((edge) => {
        if (edge.id !== edgeId || !edge.data) return edge;
        return {
          ...edge,
          data: {
            ...edge.data,
            photos: (edge.data.photos || []).map((p) =>
              p.id === photoId ? { ...p, caption } : p
            ),
          },
        };
      }),
      isDirty: true,
    });
  },

  // Live Hardware & Convergence State
  liveDisplays: [],
  liveCameras: [],
  showHiddenCameras: false,
  cameraIngestModalOpen: false,
  activeFlashingDisplayId: null,
  activeTestPattern: null,
  activeTestDisplayId: null,
  reconciliationModalOpen: false,
  mobileModalOpen: false,
  audioConsentOpen: false,
  audioMonitoringAllowed: true,
  isLiveAudioActive: false,
  showCursorInPreviews: true,

  setShowHiddenCameras: (show) => set({ showHiddenCameras: show }),
  setCameraIngestModalOpen: (open) => set({ cameraIngestModalOpen: open }),
  setAudioConsentOpen: (open) => set({ audioConsentOpen: open }),
  setAudioMonitoringAllowed: (allowed) => set({ audioMonitoringAllowed: allowed }),
  setShowCursorInPreviews: (show) => set({ showCursorInPreviews: show }),

  toggleLiveFeed: (displayId) => {
    set({
      liveDisplays: get().liveDisplays.map((disp) => {
        if (disp.id === displayId) {
          const current = disp.isLiveFeedEnabled !== false;
          return { ...disp, isLiveFeedEnabled: !current };
        }
        return disp;
      }),
    });
  },

  setAllLiveFeeds: (enabled) => {
    set({
      liveDisplays: get().liveDisplays.map((disp) => ({
        ...disp,
        isLiveFeedEnabled: enabled,
      })),
    });
  },

  startSystemAudioCapture: async () => {
    if (wasapiAudioInterval) {
      clearInterval(wasapiAudioInterval);
      wasapiAudioInterval = null;
    }

    set({ isLiveAudioActive: true, audioMonitoringAllowed: true });

    // 100% Native Windows WASAPI Core Audio Peak Metering via Rust
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      const { invoke } = await import('@tauri-apps/api/core');

      let lastAppliedDb = -60.0;
      wasapiAudioInterval = setInterval(async () => {
        const st = get();
        if (!st.isLiveAudioActive || (st.appMode !== 'LIVE' && st.appMode !== 'LIVE_MAP')) return;
        try {
          const peak: number = await invoke('get_system_audio_level');
          // Map linear peak (0.0 to 1.0) directly to decibels: silence if 0.0, otherwise 20*log10(peak)
          const db = peak <= 0.001 ? -60.0 : Math.max(-60.0, Math.min(0.0, 20 * Math.log10(peak * 1.5)));
          if (Math.abs(db - lastAppliedDb) < 0.4) return;
          lastAppliedDb = db;

          set({
            liveDisplays: get().liveDisplays.map((disp) => ({
              ...disp,
              audioLevelDb: db,
            })),
          });
        } catch {
          // Ignore polling errors
        }
      }, 100); // 10 Hz throttled peak meter (zero UI thrashing in Planner/Stage)
    }
  },

  stopSystemAudioCapture: () => {
    if (wasapiAudioInterval) {
      clearInterval(wasapiAudioInterval);
      wasapiAudioInterval = null;
    }
    set({
      isLiveAudioActive: false,
      liveDisplays: get().liveDisplays.map((disp) => ({ ...disp, audioLevelDb: -60.0 })),
    });
  },

  flashDisplay: async (displayId) => {
    set({ activeFlashingDisplayId: displayId });
    const target = get().liveDisplays.find((d) => d.id === displayId);

    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__ && target?.bounds) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const displayName = target.customAlias || target.name || `Screen ${target.osIndex}`;
        await invoke('trigger_flash', {
          displayId: `${displayName} (${target.activeResolution.width}x${target.activeResolution.height})`,
          x: target.bounds.x,
          y: target.bounds.y,
          width: target.bounds.width,
          height: target.bounds.height,
        });
      } catch (err) {
        console.warn('Native flash trigger fallback:', err);
      }
    }

    setTimeout(() => {
      if (get().activeFlashingDisplayId === displayId) {
        set({ activeFlashingDisplayId: null });
      }
    }, 8000);
  },

  setTestPattern: async (displayId, pattern) => {
    set({ activeTestDisplayId: displayId, activeTestPattern: pattern });
    const target = get().liveDisplays.find((d) => d.id === displayId);

    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        if (pattern && target?.bounds) {
          await invoke('show_test_pattern', {
            displayId,
            patternType: pattern,
            x: target.bounds.x,
            y: target.bounds.y,
            width: target.bounds.width,
            height: target.bounds.height,
          });
        } else {
          await invoke('close_test_pattern');
        }
      } catch (err) {
        console.warn('Native test pattern fallback:', err);
      }
    }
  },

  toggleDisplayFreeze: (displayId) => {
    set({
      liveDisplays: get().liveDisplays.map((disp) => {
        if (disp.id === displayId) {
          return { ...disp, isFrozen: !disp.isFrozen };
        }
        return disp;
      }),
    });
  },

  updateDisplayAlias: (displayId, alias) => {
    const updated = get().liveDisplays.map((disp) => {
      if (disp.id === displayId) {
        return { ...disp, customAlias: alias };
      }
      return disp;
    });
    set({ liveDisplays: updated });
    pushDisplaysToCompanion(updated);
  },

  updateDisplayStageZone: (displayId, zone) => {
    const updated = get().liveDisplays.map((disp) => {
      if (disp.id === displayId) {
        return { ...disp, stageZone: zone };
      }
      return disp;
    });
    set({ liveDisplays: updated });
    pushDisplaysToCompanion(updated);
  },

  refreshLiveCameras: async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === 'videoinput');
        const currentCameras = get().liveCameras;

        // Load persisted preferences if available
        let savedPrefs: {
          hiddenIds?: string[];
          unhiddenIds?: string[];
          engagedIds?: string[];
          customAliases?: Record<string, string>;
          stageZones?: Record<string, string>;
        } = {};
        try {
          const raw = localStorage.getItem('xteon_camera_prefs');
          if (raw) savedPrefs = JSON.parse(raw);
        } catch (_) {}

        const mappedCameras: LiveCamera[] = videoInputs.map((device, idx) => {
          const id = device.deviceId || `cam-${idx + 1}`;
          const existing = currentCameras.find((c) => c.id === id);
          const rawLabel = device.label || (idx === 0 ? 'Integrated Webcam' : `External Camera ${idx + 1}`);
          const protocol = detectCameraProtocol(rawLabel);
          const category = classifyCameraDevice(rawLabel);

          // Default privacy: Internal webcams & Virtual bridges are hidden by default unless user unhid them
          let isHidden = category === 'INTERNAL_WEBCAM' || category === 'VIRTUAL_BRIDGE';
          if (existing?.isHidden !== undefined) {
            isHidden = existing.isHidden;
          } else if (savedPrefs.unhiddenIds?.includes(id)) {
            isHidden = false;
          } else if (savedPrefs.hiddenIds?.includes(id)) {
            isHidden = true;
          }

          // Default privacy: Standby (disabled live stream) by default for ALL cameras on discovery
          let isLiveFeedEnabled = false;
          if (existing?.isLiveFeedEnabled !== undefined) {
            isLiveFeedEnabled = existing.isLiveFeedEnabled;
          } else if (savedPrefs.engagedIds?.includes(id)) {
            isLiveFeedEnabled = true;
          }

          const defaultAlias = protocol.defaultAlias;
          const customAlias = existing?.customAlias || savedPrefs.customAliases?.[id] || defaultAlias;
          const stageZone =
            existing?.stageZone ||
            savedPrefs.stageZones?.[id] ||
            (protocol.portType === 'WIRELESS'
              ? 'Roaming Stage'
              : category === 'INTERNAL_WEBCAM'
              ? 'FOH Booth'
              : 'Stage Left');

          return {
            id,
            name: rawLabel,
            customAlias,
            stageZone,
            portType: protocol.portType,
            category,
            vendor: protocol.vendor,
            resolution: existing?.resolution || { width: 1920, height: 1080 },
            refreshRateHz: existing?.refreshRateHz || 60,
            status: 'ONLINE',
            isFrozen: existing?.isFrozen || false,
            isLiveFeedEnabled,
            isHidden,
            isMuted: existing?.isMuted || false,
          };
        });

        set({ liveCameras: mappedCameras });
      }
    } catch (e) {
      console.warn('Live camera query error:', e);
    }
  },

  toggleCameraLiveFeed: (cameraId: string) => {
    const updated = get().liveCameras.map((cam) => {
      if (cam.id === cameraId) {
        return { ...cam, isLiveFeedEnabled: !cam.isLiveFeedEnabled };
      }
      return cam;
    });
    set({ liveCameras: updated });

    // Persist engaged preferences
    try {
      const engagedIds = updated.filter((c) => c.isLiveFeedEnabled).map((c) => c.id);
      const raw = localStorage.getItem('xteon_camera_prefs') || '{}';
      const parsed = JSON.parse(raw);
      localStorage.setItem('xteon_camera_prefs', JSON.stringify({ ...parsed, engagedIds }));
    } catch (_) {}
  },

  toggleCameraFreeze: (cameraId: string) => {
    set({
      liveCameras: get().liveCameras.map((cam) => {
        if (cam.id === cameraId) {
          return { ...cam, isFrozen: !cam.isFrozen };
        }
        return cam;
      }),
    });
  },

  toggleHideCamera: (cameraId: string) => {
    const updated = get().liveCameras.map((cam) => {
      if (cam.id === cameraId) {
        const nextHidden = !cam.isHidden;
        // If hiding, also shut down stream to free camera hardware & turn off LED
        return {
          ...cam,
          isHidden: nextHidden,
          isLiveFeedEnabled: nextHidden ? false : cam.isLiveFeedEnabled,
        };
      }
      return cam;
    });
    set({ liveCameras: updated });

    // Persist hidden preferences
    try {
      const hiddenIds = updated.filter((c) => c.isHidden).map((c) => c.id);
      const unhiddenIds = updated.filter((c) => !c.isHidden).map((c) => c.id);
      const raw = localStorage.getItem('xteon_camera_prefs') || '{}';
      const parsed = JSON.parse(raw);
      localStorage.setItem('xteon_camera_prefs', JSON.stringify({ ...parsed, hiddenIds, unhiddenIds }));
    } catch (_) {}
  },

  toggleMuteCamera: (cameraId: string) => {
    set({
      liveCameras: get().liveCameras.map((cam) => {
        if (cam.id === cameraId) {
          return { ...cam, isMuted: !cam.isMuted };
        }
        return cam;
      }),
    });
  },

  unhideAllCameras: () => {
    const updated = get().liveCameras.map((cam) => ({ ...cam, isHidden: false }));
    set({ liveCameras: updated });
    try {
      const raw = localStorage.getItem('xteon_camera_prefs') || '{}';
      const parsed = JSON.parse(raw);
      localStorage.setItem('xteon_camera_prefs', JSON.stringify({ ...parsed, hiddenIds: [] }));
    } catch (_) {}
  },

  engageAllProCameras: () => {
    const updated = get().liveCameras.map((cam) => {
      if (cam.category === 'EXTERNAL_PRO' && !cam.isHidden) {
        return { ...cam, isLiveFeedEnabled: true };
      }
      return cam;
    });
    set({ liveCameras: updated });
  },

  disengageAllCameras: () => {
    const updated = get().liveCameras.map((cam) => ({ ...cam, isLiveFeedEnabled: false }));
    set({ liveCameras: updated });
  },

  setCameraCategory: (cameraId: string, category: CameraCategory) => {
    set({
      liveCameras: get().liveCameras.map((cam) => {
        if (cam.id === cameraId) {
          return { ...cam, category };
        }
        return cam;
      }),
    });
  },

  updateCameraAlias: (cameraId: string, alias: string) => {
    const updated = get().liveCameras.map((cam) => {
      if (cam.id === cameraId) {
        return { ...cam, customAlias: alias };
      }
      return cam;
    });
    set({ liveCameras: updated });

    try {
      const raw = localStorage.getItem('xteon_camera_prefs') || '{}';
      const parsed = JSON.parse(raw);
      const customAliases = parsed.customAliases || {};
      customAliases[cameraId] = alias;
      localStorage.setItem('xteon_camera_prefs', JSON.stringify({ ...parsed, customAliases }));
    } catch (_) {}
  },

  updateCameraStageZone: (cameraId: string, zone: string) => {
    const updated = get().liveCameras.map((cam) => {
      if (cam.id === cameraId) {
        return { ...cam, stageZone: zone };
      }
      return cam;
    });
    set({ liveCameras: updated });

    try {
      const raw = localStorage.getItem('xteon_camera_prefs') || '{}';
      const parsed = JSON.parse(raw);
      const stageZones = parsed.stageZones || {};
      stageZones[cameraId] = zone;
      localStorage.setItem('xteon_camera_prefs', JSON.stringify({ ...parsed, stageZones }));
    } catch (_) {}
  },

  resetCameraToDefault: (cameraId: string) => {
    set({
      liveCameras: get().liveCameras.map((cam) => {
        if (cam.id === cameraId) {
          const protocol = detectCameraProtocol(cam.name);
          const category = classifyCameraDevice(cam.name);
          return {
            ...cam,
            category,
            customAlias: protocol.defaultAlias,
            stageZone:
              protocol.portType === 'WIRELESS'
                ? 'Roaming Stage'
                : category === 'INTERNAL_WEBCAM'
                ? 'FOH Booth'
                : 'Stage Left',
            isHidden: category === 'INTERNAL_WEBCAM' || category === 'VIRTUAL_BRIDGE',
          };
        }
        return cam;
      }),
    });
  },

  setReconciliationModalOpen: (open) => set({ reconciliationModalOpen: open }),
  setMobileModalOpen: (open) => set({ mobileModalOpen: open }),

  refreshLiveDisplays: async () => {
    try {
      if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
        const { invoke } = await import('@tauri-apps/api/core');
        const realDisplays: any = await invoke('get_connected_displays');
        if (realDisplays && realDisplays.length > 0) {
          const currentDisplays = get().liveDisplays;
          // Sort displays: Primary screen first, then external/wireless displays sequentially
          const sorted = [...realDisplays].sort((a: any, b: any) => {
            const aIsPrimary = a.os_index === 1 || a.name?.toLowerCase().includes('primary') || a.id?.includes('1');
            const bIsPrimary = b.os_index === 1 || b.name?.toLowerCase().includes('primary') || b.id?.includes('1');
            if (aIsPrimary && !bIsPrimary) return -1;
            if (!aIsPrimary && bIsPrimary) return 1;
            return (a.os_index || 0) - (b.os_index || 0);
          });

          const mappedDisplays: LiveDisplay[] = sorted.map((d: any, idx: number) => {
            const existing = currentDisplays.find((c) => c.id === d.id);
            const isPrimary = idx === 0 || d.os_index === 1;
            const isInternal = isPrimary || d.port_type === 'INTERNAL_DISPLAY';
            const defaultAlias = isInternal
              ? 'Host Laptop (Built-in Screen / eDP)'
              : d.port_type === 'WIRELESS'
              ? 'Wireless Screen / Phone'
              : `External Display ${idx + 1}`;

            return {
              id: d.id,
              osIndex: idx + 1, // Normalized clean sequential index (1, 2, 3...)
              name: d.name,
              customAlias: existing?.customAlias || defaultAlias,
              stageZone: existing?.stageZone || (isPrimary ? 'FOH Control Booth' : 'Stage Area'),
              portType: d.port_type as any,
              vendor: d.vendor,
              model: d.model,
              serial: d.serial,
              activeResolution: { width: d.width, height: d.height },
              nativeResolution: { width: d.width, height: d.height },
              refreshRateHz: d.refresh_rate_hz,
              isHdr: d.is_hdr,
              colorSpace: d.color_space,
              audioLevelDb: existing?.audioLevelDb || -60.0,
              status: d.status as any,
              bounds: d.bounds
                ? {
                    x: d.bounds.x,
                    y: d.bounds.y,
                    width: d.bounds.width,
                    height: d.bounds.height,
                  }
                : undefined,
              isFrozen: existing?.isFrozen || false,
              isLiveFeedEnabled: existing?.isLiveFeedEnabled !== false,
              liveThumbnailUrl: existing?.liveThumbnailUrl,
            };
          });

          // Compute continuous convergence match between plan & real displays
          const convergedNodes = computeConvergence(get().nodes, mappedDisplays);

          // Detect display mirroring (external display sharing 0,0 coordinates with primary)
          const hasMultiple = mappedDisplays.length > 1;
          const isMirrored = hasMultiple && mappedDisplays.slice(1).some((d) => d.bounds && d.bounds.x === 0 && d.bounds.y === 0);

          if (mappedDisplays.length !== currentDisplays.length && currentDisplays.length > 0) {
            get().addEventLog({
              category: 'DISPLAY',
              severity: mappedDisplays.length > currentDisplays.length ? 'INFO' : 'WARN',
              message: mappedDisplays.length > currentDisplays.length 
                ? `Display plugged in: Total ${mappedDisplays.length} screen(s) online.`
                : `Display disconnected: Total ${mappedDisplays.length} screen(s) remaining.`,
            });
          }

          set({
            liveDisplays: mappedDisplays,
            nodes: convergedNodes,
            isMirroringDetected: isMirrored,
          });

          pushDisplaysToCompanion(mappedDisplays);
        }
      } else if (
        typeof window !== 'undefined' &&
        (window.location?.search?.includes('demo=1') ||
          window.location?.pathname?.startsWith('/demo') ||
          import.meta.env?.MODE === 'demo') &&
        get().liveDisplays.length === 0
      ) {
        const demoDisplays: LiveDisplay[] = [
          {
            id: 'demo-disp-1',
            osIndex: 1,
            name: 'Host Laptop Built-in Display',
            customAlias: 'Host Laptop (Built-in Screen / eDP)',
            stageZone: 'FOH Control Booth',
            portType: 'INTERNAL_DISPLAY',
            vendor: 'Xteon Demo Workstation',
            model: 'Internal eDP Panel',
            serial: 'DEMO-HOST-01',
            activeResolution: { width: 1920, height: 1080 },
            nativeResolution: { width: 1920, height: 1080 },
            refreshRateHz: 60,
            isHdr: false,
            colorSpace: 'sRGB / Rec.709',
            audioLevelDb: -60.0,
            status: 'ONLINE',
            bounds: { x: 0, y: 0, width: 1920, height: 1080 },
            isFrozen: false,
            isLiveFeedEnabled: true,
          },
          {
            id: 'demo-disp-2',
            osIndex: 2,
            name: 'External Stage Projector',
            customAlias: 'Main Stage Projector (HDMI 2.0)',
            stageZone: 'Stage Center',
            portType: 'HDMI_2_0',
            vendor: 'Panasonic Pro AV',
            model: 'PT-RZ120 Laser',
            serial: 'DEMO-EXT-02',
            activeResolution: { width: 1920, height: 1080 },
            nativeResolution: { width: 1920, height: 1080 },
            refreshRateHz: 60,
            isHdr: false,
            colorSpace: 'sRGB / Rec.709',
            audioLevelDb: -60.0,
            status: 'ONLINE',
            bounds: { x: 1920, y: 0, width: 1920, height: 1080 },
            isFrozen: false,
            isLiveFeedEnabled: true,
          },
        ];
        set({
          liveDisplays: demoDisplays,
          nodes: computeConvergence(get().nodes, demoDisplays),
        });
      }
    } catch (e) {
      console.warn('Tauri hardware query fallback:', e);
    }
  },

  pollLiveThumbnails: async () => {
    const st = get();
    if (isCapturingInProgress || st.appMode !== 'LIVE' || st.liveSubView !== 'GRID') return;
    isCapturingInProgress = true;

    try {
      if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
        const { invoke } = await import('@tauri-apps/api/core');
        const displays = get().liveDisplays;
        const targets = displays
          .filter((d) => d.bounds && !d.isFrozen && d.isLiveFeedEnabled !== false)
          .map((d) => ({
            id: d.id,
            x: d.bounds!.x,
            y: d.bounds!.y,
            width: d.bounds!.width,
            height: d.bounds!.height,
          }));

        if (targets.length > 0) {
          const results: Array<{ id: string; image_url: string }> = await invoke('capture_all_screens', {
            targets,
            showCursor: get().showCursorInPreviews,
          });

          if (results && results.length > 0) {
            const frameMap = new Map(results.map((r) => [r.id, r.image_url]));
            set({
              liveDisplays: get().liveDisplays.map((d) => {
                const img = frameMap.get(d.id);
                return img ? { ...d, liveThumbnailUrl: img } : d;
              }),
            });
          }
        }
      }
    } catch (e) {
      // Ignore capture errors
    } finally {
      isCapturingInProgress = false;
    }
  },

  exportProject: () => {
    const st = get();
    return {
      version: '1.5.0',
      meta: {
        projectName: st.projectName || 'Xteon Staging Rig Plan',
        venue: st.projectVenue || 'Main Venue',
        author: st.projectAuthor || 'Technical Director',
        date: new Date().toISOString(),
      },
      nodes: st.nodes.map((n) => ({
        id: n.id,
        type: n.type || 'deviceNode',
        position: n.position,
        data: n.data,
      })),
      edges: st.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        data: e.data as CableEdgeData,
      })),
    };
  },

  // --- WIRELESS STAGELINK & OS WINDOW DIRECTOR ---
  osWindows: [],
  stageLinkSlots: [],
  companionStatus: null,
  stageLinkModalOpen: false,
  editingStageSlotId: null,
  qrStageSlotId: null,
  stagePairModalOpen: false,
  stagePairSlotId: null,
  virtualDriverStatus: null,
  isVirtualDriverBusy: false,

  openStageLinkModal: (slotId = null) => {
    set({ stageLinkModalOpen: true, editingStageSlotId: slotId });
    get().refreshOsWindows();
  },
  closeStageLinkModal: () => set({ stageLinkModalOpen: false, editingStageSlotId: null }),
  setStagePairModalOpen: (open) => set({ stagePairModalOpen: open, ...(open ? {} : { stagePairSlotId: null }) }),
  closeStagePairModal: () => set({ stagePairModalOpen: false, stagePairSlotId: null }),
  openQrForStageSlot: (slotId) => {
    set({ stagePairModalOpen: true, stagePairSlotId: slotId });
    get().refreshCompanionStatus();
    get().refreshStageLinkSlots(false);
  },

  refreshOsWindows: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const wins: CapturableWindow[] = await invoke('list_os_windows');
        if (Array.isArray(wins)) {
          set({ osWindows: wins });
        }
      } catch (_) {}
    }
  },

  routeOsWindow: async (hwndId, targetDisplayId, borderlessFullscreen = false, pinToStage = true) => {
    const targetDisp = get().liveDisplays.find((d) => d.id === targetDisplayId);
    if (!targetDisp) return false;

    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('route_os_window', {
          hwndId,
          displayId: targetDisplayId,
          borderlessFullscreen,
          pinToStage,
        });
        const winObj = get().osWindows.find((w) => w.hwnd_id === hwndId);
        get().addEventLog({
          category: 'DISPLAY',
          level: 'INFO',
          severity: 'INFO',
          message: `Routed window "${winObj?.title || hwndId}" → ${targetDisp.customAlias}${borderlessFullscreen ? ' (Borderless Stage Fullscreen)' : ''}`,
        });
        await get().refreshOsWindows();
        return true;
      } catch (err) {
        console.warn('route_os_window error:', err);
      }
    }
    return false;
  },

  unrouteOsWindow: async (hwndId) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('unroute_os_window', { hwndId });
        const winObj = get().osWindows.find((w) => w.hwnd_id === hwndId);
        get().addEventLog({
          category: 'DISPLAY',
          level: 'INFO',
          severity: 'INFO',
          message: `Returned window "${winObj?.title || hwndId}" to FOH primary workspace`,
        });
        await get().refreshOsWindows();
        return true;
      } catch (err) {
        console.warn('unroute_os_window error:', err);
      }
    }
    return false;
  },

  setOsWindowPinned: async (hwndId, pinned) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('set_os_window_pinned', { hwndId, pinned });
        await get().refreshOsWindows();
        return true;
      } catch (_) {}
    }
    return false;
  },

  restoreOsWindowBehind: async (hwndId) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('restore_os_window_behind', { hwndId });
        const winObj = get().osWindows.find((w) => w.hwnd_id === hwndId);
        get().addEventLog({
          category: 'DISPLAY',
          level: 'INFO',
          severity: 'INFO',
          message: `Restored minimized stage window "${winObj?.title || hwndId}" behind FOH focus`,
        });
        await get().refreshOsWindows();
        return true;
      } catch (_) {}
    }
    return false;
  },

  recallStrayOsWindows: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const recalled: number = await invoke('recall_stray_os_windows');
        get().addEventLog({
          category: 'DISPLAY',
          level: recalled > 0 ? 'WARN' : 'INFO',
          severity: recalled > 0 ? 'WARN' : 'INFO',
          message:
            recalled > 0
              ? `Emergency Recall pulled ${recalled} unpinned window(s) back to FOH primary screen`
              : 'Emergency Recall checked stage displays: zero stray windows found',
        });
        await get().refreshOsWindows();
        return recalled;
      } catch (_) {}
    }
    return 0;
  },

  refreshCompanionStatus: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const status: CompanionServerStatus = await invoke('get_mobile_companion_status');
        if (status) {
          set({ companionStatus: status });
          const curSettings = get().appSettings;
          if (!curSettings.companionPin && status.active_pin) {
            set({
              appSettings: {
                ...curSettings,
                companionPin: status.active_pin,
                companionPinLockEnabled: status.pin_lock_enabled,
              },
            });
          }
        }
      } catch (_) {}
    }
  },

  configureCompanionSecurity: async (pinLockEnabled, customPin) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const status: CompanionServerStatus = await invoke('configure_companion_security', {
          pin: customPin && customPin.trim() ? customPin.trim() : null,
          pinLockEnabled,
        });
        if (status) {
          set({ companionStatus: status });
          get().updateSettings({
            companionPin: status.active_pin,
            companionPinLockEnabled: status.pin_lock_enabled,
          });
        }
      } catch (_) {}
    } else {
      get().updateSettings({
        companionPinLockEnabled: pinLockEnabled,
        ...(customPin !== undefined ? { companionPin: customPin } : {}),
      });
    }
  },

  refreshStageLinkSlots: async (refreshPreviews = false) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const slots: StageLinkSlot[] = await invoke('get_stagelink_slots', { refreshPreviews });
        if (Array.isArray(slots)) {
          const prevMap = new Map(get().stageLinkSlots.map((s) => [s.id, s.preview_data_url]));
          const merged = slots.map((s) => ({
            ...s,
            preview_data_url: s.preview_data_url || prevMap.get(s.id),
          }));
          set({ stageLinkSlots: merged });
        }
      } catch (_) {}
    }
  },

  upsertStageLinkSlot: async (input) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const slot: StageLinkSlot = await invoke('upsert_stagelink_slot', { input });
        if (slot) {
          const cur = get().stageLinkSlots;
          const next = cur.some((s) => s.id === slot.id) ? cur.map((s) => (s.id === slot.id ? slot : s)) : [...cur, slot];
          set({ stageLinkSlots: next });
        }
        await get().refreshStageLinkSlots(true);
        get().addEventLog({
          category: 'DISPLAY',
          level: 'INFO',
          severity: 'INFO',
          message: `${input.id ? 'Updated' : 'Created'} Wireless StageLink slot "${slot.name}" (${slot.source_mode} @ ${slot.target_fps} FPS)`,
        });
        return slot;
      } catch (err) {
        console.warn('upsert_stagelink_slot error:', err);
      }
    } else {
      // Browser preview / E2E local fallback
      const cur = get().stageLinkSlots;
      const id = input.id || `stage-${cur.length + 1}`;
      const existing = cur.find((s) => s.id === id);
      const maxW = input.max_width ?? existing?.max_width ?? 1280;
      const slot: StageLinkSlot = {
        id,
        name: input.name,
        stage_zone: input.stage_zone,
        source_mode: input.source_mode,
        primary_source_id: input.primary_source_id,
        primary_source_label: input.primary_source_label,
        secondary_source_id: input.secondary_source_id ?? null,
        secondary_source_label: input.secondary_source_label ?? null,
        split_layout: input.split_layout ?? null,
        target_fps: input.target_fps ?? existing?.target_fps ?? 30,
        max_width: maxW,
        jpeg_quality: maxW <= 960 ? 66 : maxW <= 1280 ? 78 : 88,
        transport_mode: input.transport_mode ?? existing?.transport_mode ?? 'AUTO',
        active_transport: existing?.active_transport ?? 'STANDBY',
        capture_engine: existing?.capture_engine ?? 'DXGI_GPU',
        is_frozen: existing?.is_frozen ?? false,
        is_blackout: existing?.is_blackout ?? false,
        is_flashing: existing?.is_flashing ?? false,
        active_whisper: existing?.active_whisper ?? null,
        connected_clients: existing?.connected_clients ?? 0,
        webrtc_peers: existing?.webrtc_peers ?? 0,
        source_minimized: false,
        source_missing: false,
        live_fps: existing?.live_fps ?? 0,
        rx_fps: existing?.rx_fps ?? 0,
        last_frame_kb: existing?.last_frame_kb ?? 0,
        capture_ms: existing?.capture_ms ?? 0,
        encode_ms: existing?.encode_ms ?? 0,
        glass_latency_ms: existing?.glass_latency_ms ?? 0,
        output_width: maxW,
        output_height: Math.round((maxW * 9) / 16),
        preview_data_url: existing?.preview_data_url ?? null,
      };
      const next = cur.some((s) => s.id === id) ? cur.map((s) => (s.id === id ? slot : s)) : [...cur, slot];
      set({ stageLinkSlots: next });
      return slot;
    }
    return null;
  },

  deleteStageLinkSlot: async (slotId) => {
    const existing = get().stageLinkSlots.find((s) => s.id === slotId);
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('delete_stagelink_slot', { slotId });
        set({ stageLinkSlots: get().stageLinkSlots.filter((s) => s.id !== slotId) });
        if (existing) {
          get().addEventLog({
            category: 'DISPLAY',
            level: 'INFO',
            severity: 'INFO',
            message: `Removed Wireless StageLink slot "${existing.name}"`,
          });
        }
      } catch (_) {}
    } else {
      set({ stageLinkSlots: get().stageLinkSlots.filter((s) => s.id !== slotId) });
    }
  },

  setStageLinkSlotFreeze: async (slotId, frozen) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const updated: StageLinkSlot | null = await invoke('set_stagelink_slot_freeze', { slotId, frozen });
        if (updated) {
          set({ stageLinkSlots: get().stageLinkSlots.map((s) => (s.id === slotId ? updated : s)) });
        }
        await get().refreshStageLinkSlots(true);
      } catch (_) {}
    } else {
      set({
        stageLinkSlots: get().stageLinkSlots.map((s) =>
          s.id === slotId ? { ...s, is_frozen: frozen } : s
        ),
      });
    }
  },

  setStageLinkSlotBlackout: async (slotId, blackout) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const updated: StageLinkSlot | null = await invoke('set_stagelink_slot_blackout', { slotId, blackout });
        if (updated) {
          set({ stageLinkSlots: get().stageLinkSlots.map((s) => (s.id === slotId ? updated : s)) });
        }
        await get().refreshStageLinkSlots(true);
      } catch (_) {}
    } else {
      set({
        stageLinkSlots: get().stageLinkSlots.map((s) =>
          s.id === slotId ? { ...s, is_blackout: blackout } : s
        ),
      });
    }
  },

  flashStageLinkSlot: async (slotId) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const updated: StageLinkSlot | null = await invoke('flash_stagelink_slot', { slotId });
        if (updated) {
          set({ stageLinkSlots: get().stageLinkSlots.map((s) => (s.id === slotId ? updated : s)) });
        }
      } catch (_) {}
    }
  },

  sendStageLinkWhisper: async (slotId, text, tone, durationSecs = 20) => {
    if (!text.trim()) return;
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const updated: StageLinkSlot | null = await invoke('send_stagelink_whisper', {
          slotId,
          message: text.trim(),
          tone,
          durationSeconds: durationSecs,
        });
        if (updated) {
          set({ stageLinkSlots: get().stageLinkSlots.map((s) => (s.id === slotId ? updated : s)) });
        }
        await get().refreshStageLinkSlots(false);
        const slot = get().stageLinkSlots.find((s) => s.id === slotId);
        get().addEventLog({
          category: 'DISPLAY',
          level: tone === 'CRITICAL' ? 'CRITICAL' : tone === 'WARN' ? 'WARN' : 'INFO',
          severity: tone === 'CRITICAL' ? 'CRITICAL' : tone === 'WARN' ? 'WARN' : 'INFO',
          message: `Stage Whisper [${tone}] → "${slot?.name || slotId}": ${text.trim()}`,
        });
      } catch (_) {}
    }
  },

  clearStageLinkWhisper: async (slotId) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const updated: StageLinkSlot | null = await invoke('clear_stagelink_whisper', { slotId });
        if (updated) {
          set({ stageLinkSlots: get().stageLinkSlots.map((s) => (s.id === slotId ? updated : s)) });
        }
        await get().refreshStageLinkSlots(false);
      } catch (_) {}
    }
  },

  broadcastStageLinkWhisper: async (text, tone, durationSecs) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const updated: StageLinkSlot[] = await invoke('broadcast_stagelink_whisper', {
          message: text.trim(),
          tone,
          durationSeconds: durationSecs,
        });
        if (Array.isArray(updated)) {
          const map = new Map(updated.map((s) => [s.id, s]));
          set({
            stageLinkSlots: get().stageLinkSlots.map((s) => map.get(s.id) || s),
          });
        }
        await get().refreshStageLinkSlots(false);
        get().addEventLog({
          category: 'DISPLAY',
          level: tone === 'CRITICAL' ? 'CRITICAL' : tone === 'WARN' ? 'WARN' : 'INFO',
          severity: tone === 'CRITICAL' ? 'CRITICAL' : tone === 'WARN' ? 'WARN' : 'INFO',
          message: `Broadcast Stage Whisper [${tone}] to ALL (${get().stageLinkSlots.length} screens): ${text.trim()}`,
        });
      } catch (_) {}
    }
  },

  clearAllStageLinkWhispers: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const updated: StageLinkSlot[] = await invoke('clear_all_stagelink_whispers');
        if (Array.isArray(updated)) {
          const map = new Map(updated.map((s) => [s.id, s]));
          set({
            stageLinkSlots: get().stageLinkSlots.map((s) => map.get(s.id) || s),
          });
        }
        await get().refreshStageLinkSlots(false);
      } catch (_) {}
    }
  },

  triggerOsDisplayExtend: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke('trigger_os_display_extend');
      } catch (err: any) {
        console.warn('trigger_os_display_extend error:', err);
        return String(err);
      }
    }
    return 'Desktop extension not supported in browser preview';
  },

  openOsDisplaySettings: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke('open_os_display_settings');
      } catch (err: any) {
        console.warn('open_os_display_settings error:', err);
        return String(err);
      }
    }
    return 'Display settings not available in browser preview';
  },

  getWindowThumbnails: async (hwndIds: string[]) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke('get_window_thumbnails', { hwndIds });
      } catch (err) {
        console.warn('get_window_thumbnails error:', err);
      }
    }
    return {};
  },

  setHostSleepInhibit: async (inhibit: boolean) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke('set_host_sleep_inhibit', { inhibit });
      } catch (_) {}
    }
    return false;
  },

  spawnVirtualExtendedDisplay: async (width?: number, height?: number) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('spawn_virtual_extended_display', { width, height });
        await get().refreshLiveDisplays();
        return true;
      } catch (err) {
        console.warn('spawn_virtual_extended_display error:', err);
        return false;
      }
    }
    return false;
  },

  closeVirtualExtendedDisplay: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('close_virtual_extended_display');
        await get().refreshLiveDisplays();
        return true;
      } catch (err) {
        console.warn('close_virtual_extended_display error:', err);
        return false;
      }
    }
    return false;
  },

  refreshVirtualDriverStatus: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const status = (await invoke('get_virtual_driver_status')) as VirtualDriverStatus;
        set({ virtualDriverStatus: status });
        return status;
      } catch (err) {
        console.warn('get_virtual_driver_status error:', err);
      }
    }
    return null;
  },

  installVirtualDisplayDriver: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        set({ isVirtualDriverBusy: true });
        const { invoke } = await import('@tauri-apps/api/core');
        const res = (await invoke('install_os_virtual_display_driver')) as string;
        await new Promise((r) => setTimeout(r, 1000));
        await get().refreshVirtualDriverStatus();
        await get().refreshLiveDisplays();
        return res;
      } catch (err: any) {
        console.warn('install_os_virtual_display_driver error:', err);
        return String(err?.message || err);
      } finally {
        set({ isVirtualDriverBusy: false });
      }
    }
    return 'Driver installation not available in browser mode';
  },

  toggleVirtualDisplay: async (enable: boolean) => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        set({ isVirtualDriverBusy: true });
        const { invoke } = await import('@tauri-apps/api/core');
        const res = (await invoke('toggle_virtual_display_active_state', { enable })) as string;
        await new Promise((r) => setTimeout(r, 1200));
        await get().refreshVirtualDriverStatus();
        await get().refreshLiveDisplays();
        return res;
      } catch (err: any) {
        console.warn('toggle_virtual_display error:', err);
        return String(err?.message || err);
      } finally {
        set({ isVirtualDriverBusy: false });
      }
    }
    return 'Driver toggle not available in browser mode';
  },

  uninstallVirtualDisplayDriver: async () => {
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        set({ isVirtualDriverBusy: true });
        const { invoke } = await import('@tauri-apps/api/core');
        const res = (await invoke('uninstall_os_virtual_display_driver')) as string;
        await get().refreshVirtualDriverStatus();
        await get().refreshLiveDisplays();
        return res;
      } catch (err: any) {
        console.warn('uninstall_os_virtual_display_driver error:', err);
        return String(err?.message || err);
      } finally {
        set({ isVirtualDriverBusy: false });
      }
    }
    return 'Driver uninstallation not available in browser mode';
  },

  stopStageLinkStream: async (slotId?: string) => {
    const target = slotId ? get().stageLinkSlots.find((s) => s.id === slotId) : get().stageLinkSlots[0];
    if (!target) return;
    await get().upsertStageLinkSlot({
      id: target.id,
      name: target.name,
      stage_zone: target.stage_zone,
      source_mode: 'WINDOW',
      primary_source_id: '',
      primary_source_label: '',
      secondary_source_id: null,
      secondary_source_label: null,
      split_layout: target.split_layout,
      target_fps: target.target_fps,
      max_width: target.max_width,
    });
    await get().refreshStageLinkSlots(true);
  },

  importProject: (proj) => {
    if (proj && proj.nodes && proj.edges) {
      const converged = computeConvergence(proj.nodes as any, get().liveDisplays);
      set({
        nodes: converged,
        edges: proj.edges as any,
        selectedElement: null,
      });
    }
  },
}));

// Automatically query real hardware displays and cameras on load and start live thumbnail capture loop
if (typeof window !== 'undefined') {
  setTimeout(() => {
    useRigStore.getState().refreshLiveDisplays().then(() => {
      useRigStore.getState().pollLiveThumbnails();
    });
    useRigStore.getState().refreshLiveCameras();
    useRigStore.getState().refreshCompanionStatus();
    useRigStore.getState().refreshOsWindows();
    useRigStore.getState().refreshStageLinkSlots(false);

    // Hosted Interactive Web Demo bootstrap (ONLY on /demo build/path — zero effect on desktop or clean Playwright E2E)
    const isTauriRuntime = Boolean((window as any).__TAURI_INTERNALS__);
    const isHostedDemo =
      !isTauriRuntime &&
      (import.meta.env?.MODE === 'demo' || window.location?.pathname?.startsWith('/demo'));
    if (isHostedDemo) {
      const st = useRigStore.getState();
      if (st.nodes.length === 0) {
        st.loadTemplate('corp-dual-imag');
        useRigStore.setState({ projectName: 'Keynote_Arena_Demo_Rig', isDirty: false });
      }
      if (st.stageLinkSlots.length === 0) {
        void st.upsertStageLinkSlot({
          id: 'stage-1',
          name: 'Downstage Confidence Tablet',
          stage_zone: 'Downstage Center',
          source_mode: 'WINDOW',
          primary_source_id: 'W:demo-countdown',
          primary_source_label: 'Keynote Stage Countdown Timer (1080p)',
          target_fps: 30,
          max_width: 1280,
          transport_mode: 'AUTO',
        });
      }
      if (st.discoveredLanDevices.length === 0) {
        useRigStore.setState({
          discoveredLanDevices: [
            {
              id: 'lan-demo-1',
              name: 'FOH Dante Digital Mixer (CL5)',
              protocol: 'DANTE',
              ip: '192.168.10.24',
              port: 4455,
              serviceType: '_netaudio-arc._udp.local',
              hostName: 'foh-cl5.local',
              details: '64x64 Dante Primary Audio Network (Simulated Demo)',
            },
            {
              id: 'lan-demo-2',
              name: 'Stage Left NDI Studio Decoder',
              protocol: 'NDI',
              ip: '192.168.10.42',
              port: 5961,
              serviceType: '_ndi._tcp.local',
              hostName: 'ndi-stage-left.local',
              details: 'NDI 5 Full Bandwidth 4K60 Decoder (Simulated Demo)',
            },
          ],
        });
      }
    }
  }, 100);

  // Demand-driven StageLink & OS Window Director polling (0% CPU in Planner Studio)
  setInterval(() => {
    const st = useRigStore.getState();
    const isLiveView = st.appMode === 'LIVE' || st.appMode === 'LIVE_MAP' || st.appMode === 'STAGE_DISPLAYS';
    if (isLiveView || st.stageLinkModalOpen || st.mobileModalOpen || st.stagePairModalOpen) {
      st.refreshOsWindows();
      st.refreshStageLinkSlots(st.appMode === 'STAGE_DISPLAYS');
      st.refreshCompanionStatus();
    }
  }, 1500);

  // Listen for hardware camera hotplug events (plugging in USB webcam or connecting Iriun phone)
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      useRigStore.getState().refreshLiveCameras();
    });
  }

  // High-Speed polling loop for live display previews
  setInterval(() => {
    useRigStore.getState().pollLiveThumbnails();
  }, 50);

  // Anti-Dimming Heartbeat Runner (Defeats Samsung / LG TV Eco Sensor Dimming on Static Slides)
  setInterval(() => {
    const state = useRigStore.getState();
    if (state.appSettings?.antiDimmingHeartbeatEnabled) {
      let beacon = document.getElementById('xteon-anti-dim-beacon');
      if (!beacon) {
        beacon = document.createElement('div');
        beacon.id = 'xteon-anti-dim-beacon';
        beacon.style.position = 'fixed';
        beacon.style.top = '0px';
        beacon.style.left = '0px';
        beacon.style.width = '1px';
        beacon.style.height = '1px';
        beacon.style.pointerEvents = 'none';
        beacon.style.zIndex = '99999';
        document.body.appendChild(beacon);
      }
      beacon.style.backgroundColor =
        beacon.style.backgroundColor === 'rgba(0, 0, 0, 0.01)'
          ? 'rgba(1, 1, 1, 0.02)'
          : 'rgba(0, 0, 0, 0.01)';
    }
  }, 20000);
}

