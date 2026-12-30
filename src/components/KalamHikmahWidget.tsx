import React, { useMemo, useState } from 'react';
import { BookOpenText, X } from 'lucide-react';
import { DEFAULT_KALAM_HIKMAH, getDayOfYear } from '../lib/kalamDefaults';
import { KalamHikmah } from '../types/pesantren';

interface KalamHikmahWidgetProps {
  kalamList: KalamHikmah[];
  visible?: boolean;
}

export const KalamHikmahWidget: React.FC<KalamHikmahWidgetProps> = ({
  kalamList,
  visible = true,
}) => {
  const [modalOpen, setModalOpen] = useState(false);

  const selected = useMemo(() => {
    const activeCustom = kalamList
      .filter((k) => k.aktif && k.teksArab.trim() && k.terjemah.trim())
      .sort((a, b) => (a.urutan ?? 100) - (b.urutan ?? 100));

    const pool =
      activeCustom.length > 0
        ? activeCustom.map((k) => ({
            id: k.id,
            teksArab: k.teksArab,
            teksLatin: k.teksLatin || '',
            terjemah: k.terjemah,
            sumber: k.sumber || '',
          }))
        : DEFAULT_KALAM_HIKMAH;

    const index = getDayOfYear() % pool.length;
    return pool[index];
  }, [kalamList]);

  if (!visible || !selected) return null;

  return (
    <>
      <section
        aria-label="Kalam Hikmah Harian"
        className="bg-emerald-50/45 border border-slate-200/90 border-s-2 border-s-teal-700/70 rounded-xl px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4"
      >
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-emerald-100/70 border border-emerald-200/60 flex items-center justify-center text-teal-800 shrink-0">
            <BookOpenText className="w-3.5 h-3.5" />
          </div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-900/80 whitespace-nowrap">
            Kalam Hikmah
          </span>
        </div>

        <div className="hidden sm:block w-px self-stretch bg-emerald-200/60" aria-hidden="true" />

        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <p
            dir="rtl"
            lang="ar"
            className="font-arabic text-base sm:text-lg text-emerald-950 leading-[1.7] text-right line-clamp-1"
          >
            {selected.teksArab}
          </p>
          <p className="text-xs text-slate-600 leading-snug line-clamp-2">
            &ldquo;{selected.terjemah}&rdquo;
          </p>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          {selected.sumber && (
            <span className="text-xs text-slate-500 truncate max-w-[140px] sm:hidden">
              {selected.sumber}
            </span>
          )}
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="text-xs font-medium text-teal-800 hover:text-teal-950 px-2.5 py-1 rounded-lg hover:bg-emerald-100/60 transition-colors whitespace-nowrap cursor-pointer"
          >
            Selengkapnya
          </button>
        </div>
      </section>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail Kalam Hikmah Harian"
          className="fixed inset-0 z-50 bg-slate-950/35 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BookOpenText className="w-4 h-4 text-teal-700 shrink-0" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Kalam Hikmah Harian
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup dialog"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="bg-emerald-50/40 border border-emerald-200/60 rounded-xl px-5 py-4 space-y-3">
                <p
                  dir="rtl"
                  lang="ar"
                  className="font-arabic text-2xl sm:text-[26px] text-emerald-950 leading-[2.1] text-right"
                >
                  {selected.teksArab}
                </p>

                {selected.teksLatin && (
                  <p className="text-sm italic text-slate-600 leading-relaxed pt-3 border-t border-emerald-200/50">
                    {selected.teksLatin}
                  </p>
                )}
              </div>

              <p className="text-sm text-slate-800 leading-relaxed">
                &ldquo;{selected.terjemah}&rdquo;
              </p>

              {selected.sumber && (
                <p className="text-xs text-slate-500">
                  Sumber: {selected.sumber}
                </p>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
