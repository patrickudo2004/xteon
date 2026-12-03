import React, { useEffect, useState } from 'react';
import { EdgeProps, getBezierPath, EdgeLabelRenderer } from '@xyflow/react';
import { CableEdgeData } from '../../types';
import { useRigStore } from '../../store/useRigStore';
import { StatusShapeIcon, getPortIcon } from '../common/SvgIcons';
import { getDefaultCableTag } from '../../utils/rigExportHelpers';
import { Camera, X } from 'lucide-react';

export const CustomCableEdge: React.FC<EdgeProps<any>> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}) => {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const { selectElement, edges, showCanvasPhotos, setActiveLightboxPhoto } = useRigStore();
  const cableData = data as CableEdgeData;
  const edgeIdx = edges.findIndex((e) => e.id === id);
  const cableTag = getDefaultCableTag(edgeIdx >= 0 ? edgeIdx : 0, cableData.cableTag);
  const photos = cableData.photos || [];
  const photoCount = photos.length;
  const [photosExpanded, setPhotosExpanded] = useState(showCanvasPhotos);

  useEffect(() => {
    setPhotosExpanded(showCanvasPhotos);
  }, [showCanvasPhotos]);

  // Status styling
  let strokeColor = '#10B981'; // Green
  let badgeBg = 'bg-emerald-950/90 border-emerald-600 text-emerald-300';

  if (cableData.status === 'WARNING_DISTANCE') {
    strokeColor = '#F59E0B'; // Amber
    badgeBg = 'bg-amber-950/90 border-amber-600 text-amber-300';
  } else if (cableData.status === 'ERROR_BANDWIDTH') {
    strokeColor = '#EF4444'; // Red
    badgeBg = 'bg-rose-950/90 border-rose-600 text-rose-300';
  }

  return (
    <>
      <path
        id={id}
        className="react-flow__edge-path cursor-pointer"
        d={edgePath}
        strokeWidth={selected ? 4 : 2.5}
        stroke={selected ? '#06B6D4' : strokeColor}
        strokeDasharray={cableData.status === 'WARNING_DISTANCE' ? '6 4' : undefined}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="flex flex-col items-center gap-1.5"
        >
          <div
            onClick={(e) => {
              e.stopPropagation();
              selectElement('edge', id);
            }}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-mono border shadow-xl cursor-pointer transition-transform hover:scale-105 backdrop-blur-md ${badgeBg} ${
              selected ? 'ring-2 ring-cyan-400' : ''
            }`}
            title={cableData.warningMessage || 'Signal Optimal'}
          >
            <span className="font-bold opacity-95">{cableTag}</span>
            <span className="opacity-40">•</span>
            {getPortIcon(cableData.cableType, 'w-3 h-3')}
            <span>{cableData.lengthMeters}m</span>
            <span className="opacity-40">•</span>
            <span className="font-semibold">{cableData.calculatedBandwidthGbps}G</span>
            {photoCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotosExpanded((v) => !v);
                }}
                className={`inline-flex items-center gap-0.5 px-1 py-0.5 rounded font-bold cursor-pointer transition ${
                  photosExpanded ? 'bg-cyan-400 text-slate-950' : 'text-cyan-300 hover:bg-cyan-500/20'
                }`}
                title={photosExpanded ? 'Hide pathway photos' : `Show ${photoCount} pathway photo(s) on map`}
                data-testid={`edge-photos-toggle-${id}`}
              >
                <Camera className="w-2.5 h-2.5" />
                <span>{photoCount}</span>
              </button>
            )}
            <StatusShapeIcon status={cableData.status} className="w-2.5 h-2.5 ml-0.5" />
          </div>

          {photoCount > 0 && photosExpanded && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-44 p-1.5 rounded-xl bg-[var(--bg-card)]/95 border border-cyan-500/50 shadow-2xl backdrop-blur-md space-y-1 font-mono"
              data-testid={`edge-inline-photos-${id}`}
            >
              <div className="flex items-center justify-between text-[9px] text-cyan-300 font-bold px-0.5">
                <span>{cableTag} Photos</span>
                <button
                  type="button"
                  onClick={() => setPhotosExpanded(false)}
                  className="text-[var(--text-muted)] hover:text-white cursor-pointer"
                  title="Close pathway photo card"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
              <div className={`grid gap-1 ${photoCount > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {photos.slice(0, 2).map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setActiveLightboxPhoto(photo)}
                    className="rounded-md overflow-hidden border border-[var(--border-color)] hover:border-cyan-400 bg-black cursor-pointer"
                    title={photo.caption || photo.name}
                  >
                    <img
                      src={photo.thumbnailUrl || photo.dataUrl}
                      alt={photo.caption || photo.name}
                      className="w-full h-16 object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
};
