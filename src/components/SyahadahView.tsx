import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Award,
  Edit3,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { resolveLogoUrl } from '../lib/branding';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatTanggalIndonesia,
  generateDocId,
  getPredikatArab,
  getTodayISO,
} from '../lib/format';
import {
  BahasaDokumen,
  DEFAULT_FAVICON_URL,
  DEFAULT_NAMA_PONDOK,
  IdentitasPondok,
  JenisSyahadah,
  PredikatAkademik,
  ProfilTtd,
  Santri,
  StatusBarcodeSyahadah,
  StatusSyahadah,
  Syahadah,
} from '../types/pesantren';

interface SyahadahViewProps {
  santriList: Santri[];
  syahadahList: Syahadah[];
  identitas: IdentitasPondok;
  profilTtdList: ProfilTtd[];
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  isMuassis: boolean;
  prefillAlumni?: {
    permohonanId: string;
    santriId?: string;
    namaAlumni: string;
    namaAlumniArab?: string;
    jenisSyahadah: JenisSyahadah;
  } | null;
  onClearPrefillAlumni?: () => void;
}

const SYAHADAH_TEMPLATES: Record<
  JenisSyahadah,
  { judul: string; judulArab: string; deskripsi: string }
> = {
  Imrithi: {
    judul: 'Syahadah Hafalan Nadzom Al-Imrithi',
    judulArab: 'شَهَادَةُ حِفْظِ نَظْمِ العِمْرِيْطِي',
    deskripsi: 'Telah menyelesaikan hafalan & setoran nadzom Al-Imrithi beserta pemahaman dasarnya.',
  },
  Alfiyah: {
    judul: 'Syahadah Hafalan Alfiyah Ibnu Malik',
    judulArab: 'شَهَادَةُ حِفْظِ أَلْفِيَّةِ ابْنِ مَالِكٍ',
    deskripsi: 'Telah menuntaskan hafalan 1.002 bait Alfiyah Ibnu Malik dengan baik.',
  },
  "Al-Qur'an": {
    judul: "Syahadah Hafalan Al-Qur'anul Karim",
    judulArab: 'شَهَادَةُ حِفْظِ القُرْآنِ الكَرِيْمِ',
    deskripsi: "Telah menyelesaikan setoran & tasmi' hafalan Al-Qur'anul Karim sesuai target pondok.",
  },
  Madin: {
    judul: 'Syahadah Kelulusan Madrasah Diniyah',
    judulArab: 'شَهَادَةُ التَّخَرُّجِ مِنَ المَدْرَسَةِ الدِّيْنِيَّةِ',
    deskripsi: 'Telah menempuh dan lulus seluruh kurikulum Madrasah Diniyah.',
  },
  Custom: {
    judul: 'Syahadah Penghargaan / Kelulusan',
    judulArab: 'شَهَادَةُ تَقْدِيْرٍ وَإِتْمَامٍ',
    deskripsi: 'Telah menuntaskan program pembelajaran khusus pesantren.',
  },
};

function generateVerificationCode(): string {
  const part = () => Math.random().toString(36).slice(2, 6).toUpperCase();
  return `SYH-${part()}-${part()}`;
}

export const SyahadahView: React.FC<SyahadahViewProps> = ({
  santriList,
  syahadahList,
  identitas,
  profilTtdList,
  activePondokId,
  currentUserUid,
  isAdmin,
  isMuassis,
  prefillAlumni,
  onClearPrefillAlumni,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [jenisFilter, setJenisFilter] = useState<'Semua' | JenisSyahadah>('Semua');
  const [previewDoc, setPreviewDoc] = useState<Syahadah | null>(null);
  const [bahasa, setBahasa] = useState<BahasaDokumen>('dwibahasa');
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');

  // Form modal
  const [modalOpen, setModalOpen] = useState(Boolean(prefillAlumni));
  const [editing, setEditing] = useState<Syahadah | null>(null);
  const [santriId, setSantriId] = useState(prefillAlumni?.santriId || santriList[0]?.id || '');
  const [santriNamaManual, setSantriNamaManual] = useState(prefillAlumni?.namaAlumni || '');
  const [santriNamaArabManual, setSantriNamaArabManual] = useState(prefillAlumni?.namaAlumniArab || '');
  const [jenisSyahadah, setJenisSyahadah] = useState<JenisSyahadah>(
    prefillAlumni?.jenisSyahadah || 'Imrithi'
  );
  const [judulDokumen, setJudulDokumen] = useState(
    SYAHADAH_TEMPLATES[prefillAlumni?.jenisSyahadah || 'Imrithi'].judul
  );
  const [judulDokumenArab, setJudulDokumenArab] = useState(
    SYAHADAH_TEMPLATES[prefillAlumni?.jenisSyahadah || 'Imrithi'].judulArab
  );
  const [nomorSyahadah, setNomorSyahadah] = useState(`001/SYH/${new Date().getFullYear()}`);
  const [tanggalTerbit, setTanggalTerbit] = useState(getTodayISO());
  const [keteranganCapaian, setKeteranganCapaian] = useState(
    SYAHADAH_TEMPLATES[prefillAlumni?.jenisSyahadah || 'Imrithi'].deskripsi
  );
  const [predikat, setPredikat] = useState<PredikatAkademik>('Jayyid Jiddan');
  const [nilaiAkhir, setNilaiAkhir] = useState('88');
  const [statusDokumen, setStatusDokumen] = useState<StatusSyahadah>('Draft');
  const [statusBarcode, setStatusBarcode] = useState<StatusBarcodeSyahadah>('Draft/Menyusul');
  const [kodeVerifikasi, setKodeVerifikasi] = useState(generateVerificationCode());
  const [penandatanganUid, setPenandatanganUid] = useState('');
  const [ttdFallbackManual, setTtdFallbackManual] = useState(false);
  const [permohonanAlumniId, setPermohonanAlumniId] = useState(prefillAlumni?.permohonanId || '');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return syahadahList
      .filter((item) => {
        if (jenisFilter !== 'Semua' && item.jenisSyahadah !== jenisFilter) return false;
        if (!q) return true;
        return (
          item.santriNama.toLowerCase().includes(q) ||
          item.nomorSyahadah.toLowerCase().includes(q) ||
          item.kodeVerifikasi.toLowerCase().includes(q) ||
          item.judulDokumen.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.tanggalTerbit.localeCompare(a.tanggalTerbit));
  }, [syahadahList, jenisFilter, searchQuery]);

  const applyTemplate = (jenis: JenisSyahadah) => {
    setJenisSyahadah(jenis);
    const tpl = SYAHADAH_TEMPLATES[jenis];
    setJudulDokumen(tpl.judul);
    setJudulDokumenArab(tpl.judulArab);
    setKeteranganCapaian(tpl.deskripsi);
  };

  const openCreate = () => {
    setEditing(null);
    const first = santriList[0];
    setSantriId(first?.id || '');
    setSantriNamaManual(first?.namaLengkap || '');
    setSantriNamaArabManual(first?.namaArab || '');
    applyTemplate('Imrithi');
    setNomorSyahadah(`${String(syahadahList.length + 1).padStart(3, '0')}/SYH/${new Date().getFullYear()}`);
    setTanggalTerbit(getTodayISO());
    setPredikat('Jayyid Jiddan');
    setNilaiAkhir('88');
    setStatusDokumen('Draft');
    setStatusBarcode('Draft/Menyusul');
    setKodeVerifikasi(generateVerificationCode());
    setPenandatanganUid('');
    setTtdFallbackManual(false);
    setPermohonanAlumniId('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (item: Syahadah) => {
    setEditing(item);
    setSantriId(item.santriId);
    setSantriNamaManual(item.santriNama);
    setSantriNamaArabManual(item.santriNamaArab || '');
    setJenisSyahadah(item.jenisSyahadah);
    setJudulDokumen(item.judulDokumen);
    setJudulDokumenArab(item.judulDokumenArab || '');
    setNomorSyahadah(item.nomorSyahadah);
    setTanggalTerbit(item.tanggalTerbit);
    setKeteranganCapaian(item.keteranganCapaian || '');
    setPredikat(item.predikat || 'Jayyid Jiddan');
    setNilaiAkhir(item.nilaiAkhir !== undefined ? String(item.nilaiAkhir) : '');
    setStatusDokumen(item.statusDokumen);
    setStatusBarcode(item.statusBarcode);
    setKodeVerifikasi(item.kodeVerifikasi);
    setPenandatanganUid(item.penandatanganUid || '');
    setTtdFallbackManual(Boolean(item.ttdFallbackManual));
    setPermohonanAlumniId(item.permohonanAlumniId || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const matchedSantri = santriList.find((s) => s.id === santriId);
    const finalSantriId = matchedSantri?.id || (santriId.trim() || `alm-${Date.now()}`);
    const finalSantriNama = (santriNamaManual.trim() || matchedSantri?.namaLengkap || '').slice(0, 120);
    if (finalSantriNama.length < 2) {
      setFormError('Nama penerima syahadah wajib diisi minimal 2 karakter.');
      return;
    }
    if (judulDokumen.trim().length < 2 || nomorSyahadah.trim().length < 2) {
      setFormError('Judul dokumen dan nomor syahadah wajib diisi.');
      return;
    }
    const parsedScore = nilaiAkhir.trim() === '' ? undefined : Number(nilaiAkhir);
    if (parsedScore !== undefined && (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > 100)) {
      setFormError('Nilai akhir harus 0–100 atau dikosongkan.');
      return;
    }

    const signer = profilTtdList.find((p) => p.uid === penandatanganUid);
    const effectiveStatus: StatusSyahadah = isAdmin ? statusDokumen : 'Draft';
    const effectiveBarcode: StatusBarcodeSyahadah = isAdmin ? statusBarcode : 'Draft/Menyusul';

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        santriNama: finalSantriNama,
        santriNamaArab: (santriNamaArabManual.trim() || matchedSantri?.namaArab || '').slice(0, 180),
        jenisSyahadah,
        judulDokumen: judulDokumen.trim().slice(0, 140),
        judulDokumenArab: judulDokumenArab.trim().slice(0, 200),
        nomorSyahadah: nomorSyahadah.trim().slice(0, 60),
        tanggalTerbit,
        keteranganCapaian: keteranganCapaian.trim().slice(0, 400),
        predikat,
        ...(parsedScore !== undefined ? { nilaiAkhir: parsedScore } : {}),
        statusDokumen: effectiveStatus,
        statusBarcode: effectiveBarcode,
        kodeVerifikasi: kodeVerifikasi.trim().slice(0, 64),
        penandatanganUid: signer?.uid || '',
        penandatanganNama: signer?.namaTampilan || identitas.namaPengasuh || '',
        penandatanganNamaArab: signer?.namaArab || identitas.namaPengasuhArab || '',
        penandatanganJabatan: signer?.jabatan || 'Pengasuh Pondok',
        ttdFallbackManual,
        permohonanAlumniId: permohonanAlumniId || '',
        updatedAt: serverTimestamp(),
      };
      if (matchedSantri?.jenjang) payload.jenjang = matchedSantri.jenjang;
      if (matchedSantri?.kelasMarhalah) payload.kelasMarhalah = matchedSantri.kelasMarhalah;

      if (editing) {
        await updateDoc(doc(db, 'syahadah', editing.id), payload);
      } else {
        const docId = generateDocId('syh');
        await setDoc(doc(db, 'syahadah', docId), {
          ...payload,
          santriId: finalSantriId,
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
        });
        if (permohonanAlumniId && isAdmin) {
          await updateDoc(doc(db, 'permohonanSyahadahAlumni', permohonanAlumniId), {
            syahadahId: docId,
            nomorSyahadah: nomorSyahadah.trim().slice(0, 60),
            statusPermohonan: effectiveStatus === 'Terbit' ? 'Terbit' : 'Verifikasi',
            processedBy: currentUserUid,
            processedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      setModalOpen(false);
      onClearPrefillAlumni?.();
    } catch (error) {
      handleFirestoreError(
        error,
        editing ? OperationType.UPDATE : OperationType.CREATE,
        'syahadah'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: Syahadah) => {
    if (!isMuassis && !(isAdmin && item.statusDokumen === 'Draft')) return;
    try {
      await deleteDoc(doc(db, 'syahadah', item.id));
      if (previewDoc?.id === item.id) setPreviewDoc(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `syahadah/${item.id}`);
    }
  };

  const logoSrc = resolveLogoUrl(identitas) || DEFAULT_FAVICON_URL;
  const isArabMode = bahasa === 'arab';
  const isDwibahasa = bahasa === 'dwibahasa';

  if (previewDoc) {
    const signerProfil = profilTtdList.find((p) => p.uid === previewDoc.penandatanganUid);
    const sigImg = previewDoc.ttdFallbackManual
      ? ''
      : signerProfil?.ttdDataUrl || identitas.ttdPengasuhUrl || '';

    return (
      <div className="space-y-4">
        <div className="print:hidden flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3">
          <button
            type="button"
            onClick={() => setPreviewDoc(null)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            ← Kembali ke Daftar
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200/70 gap-0.5">
              {(['latin', 'arab', 'dwibahasa'] as BahasaDokumen[]).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBahasa(b)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    bahasa === b
                      ? 'bg-white text-slate-900 border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {b === 'latin' ? 'Latin' : b === 'arab' ? 'العربية' : 'Dwibahasa'}
                </button>
              ))}
            </div>
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as 'A4' | 'F4')}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white"
            >
              <option value="A4">A4</option>
              <option value="F4">F4</option>
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak / PDF
            </button>
          </div>
        </div>

        <article
          dir={isArabMode ? 'rtl' : 'ltr'}
          className={`raport-sheet bg-white mx-auto rounded-xl border-4 border-double border-emerald-900 p-8 sm:p-12 shadow-sm flex flex-col justify-between gap-6 ${
            paperSize === 'F4' ? 'max-w-[215mm] min-h-[290mm]' : 'max-w-[210mm] min-h-[270mm]'
          }`}
        >
          <div className="space-y-5 text-center">
            <img
              src={logoSrc}
              alt={identitas.namaPondok || DEFAULT_NAMA_PONDOK}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith(DEFAULT_FAVICON_URL)) {
                  e.currentTarget.src = DEFAULT_FAVICON_URL;
                }
              }}
              className="w-16 h-16 mx-auto object-contain"
            />
            <p dir="rtl" lang="ar" className="font-arabic text-xl text-emerald-900">
              بِسْمِ اللَّهِ الرَّحْمٰنِ الرَّحِيْمِ
            </p>
            <div>
              <h2 className="text-xl font-bold text-emerald-950 uppercase tracking-wide">
                {isArabMode && identitas.namaPondokArab
                  ? identitas.namaPondokArab
                  : identitas.namaPondok || DEFAULT_NAMA_PONDOK}
              </h2>
              {isDwibahasa && identitas.namaPondokArab && (
                <p dir="rtl" lang="ar" className="font-arabic text-lg text-emerald-900">
                  {identitas.namaPondokArab}
                </p>
              )}
              {identitas.alamatPondok && (
                <p className="text-xs text-slate-600 mt-0.5">{identitas.alamatPondok}</p>
              )}
            </div>

            <div className="pt-3 border-t border-emerald-200 space-y-1">
              <h1 className="text-2xl font-bold text-emerald-950">
                {isArabMode && previewDoc.judulDokumenArab
                  ? previewDoc.judulDokumenArab
                  : previewDoc.judulDokumen}
              </h1>
              {isDwibahasa && previewDoc.judulDokumenArab && (
                <p dir="rtl" lang="ar" className="font-arabic text-xl text-emerald-800">
                  {previewDoc.judulDokumenArab}
                </p>
              )}
              <p className="text-xs font-mono text-slate-600">
                Nomor: {previewDoc.nomorSyahadah}
              </p>
            </div>

            <div className="py-4 space-y-2 max-w-xl mx-auto">
              <p className="text-xs uppercase tracking-widest text-slate-500">
                {isArabMode ? 'تَشْهَدُ إِدَارَةُ المَعْهَدِ بِأَنَّ:' : 'Diberikan kepada:'}
              </p>
              <p className="text-2xl font-bold text-slate-900">
                {isArabMode && previewDoc.santriNamaArab
                  ? previewDoc.santriNamaArab
                  : previewDoc.santriNama}
              </p>
              {isDwibahasa && previewDoc.santriNamaArab && (
                <p dir="rtl" lang="ar" className="font-arabic text-xl text-slate-800">
                  {previewDoc.santriNamaArab}
                </p>
              )}
              <p className="text-sm text-slate-700 leading-relaxed pt-2">
                {previewDoc.keteranganCapaian}
              </p>
              {(previewDoc.predikat || previewDoc.nilaiAkhir !== undefined) && (
                <p className="text-xs font-semibold text-emerald-900 pt-1">
                  {previewDoc.predikat && (
                    <>
                      Predikat: {previewDoc.predikat}{' '}
                      <span dir="rtl" lang="ar" className="font-arabic text-sm mx-1">
                        ({getPredikatArab(previewDoc.predikat)})
                      </span>
                    </>
                  )}
                  {previewDoc.nilaiAkhir !== undefined && ` · Nilai: ${previewDoc.nilaiAkhir}`}
                </p>
              )}
            </div>
          </div>

          <footer className="raport-avoid-break pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center sm:items-end justify-between gap-6">
            {/* Barcode Placeholder (Draft/Menyusul) */}
            <div className="border border-dashed border-slate-400 rounded-lg p-3 flex items-center gap-3 bg-slate-50/60 max-w-[260px]">
              <div className="w-12 h-12 rounded border border-slate-300 bg-white flex items-center justify-center shrink-0">
                <QrCode className="w-7 h-7 text-slate-400" />
              </div>
              <div className="text-[10px] leading-snug text-slate-600 text-left">
                <p className="font-bold text-slate-800">
                  Verifikasi QR: {previewDoc.statusBarcode}
                </p>
                <p className="font-mono text-[10px] text-teal-800 mt-0.5">
                  {previewDoc.kodeVerifikasi}
                </p>
                <p className="text-slate-400">Format scan final menyusul</p>
              </div>
            </div>

            {/* Signer & Stamp */}
            <div className="text-center text-xs min-w-[220px]">
              <p className="text-slate-600">
                {formatTanggalIndonesia(previewDoc.tanggalTerbit)}
              </p>
              <p className="text-slate-700 font-medium mt-0.5">
                {previewDoc.penandatanganJabatan || 'Pengasuh Pondok'}
              </p>
              <div className="h-16 flex items-center justify-center relative my-1">
                {!previewDoc.ttdFallbackManual && identitas.stempelPondokUrl && (
                  <img
                    src={identitas.stempelPondokUrl}
                    alt="Stempel Pondok"
                    className="h-14 w-14 object-contain opacity-70 absolute left-6"
                  />
                )}
                {sigImg && (
                  <img
                    src={sigImg}
                    alt="TTD Penandatangan"
                    className="h-14 max-w-[140px] object-contain relative z-10"
                  />
                )}
              </div>
              <p className="font-bold text-slate-900 border-t border-slate-400 pt-1">
                {isArabMode && previewDoc.penandatanganNamaArab
                  ? previewDoc.penandatanganNamaArab
                  : previewDoc.penandatanganNama || identitas.namaPengasuh || 'Pengasuh Pondok'}
              </p>
            </div>
          </footer>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <Award className="w-6 h-6 text-teal-700 shrink-0" />
            <span>Ijazah &amp; Syahadah</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Format awal syahadah hafalan &amp; Madin dengan status verifikasi barcode <strong>Draft/Menyusul</strong> dan TTD/stempel digital.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer self-start md:self-auto"
        >
          <Plus className="w-4 h-4" />
          Buat Syahadah
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama penerima, nomor syahadah, atau kode verifikasi..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
        </div>
        <select
          value={jenisFilter}
          onChange={(e) => setJenisFilter(e.target.value as 'Semua' | JenisSyahadah)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="Semua">Semua Jenis</option>
          {(Object.keys(SYAHADAH_TEMPLATES) as JenisSyahadah[]).map((j) => (
            <option key={j} value={j}>{j}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredList.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada dokumen syahadah. Klik &ldquo;Buat Syahadah&rdquo; untuk membuat draf awal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Penerima &amp; Nomor</th>
                  <th className="py-2.5 px-4">Jenis &amp; Judul</th>
                  <th className="py-2.5 px-4">Barcode &amp; Kode</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredList.map((item) => {
                  const canEdit =
                    isAdmin ||
                    (item.statusDokumen === 'Draft' && item.createdBy === currentUserUid);
                  const canDelete =
                    isMuassis || (isAdmin && item.statusDokumen === 'Draft');
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900">{item.santriNama}</div>
                        <div className="text-xs font-mono text-slate-500">{item.nomorSyahadah}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800">{item.jenisSyahadah}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[220px]">
                          {item.judulDokumen}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span className="inline-block font-mono text-[11px] text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                          {item.kodeVerifikasi}
                        </span>
                        <div className="text-[11px] text-amber-800 mt-0.5">{item.statusBarcode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                            item.statusDokumen === 'Terbit'
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                              : item.statusDokumen === 'Dicabut'
                                ? 'bg-red-50 text-red-900 border-red-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {item.statusDokumen}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Cetak
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className="p-1.5 text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                              aria-label="Edit syahadah"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              className="p-1.5 text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg cursor-pointer"
                              aria-label="Hapus syahadah"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => {
            setModalOpen(false);
            onClearPrefillAlumni?.();
          }}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Syahadah' : 'Buat Syahadah Baru'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  onClearPrefillAlumni?.();
                }}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih dari Data Santri (opsional)
                  </label>
                  <select
                    disabled={Boolean(editing)}
                    value={santriId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSantriId(id);
                      const s = santriList.find((x) => x.id === id);
                      if (s) {
                        setSantriNamaManual(s.namaLengkap);
                        setSantriNamaArabManual(s.namaArab || '');
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="">-- Input manual / alumni --</option>
                    {santriList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.namaLengkap} ({s.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jenis Syahadah</label>
                  <select
                    value={jenisSyahadah}
                    onChange={(e) => applyTemplate(e.target.value as JenisSyahadah)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {(Object.keys(SYAHADAH_TEMPLATES) as JenisSyahadah[]).map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Penerima</label>
                  <input
                    type="text"
                    required
                    value={santriNamaManual}
                    onChange={(e) => setSantriNamaManual(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Arab (opsional)</label>
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={santriNamaArabManual}
                    onChange={(e) => setSantriNamaArabManual(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg text-right"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Judul Dokumen</label>
                  <input
                    type="text"
                    required
                    value={judulDokumen}
                    onChange={(e) => setJudulDokumen(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Judul Arab (opsional)</label>
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={judulDokumenArab}
                    onChange={(e) => setJudulDokumenArab(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg text-right"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Syahadah</label>
                  <input
                    type="text"
                    required
                    value={nomorSyahadah}
                    onChange={(e) => setNomorSyahadah(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Terbit</label>
                  <input
                    type="date"
                    required
                    value={tanggalTerbit}
                    onChange={(e) => setTanggalTerbit(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kode Verifikasi</label>
                  <input
                    type="text"
                    required
                    value={kodeVerifikasi}
                    onChange={(e) => setKodeVerifikasi(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Keterangan Capaian</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={keteranganCapaian}
                  onChange={(e) => setKeteranganCapaian(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Predikat</label>
                  <select
                    value={predikat}
                    onChange={(e) => setPredikat(e.target.value as PredikatAkademik)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Mumtaz">Mumtaz</option>
                    <option value="Jayyid Jiddan">Jayyid Jiddan</option>
                    <option value="Jayyid">Jayyid</option>
                    <option value="Maqbul">Maqbul</option>
                    <option value="Perlu Bimbingan">Perlu Bimbingan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nilai Akhir (opsional)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={nilaiAkhir}
                    onChange={(e) => setNilaiAkhir(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Profil TTD</label>
                  <select
                    value={penandatanganUid}
                    onChange={(e) => setPenandatanganUid(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Default Pengasuh</option>
                    {profilTtdList.map((p) => (
                      <option key={p.uid} value={p.uid}>
                        {p.namaTampilan}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Status Dokumen</label>
                  <select
                    disabled={!isAdmin}
                    value={statusDokumen}
                    onChange={(e) => setStatusDokumen(e.target.value as StatusSyahadah)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Terbit">Terbit</option>
                    <option value="Dicabut">Dicabut</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Status Barcode</label>
                  <select
                    disabled={!isAdmin}
                    value={statusBarcode}
                    onChange={(e) => setStatusBarcode(e.target.value as StatusBarcodeSyahadah)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="Draft/Menyusul">Draft/Menyusul</option>
                    <option value="Aktif">Aktif</option>
                  </select>
                </div>
                <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ttdFallbackManual}
                    onChange={(e) => setTtdFallbackManual(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Kosongkan gambar TTD &amp; stempel (gunakan tanda tangan basah/manual)
                </label>
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    onClearPrefillAlumni?.();
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Syahadah'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
