import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { DeviceCategory, PortDefinition, PortType } from '../../types';
import { useRigStore } from '../../store/useRigStore';
import { X, Plus, Trash2, Wrench, CheckCircle2 } from 'lucide-react';

interface CustomGearModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PORT_OPTIONS: { value: PortType; label: string; bw: number }[] = [
  { value: 'HDMI_2_0', label: 'HDMI 2.0 (18G)', bw: 18 },
  { value: 'HDMI_2_1', label: 'HDMI 2.1 (48G)', bw: 48 },
  { value: 'DP_1_4', label: 'DisplayPort 1.4 (32.4G)', bw: 32.4 },
  { value: 'SDI_12G', label: '12G-SDI (11.88G)', bw: 11.88 },
  { value: 'SDI_3G', label: '3G-SDI (2.97G)', bw: 2.97 },
  { value: 'HDBASET_CAT6', label: 'HDBaseT Cat6A', bw: 18 },
  { value: 'FIBER_HDMI', label: 'Optical Fiber', bw: 48 },
  { value: 'USB_C_DP', label: 'USB-C / DP Alt', bw: 32.4 },
  { value: 'USB_UVC', label: 'USB3 UVC Capture', bw: 5 },
  { value: 'NDI_GBE', label: 'NDI GbE', bw: 1 },
  { value: 'DANTE_AES67', label: 'Dante / AES67 Audio', bw: 1 },
  { value: 'XLR_AUDIO', label: 'XLR Balanced Audio', bw: 0.01 },
  { value: 'ETHERNET_1G', label: '1GbE Control / LAN', bw: 1 },
  { value: 'ETHERNET_10G', label: '10GbE AV-over-IP', bw: 10 },
  { value: 'DMX_ARTNET', label: 'DMX / Art-Net / sACN', bw: 0.1 },
  { value: 'WIRELESS', label: 'Wireless 5/6GHz', bw: 12 },
];

export const CustomGearModal: React.FC<CustomGearModalProps> = ({ isOpen, onClose }) => {
  const { saveCustomHardwareTemplate, addCustomDeviceNode, showToast } = useRigStore();

  const [label, setLabel] = useState('');
  const [modelName, setModelName] = useState('');
  const [category, setCategory] = useState<DeviceCategory>('AUDIO');
  const [desc, setDesc] = useState('');
  const [inputs, setInputs] = useState<{ uid: string; name: string; type: PortType }[]>([
    { uid: 'in-init-1', name: 'Main In 1', type: 'XLR_AUDIO' },
  ]);
  const [outputs, setOutputs] = useState<{ uid: string; name: string; type: PortType }[]>([
    { uid: 'out-init-1', name: 'Main Out 1', type: 'DANTE_AES67' },
  ]);

  const resetForm = () => {
    setLabel('');
    setModelName('');
    setCategory('AUDIO');
    setDesc('');
    setInputs([{ uid: `in-${Date.now()}`, name: 'Main In 1', type: 'XLR_AUDIO' }]);
    setOutputs([{ uid: `out-${Date.now()}`, name: 'Main Out 1', type: 'DANTE_AES67' }]);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const hasAtLeastOnePort = inputs.length + outputs.length > 0;
  const canSubmit = Boolean(label.trim()) && hasAtLeastOnePort;

  const toPortDefs = (list: { name: string; type: PortType }[], dir: 'INPUT' | 'OUTPUT'): PortDefinition[] =>
    list.map((p, idx) => {
      const spec = PORT_OPTIONS.find((o) => o.value === p.type);
      return {
        id: `${dir === 'INPUT' ? 'p-in' : 'p-out'}-${idx + 1}`,
        name: p.name.trim() || `${dir === 'INPUT' ? 'In' : 'Out'} ${idx + 1}`,
        type: p.type,
        direction: dir,
        maxBandwidthGbps: spec?.bw ?? 18,
      };
    });

  const handleCreate = (placeOnCanvas: boolean) => {
    if (!canSubmit) return;
    const saved = saveCustomHardwareTemplate({
      label: label.trim(),
      customModelName: modelName.trim() || label.trim(),
      category,
      desc: desc.trim() || 'Custom venue hardware device',
      inputPorts: toPortDefs(inputs, 'INPUT'),
      outputPorts: toPortDefs(outputs, 'OUTPUT'),
    });
    if (placeOnCanvas) {
      addCustomDeviceNode(saved.id);
    }
    showToast({
      title: `Saved "${saved.label}" to Hardware Library`,
      message: placeOnCanvas ? 'Placed on Plan canvas & saved for reuse' : 'Available under Custom Venue Gear',
      tone: 'SUCCESS',
    });
    resetForm();
    onClose();
  };

  const modalNode = (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90dvh] rounded-2xl bg-[var(--bg-card)] border-2 border-[var(--border-color)] shadow-2xl overflow-hidden flex flex-col text-[var(--text-primary)] font-mono"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--bg-header)] border-b border-[var(--border-color)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-400 shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">Create Custom Venue Gear</h3>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Define your venue&apos;s exact console, processor, matrix, or stagebox once &amp; reuse across rigs
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close custom gear modal"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-subcard)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto min-h-0 flex-1 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Device Name *</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Yamaha DM7 Console"
                data-testid="custom-gear-name-input"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DeviceCategory)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
              >
                <option value="SOURCE">Video Source</option>
                <option value="SWITCHER">Switcher / Matrix</option>
                <option value="DISTRIBUTION">Distribution / Splitter</option>
                <option value="CONVERTER">Converter / Extender</option>
                <option value="PROCESSOR">LED / Wall Processor</option>
                <option value="SINK">Display / Projector / Sink</option>
                <option value="AUDIO">Audio &amp; DSP</option>
                <option value="NETWORK">AV-over-IP &amp; Network</option>
                <option value="CONTROL">Show Control &amp; Comms</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Manufacturer / Model</label>
              <input
                type="text"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="e.g. Yamaha DM7-EX 120ch"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Short Description</label>
              <input
                type="text"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="e.g. FOH Main Digital Mixing Desk"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Input Ports */}
          <div className="space-y-2 p-3 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)]">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase font-bold text-cyan-400">Input Ports ({inputs.length})</span>
              <button
                type="button"
                onClick={() =>
                  setInputs([...inputs, { uid: `in-${Date.now()}-${inputs.length}`, name: `In ${inputs.length + 1}`, type: 'HDMI_2_0' }])
                }
                className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Input</span>
              </button>
            </div>
            {inputs.map((p, i) => (
              <div key={p.uid} className="flex items-center gap-2">
                <input
                  type="text"
                  value={p.name}
                  onChange={(e) => {
                    const next = [...inputs];
                    next[i] = { ...next[i], name: e.target.value };
                    setInputs(next);
                  }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-xs"
                />
                <select
                  value={p.type}
                  onChange={(e) => {
                    const next = [...inputs];
                    next[i] = { ...next[i], type: e.target.value as PortType };
                    setInputs(next);
                  }}
                  className="min-w-0 max-w-[180px] px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-xs"
                >
                  {PORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setInputs(inputs.filter((_, idx) => idx !== i))}
                  className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                  title="Remove input"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Output Ports */}
          <div className="space-y-2 p-3 rounded-xl bg-[var(--bg-subcard)] border border-[var(--border-color)]">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase font-bold text-emerald-400">Output Ports ({outputs.length})</span>
              <button
                type="button"
                onClick={() =>
                  setOutputs([...outputs, { uid: `out-${Date.now()}-${outputs.length}`, name: `Out ${outputs.length + 1}`, type: 'HDMI_2_0' }])
                }
                className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Output</span>
              </button>
            </div>
            {outputs.map((p, i) => (
              <div key={p.uid} className="flex items-center gap-2">
                <input
                  type="text"
                  value={p.name}
                  onChange={(e) => {
                    const next = [...outputs];
                    next[i] = { ...next[i], name: e.target.value };
                    setOutputs(next);
                  }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-xs"
                />
                <select
                  value={p.type}
                  onChange={(e) => {
                    const next = [...outputs];
                    next[i] = { ...next[i], type: e.target.value as PortType };
                    setOutputs(next);
                  }}
                  className="min-w-0 max-w-[180px] px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-xs"
                >
                  {PORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setOutputs(outputs.filter((_, idx) => idx !== i))}
                  className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                  title="Remove output"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[var(--bg-header)] border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-subcard)] border border-[var(--border-color)] text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {!hasAtLeastOnePort && (
              <span className="text-[10px] text-amber-400">Add at least 1 port</span>
            )}
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => handleCreate(false)}
              className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              Save to Library
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => handleCreate(true)}
              data-testid="custom-gear-save-place-btn"
              className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Save &amp; Place on Rig</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
