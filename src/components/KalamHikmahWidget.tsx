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
        className="bg-emerald-950 text-emerald-50 rounded-xl border border-emerald-900/70 px-4 py-2.5 sm:px-5 sm:py-3 relative overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 bg-krawang-lattice opacity-15"
        />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <div className="flex items-center gap-2 shrink-0">
            <BookOpenText className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="text-[10px] uppercase tracking-wider text-emerald-200/85 font-semibold whitespace-nowrap">
              Kalam Hikmah
            </span>
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <p
              dir="rtl"
              lang="ar"
              className="font-arabic text-base sm:text-lg text-amber-100 leading-[1.7] text-right line-clamp-1"
            >
              {selected.teksArab}
            </p>
            <p className="text-xs text-emerald-100/90 leading-snug line-clamp-2">
              “{selected.terjemah}”
            </p>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-0.5 sm:pt-0">
            {selected.sumber && (
              <span className="text-[11px] text-amber-200/80 truncate max-w-[140px] sm:hidden">
                {selected.sumber}
              </span>
            )}
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="text-[11px] font-semibold text-amber-200 hover:text-amber-100 underline underline-offset-2 whitespace-nowrap cursor-pointer"
            >
              Baca selengkapnya
            </button>
          </div>
        </div>
      </section>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail Kalam Hikmah Harian"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-emerald-950 text-emerald-50 border border-emerald-800/80 rounded-2xl shadow-2xl overflow-hidden relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 bg-krawang-lattice opacity-20"
            />
            <div className="relative z-10 px-6 py-4 border-b border-emerald-800/70 flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-amber-200 font-semibold">
                <BookOpenText className="w-4 h-4 text-amber-300" />
                Kalam Hikmah Harian
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup dialog"
                className="p-1.5 text-emerald-200/80 hover:text-white rounded-lg hover:bg-emerald-900/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative z-10 p-6 space-y-4">
              <p
                dir="rtl"
                lang="ar"
                className="font-arabic text-2xl sm:text-[26px] text-amber-100 leading-[2.1] text-right"
              >
                {selected.teksArab}
              </p>

              {selected.teksLatin && (
                <p className="text-sm italic text-emerald-200/90 leading-relaxed pt-3 border-t border-emerald-800/70">
                  {selected.teksLatin}
                </p>
              )}

              <p className="text-sm text-emerald-50 leading-relaxed">
                “{selected.terjemah}”
              </p>

              {selected.sumber && (
                <p className="text-xs font-medium text-amber-200/90">
                  Sumber: {selected.sumber}
                </p>
              )}
            </div>

            <div className="relative z-10 px-6 py-3.5 border-t border-emerald-800/70 flex justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-1.5 text-xs font-semibold text-emerald-950 bg-amber-200 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer"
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
