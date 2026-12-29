import React, { useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { BookOpenText, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { generateDocId } from '../lib/format';
import { DEFAULT_KALAM_HIKMAH } from '../lib/kalamDefaults';
import {
  DEFAULT_PONDOK_ID,
  FIELD_LIMITS,
  KalamHikmah,
} from '../types/pesantren';

interface KalamHikmahManagerProps {
  kalamList: KalamHikmah[];
  currentUserUid: string;
  pondokId?: string;
}

export const KalamHikmahManager: React.FC<KalamHikmahManagerProps> = ({
  kalamList,
  currentUserUid,
  pondokId = DEFAULT_PONDOK_ID,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [teksArab, setTeksArab] = useState('');
  const [teksLatin, setTeksLatin] = useState('');
  const [terjemah, setTerjemah] = useState('');
  const [sumber, setSumber] = useState('');
  const [aktif, setAktif] = useState(true);
  const [urutan, setUrutan] = useState<number>(kalamList.length + 1);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setTeksArab('');
    setTeksLatin('');
    setTerjemah('');
    setSumber('');
    setAktif(true);
    setUrutan(kalamList.length + 1);
  };

  const startEdit = (item: KalamHikmah) => {
    setEditingId(item.id);
    setTeksArab(item.teksArab);
    setTeksLatin(item.teksLatin || '');
    setTerjemah(item.terjemah);
    setSumber(item.sumber || '');
    setAktif(item.aktif);
    setUrutan(item.urutan ?? 1);
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (teksArab.trim().length < 2 || terjemah.trim().length < 2) {
      setFeedback({
        type: 'error',
        text: 'Teks Arab dan Terjemah wajib diisi.',
      });
      return;
    }

    setBusy(true);
    try {
      const payload = {
        teksArab: teksArab.trim().slice(0, FIELD_LIMITS.KALAM_ARAB_MAX),
        teksLatin: teksLatin.trim().slice(0, FIELD_LIMITS.KALAM_TEXT_MAX),
        terjemah: terjemah.trim().slice(0, FIELD_LIMITS.KALAM_TEXT_MAX),
        sumber: sumber.trim().slice(0, FIELD_LIMITS.KALAM_SUMBER_MAX),
        aktif,
        urutan: Math.min(1000, Math.max(0, Number(urutan) || 0)),
        pondokId: pondokId || DEFAULT_PONDOK_ID,
      };
      if (editingId) {
        await updateDoc(doc(db, 'kalamHikmah', editingId), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        setFeedback({ type: 'success', text: 'Kalam hikmah diperbarui.' });
      } else {
        const id = generateDocId('kalam');
        await setDoc(doc(db, 'kalamHikmah', id), {
          ...payload,
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback({ type: 'success', text: 'Kalam hikmah ditambahkan.' });
      }
      resetForm();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan kalam hikmah.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'kalamHikmah', id));
      if (editingId === id) resetForm();
      setFeedback({ type: 'success', text: 'Kalam hikmah dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus kalam hikmah.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <BookOpenText className="w-4 h-4 text-teal-700" />
            Kelola Kalam Hikmah Harian
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tampil di Dashboard setelah staf login (bukan halaman publik). Jika daftar ini kosong, sistem otomatis memakai {DEFAULT_KALAM_HIKMAH.length} kutipan bawaan.
          </p>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {feedback && (
          <div
            className={`px-3.5 py-2.5 rounded-lg text-xs border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800">
              {editingId ? 'Edit Kalam Hikmah' : 'Tambah Kalam Hikmah Baru'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
                Batal
              </button>
            )}
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Teks Arab (RTL) *
            </label>
            <textarea
              dir="rtl"
              lang="ar"
              rows={2}
              value={teksArab}
              onChange={(e) => setTeksArab(e.target.value)}
              maxLength={FIELD_LIMITS.KALAM_ARAB_MAX}
              placeholder="مَنْ جَدَّ وَجَدَ"
              className="w-full px-3 py-2 text-base font-arabic bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Transliterasi Latin (Opsional)
              </label>
              <input
                type="text"
                value={teksLatin}
                onChange={(e) => setTeksLatin(e.target.value)}
                maxLength={FIELD_LIMITS.KALAM_TEXT_MAX}
                placeholder="Man jadda wajada"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Sumber / Perawi (Opsional)
              </label>
              <input
                type="text"
                value={sumber}
                onChange={(e) => setSumber(e.target.value)}
                maxLength={FIELD_LIMITS.KALAM_SUMBER_MAX}
                placeholder="Mis. Imam Asy-Syafi'i / HR. Muslim"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Terjemah Indonesia *
            </label>
            <textarea
              rows={2}
              value={terjemah}
              onChange={(e) => setTerjemah(e.target.value)}
              maxLength={FIELD_LIMITS.KALAM_TEXT_MAX}
              placeholder="Barang siapa bersungguh-sungguh ia akan berhasil."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aktif}
                  onChange={(e) => setAktif(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                Aktif ditampilkan
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                Urutan:
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={urutan}
                  onChange={(e) => setUrutan(Number(e.target.value))}
                  className="w-16 px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded-md"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              {editingId ? 'Simpan Perubahan' : 'Tambah Kalam'}
            </button>
          </div>
        </form>

        {kalamList.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {[...kalamList]
              .sort((a, b) => (a.urutan ?? 100) - (b.urutan ?? 100))
              .map((item) => (
                <div
                  key={item.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 bg-white hover:bg-slate-50/70"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <p
                      dir="rtl"
                      lang="ar"
                      className="font-arabic text-base text-slate-900 text-right"
                    >
                      {item.teksArab}
                    </p>
                    <p className="text-xs text-slate-600">{item.terjemah}</p>
                    <p className="text-[11px] text-slate-400">
                      {item.sumber || 'Tanpa sumber'} · Urutan {item.urutan ?? 0} ·{' '}
                      <span className={item.aktif ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                        {item.aktif ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      className="p-1.5 text-slate-600 hover:text-teal-700 hover:bg-teal-50 rounded-lg"
                      title="Edit"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg"
                      title="Hapus"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </section>
  );
};
