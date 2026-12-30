import React, { useEffect, useState } from 'react';

export type IslamicLoadingVariant = 'fullscreen' | 'section' | 'inline' | 'overlay';

interface IslamicLoadingStateProps {
  /** Small helper label displayed below/beside the Arabic phrase. */
  label?: string;
  /** Layout variant tailored for Suspense/auth, content areas, inline mutations, or non-locking overlays. */
  variant?: IslamicLoadingVariant;
  /** Soft monochrome or calm teal accent tone. */
  tone?: 'slate' | 'teal';
  /** Safety timeout (ms) after which a non-blocking retry hint appears so screens never feel stuck. */
  timeoutMs?: number;
  /** Optional retry/reload action shown if loading takes longer than timeoutMs. */
  onRetry?: () => void;
  /** Optional dismiss handler for overlay mode if user wants to cancel waiting. */
  onDismiss?: () => void;
  className?: string;
}

const ARABIC_PHRASE = 'إِنَّ اللَّهَ مَعَ الصَّابِرِينَ';

const WalkingCamelSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 120 70"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={className}
  >
    {/* Flat thin ground line */}
    <line
      x1="8"
      y1="62"
      x2="112"
      y2="62"
      stroke="currentColor"
      strokeOpacity="0.22"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
    {/* Subtle moving sand/path dashes */}
    <line
      x1="10"
      y1="65.5"
      x2="110"
      y2="65.5"
      stroke="currentColor"
      strokeOpacity="0.28"
      strokeWidth="1.1"
      strokeLinecap="round"
      strokeDasharray="4 14 1.5 16.5"
      className="camel-ground-trail"
    />

    {/* Far legs (soft contrast for flat depth) */}
    <g className="camel-leg-fh" opacity="0.52">
      <path
        d="M40 37 L38 48 L39.5 60.5"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M38.5 61 L42.5 61"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </g>

    <g className="camel-leg-ff" opacity="0.52">
      <path
        d="M69 36 L68 48.5 L69.5 60.5"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M68.5 61 L72.5 61"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </g>

    {/* Near legs */}
    <g className="camel-leg-nh">
      <path
        d="M44.5 37 L42 48 L44 60.5"
        stroke="currentColor"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M43 61 L47.2 61"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </g>

    <g className="camel-leg-nf">
      <path
        d="M73 36 L74.5 48.5 L73.5 60.5"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M72.5 61 L76.8 61"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </g>

    {/* Flat dromedary camel body, hump, neck, head, and tail */}
    <g className="camel-body">
      {/* Tail */}
      <path
        d="M34 34 Q29 37 28 43.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      {/* Silhouette body */}
      <path
        d="
          M33 35
          C33 29.5 38 26.5 44 25.5
          C48.5 24.8 50.8 17.2 56.8 17.2
          C63 17.2 65.2 25.4 70.2 27.6
          C74.5 29.4 78.2 28.8 81.2 24.6
          C83.5 21.4 85.2 16.4 88.2 15.2
          L94.8 15.2
          C96.8 15.2 98.2 16.5 98.2 18.1
          C98.2 19.6 96.8 20.6 94.8 20.6
          L90.4 20.8
          C88.5 21.5 87.2 25.2 84.8 29.4
          C81.8 34.4 77.6 38.2 71.8 38.8
          C65.4 39.4 58.6 39.8 51.8 39.4
          C44.8 39 39.4 39.2 35.6 38
          C33.8 37.4 33 36.2 33 35 Z
        "
        fill="currentColor"
      />
      {/* Minimal ear */}
      <path
        d="M87.4 15.4 Q86.2 12.6 88.6 13.6"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        fill="none"
      />
    </g>
  </svg>
);

export const IslamicLoadingState: React.FC<IslamicLoadingStateProps> = ({
  label = 'Memuat data...',
  variant = 'section',
  tone = 'teal',
  timeoutMs = 15000,
  onRetry,
  onDismiss,
  className = '',
}) => {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    if (variant === 'inline' || timeoutMs <= 0) return;
    setIsSlow(false);
    const timer = window.setTimeout(() => setIsSlow(true), timeoutMs);
    return () => window.clearTimeout(timer);
  }, [variant, timeoutMs]);

  const camelTone =
    tone === 'slate' ? 'text-slate-600' : 'text-teal-800/80';

  if (variant === 'inline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-2.5 text-slate-600 ${className}`}
      >
        <WalkingCamelSvg className={`w-12 h-7 shrink-0 ${camelTone}`} />
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-tight">
          <span
            dir="rtl"
            lang="ar"
            className="font-arabic text-sm text-slate-700 animate-arabic-calm leading-none"
          >
            {ARABIC_PHRASE}
          </span>
          {label && (
            <span className="text-xs text-slate-500 whitespace-nowrap">
              {label}
            </span>
          )}
        </div>
      </div>
    );
  }

  const content = (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center text-center px-6 py-8 max-w-sm mx-auto"
    >
      <WalkingCamelSvg className={`w-28 h-[65px] mb-2 ${camelTone}`} />

      <p
        dir="rtl"
        lang="ar"
        className="font-arabic text-xl sm:text-[22px] text-slate-700 leading-[1.85] animate-arabic-calm"
      >
        {ARABIC_PHRASE}
      </p>

      {label && (
        <p className="text-xs text-slate-500 mt-1.5 tracking-wide">
          {label}
        </p>
      )}

      {isSlow && (
        <div className="mt-5 pt-4 border-t border-slate-200/80 space-y-2.5 w-full">
          <p className="text-xs text-slate-500 leading-relaxed">
            Proses membutuhkan waktu lebih lama dari biasanya. Periksa koneksi Anda atau muat ulang halaman.
          </p>
          <div className="flex items-center justify-center gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="px-3.5 py-1.5 text-xs font-medium text-teal-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                Muat Ulang
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                Tutup
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (variant === 'fullscreen') {
    return (
      <div className={`min-h-screen bg-slate-50 flex items-center justify-center p-4 ${className}`}>
        {content}
      </div>
    );
  }

  if (variant === 'overlay') {
    return (
      <div
        className={`fixed inset-0 z-40 bg-slate-50/80 backdrop-blur-[1px] flex items-center justify-center p-4 ${className}`}
      >
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-4">
          {content}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-[340px] flex items-center justify-center bg-white border border-slate-200 rounded-xl ${className}`}
    >
      {content}
    </div>
  );
};
