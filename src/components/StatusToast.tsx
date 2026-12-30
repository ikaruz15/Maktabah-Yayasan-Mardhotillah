import React, { useEffect } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';

interface StatusToastProps {
  message: string | null;
  tone?: 'success' | 'error';
  onDismiss: () => void;
}

export const StatusToast: React.FC<StatusToastProps> = ({
  message,
  tone = 'success',
  onDismiss,
}) => {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onDismiss, 3600);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;

  const isError = tone === 'error';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-2.5 rounded-lg border flex items-center gap-2.5 text-sm ${
        isError
          ? 'bg-red-50 text-red-900 border-red-200'
          : 'bg-white text-slate-900 border-slate-200 shadow-sm'
      }`}
    >
      {isError ? (
        <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
      ) : (
        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
      )}
      <span className="leading-snug">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Tutup notifikasi"
        className="p-0.5 text-slate-400 hover:text-slate-700 rounded shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
