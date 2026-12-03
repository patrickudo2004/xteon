import React, { useEffect, useState } from 'react';
import { useRigStore } from '../../store/useRigStore';
import { resolveCableRows } from '../../utils/rigExportHelpers';
import { captureSchematicDataUrl } from '../../utils/imageExport';
import { exportFullBlueprintPdf } from './PatchSheetExporter';
import { MediaAttachment } from '../../types';
import { X, Printer, Download, RefreshCw, Camera } from 'lucide-react';

interface PrintableBlueprintModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PrintableBlueprintModal: React.FC<PrintableBlueprintModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { nodes, edges, projectName, projectVenue, projectAuthor, showToast } = useRigStore();
  const [schematicPreviewUrl, setSchematicPreviewUrl] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [savingPdf, setSavingPdf] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setCapturing(true);
    captureSchematicDataUrl(nodes, {
      projectName,
      venue: projectVenue,
      author: projectAuthor,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    })
      .then((url) => {
        if (!cancelled) setSchematicPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSchematicPreviewUrl(null);
      })
      .finally(() => {
        if (!cancelled) setCapturing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, nodes, edges, projectName, projectVenue, projectAuthor]);

  if (!isOpen) return null;

  const resolvedEdges = resolveCableRows(nodes, edges);

  const attachedPhotos: Array<{ owner: string; subtitle: string; photo: MediaAttachment }> = [];
  nodes.forEach((n) => {
    (n.data.photos || []).forEach((p) => {
      attachedPhotos.push({
        owner: `${n.data.label} (${n.data.category})`,
        subtitle: `${n.data.stageZone || 'Stage'} • ${p.caption || p.name}`,
        photo: p,
      });
    });
  });
  edges.forEach((e, idx) => {
    const r = resolvedEdges[idx];
    (e.data?.photos || []).forEach((p) => {
      attachedPhotos.push({
        owner: `${r.cableTag}: ${r.sourceLabel} → ${r.targetLabel}`,
        subtitle: `${r.cableTypeLabel} (${r.lengthMeters}m) • ${p.caption || p.name}`,
        photo: p,
      });
    });
  });

  const handlePrint = () => {
    window.print();
  };

  const handleSavePdf = async () => {
    setSavingPdf(true);
    try {
      const res = await exportFullBlueprintPdf(
        nodes,
        edges,
        { projectName, venue: projectVenue, author: projectAuthor },
        schematicPreviewUrl
      );
      if (res.saved) {
        showToast({
          title: `Saved "${res.fileName}"`,
          message: res.path || 'Production blueprint PDF exported',
          tone: 'SUCCESS',
          filePath: res.path,
        });
      }
    } finally {
      setSavingPdf(false);
    }
  };

  const currentDate = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-6 overflow-y-auto font-sans"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden text-slate-100"
      >
        {/* Modal Toolbar (Hidden during print) */}
        <div className="p-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-400 font-bold font-mono shrink-0">
              📐
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-mono font-bold uppercase tracking-wide text-white truncate">
                FOH Production Blueprint & Signal Schematic
              </h2>
              <p className="text-[11px] text-slate-400 font-mono truncate">
                Full rig diagram, Equipment BOM, Cable Schedule & Site Reference Photos (A3 / Tabloid)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleSavePdf}
              disabled={savingPdf}
              className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold font-mono text-xs flex items-center gap-1.5 transition shadow-lg cursor-pointer"
            >
              {savingPdf ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Save Blueprint PDF...</span>
            </button>
            <button
              onClick={handlePrint}
              className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold font-mono text-xs flex items-center gap-1.5 transition shadow-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
              aria-label="Close blueprint modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Blueprint Canvas */}
        <div
          id="xteon-printable-blueprint"
          className="p-6 sm:p-8 bg-white text-slate-950 overflow-y-auto min-h-0 flex-1 font-mono text-xs print:p-0 print:m-0 print:text-black"
        >
          {/* Header Block */}
          <div className="border-4 border-slate-950 p-4 mb-6">
            <div className="flex justify-between items-start border-b-2 border-slate-950 pb-3 mb-3 gap-4">
              <div>
                <h1 className="text-2xl font-black tracking-wider uppercase">
                  {projectName || 'XTEON STAGING RIG PLAN'}
                </h1>
                <div className="text-xs font-bold text-slate-700 uppercase mt-0.5">
                  Venue: {projectVenue || 'Main Venue'} • Prepared By: {projectAuthor || 'Technical Director'}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-black tracking-widest text-slate-900">
                  XTEON PRO AV
                </div>
                <div className="text-[10px] text-slate-600">
                  Date: {currentDate}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] uppercase font-bold text-slate-800">
              <div>Total Devices: {nodes.length}</div>
              <div>Total Cables: {edges.length}</div>
              <div>Reference Photos: {attachedPhotos.length}</div>
              <div>Standard: SMPTE / CEA-861-G</div>
            </div>
          </div>

          {/* Section 1: Visual Wiring Schematic Diagram */}
          <div className="mb-6">
            <h3 className="font-bold uppercase tracking-wider text-sm border-b-2 border-slate-950 pb-1 mb-2">
              1. Signal Flow & Wiring Schematic Diagram
            </h3>
            {capturing ? (
              <div className="p-8 border border-slate-300 bg-slate-50 text-center text-slate-500 flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Rendering high-resolution rig schematic...</span>
              </div>
            ) : schematicPreviewUrl ? (
              <div className="border-2 border-slate-300 rounded overflow-hidden bg-slate-950">
                <img
                  src={schematicPreviewUrl}
                  alt="Rig Signal Schematic"
                  className="w-full h-auto block"
                />
              </div>
            ) : (
              <div className="p-4 border border-dashed border-slate-400 bg-slate-50 text-slate-600 text-[11px]">
                Switch to the <strong>PLAN</strong> workspace before opening Blueprint to embed the full visual schematic diagram.
              </div>
            )}
          </div>

          {/* Section 2: Equipment Inventory Summary Table */}
          <div className="mb-6">
            <h3 className="font-bold uppercase tracking-wider text-sm border-b-2 border-slate-950 pb-1 mb-2">
              2. Equipment Bill of Materials (BOM)
            </h3>
            <table className="w-full text-left border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-200 border-b border-slate-400">
                  <th className="p-2 border-r border-slate-400">Device Label</th>
                  <th className="p-2 border-r border-slate-400">Category</th>
                  <th className="p-2 border-r border-slate-400">Hardware Model</th>
                  <th className="p-2 border-r border-slate-400">Stage Zone</th>
                  <th className="p-2">Ports</th>
                </tr>
              </thead>
              <tbody>
                {nodes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-3 text-center text-slate-500">
                      No devices placed in this rig plan yet.
                    </td>
                  </tr>
                ) : (
                  nodes.map((node) => (
                    <tr key={node.id} className="border-b border-slate-300">
                      <td className="p-2 font-bold border-r border-slate-300">{node.data.label}</td>
                      <td className="p-2 border-r border-slate-300">{node.data.category}</td>
                      <td className="p-2 border-r border-slate-300">{node.data.customModelName || 'Standard Pro AV'}</td>
                      <td className="p-2 border-r border-slate-300">{node.data.stageZone || 'Stage Area'}</td>
                      <td className="p-2">
                        In: {node.data.inputPorts?.length || 0} | Out: {node.data.outputPorts?.length || 0}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Section 3: Cable Pull Schedule Table */}
          <div className="mb-6">
            <h3 className="font-bold uppercase tracking-wider text-sm border-b-2 border-slate-950 pb-1 mb-2">
              3. Cable Pull & Signal Interconnect Schedule
            </h3>
            <table className="w-full text-left border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-200 border-b border-slate-400">
                  <th className="p-2 border-r border-slate-400">Cable Tag</th>
                  <th className="p-2 border-r border-slate-400">Source (Origin Port)</th>
                  <th className="p-2 border-r border-slate-400">Destination (Target Port)</th>
                  <th className="p-2 border-r border-slate-400">Medium</th>
                  <th className="p-2 border-r border-slate-400">Length</th>
                  <th className="p-2">Signal Physics</th>
                </tr>
              </thead>
              <tbody>
                {resolvedEdges.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-3 text-center text-slate-500">
                      No cable runs configured yet.
                    </td>
                  </tr>
                ) : (
                  resolvedEdges.map((row) => (
                    <tr key={`${row.cableTag}-${row.index}`} className="border-b border-slate-300">
                      <td className="p-2 font-bold border-r border-slate-300">{row.cableTag}</td>
                      <td className="p-2 border-r border-slate-300">
                        {row.sourceLabel} ({row.sourcePortName})
                      </td>
                      <td className="p-2 border-r border-slate-300">
                        {row.targetLabel} ({row.targetPortName})
                      </td>
                      <td className="p-2 border-r border-slate-300">{row.cableTypeLabel}</td>
                      <td className="p-2 border-r border-slate-300">
                        {row.lengthMeters}m ({row.lengthFeet}ft)
                      </td>
                      <td className="p-2 font-bold">
                        {row.bandwidthGbps.toFixed(2)} Gbps ({row.statusLabel})
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Section 4: Site Reference Photos Appendix */}
          {attachedPhotos.length > 0 && (
            <div className="mb-6">
              <h3 className="font-bold uppercase tracking-wider text-sm border-b-2 border-slate-950 pb-1 mb-3 flex items-center gap-1.5">
                <Camera className="w-4 h-4" />
                <span>4. Site Reference Photos ({attachedPhotos.length})</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {attachedPhotos.map((entry) => (
                  <div key={entry.photo.id} className="border border-slate-300 rounded overflow-hidden bg-slate-50">
                    <img
                      src={entry.photo.dataUrl}
                      alt={entry.photo.caption || entry.owner}
                      className="w-full h-44 object-cover bg-slate-900"
                    />
                    <div className="p-2">
                      <div className="font-bold text-slate-900 truncate">{entry.owner}</div>
                      <div className="text-[10px] text-slate-600 truncate">{entry.subtitle}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Field Safety & Engineering Notice */}
          <div className="border-2 border-slate-950 p-4 bg-slate-50 text-[10px] leading-relaxed">
            <div className="font-bold uppercase text-slate-900 mb-1">
              ⚠️ CRITICAL FIELD SAFETY & RIGGING NOTICE
            </div>
            <p className="mb-1 text-slate-700">
              <strong>1. STRUCTURAL & ELECTRICAL DISCLAIMER:</strong> This schematic is a logical signal routing plan generated via Xteon Pro AV CAD (xteon.app). It does NOT constitute structural engineering, truss weight load certification, rigging approval, or electrical distribution sizing. All physical hardware hanging, motor rigging, and power distribution must be verified on-site by certified riggers and licensed electricians.
            </p>
            <p className="text-slate-700">
              <strong>2. SIGNAL VERIFICATION:</strong> All signal paths, cable runs, and display handshakes should be physically verified with test patterns prior to live production.
            </p>
          </div>
        </div>

        {/* Modal Footer (Hidden during print) */}
        <div className="p-4 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 font-mono text-xs print:hidden">
          <div className="text-[11px] text-slate-400">
            Save directly to any folder as an A3 Landscape PDF or print immediately
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSavePdf}
              disabled={savingPdf}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold transition shadow-lg flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Save PDF...</span>
            </button>
            <button
              onClick={handlePrint}
              className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold transition shadow-lg flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Sheet</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
