import React, { useEffect, useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc, deleteDoc } from 'firebase/firestore';
import { Check, Loader2, PenTool, Trash2, Upload } from 'lucide-react';
import { db } from '../lib/firebase';
import {
  DEFAULT_PONDOK_ID,
  FIELD_LIMITS,
  ProfilTtd,
  StaffAdmin,
} from '../types/pesantren';

interface ProfilTtdCardProps {
  currentUserUid: string;
  staffDoc: StaffAdmin | null;
  existingProfil?: ProfilTtd | null;
  pondokId?: string;
}

async function compressSignatureToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });

    const maxWidth = 480;
    const maxHeight = 200;
    const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kanvas browser tidak tersedia.');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    // Try transparent PNG first for clean signature overlay, then WEBP fallback if too large
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > FIELD_LIMITS.TTD_DATA_URL_MAX) {
      for (const quality of [0.85, 0.72, 0.58, 0.45]) {
        dataUrl = canvas.toDataURL('image/webp', quality);
        if (dataUrl.length <= FIELD_LIMITS.TTD_DATA_URL_MAX) break;
      }
    }
    if (dataUrl.length > FIELD_LIMITS.TTD_DATA_URL_MAX) {
      throw new Error(
        'Ukuran tanda tangan masih terlalu besar setelah kompresi. Gunakan gambar PNG/WEBP dengan latar transparan/polos yang lebih ringan.'
      );
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const ProfilTtdCard: React.FC<ProfilTtdCardProps> = ({
  currentUserUid,
  staffDoc,
  existingProfil,
  pondokId = DEFAULT_PONDOK_ID,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [namaTampilan, setNamaTampilan] = useState(
    existingProfil?.namaTampilan || staffDoc?.displayName || ''
  );
  const [namaArab, setNamaArab] = useState(
    existingProfil?.namaArab || staffDoc?.namaArab || ''
  );
  const [jabatan, setJabatan] = useState(
    existingProfil?.jabatan ||
      (staffDoc?.kelasWali && staffDoc.kelasWali.length > 0
        ? `Wali Kelas ${staffDoc.kelasWali[0]}`
        : staffDoc?.role === 'muassis'
          ? 'Pengasuh / Muassis'
          : 'Asatidz')
  );
  const [ttdDataUrl, setTtdDataUrl] = useState(existingProfil?.ttdDataUrl || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (existingProfil) {
      setNamaTampilan(existingProfil.namaTampilan || staffDoc?.displayName || '');
      setNamaArab(existingProfil.namaArab || staffDoc?.namaArab || '');
      setJabatan(existingProfil.jabatan || '');
      setTtdDataUrl(existingProfil.ttdDataUrl || '');
    }
  }, [existingProfil, staffDoc]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(file.type)) {
      setFeedback({
        type: 'error',
        text: 'Format gambar harus PNG, JPG, atau WEBP.',
      });
      return;
    }
    setBusy(true);
    try {
      const compressed = await compressSignatureToDataUrl(file);
      setTtdDataUrl(compressed);
      setFeedback({
        type: 'success',
        text: `Gambar siap disimpan (${Math.round(compressed.length / 1024)} KB). Klik "Simpan TTD Digital".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses gambar.',
      });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanName = namaTampilan.trim();
    if (cleanName.length < 2) {
      setFeedback({
        type: 'error',
        text: 'Nama tampilan minimal 2 karakter.',
      });
      return;
    }
    if (
      ttdDataUrl &&
      !ttdDataUrl.startsWith('data:image/') &&
      !ttdDataUrl.startsWith('https://')
    ) {
      setFeedback({
        type: 'error',
        text: 'URL tanda tangan harus diawali https:// atau unggah file gambar.',
      });
      return;
    }
    if (ttdDataUrl.length > FIELD_LIMITS.TTD_DATA_URL_MAX) {
      setFeedback({
        type: 'error',
        text: 'Ukuran data tanda tangan melebihi batas 80 KB.',
      });
      return;
    }

    setBusy(true);
    try {
      await setDoc(doc(db, 'profilTtd', currentUserUid), {
        uid: currentUserUid,
        namaTampilan: cleanName.slice(0, FIELD_LIMITS.NAMA_MAX),
        namaArab: namaArab.trim().slice(0, FIELD_LIMITS.ARAB_NAMA_MAX),
        jabatan: jabatan.trim().slice(0, FIELD_LIMITS.JABATAN_MAX),
        pengajarId: staffDoc?.pengajarId || '',
        ttdDataUrl: ttdDataUrl.trim(),
        pondokId: pondokId || DEFAULT_PONDOK_ID,
        updatedBy: currentUserUid,
        createdAt: existingProfil?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        type: 'success',
        text: 'Tanda tangan digital berhasil disimpan (upload sekali, otomatis dipakai di raport).',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan tanda tangan digital.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!existingProfil) {
      setTtdDataUrl('');
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'profilTtd', currentUserUid));
      setTtdDataUrl('');
      setFeedback({
        type: 'success',
        text: 'Tanda tangan digital dihapus.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menghapus tanda tangan digital.',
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
            <PenTool className="w-4 h-4 text-teal-700" />
            Tanda Tangan Digital Saya (Wali Kelas / Asatidz)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Unggah sekali (PNG/WEBP transparan maks. 80 KB) untuk tampil otomatis pada blok tanda tangan Raport PDF. Disimpan terpisah dari akun login agar ringan.
          </p>
        </div>
      </div>

      <form onSubmit={handleSave} className="p-5 space-y-4">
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Nama Tampilan (Latin)
            </label>
            <input
              type="text"
              value={namaTampilan}
              onChange={(e) => setNamaTampilan(e.target.value)}
              maxLength={FIELD_LIMITS.NAMA_MAX}
              placeholder="Mis. Ust. Ahmad Fauzi"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Nama Arab (Opsional)
            </label>
            <input
              type="text"
              dir="rtl"
              lang="ar"
              value={namaArab}
              onChange={(e) => setNamaArab(e.target.value)}
              maxLength={FIELD_LIMITS.ARAB_NAMA_MAX}
              placeholder="الأستاذ أحمد فوزي"
              className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Jabatan / Keterangan
            </label>
            <input
              type="text"
              value={jabatan}
              onChange={(e) => setJabatan(e.target.value)}
              maxLength={FIELD_LIMITS.JABATAN_MAX}
              placeholder="Mis. Wali Kelas Ula 1"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-5">
            <div className="h-24 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center p-2">
              {ttdDataUrl ? (
                <img
                  src={ttdDataUrl}
                  alt="Pratinjau Tanda Tangan"
                  className="max-h-20 max-w-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-400">
                  Belum ada tanda tangan diunggah
                </span>
              )}
            </div>
          </div>

          <div className="md:col-span-7 space-y-2.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <Upload className="w-3.5 h-3.5" />
                Unggah Gambar TTD
              </button>
              {ttdDataUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus TTD
                </button>
              )}
            </div>
            <input
              type="url"
              value={ttdDataUrl.startsWith('data:') ? '' : ttdDataUrl}
              onChange={(e) => setTtdDataUrl(e.target.value)}
              placeholder="Atau tempel URL gambar https://..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            Simpan TTD Digital
          </button>
        </div>
      </form>
    </section>
  );
};
