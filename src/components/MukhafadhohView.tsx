import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BookMarked,
  CheckCircle2,
  Edit3,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { IslamicLoadingState } from './IslamicLoadingState';
import { StatusToast } from './StatusToast';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  averageNumericScores,
  formatTanggalIndonesia,
  generateDocId,
  getTodayISO,
  hitungNilaiMukhafadhoh,
} from '../lib/format';
import {
  DEFAULT_SEMESTER,
  DEFAULT_TAHUN_AJARAN,
  DirosahItem,
  JenjangAkses,
  JenjangPendidikan,
  KualitasKelancaran,
  PengaturanAkademikConfig,
  Santri,
  SATUAN_HAD_OPTIONS,
  SatuanHad,
  SetoranMukhafadhoh,
} from '../types/pesantren';

interface MukhafadhohViewProps {
  santriList: Santri[];
  dirosahList: DirosahItem[];
  setoranList: SetoranMukhafadhoh[];
  akademikConfig?: PengaturanAkademikConfig;
  activeScope: JenjangPendidikan;
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  userJenjangAkses: JenjangAkses;
  userKelasWali?: string[];
  onOpenAkademik?: () => void;
}

const KITAB_PRESETS: Array<{ nama: string; namaArab: string; defaultHad: number; satuan: SatuanHad }> = [
  { nama: 'Imrithi', namaArab: 'العِمْرِيْطِي', defaultHad: 254, satuan: 'bait' },
  { nama: 'Alfiyah Ibnu Malik', namaArab: 'أَلْفِيَّةُ ابْنِ مَالِك', defaultHad: 1002, satuan: 'bait' },
  { nama: "Al-Qur'an", namaArab: 'القُرْآنُ الكَرِيْم', defaultHad: 20, satuan: 'halaman' },
  { nama: 'Aqidatul Awam', namaArab: 'عَقِيْدَةُ العَوَام', defaultHad: 57, satuan: 'bait' },
  { nama: 'Jurumiyah', namaArab: 'الآجُرُّوْمِيَّة', defaultHad: 15, satuan: 'halaman' },
];

const KUALITAS_OPTIONS: KualitasKelancaran[] = [
  'Mumtaz',
  'Jayyid Jiddan',
  'Jayyid',
  'Maqbul',
  'Perlu Mengulang',
];

export const MukhafadhohView: React.FC<MukhafadhohViewProps> = ({
  santriList,
  dirosahList,
  setoranList,
  akademikConfig,
  activeScope,
  activePondokId,
  currentUserUid,
  isAdmin,
  userJenjangAkses,
  userKelasWali = [],
  onOpenAkademik,
}) => {
  const tahunAjaran = akademikConfig?.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN;
  const semester = akademikConfig?.semesterAktif || DEFAULT_SEMESTER;

  const [activeTab, setActiveTab] = useState<'log' | 'cepat' | 'rekap'>('log');
  const [jenjangFilter, setJenjangFilter] = useState<string>(
    userJenjangAkses === 'Semua' ? activeScope : userJenjangAkses
  );
  const [kelasFilter, setKelasFilter] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [batchDirosahId, setBatchDirosahId] = useState('');
  const [batchTargetHad, setBatchTargetHad] = useState('20');
  const [batchSatuanHad, setBatchSatuanHad] = useState<SatuanHad>('bait');
  const [batchCapaian, setBatchCapaian] = useState<Record<string, string>>({});
  const [savingBatch, setSavingBatch] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SetoranMukhafadhoh | null>(null);
  const [santriId, setSantriId] = useState('');
  const [dirosahId, setDirosahId] = useState('');
  const [tanggalSetoran, setTanggalSetoran] = useState(getTodayISO());
  const [namaKitab, setNamaKitab] = useState('Imrithi');
  const [namaKitabArab, setNamaKitabArab] = useState('العِمْرِيْطِي');
  const [rentangMateri, setRentangMateri] = useState('');
  const [capaianHad, setCapaianHad] = useState('10');
  const [targetHad, setTargetHad] = useState('20');
  const [satuanHad, setSatuanHad] = useState<SatuanHad>('bait');
  const [kualitas, setKualitas] = useState<KualitasKelancaran>('Jayyid Jiddan');
  const [catatan, setCatatan] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const isWaliOf = (jenjang: string, kelas: string) =>
    userKelasWali.includes(kelas) || userKelasWali.includes(`${jenjang} - ${kelas}`);

  const activeSantri = useMemo(
    () =>
      santriList.filter((s) => {
        if (s.status === 'Alumni' || s.status === 'Dikeluarkan' || s.daftarMerah) return false;
        const j = s.jenjang || 'Madin';
        if (userJenjangAkses !== 'Semua' && j !== userJenjangAkses) return false;
        if (jenjangFilter !== 'Semua' && j !== jenjangFilter) return false;
        return true;
      }),
    [santriList, userJenjangAkses, jenjangFilter]
  );

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    activeSantri.forEach((s) => s.kelasMarhalah && set.add(s.kelasMarhalah));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeSantri]);

  const scopedDirosah = useMemo(
    () =>
      dirosahList.filter((d) => {
        if (userJenjangAkses !== 'Semua' && d.jenjang !== 'Semua' && d.jenjang !== userJenjangAkses) {
          return false;
        }
        return true;
      }),
    [dirosahList, userJenjangAkses]
  );

  const filteredSetoran = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return setoranList
      .filter((s) => {
        if (userJenjangAkses !== 'Semua' && s.jenjang !== userJenjangAkses) return false;
        if (jenjangFilter !== 'Semua' && s.jenjang !== jenjangFilter) return false;
        if (kelasFilter !== 'Semua' && s.kelasMarhalah !== kelasFilter) return false;
        if (!q) return true;
        return (
          (s.santriNama || '').toLowerCase().includes(q) ||
          s.namaKitab.toLowerCase().includes(q) ||
          (s.namaKitabArab || '').includes(q) ||
          (s.rentangMateri || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.tanggalSetoran.localeCompare(a.tanggalSetoran));
  }, [setoranList, userJenjangAkses, jenjangFilter, kelasFilter, searchQuery]);

  const rekapPerSantri = useMemo(() => {
    const map = new Map<
      string,
      {
        santriId: string;
        santriNama: string;
        kelas: string;
        scores: number[];
        totalCapaian: number;
        totalTarget: number;
        satuanSet: Set<string>;
        verified: number;
        kitabs: Set<string>;
      }
    >();
    filteredSetoran.forEach((s) => {
      if (s.tahunAjaran !== tahunAjaran || s.semester !== semester) return;
      const entry = map.get(s.santriId) || {
        santriId: s.santriId,
        santriNama: s.santriNama || s.santriId,
        kelas: s.kelasMarhalah,
        scores: [],
        totalCapaian: 0,
        totalTarget: 0,
        satuanSet: new Set<string>(),
        verified: 0,
        kitabs: new Set<string>(),
      };
      entry.scores.push(s.nilaiProporsional);
      entry.totalCapaian += s.capaianHad;
      entry.totalTarget += s.targetHad;
      entry.satuanSet.add(s.satuanHad);
      entry.kitabs.add(s.namaKitab);
      if (s.disetujuiWali) entry.verified += 1;
      map.set(s.santriId, entry);
    });
    return Array.from(map.values())
      .map((e) => ({
        ...e,
        avgNilai: averageNumericScores(e.scores),
        count: e.scores.length,
        satuanLabel: e.satuanSet.size === 1 ? Array.from(e.satuanSet)[0] : 'campuran',
      }))
      .sort((a, b) => (b.avgNilai ?? 0) - (a.avgNilai ?? 0));
  }, [filteredSetoran, tahunAjaran, semester]);

  const overallStats = useMemo(() => {
    const semRows = filteredSetoran.filter(
      (s) => s.tahunAjaran === tahunAjaran && s.semester === semester
    );
    return {
      total: semRows.length,
      avgScore: averageNumericScores(semRows.map((s) => s.nilaiProporsional)),
      verified: semRows.filter((s) => s.disetujuiWali).length,
    };
  }, [filteredSetoran, tahunAjaran, semester]);

  const previewNilai = useMemo(
    () => hitungNilaiMukhafadhoh(Number(capaianHad), Number(targetHad)),
    [capaianHad, targetHad]
  );

  const openCreate = () => {
    setEditing(null);
    const defaultSantri = activeSantri[0];
    const defaultDirosah = scopedDirosah[0];
    setSantriId(defaultSantri?.id || '');
    setDirosahId(defaultDirosah?.id || '');
    setTanggalSetoran(getTodayISO());
    setNamaKitab(defaultDirosah?.nama || 'Imrithi');
    setNamaKitabArab(defaultDirosah?.namaArab || '');
    setRentangMateri('');
    setCapaianHad(defaultDirosah?.hadMukhafadhoh ? String(defaultDirosah.hadMukhafadhoh) : '10');
    setTargetHad(defaultDirosah?.hadMukhafadhoh ? String(defaultDirosah.hadMukhafadhoh) : '20');
    setSatuanHad(defaultDirosah?.satuanHad || 'bait');
    setKualitas('Jayyid Jiddan');
    setCatatan('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (rec: SetoranMukhafadhoh) => {
    setEditing(rec);
    setSantriId(rec.santriId);
    setDirosahId(rec.dirosahId);
    setTanggalSetoran(rec.tanggalSetoran);
    setNamaKitab(rec.namaKitab);
    setNamaKitabArab(rec.namaKitabArab || '');
    setRentangMateri(rec.rentangMateri || '');
    setCapaianHad(String(rec.capaianHad));
    setTargetHad(String(rec.targetHad));
    setSatuanHad(rec.satuanHad);
    setKualitas(rec.kualitasKelancaran || 'Jayyid Jiddan');
    setCatatan(rec.catatan || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleDirosahChange = (nextId: string) => {
    setDirosahId(nextId);
    const d = dirosahList.find((x) => x.id === nextId);
    if (d) {
      setNamaKitab(d.nama);
      setNamaKitabArab(d.namaArab || '');
      if (d.hadMukhafadhoh && d.hadMukhafadhoh > 0) {
        setTargetHad(String(d.hadMukhafadhoh));
      }
      if (d.satuanHad) {
        setSatuanHad(d.satuanHad);
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const santri = santriList.find((s) => s.id === santriId);
    const dirosah = dirosahList.find((d) => d.id === dirosahId);
    if (!santri || !dirosah) {
      setFormError('Pilih santri dan dirosah terlebih dahulu.');
      return;
    }
    const c = Number(capaianHad);
    const t = Number(targetHad);
    if (!Number.isFinite(c) || c < 0 || c > 10000) {
      setFormError('Capaian had harus antara 0 sampai 10.000.');
      return;
    }
    if (!Number.isFinite(t) || t <= 0 || t > 10000) {
      setFormError('Target had harus lebih dari 0 (maksimal 10.000).');
      return;
    }
    if (namaKitab.trim().length < 2) {
      setFormError('Nama kitab minimal 2 karakter.');
      return;
    }

    const nilaiProporsional = hitungNilaiMukhafadhoh(c, t);
    setSaving(true);
    try {
      const base = {
        santriNama: santri.namaLengkap.slice(0, 120),
        dirosahNama: dirosah.nama.slice(0, 120),
        jenjang: santri.jenjang || 'Madin',
        kelasMarhalah: santri.kelasMarhalah.slice(0, 60),
        tanggalSetoran,
        tahunAjaran,
        semester,
        namaKitab: namaKitab.trim().slice(0, 120),
        namaKitabArab: namaKitabArab.trim().slice(0, 180),
        rentangMateri: rentangMateri.trim().slice(0, 120),
        capaianHad: c,
        targetHad: t,
        satuanHad,
        nilaiProporsional,
        kualitasKelancaran: kualitas,
        catatan: catatan.trim().slice(0, 250),
        updatedAt: serverTimestamp(),
      };
      if (editing) {
        await updateDoc(doc(db, 'setoranMukhafadhoh', editing.id), base);
      } else {
        const docId = generateDocId('mkh');
        await setDoc(doc(db, 'setoranMukhafadhoh', docId), {
          ...base,
          santriId: santri.id,
          dirosahId: dirosah.id,
          disetujuiWali: false,
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
        });
      }
      setModalOpen(false);
      setToast({ message: 'Setoran mukhafadhoh tersimpan.', tone: 'success' });
    } catch (error) {
      handleFirestoreError(
        error,
        editing ? OperationType.UPDATE : OperationType.CREATE,
        'setoranMukhafadhoh'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBatchMukhafadhoh = async () => {
    const selectedDirosah =
      scopedDirosah.find((d) => d.id === batchDirosahId) || scopedDirosah[0];
    if (!selectedDirosah) {
      setToast({ message: 'Pilih dirosah / kitab terlebih dahulu.', tone: 'error' });
      return;
    }
    const targetNum = Number(batchTargetHad);
    if (!Number.isFinite(targetNum) || targetNum <= 0) {
      setToast({ message: 'Target had harus lebih dari 0.', tone: 'error' });
      return;
    }

    const entries = Object.entries(batchCapaian).filter(([, val]) => val.trim() !== '');
    if (entries.length === 0) return;

    const batchRows = activeSantri.filter((s) => kelasFilter === 'Semua' || s.kelasMarhalah === kelasFilter);
    const santriMap = new Map(batchRows.map((s) => [s.id, s]));

    const ops: Array<{ santri: Santri; capaian: number; nilai: number }> = [];
    for (const [sid, rawVal] of entries) {
      const santri = santriMap.get(sid);
      if (!santri) continue;
      const cap = Number(rawVal);
      if (!Number.isFinite(cap) || cap < 0) {
        setToast({ message: `Capaian had untuk ${santri.namaLengkap} tidak valid.`, tone: 'error' });
        return;
      }
      ops.push({ santri, capaian: cap, nilai: hitungNilaiMukhafadhoh(cap, targetNum) });
    }
    if (ops.length === 0) return;

    setSavingBatch(true);
    try {
      const today = getTodayISO();
      const CHUNK = 350;
      for (let i = 0; i < ops.length; i += CHUNK) {
        const chunk = ops.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const item of chunk) {
          const docId = generateDocId('mkh');
          batch.set(doc(db, 'setoranMukhafadhoh', docId), {
            santriId: item.santri.id,
            santriNama: item.santri.namaLengkap.slice(0, 120),
            dirosahId: selectedDirosah.id,
            dirosahNama: selectedDirosah.nama.slice(0, 120),
            jenjang: item.santri.jenjang || 'Madin',
            kelasMarhalah: item.santri.kelasMarhalah.slice(0, 60),
            tanggalSetoran: today,
            tahunAjaran,
            semester,
            namaKitab: selectedDirosah.nama.slice(0, 120),
            namaKitabArab: (selectedDirosah.namaArab || '').slice(0, 180),
            rentangMateri: '',
            capaianHad: item.capaian,
            targetHad: targetNum,
            satuanHad: batchSatuanHad,
            nilaiProporsional: item.nilai,
            kualitasKelancaran: 'Jayyid',
            catatan: '',
            disetujuiWali: false,
            pondokId: activePondokId || 'default',
            createdBy: currentUserUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      setBatchCapaian({});
      setToast({ message: `${ops.length} setoran mukhafadhoh tersimpan.`, tone: 'success' });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'setoranMukhafadhoh');
      setToast({ message: 'Gagal menyimpan setoran massal.', tone: 'error' });
    } finally {
      setSavingBatch(false);
    }
  };

  const handleApprove = async (rec: SetoranMukhafadhoh) => {
    setBusyId(rec.id);
    try {
      await updateDoc(doc(db, 'setoranMukhafadhoh', rec.id), {
        disetujuiWali: true,
        disetujuiWaliBy: currentUserUid,
        disetujuiWaliAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `setoranMukhafadhoh/${rec.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (rec: SetoranMukhafadhoh) => {
    if (!isAdmin) return;
    setBusyId(rec.id);
    try {
      await deleteDoc(doc(db, 'setoranMukhafadhoh', rec.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `setoranMukhafadhoh/${rec.id}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <BookMarked className="w-6 h-6 text-teal-700 shrink-0" />
            <span>Mukhafadhoh</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Setoran hafalan kitab &amp; Al-Qur&apos;an dengan penilaian proporsional berbasis capaian/target had ({semester} {tahunAjaran}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('log')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                activeTab === 'log' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600'
              }`}
            >
              Log Setoran
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cepat')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                activeTab === 'cepat' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600'
              }`}
            >
              Input Cepat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rekap')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                activeTab === 'rekap' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600'
              }`}
            >
              Rekap Rata-Rata
            </button>
          </div>
          <button
            type="button"
            disabled={scopedDirosah.length === 0 || activeSantri.length === 0}
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Catat Setoran
          </button>
        </div>
      </div>

      {/* Subtle Inline Summary Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
        <span>
          Total setoran ({semester}): <strong className="text-slate-900">{overallStats.total}</strong>
        </span>
        <span className="text-slate-300">·</span>
        <span>
          Rata-rata mukhafadhoh: <strong className="text-teal-800">{overallStats.avgScore ?? '—'}</strong>
        </span>
        <span className="text-slate-300">·</span>
        <span>
          Disetujui wali: <strong className="text-emerald-800">{overallStats.verified}/{overallStats.total}</strong>
        </span>
      </div>

      {/* Compact 1-Row Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap lg:flex-nowrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari santri, nama kitab, atau bait/ayat..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          />
        </div>
        <select
          value={jenjangFilter}
          disabled={userJenjangAkses !== 'Semua'}
          onChange={(e) => {
            setJenjangFilter(e.target.value);
            setKelasFilter('Semua');
          }}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
        >
          {userJenjangAkses === 'Semua' && <option value="Semua">Semua Jenjang</option>}
          <option value="Madin">Madin</option>
          <option value="TPQ">TPQ</option>
          <option value="Sekolah">Sekolah</option>
        </select>
        <select
          value={kelasFilter}
          onChange={(e) => setKelasFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="Semua">Semua Kelas</option>
          {availableClasses.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>

      {scopedDirosah.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-900">
            Katalog Dirosah Tersimpan Belum Ada
          </p>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Tambahkan kitab/dirosah pada Katalog Dirosah terlebih dahulu agar setoran mukhafadhoh terhubung ke ID dirosah yang valid.
          </p>
          {onOpenAkademik && (
            <button
              type="button"
              onClick={onOpenAkademik}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Buka Katalog Dirosah
            </button>
          )}
        </div>
      ) : activeTab === 'log' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredSetoran.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada setoran mukhafadhoh. Klik &ldquo;Catat Setoran&rdquo; untuk memulai.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Santri &amp; Tanggal</th>
                    <th className="py-2.5 px-4">Kitab &amp; Materi</th>
                    <th className="py-2.5 px-4 text-center">Capaian / Had</th>
                    <th className="py-2.5 px-4 text-center">Nilai</th>
                    <th className="py-2.5 px-4">Kelancaran &amp; Wali</th>
                    <th className="py-2.5 px-5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredSetoran.map((rec) => {
                    const satuanLabel =
                      SATUAN_HAD_OPTIONS.find((o) => o.value === rec.satuanHad)?.shortLabel ||
                      rec.satuanHad;
                    const canEdit = isAdmin || rec.createdBy === currentUserUid;
                    const canApprove = isAdmin || isWaliOf(rec.jenjang, rec.kelasMarhalah);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900">{rec.santriNama || rec.santriId}</div>
                          <div className="text-xs text-slate-500">
                            {rec.kelasMarhalah} · {formatTanggalIndonesia(rec.tanggalSetoran)}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-800">{rec.namaKitab}</div>
                          {rec.namaKitabArab && (
                            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 text-right max-w-[180px]">
                              {rec.namaKitabArab}
                            </div>
                          )}
                          {rec.rentangMateri && (
                            <div className="text-xs text-slate-500">{rec.rentangMateri}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs tabular-nums text-slate-700">
                          {rec.capaianHad}/{rec.targetHad} {satuanLabel}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              rec.nilaiProporsional < 60
                                ? 'text-red-700'
                                : rec.nilaiProporsional < 80
                                  ? 'text-amber-800'
                                  : 'text-emerald-800'
                            }`}
                          >
                            {rec.nilaiProporsional}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs space-y-1">
                          <div className="text-slate-700 font-medium">
                            {rec.kualitasKelancaran || '—'}
                          </div>
                          {rec.disetujuiWali && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-emerald-50 text-emerald-900 border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              Disetujui Wali
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEdit(rec)}
                                className="p-1.5 text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                                aria-label="Edit setoran"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canApprove && !rec.disetujuiWali && (
                              <button
                                type="button"
                                disabled={busyId === rec.id}
                                onClick={() => handleApprove(rec)}
                                title="Setujui Wali Kelas"
                                className="p-1.5 text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-50 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                disabled={busyId === rec.id}
                                onClick={() => handleDelete(rec)}
                                title="Hapus setoran"
                                className="p-1.5 text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg disabled:opacity-50 cursor-pointer"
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
      ) : activeTab === 'cepat' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={batchDirosahId || scopedDirosah[0]?.id || ''}
                onChange={(e) => {
                  setBatchDirosahId(e.target.value);
                  const d = scopedDirosah.find((x) => x.id === e.target.value);
                  if (d?.hadMukhafadhoh) setBatchTargetHad(String(d.hadMukhafadhoh));
                  if (d?.satuanHad) setBatchSatuanHad(d.satuanHad);
                }}
                aria-label="Kitab atau Dirosah"
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {scopedDirosah.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nama}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                Target Had
                <input
                  type="number"
                  min={1}
                  value={batchTargetHad}
                  onChange={(e) => setBatchTargetHad(e.target.value)}
                  className="w-16 px-2 py-1 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                />
              </label>
              <select
                value={batchSatuanHad}
                onChange={(e) => setBatchSatuanHad(e.target.value as SatuanHad)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {SATUAN_HAD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {savingBatch && (
                <IslamicLoadingState variant="inline" label="Menyimpan..." />
              )}
              <button
                type="button"
                disabled={
                  savingBatch ||
                  Object.values(batchCapaian).filter((v) => v.trim() !== '').length === 0
                }
                onClick={handleSaveBatchMukhafadhoh}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {savingBatch ? 'Menyimpan...' : 'Simpan Semua'}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Santri</th>
                  <th className="py-2.5 px-4">Kelas</th>
                  <th className="py-2.5 px-4 text-center w-36">Capaian ({batchSatuanHad})</th>
                  <th className="py-2.5 px-5 text-right">Nilai Proporsional</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {activeSantri
                  .filter((s) => kelasFilter === 'Semua' || s.kelasMarhalah === kelasFilter)
                  .slice(0, 120)
                  .map((s) => {
                    const val = batchCapaian[s.id] ?? '';
                    const num = val.trim() !== '' ? Number(val) : NaN;
                    const calc =
                      Number.isFinite(num) && Number(batchTargetHad) > 0
                        ? hitungNilaiMukhafadhoh(num, Number(batchTargetHad))
                        : null;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-5 font-medium text-slate-900">
                          {s.namaLengkap}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-500">
                          {s.jenjang || 'Madin'} / {s.kelasMarhalah}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            aria-label={`Capaian had ${s.namaLengkap}`}
                            value={val}
                            onChange={(e) =>
                              setBatchCapaian((prev) => ({
                                ...prev,
                                [s.id]: e.target.value,
                              }))
                            }
                            placeholder={`/${batchTargetHad}`}
                            className="w-24 px-2 py-1 text-center text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                          />
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono tabular-nums text-sm font-medium text-teal-800">
                          {calc !== null ? calc : '—'}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-xs text-slate-600">
            Rekap Rata-Rata Mukhafadhoh Semester · <strong className="text-slate-900">{semester} {tahunAjaran}</strong>
          </div>
          {rekapPerSantri.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada data setoran pada semester aktif.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Santri</th>
                    <th className="py-2.5 px-4">Kitab</th>
                    <th className="py-2.5 px-4 text-center">Setoran</th>
                    <th className="py-2.5 px-4 text-center">Total Had</th>
                    <th className="py-2.5 px-4 text-center">Rata-Rata Nilai</th>
                    <th className="py-2.5 px-5 text-right">Disetujui</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {rekapPerSantri.map((row) => (
                    <tr key={row.santriId} className="hover:bg-slate-50/80">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900">{row.santriNama}</div>
                        <div className="text-xs text-slate-500">{row.kelas}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {Array.from(row.kitabs).join(', ')}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums">
                        {row.count}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums">
                        {row.totalCapaian}/{row.totalTarget} {row.satuanLabel}
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-bold tabular-nums text-teal-800">
                        {row.avgNilai ?? '—'}
                      </td>
                      <td className="py-3 px-5 text-right text-xs tabular-nums text-slate-600">
                        {row.verified}/{row.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Input / Edit */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Setoran Mukhafadhoh' : 'Catat Setoran Mukhafadhoh'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Santri</label>
                  <select
                    required
                    disabled={Boolean(editing)}
                    value={santriId}
                    onChange={(e) => setSantriId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    {activeSantri.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.namaLengkap} ({s.kelasMarhalah})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Dirosah</label>
                  <select
                    required
                    disabled={Boolean(editing)}
                    value={dirosahId}
                    onChange={(e) => handleDirosahChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    {scopedDirosah.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nama}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-500">Preset Kitab Cepat</span>
                <div className="flex flex-wrap gap-1.5">
                  {KITAB_PRESETS.map((p) => (
                    <button
                      key={p.nama}
                      type="button"
                      onClick={() => {
                        setNamaKitab(p.nama);
                        setNamaKitabArab(p.namaArab);
                        setTargetHad(String(p.defaultHad));
                        setSatuanHad(p.satuan);
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md cursor-pointer"
                    >
                      {p.nama}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Kitab</label>
                  <input
                    type="text"
                    required
                    value={namaKitab}
                    onChange={(e) => setNamaKitab(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Kitab (Arab, opsional)
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={namaKitabArab}
                    onChange={(e) => setNamaKitabArab(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg text-right"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rentang Materi (opsional)
                  </label>
                  <input
                    type="text"
                    value={rentangMateri}
                    onChange={(e) => setRentangMateri(e.target.value)}
                    placeholder="Misal: Bait 1–20 / Juz 30"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Setoran</label>
                  <input
                    type="date"
                    required
                    value={tanggalSetoran}
                    onChange={(e) => setTanggalSetoran(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Capaian Had</label>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step="any"
                      required
                      value={capaianHad}
                      onChange={(e) => setCapaianHad(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Target Had</label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      step="any"
                      required
                      value={targetHad}
                      onChange={(e) => setTargetHad(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Satuan Had</label>
                    <select
                      value={satuanHad}
                      onChange={(e) => setSatuanHad(e.target.value as SatuanHad)}
                      className="w-full px-2 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {SATUAN_HAD_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs">
                  <span className="text-slate-600">Nilai Proporsional (capaian ÷ target × 100)</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-teal-800">
                    {previewNilai}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kelancaran</label>
                  <select
                    value={kualitas}
                    onChange={(e) => setKualitas(e.target.value as KualitasKelancaran)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {KUALITAS_OPTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catatan (opsional)</label>
                  <input
                    type="text"
                    maxLength={250}
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Lancar, perlu muraja'ah..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Setoran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <StatusToast
        message={toast?.message || null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
};
