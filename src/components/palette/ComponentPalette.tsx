import React, { useState } from 'react';
import { useRigStore } from '../../store/useRigStore';
import { DeviceCategory, DeviceType } from '../../types';
import { CustomGearModal } from '../modals/CustomGearModal';
import {
  Server,
  Split,
  RefreshCw,
  Cpu,
  Monitor,
  Plus,
  ChevronDown,
  ChevronRight,
  Search,
  Sliders,
  Radio,
  FilePlus2,
  Sparkles,
  PanelLeftClose,
  ExternalLink,
  Volume2,
  Network,
  Wrench,
  Trash2,
} from 'lucide-react';

interface PaletteItem {
  category: DeviceCategory;
  deviceType: DeviceType;
  label: string;
  desc: string;
  defaultPorts: string;
}

const hardwareCatalog: { category: DeviceCategory; label: string; icon: React.ReactNode; items: PaletteItem[] }[] = [
  {
    category: 'SOURCE',
    label: '1. Video Sources & Capture',
    icon: <Server className="w-4 h-4 text-blue-400" />,
    items: [
      { category: 'SOURCE', deviceType: 'LAPTOP', label: 'Presentation Laptop', desc: 'Host / Guest speaker laptop', defaultPorts: '1x HDMI 2.0, 1x USB-C DP' },
      { category: 'SOURCE', deviceType: 'MEDIA_SERVER', label: 'FOH Media Server', desc: 'Workstation driving live media, presentation & video playout', defaultPorts: '4x DP 1.4 / HDMI 2.0 Outputs' },
      { category: 'SOURCE', deviceType: 'CAMERA_PTZ', label: 'PTZ Robotic Camera', desc: 'NDI / 12G-SDI remote robotic camera', defaultPorts: '1x 12G-SDI, 1x HDMI, 1x NDI' },
      { category: 'SOURCE', deviceType: 'CAMERA_SDI', label: 'Studio Broadcast Camera', desc: 'Broadcast camera feed over BNC', defaultPorts: '1x 12G-SDI Out' },
      { category: 'SOURCE', deviceType: 'CAPTURE_CARD_USB', label: 'USB3 / UVC 4K Capture Card', desc: 'Magewell USB / Elgato Cam Link 4K ingest', defaultPorts: 'HDMI / SDI In -> USB3 UVC' },
      { category: 'SOURCE', deviceType: 'CAPTURE_CARD_PCIE', label: 'Multi-Channel SDI Capture', desc: 'Blackmagic DeckLink Duo / Quad PCIe card', defaultPorts: '2x 12G-SDI In, 2x SDI Out' },
      { category: 'SOURCE', deviceType: 'PLAYBACK_RECORDER', label: 'HyperDeck Recorder/Player', desc: 'Broadcast video deck playback & record', defaultPorts: '12G-SDI & HDMI Playback + Loop' },
      { category: 'SOURCE', deviceType: 'WIRELESS_GATEWAY', label: 'Wireless Screen Gateway', desc: 'Hardware Wireless Screen Receiver / Casting Gateway', defaultPorts: 'Wireless In -> HDMI Out' },
    ],
  },
  {
    category: 'SWITCHER',
    label: '2. Switchers & Matrices',
    icon: <Sliders className="w-4 h-4 text-amber-400" />,
    items: [
      { category: 'SWITCHER', deviceType: 'SEAMLESS_SWITCHER', label: 'Seamless Presentation Switcher', desc: 'Roland V-160HD / Barco S3-4K Switcher', defaultPorts: '4 In -> PGM, AUX, Multiview Out' },
      { category: 'SWITCHER', deviceType: 'PRODUCTION_SWITCHER', label: 'Production Vision Switcher', desc: 'Blackmagic ATEM Constellation 4K', defaultPorts: '4 In -> PGM 1/2, AUX, Multiview' },
      { category: 'SWITCHER', deviceType: 'MATRIX_4X4', label: '4x4 Matrix Router', desc: 'Extron / Kramer 4K Matrix Switcher', defaultPorts: '4 Inputs <-> 4 Outputs (HDMI 2.0)' },
      { category: 'SWITCHER', deviceType: 'MATRIX_8X8', label: '8x8 Matrix Router', desc: 'Blackmagic Smart Videohub 8x8', defaultPorts: '8 Inputs <-> 8 Outputs (HDMI/SDI)' },
      { category: 'SWITCHER', deviceType: 'MATRIX_16X16', label: '16x16 Matrix Router', desc: 'Enterprise Broadcast Router', defaultPorts: '16 Inputs <-> 16 Outputs' },
    ],
  },
  {
    category: 'DISTRIBUTION',
    label: '3. Splitters & Distribution',
    icon: <Split className="w-4 h-4 text-purple-400" />,
    items: [
      { category: 'DISTRIBUTION', deviceType: 'SPLITTER_1X2', label: '1x2 HDMI Splitter', desc: 'Compact dual display clone splitter', defaultPorts: '1 In -> 2 Out (HDMI 2.0)' },
      { category: 'DISTRIBUTION', deviceType: 'SPLITTER_1X4', label: '1x4 HDMI Distribution Amp', desc: 'Kramer VM-4H2 4K60 Splitter', defaultPorts: '1 In -> 4 Out (HDMI 2.0)' },
      { category: 'DISTRIBUTION', deviceType: 'SPLITTER_1X8', label: '1x8 HDMI Distribution Amp', desc: 'High-density stage splitter', defaultPorts: '1 In -> 8 Out (HDMI 2.0)' },
      { category: 'DISTRIBUTION', deviceType: 'SPLITTER_1X16', label: '1x16 HDMI Splitter', desc: 'Multi-room overflow distribution', defaultPorts: '1 In -> 16 Out (HDMI 2.0)' },
    ],
  },
  {
    category: 'CONVERTER',
    label: '4. Extenders & Converters',
    icon: <RefreshCw className="w-4 h-4 text-pink-400" />,
    items: [
      { category: 'CONVERTER', deviceType: 'DECIMATOR_MD_HX', label: 'Decimator MD-HX Cross-Converter', desc: 'HDMI <-> 3G-SDI Cross-Converter & Scaler', defaultPorts: 'HDMI/SDI In -> 2x SDI Out + Scaled HDMI' },
      { category: 'CONVERTER', deviceType: 'DECIMATOR_12G_CROSS', label: 'Decimator 12G-CROSS 4K', desc: '12G-SDI & HDMI 2.0 4K Cross Converter', defaultPorts: '4K HDMI/SDI In -> 4x 12G-SDI Out' },
      { category: 'CONVERTER', deviceType: 'HDBASET_TX', label: 'HDBaseT 4K Transmitter (TX)', desc: '100m Cat6A Long-Reach Video Sender', defaultPorts: 'HDMI In -> HDBaseT Cat6 Out' },
      { category: 'CONVERTER', deviceType: 'HDBASET_RX', label: 'HDBaseT 4K Receiver (RX)', desc: '100m Cat6A Long-Reach Video Receiver', defaultPorts: 'HDBaseT In -> HDMI Out' },
      { category: 'CONVERTER', deviceType: 'FIBER_TRANSCEIVER', label: 'Optical Fiber HDMI Transceiver', desc: '300m Single-Mode Optical Extender', defaultPorts: 'HDMI In -> Fiber Optic Out' },
      { category: 'CONVERTER', deviceType: 'WIRELESS_VIDEO_TX', label: 'Zero-Delay Wireless TX/RX', desc: 'Teradek Bolt 4K LT / Hollyland Mars', defaultPorts: 'SDI/HDMI In -> Wireless Beam' },
    ],
  },
  {
    category: 'PROCESSOR',
    label: '5. LED & Wall Processors',
    icon: <Cpu className="w-4 h-4 text-cyan-400" />,
    items: [
      { category: 'PROCESSOR', deviceType: 'NOVASTAR_MCTRL4K', label: 'NovaStar MCTRL4K Processor', desc: 'Flagship 4K UHD LED Controller', defaultPorts: 'DP 1.4 / HDMI 2.0 -> 16x RJ45 Out' },
      { category: 'PROCESSOR', deviceType: 'NOVASTAR_MX40_PRO', label: 'NovaStar MX40 Pro COEX', desc: 'Next-Gen 8K/4K COEX Processor', defaultPorts: 'DP 1.4 / 12G-SDI -> 20x 5G Ports' },
      { category: 'PROCESSOR', deviceType: 'NOVASTAR_VX4S', label: 'NovaStar VX4S / VX600', desc: 'All-in-One Controller & Scaler', defaultPorts: 'HDMI/DVI/SDI In -> 4x RJ45 Out' },
      { category: 'PROCESSOR', deviceType: 'BROMPTON_SX40', label: 'Brompton Tessera SX40 4K', desc: 'High-end Broadcast LED Processor', defaultPorts: '12G-SDI / HDMI -> 4x 10G Optical' },
      { category: 'PROCESSOR', deviceType: 'DATAPATH_FX4', label: 'Datapath Fx4 Video Wall Scaler', desc: '4K Display Controller for 4 Displays', defaultPorts: '4K DP In -> 4x HDMI Outputs' },
    ],
  },
  {
    category: 'SINK',
    label: '6. Displays, Projectors & Sinks',
    icon: <Monitor className="w-4 h-4 text-emerald-400" />,
    items: [
      { category: 'SINK', deviceType: 'COMMERCIAL_TV', label: 'Commercial Flat Panel TV', desc: 'Multi-input 4K UHD Stage Display (1..4 HDMIs)', defaultPorts: '3x HDMI Inputs (Configurable)' },
      { category: 'SINK', deviceType: 'PROJECTOR', label: 'Venue Laser Projector', desc: '20K-lumen long-throw stage projector', defaultPorts: 'HDMI 2.0, 12G-SDI, HDBaseT In' },
      { category: 'SINK', deviceType: 'LED_WALL', label: 'Direct-View LED Video Wall', desc: 'Custom cabinet grid & pixel pitch wall', defaultPorts: '4x Trunk Ports (Configurable)' },
      { category: 'SINK', deviceType: 'CONFIDENCE_MONITOR', label: 'Downstage Confidence DSM', desc: 'Speaker / Presenter downstage confidence monitor', defaultPorts: 'HDMI 2.0 In, 3G-SDI In' },
      { category: 'SINK', deviceType: 'STAGE_TIMER_DISPLAY', label: 'Stage Countdown & Cue Monitor', desc: 'Wireless StageLink or HDMI stage timer display', defaultPorts: 'StageLink Wi-Fi + HDMI Backup' },
      { category: 'SINK', deviceType: 'STUDIO_MULTIVIEW', label: 'Studio Multiview Monitor', desc: 'Multi-screen quad-split monitoring display', defaultPorts: '2x HDMI 2.0, 1x DP 1.4' },
      { category: 'SINK', deviceType: 'STREAMING_ENCODER', label: 'Live Broadcast Streamer', desc: 'RTMP / SRT Cloud Streaming Output', defaultPorts: '12G-SDI & HDMI In -> Cloud Stream' },
    ],
  },
  {
    category: 'AUDIO',
    label: '7. Audio & DSP Systems',
    icon: <Volume2 className="w-4 h-4 text-rose-400" />,
    items: [
      { category: 'AUDIO', deviceType: 'DIGITAL_MIXER', label: 'FOH Digital Mixing Console', desc: 'Wing / SQ / Avantis / DM7 / X32 console', defaultPorts: 'XLR, Dante/AES67, Control LAN' },
      { category: 'AUDIO', deviceType: 'DANTE_STAGEBOX', label: 'Dante / AES67 Stagebox', desc: '32x16 Digital stagebox over Cat6A', defaultPorts: 'XLR In -> Dante Pri/Sec' },
      { category: 'AUDIO', deviceType: 'AUDIO_INTERFACE', label: 'Broadcast Audio Interface', desc: 'USB / Dante audio bridge to FOH workstation', defaultPorts: 'Dante In -> USB / XLR Out' },
      { category: 'AUDIO', deviceType: 'PA_DELAY_TOWER', label: 'Active PA / Delay Speaker Stack', desc: 'Main PA or time-aligned arena delay tower', defaultPorts: 'XLR & Dante In + Thru' },
      { category: 'AUDIO', deviceType: 'IEM_WIRELESS_RACK', label: 'Wireless RF Mic & IEM Rack', desc: 'Shure Axient / Sennheiser EW-DX RF rack', defaultPorts: 'Dante Pri/Sec + Control LAN' },
    ],
  },
  {
    category: 'NETWORK',
    label: '8. AV-over-IP & Networking',
    icon: <Network className="w-4 h-4 text-sky-400" />,
    items: [
      { category: 'NETWORK', deviceType: 'AV_NETWORK_SWITCH', label: 'Managed Pro AV Switch', desc: 'Netgear M4250 / IGMPv3 AV-over-IP Switch', defaultPorts: '10G SFP+, NDI, Dante, PoE+ LAN' },
      { category: 'NETWORK', deviceType: 'NDI_ENCODER_DECODER', label: 'NDI 4K Bi-Directional Bridge', desc: 'Kiloview N60 / BirdDog SDI/HDMI <-> NDI', defaultPorts: '12G-SDI/HDMI <-> NDI GbE' },
      { category: 'NETWORK', deviceType: 'STAGE_WIFI_AP', label: 'Dedicated Stage Wi-Fi 6E AP', desc: 'Low-latency local AP for StageLink tablets', defaultPorts: 'PoE+ 1GbE -> 5/6GHz StageLink' },
    ],
  },
  {
    category: 'CONTROL',
    label: '9. Show Control & Comms',
    icon: <Radio className="w-4 h-4 text-yellow-400" />,
    items: [
      { category: 'CONTROL', deviceType: 'STREAM_DECK_CONTROL', label: 'Show Controller / Companion', desc: 'Stream Deck XL + Bitfocus Companion OSC', defaultPorts: 'USB-C -> OSC / LAN Control' },
      { category: 'CONTROL', deviceType: 'LIGHTING_CONSOLE', label: 'Lighting Console (DMX/sACN)', desc: 'grandMA3 / MagicQ / Onyx lighting desk', defaultPorts: 'LAN Sync -> Art-Net / sACN Out' },
      { category: 'CONTROL', deviceType: 'INTERCOM_BASE', label: 'Production Intercom Base', desc: 'Wireless DECT / RF crew comms hub', defaultPorts: 'XLR / Dante -> Crew Beltpacks' },
    ],
  },
];

export const ComponentPalette: React.FC = () => {
  const {
    addDeviceNode,
    addCustomDeviceNode,
    customHardwareTemplates,
    deleteCustomHardwareTemplate,
    createNewPlan,
    loadSampleRig,
    nodes,
    paletteDockState,
    setPaletteDockState,
  } = useRigStore();
  const [search, setSearch] = useState('');
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    SOURCE: true,
    SWITCHER: true,
    DISTRIBUTION: true,
    CONVERTER: false,
    PROCESSOR: false,
    SINK: true,
    AUDIO: true,
    NETWORK: true,
    CONTROL: false,
    CUSTOM: true,
  });

  const toggleCategory = (cat: string) => {
    setOpenCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const q = search.trim().toLowerCase();
  const filteredCatalog = hardwareCatalog
    .map((cat) => ({
      ...cat,
      items: cat.items.filter(
        (item) =>
          !q ||
          item.label.toLowerCase().includes(q) ||
          item.desc.toLowerCase().includes(q) ||
          item.defaultPorts.toLowerCase().includes(q)
      ),
    }))
    .filter((cat) => cat.items.length > 0);

  const filteredCustom = customHardwareTemplates.filter(
    (t) =>
      !q ||
      t.label.toLowerCase().includes(q) ||
      t.customModelName.toLowerCase().includes(q) ||
      t.desc.toLowerCase().includes(q)
  );

  return (
    <div className="w-full bg-[var(--bg-header)] border-r border-[var(--border-color)] flex flex-col h-full select-none text-[var(--text-primary)]">
      {/* Top Header & New Plan / Sample Actions */}
      <div className="p-3.5 border-b border-[var(--border-color)] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] truncate">
              Hardware Library
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[10px] font-mono text-[var(--text-muted)] mr-1">
              {nodes.length} Placed
            </span>
            {paletteDockState === 'DOCKED' && (
              <>
                <button
                  onClick={() => setPaletteDockState('DETACHED')}
                  className="p-1 rounded bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] text-[var(--text-muted)] hover:text-cyan-400 border border-[var(--border-color)] transition cursor-pointer"
                  title="Pop out into floating window"
                >
                  <ExternalLink className="w-3 h-3" />
                </button>
                <button
                  onClick={() => setPaletteDockState('COLLAPSED')}
                  className="p-1 rounded bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] text-[var(--text-muted)] hover:text-cyan-400 border border-[var(--border-color)] transition cursor-pointer"
                  title="Collapse sidebar panel (Ctrl+B)"
                >
                  <PanelLeftClose className="w-3 h-3" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Quick Plan Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => {
              if (nodes.length > 0 && !window.confirm('Start a new blank plan? All unsaved canvas nodes will be cleared.')) {
                return;
              }
              createNewPlan();
            }}
            className="py-1.5 px-2.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono font-bold transition flex items-center justify-center gap-1.5 shadow-sm text-[var(--accent-cyan)] cursor-pointer"
            title="Clear canvas and create a brand new blank plan"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>New Plan</span>
          </button>

          <button
            onClick={() => {
              if (nodes.length > 0 && !window.confirm('Load sample rig? Current canvas will be replaced.')) {
                return;
              }
              loadSampleRig();
            }}
            className="py-1.5 px-2.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-mono font-bold transition flex items-center justify-center gap-1.5 shadow-sm text-[var(--accent-amber)] cursor-pointer"
            title="Load a standard reference rig (1 Media Server -> 1x4 Splitter -> 3 TVs)"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Sample Rig</span>
          </button>
        </div>

        {/* Create Custom Venue Gear CTA */}
        <button
          onClick={() => setCustomModalOpen(true)}
          data-testid="palette-add-custom-gear-btn"
          className="w-full py-1.5 px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-mono font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>+ Create Custom Venue Gear</span>
        </button>

        {/* Search Bar */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SDI, Dante, NDI, mixer, TV..."
            data-testid="palette-search-input"
            className="w-full bg-[var(--bg-subcard)] border border-[var(--border-color)] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-cyan-400 font-mono"
          />
        </div>
      </div>

      {/* Catalog List */}
      <div className="flex-1 overflow-y-auto min-h-0 p-2.5 space-y-2.5">
        {/* Custom Venue Gear Section */}
        {filteredCustom.length > 0 && (
          <div className="rounded-xl overflow-hidden border border-cyan-500/35 bg-[var(--bg-card)]">
            <button
              onClick={() => toggleCategory('CUSTOM')}
              className="w-full px-3 py-2 bg-cyan-950/30 hover:opacity-90 flex items-center justify-between text-left transition border-b border-[var(--border-color)] cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Wrench className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="font-mono text-xs font-bold text-cyan-300 truncate">
                  Custom Venue Gear ({filteredCustom.length})
                </span>
              </div>
              {(q ? true : openCategories.CUSTOM !== false) ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              )}
            </button>
            {(q ? true : openCategories.CUSTOM !== false) && (
              <div className="p-1.5 space-y-1">
                {filteredCustom.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => addCustomDeviceNode(item.id)}
                    className="p-2 rounded-lg hover:bg-[var(--bg-subcard)] border border-transparent hover:border-cyan-500/40 cursor-pointer transition group"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="font-mono text-xs font-bold text-[var(--text-primary)] group-hover:text-cyan-400 truncate">
                        {item.label}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteCustomHardwareTemplate(item.id);
                          }}
                          className="p-1 rounded text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                          title="Delete custom gear template"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                        <Plus className="w-3.5 h-3.5 text-cyan-400" />
                      </div>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">{item.customModelName}</div>
                    <div className="text-[9px] font-mono text-cyan-400/80 mt-0.5">
                      {item.inputPorts.length} In • {item.outputPorts.length} Out ({item.category})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {filteredCatalog.map((cat) => {
          const isOpen = q ? true : openCategories[cat.category] !== false;
          return (
            <div key={cat.category} className="rounded-xl overflow-hidden border border-[var(--border-color)] bg-[var(--bg-card)]">
              <button
                onClick={() => toggleCategory(cat.category)}
                className="w-full px-3 py-2 bg-[var(--bg-subcard)] hover:opacity-90 flex items-center justify-between text-left transition border-b border-[var(--border-color)] cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="shrink-0">{cat.icon}</span>
                  <span className="font-mono text-xs font-bold text-[var(--text-primary)] truncate">
                    {cat.label}
                  </span>
                </div>
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                )}
              </button>

              {isOpen && (
                <div className="p-1.5 space-y-1">
                  {cat.items.map((item) => (
                    <div
                      key={item.deviceType}
                      onClick={() => addDeviceNode(item.deviceType)}
                      className="p-2 rounded-lg hover:bg-[var(--bg-subcard)] border border-transparent hover:border-[var(--border-color)] cursor-pointer transition group"
                      data-testid={`palette-item-${item.deviceType.toLowerCase()}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-mono text-xs font-bold text-[var(--text-primary)] group-hover:text-cyan-400 transition truncate">
                          {item.label}
                        </div>
                        <Plus className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-cyan-400 shrink-0 transition" />
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5 leading-snug">{item.desc}</div>
                      <div className="text-[9px] font-mono text-cyan-400/80 mt-1 truncate">{item.defaultPorts}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <CustomGearModal isOpen={customModalOpen} onClose={() => setCustomModalOpen(false)} />
    </div>
  );
};
