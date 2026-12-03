import React, { useRef, useState } from 'react';
import { MediaAttachment } from '../../types';
import { compressImageToAttachment, formatBytes } from '../../utils/photoUtils';
import { Camera, Upload, Trash2, X, ChevronLeft, ChevronRight, Maximize2, Loader2 } from 'lucide-react';

interface PhotoAttachmentsSectionProps {
  title: string;
  helperText: string;
  photos: MediaAttachment[];
  onAddPhoto: (photo: MediaAttachment) => void;
  onRemovePhoto: (photoId: string) => void;
  onUpdateCaption: (photoId: string, caption: string) => void;
}

export const PhotoAttachmentsSection: React.FC<PhotoAttachmentsSectionProps> = ({
  title,
  helperText,
  photos,
  onAddPhoto,
  onRemovePhoto,
  onUpdateCaption,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setIsProcessing(true);

    try {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) {
        setErrorMsg('Please choose valid image files (JPG, PNG, WebP).');
        return;
      }

      for (const file of files.slice(0, 8)) {
        const attachment = await compressImageToAttachment(file);
        onAddPhoto(attachment);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not process image file.');
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const activeLightboxPhoto =
    lightboxIdx !== null && photos[lightboxIdx] ? photos[lightboxIdx] : null;

  return (
    <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-color)] space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] uppercase font-bold text-cyan-400">
          <Camera className="w-3.5 h-3.5" />
          <span>
            {title} ({photos.length})
          </span>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isProcessing}
          className="px-2 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-[10px] font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
          data-testid="upload-photo-btn"
        >
          {isProcessing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
          <span>Add Photo</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          data-testid="photo-file-input"
          onChange={(e) => handleFiles(e.target.files)}
        />
      </div>

      {/* Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => photos.length === 0 && fileInputRef.current?.click()}
        className={`rounded-lg border border-dashed p-2.5 transition text-center ${
          isDragOver
            ? 'border-cyan-400 bg-cyan-500/10'
            : 'border-[var(--border-color)] bg-[var(--bg-subcard)]'
        } ${photos.length === 0 ? 'cursor-pointer hover:border-cyan-500/50' : ''}`}
      >
        {photos.length === 0 ? (
          <div className="py-2 space-y-1">
            <Camera className="w-5 h-5 mx-auto text-[var(--text-muted)] opacity-60" />
            <div className="text-[10px] text-[var(--text-muted)] leading-snug">{helperText}</div>
            <div className="text-[9px] text-cyan-400/80">
              Click or drop JPG / PNG / WebP — auto-compressed for portable .xteon handoff
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 text-left">
            {photos.map((photo, idx) => (
              <div
                key={photo.id}
                className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] overflow-hidden flex flex-col group"
              >
                <div
                  onClick={() => setLightboxIdx(idx)}
                  className="relative aspect-video bg-slate-950 overflow-hidden cursor-pointer"
                  title="Click to inspect full-size photo"
                >
                  <img
                    src={photo.thumbnailUrl || photo.dataUrl}
                    alt={photo.caption || photo.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition flex items-center justify-center pointer-events-none">
                    <Maximize2 className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition" />
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemovePhoto(photo.id);
                    }}
                    className="absolute top-1 right-1 p-1 rounded bg-black/70 hover:bg-rose-600 text-white transition cursor-pointer"
                    title="Delete photo"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                <div className="p-1.5 space-y-0.5">
                  <input
                    type="text"
                    value={photo.caption || ''}
                    placeholder="Add caption..."
                    onChange={(e) => onUpdateCaption(photo.id, e.target.value)}
                    className="w-full bg-transparent text-[10px] font-medium text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none border-b border-transparent focus:border-cyan-400"
                  />
                  <div className="text-[8px] text-[var(--text-muted)] flex items-center justify-between">
                    <span>
                      {photo.width && photo.height ? `${photo.width}×${photo.height}` : 'Image'}
                    </span>
                    <span>{formatBytes(photo.sizeBytes)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="text-[10px] text-rose-400 bg-rose-950/40 border border-rose-500/30 rounded-lg px-2 py-1">
          {errorMsg}
        </div>
      )}

      {/* Fullscreen Lightbox Modal */}
      {activeLightboxPhoto && lightboxIdx !== null && (
        <div
          onClick={() => setLightboxIdx(null)}
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[92vh] bg-slate-950 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  {activeLightboxPhoto.caption || activeLightboxPhoto.name}
                </div>
                <div className="text-[10px] text-slate-400">
                  Photo {lightboxIdx + 1} of {photos.length} •{' '}
                  {activeLightboxPhoto.width}×{activeLightboxPhoto.height} •{' '}
                  {formatBytes(activeLightboxPhoto.sizeBytes)}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxIdx((lightboxIdx - 1 + photos.length) % photos.length)
                      }
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      aria-label="Previous photo"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLightboxIdx((lightboxIdx + 1) % photos.length)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      aria-label="Next photo"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxIdx(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  aria-label="Close lightbox"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto flex items-center justify-center p-4 bg-black">
              <img
                src={activeLightboxPhoto.dataUrl}
                alt={activeLightboxPhoto.caption || activeLightboxPhoto.name}
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
