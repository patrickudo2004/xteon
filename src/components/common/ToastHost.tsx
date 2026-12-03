import React from 'react';
import { useRigStore } from '../../store/useRigStore';
import { revealFileInFolder } from '../../utils/fileExport';
import { CheckCircle2, Info, AlertTriangle, XCircle, FolderOpen, X } from 'lucide-react';

export const ToastHost: React.FC = () => {
  const { toasts, dismissToast } = useRigStore();

  if (!toasts || toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-md w-[calc(100vw-2rem)] pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const toneStyles =
          toast.tone === 'SUCCESS'
            ? 'border-emerald-500/50 bg-slate-950/95 text-emerald-100'
            : toast.tone === 'WARN'
            ? 'border-amber-500/50 bg-slate-950/95 text-amber-100'
            : toast.tone === 'ERROR'
            ? 'border-rose-500/50 bg-slate-950/95 text-rose-100'
            : 'border-cyan-500/50 bg-slate-950/95 text-slate-100';

        const Icon =
          toast.tone === 'SUCCESS'
            ? CheckCircle2
            : toast.tone === 'WARN'
            ? AlertTriangle
            : toast.tone === 'ERROR'
            ? XCircle
            : Info;

        const iconColor =
          toast.tone === 'SUCCESS'
            ? 'text-emerald-400'
            : toast.tone === 'WARN'
            ? 'text-amber-400'
            : toast.tone === 'ERROR'
            ? 'text-rose-400'
            : 'text-cyan-400';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-xl border px-3.5 py-3 shadow-2xl backdrop-blur-md flex items-start gap-2.5 font-mono text-xs animate-fadeIn ${toneStyles}`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="flex-1 min-w-0 space-y-1">
              <div className="font-bold truncate">{toast.title}</div>
              {toast.message && (
                <div className="text-[11px] opacity-80 break-all line-clamp-2">{toast.message}</div>
              )}
              {toast.filePath && (
                <button
                  onClick={() => revealFileInFolder(toast.filePath!)}
                  className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-bold text-cyan-300 transition cursor-pointer"
                >
                  <FolderOpen className="w-3 h-3" />
                  <span>Show in Folder</span>
                </button>
              )}
            </div>
            <button
              onClick={() => dismissToast(toast.id)}
              className="p-1 rounded hover:bg-white/10 opacity-70 hover:opacity-100 transition cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
