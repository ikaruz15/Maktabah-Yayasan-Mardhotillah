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
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  FileSpreadsheet,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { BatchUploadModal } from './BatchUploadModal';
import { IslamicLoadingState } from './IslamicLoadingState';
import { StatusToast } from './StatusToast';
import { TAFTISAN_TEMPLATE_SPEC, validateTaftisanBatch } from '../lib/batchImport';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildTaftisanDocId,
  getTaftisanControlStatus,
  isValidTaftisanNumericScore,
  normalizePeriodKey,
} from '../lib/format';
import {
  DEFAULT_SEMESTER,
  DEFAULT_TAHUN_AJARAN,
  DirosahItem,
  JenjangAkses,
  JenjangPendidikan,
  LaporanAkademik,
  PengaturanAkademikConfig,
  Santri,
  StatusTaftisanKitab,
  TaftisanControlStatus,
  TaftisanKitab,
} from '../types/pesantren';

interface TaftisanKitabViewProps {
  santriList: Santri[];
  dirosahList: DirosahItem[];
  taftisanList: TaftisanKitab[];
  laporanList: LaporanAkademik[];
  akademikConfig?: PengaturanAkademikConfig;
  activeScope: JenjangPendidikan;
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  userJenjangAkses: JenjangAkses;
  userDirosahAkses?: string[];
  onOpenAkademik?: () => void;
}

interface TaftisanRow {
  rowKey: string;
  docId: string;
  santri: Santri;
  dirosah: DirosahItem;
  taftisan?: TaftisanKitab;
  examReport?: LaporanAkademik;
  status: TaftisanControlStatus;
}

const STATUS_META: Record<
  TaftisanControlStatus,
  {
    label: string;
    shortLabel: string;
    cardClass: string;
    activeRing: string;
    badgeClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  belum_taftisan: {
    label: 'Belum Taftisan',
    shortLabel: 'Belum Taftisan',
    cardClass: 'bg-white border-amber-200 hover:border-amber-300',
    activeRing: 'ring-2 ring-amber-500/40 border-amber-400',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    icon: Clock,
  },
  siap_ujian: {
    label: 'Sudah Ada Nilai Taftisan — Siap Ujian',
    shortLabel: 'Siap Ujian',
    cardClass: 'bg-white border-sky-200 hover:border-sky-300',
    activeRing: 'ring-2 ring-sky-500/40 border-sky-400',
    badgeClass: 'bg-sky-50 text-sky-900 border-sky-200',
    icon: CheckCircle2,
  },
  selesai_terverifikasi: {
    label: 'Sudah Nilai Ujian / Terverifikasi Wali Kelas',
    shortLabel: 'Selesai / Terverifikasi',
    cardClass: 'bg-white border-emerald-200 hover:border-emerald-300',
    activeRing: 'ring-2 ring-emerald-600/40 border-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-200',
    icon: ShieldCheck,
  },
};

export const TaftisanKitabView: React.FC<TaftisanKitabViewProps> = ({
  santriList,
  dirosahList,
  taftisanList,
  laporanList,
  akademikConfig,
  activeScope,
  activePondokId,
  currentUserUid,
  isAdmin,
  isSuperAdmin = false,
  userJenjangAkses,
  userDirosahAkses = [],
  onOpenAkademik,
}) => {
  const defaultPeriodeLabel = `Semester ${akademikConfig?.semesterAktif || DEFAULT_SEMESTER} ${akademikConfig?.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN}`;
  const [periodeLabel, setPeriodeLabel] = useState(defaultPeriodeLabel);
  const periodeKey = useMemo(() => normalizePeriodKey(periodeLabel), [periodeLabel]);

  const [jenjangFilter, setJenjangFilter] = useState<string>(
    userJenjangAkses === 'Semua' ? activeScope : userJenjangAkses
  );
  const [kelasFilter, setKelasFilter] = useState<string>('Semua');
  const [dirosahFilter, setDirosahFilter] = useState<string>('Semua');
  const [statusFilter, setStatusFilter] = useState<'all' | TaftisanControlStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal state
  const [editingRow, setEditingRow] = useState<TaftisanRow | null>(null);
  const [nilaiDraft, setNilaiDraft] = useState<string>('80');
  const [statusKitabDraft, setStatusKitabDraft] = useState<StatusTaftisanKitab>('Lengkap');
  const [catatanDraft, setCatatanDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [batchUploadOpen, setBatchUploadOpen] = useState(false);
  const [inlineScores, setInlineScores] = useState<Record<string, string>>({});
  const [savingBatch, setSavingBatch] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const activeSantri = useMemo(
    () =>
      santriList.filter((s) => {
        if (s.status === 'Alumni' || s.status === 'Dikeluarkan' || s.daftarMerah) {
          return false;
        }
        const j = s.jenjang || 'Madin';
        if (userJenjangAkses !== 'Semua' && j !== userJenjangAkses) return false;
        if (jenjangFilter !== 'Semua' && j !== jenjangFilter) return false;
        return true;
      }),
    [santriList, userJenjangAkses, jenjangFilter]
  );

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    activeSantri.forEach((s) => {
      if (s.kelasMarhalah) set.add(s.kelasMarhalah);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeSantri]);

  const scopedDirosah = useMemo(() => {
    const allowedSet = new Set(userDirosahAkses.map((n) => n.trim().toLowerCase()));
    return dirosahList.filter((d) => {
      if (userJenjangAkses !== 'Semua' && d.jenjang !== 'Semua' && d.jenjang !== userJenjangAkses) {
        return false;
      }
      if (jenjangFilter !== 'Semua' && d.jenjang !== 'Semua' && d.jenjang !== jenjangFilter) {
        return false;
      }
      if (allowedSet.size > 0 && !allowedSet.has(d.nama.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [dirosahList, userJenjangAkses, jenjangFilter, userDirosahAkses]);

  const taftisanById = useMemo(() => {
    const map = new Map<string, TaftisanKitab>();
    taftisanList.forEach((t) => {
      map.set(t.id, t);
    });
    return map;
  }, [taftisanList]);

  const examReportByKey = useMemo(() => {
    const map = new Map<string, LaporanAkademik>();
    laporanList.forEach((lap) => {
      const lapPeriodeKey = lap.periodeKey || normalizePeriodKey(lap.periode);
      if (lapPeriodeKey !== periodeKey) return;
      const isExam = Boolean(lap.isUjianSemester || lap.jenisPeriode === 'Semester');
      if (!isExam) return;

      if (lap.dirosahId) {
        const key = `${lap.santriId}__${lap.dirosahId}`;
        const prev = map.get(key);
        const prevDone = prev && (prev.isLocked || prev.statusVerifikasi === 'Dikunci' || prev.disetujuiWali);
        const currDone = lap.isLocked || lap.statusVerifikasi === 'Dikunci' || lap.disetujuiWali;
        if (!prev || (!prevDone && currDone)) {
          map.set(key, lap);
        }
      } else {
        const keyByName = `${lap.santriId}__name:${lap.kitabMateri.trim().toLowerCase()}`;
        if (!map.has(keyByName)) {
          map.set(keyByName, lap);
        }
      }
    });
    return map;
  }, [laporanList, periodeKey]);

  const allRows = useMemo<TaftisanRow[]>(() => {
    if (!periodeKey) return [];
    const rows: TaftisanRow[] = [];
    const filteredSantri = activeSantri.filter(
      (s) => kelasFilter === 'Semua' || s.kelasMarhalah === kelasFilter
    );
    const filteredDirosah = scopedDirosah.filter(
      (d) => dirosahFilter === 'Semua' || d.id === dirosahFilter
    );

    filteredSantri.forEach((santri) => {
      filteredDirosah.forEach((dirosah) => {
        if (dirosah.jenjang !== 'Semua' && dirosah.jenjang !== (santri.jenjang || 'Madin')) {
          return;
        }
        const docId = buildTaftisanDocId(periodeKey, dirosah.id, santri.id);
        const taftisan = docId ? taftisanById.get(docId) : undefined;
        const examReport =
          examReportByKey.get(`${santri.id}__${dirosah.id}`) ||
          examReportByKey.get(`${santri.id}__name:${dirosah.nama.trim().toLowerCase()}`);

        const hasTaftisanScore = Boolean(
          taftisan && isValidTaftisanNumericScore(taftisan.nilaiTaftisan)
        );
        const hasExamScore = Boolean(examReport);
        const isVerifiedOrLocked = Boolean(
          examReport &&
            (examReport.isLocked ||
              examReport.statusVerifikasi === 'Dikunci' ||
              examReport.disetujuiWali === true)
        );

        rows.push({
          rowKey: `${santri.id}__${dirosah.id}`,
          docId,
          santri,
          dirosah,
          taftisan,
          examReport,
          status: getTaftisanControlStatus({
            hasTaftisanScore,
            hasExamScore,
            isVerifiedOrLocked,
          }),
        });
      });
    });

    return rows;
  }, [activeSantri, scopedDirosah, kelasFilter, dirosahFilter, periodeKey, taftisanById, examReportByKey]);

  const counts = useMemo(() => {
    const c = {
      belum_taftisan: 0,
      siap_ujian: 0,
      selesai_terverifikasi: 0,
    };
    allRows.forEach((r) => {
      c[r.status] += 1;
    });
    return c;
  }, [allRows]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.santri.namaLengkap.toLowerCase().includes(q) ||
        (r.santri.namaArab || '').includes(q) ||
        r.santri.kelasMarhalah.toLowerCase().includes(q) ||
        r.dirosah.nama.toLowerCase().includes(q) ||
        (r.dirosah.namaArab || '').includes(q)
      );
    });
  }, [allRows, statusFilter, searchQuery]);

  const openInputModal = (row: TaftisanRow) => {
    setEditingRow(row);
    setNilaiDraft(
      row.taftisan && isValidTaftisanNumericScore(row.taftisan.nilaiTaftisan)
        ? String(row.taftisan.nilaiTaftisan)
        : '80'
    );
    setStatusKitabDraft(row.taftisan?.statusKitab || 'Lengkap');
    setCatatanDraft(row.taftisan?.catatan || '');
    setFormError(null);
  };

  const canEditRow = (row: TaftisanRow): boolean => {
    if (!row.taftisan) return true;
    return isAdmin || row.taftisan.createdBy === currentUserUid;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setFormError(null);

    if (!periodeKey) {
      setFormError('Isi periode terlebih dahulu agar kunci dokumen dapat dibuat.');
      return;
    }
    if (!editingRow.docId || editingRow.docId.length > 128) {
      setFormError(
        'ID dokumen terlalu panjang (>128 karakter). Persingkat nama periode.'
      );
      return;
    }
    const parsedScore = Number(nilaiDraft);
    if (nilaiDraft.trim() === '' || !Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > 100) {
      setFormError('Nilai taftisan harus angka antara 0 sampai 100.');
      return;
    }

    setSaving(true);
    try {
      const ref = doc(db, 'taftisanKitab', editingRow.docId);
      const cleanCatatan = catatanDraft.trim().slice(0, 250);
      if (editingRow.taftisan) {
        await updateDoc(ref, {
          santriNama: editingRow.santri.namaLengkap.slice(0, 120),
          dirosahNama: editingRow.dirosah.nama.slice(0, 120),
          jenjang: editingRow.santri.jenjang || 'Madin',
          kelasMarhalah: editingRow.santri.kelasMarhalah.slice(0, 60),
          nilaiTaftisan: parsedScore,
          statusKitab: statusKitabDraft,
          catatan: cleanCatatan,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          santriId: editingRow.santri.id,
          santriNama: editingRow.santri.namaLengkap.slice(0, 120),
          dirosahId: editingRow.dirosah.id,
          dirosahNama: editingRow.dirosah.nama.slice(0, 120),
          jenjang: editingRow.santri.jenjang || 'Madin',
          kelasMarhalah: editingRow.santri.kelasMarhalah.slice(0, 60),
          periodeKey,
          nilaiTaftisan: parsedScore,
          statusKitab: statusKitabDraft,
          catatan: cleanCatatan,
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setEditingRow(null);
      setToast({ message: 'Nilai taftisan tersimpan.', tone: 'success' });
    } catch (error) {
      handleFirestoreError(
        error,
        editingRow.taftisan ? OperationType.UPDATE : OperationType.CREATE,
        `taftisanKitab/${editingRow.docId}`
      );
    } finally {
      setSaving(false);
    }
  };

  const dirtyInlineCount = useMemo(
    () => Object.values(inlineScores).filter((v) => v.trim() !== '').length,
    [inlineScores]
  );

  const handleSaveAllInline = async () => {
    const rowByDocId = new Map<string, TaftisanRow>();
    visibleRows.forEach((r) => rowByDocId.set(r.docId, r));

    const ops: Array<{ row: TaftisanRow; score: number }> = [];
    for (const [docId, rawVal] of Object.entries(inlineScores)) {
      if (rawVal.trim() === '') continue;
      const row = rowByDocId.get(docId);
      if (!row || !canEditRow(row) || !docId || docId.length > 128) continue;
      const parsed = Number(rawVal);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setToast({
          message: `Nilai taftisan ${row.santri.namaLengkap} harus antara 0–100.`,
          tone: 'error',
        });
        return;
      }
      ops.push({ row, score: parsed });
    }
    if (ops.length === 0) return;

    setSavingBatch(true);
    try {
      const CHUNK = 350;
      for (let i = 0; i < ops.length; i += CHUNK) {
        const chunk = ops.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const item of chunk) {
          const ref = doc(db, 'taftisanKitab', item.row.docId);
          if (item.row.taftisan) {
            batch.update(ref, {
              santriNama: item.row.santri.namaLengkap.slice(0, 120),
              dirosahNama: item.row.dirosah.nama.slice(0, 120),
              jenjang: item.row.santri.jenjang || 'Madin',
              kelasMarhalah: item.row.santri.kelasMarhalah.slice(0, 60),
              nilaiTaftisan: item.score,
              statusKitab: item.row.taftisan.statusKitab || 'Lengkap',
              catatan: (item.row.taftisan.catatan || '').slice(0, 250),
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(ref, {
              santriId: item.row.santri.id,
              santriNama: item.row.santri.namaLengkap.slice(0, 120),
              dirosahId: item.row.dirosah.id,
              dirosahNama: item.row.dirosah.nama.slice(0, 120),
              jenjang: item.row.santri.jenjang || 'Madin',
              kelasMarhalah: item.row.santri.kelasMarhalah.slice(0, 60),
              periodeKey,
              nilaiTaftisan: item.score,
              statusKitab: 'Lengkap',
              catatan: '',
              pondokId: activePondokId || 'default',
              createdBy: currentUserUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }
      setInlineScores({});
      setToast({ message: `${ops.length} nilai taftisan berhasil disimpan.`, tone: 'success' });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'taftisanKitab');
      setToast({ message: 'Gagal menyimpan sebagian nilai taftisan.', tone: 'error' });
    } finally {
      setSavingBatch(false);
    }
  };

  const handleDelete = async (row: TaftisanRow) => {
    if (!isAdmin || !row.taftisan) return;
    setDeletingId(row.docId);
    try {
      await deleteDoc(doc(db, 'taftisanKitab', row.docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `taftisanKitab/${row.docId}`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <ClipboardCheck className="w-6 h-6 text-teal-700 shrink-0" />
            <span>Taftisan Kitab</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Prasyarat input nilai ujian semester tanpa batas minimal kelulusan (cukup ada nilai numerik 0–100).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setBatchUploadOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-xl cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Batch Upload
            </button>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2">
            <div className="flex flex-col">
              <label
                htmlFor="taftisan-periode-input"
                className="text-[10px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Periode Ujian
              </label>
              <input
                id="taftisan-periode-input"
                type="text"
                value={periodeLabel}
                onChange={(e) => setPeriodeLabel(e.target.value)}
                placeholder="Semester Ganjil 2026/2027"
                className="text-sm font-semibold text-slate-900 bg-transparent focus:outline-none min-w-[200px]"
              />
            </div>
            <span
              className="text-[10px] font-mono text-teal-800 bg-teal-50 border border-teal-200 px-2 py-1 rounded-md self-start sm:self-center truncate max-w-[200px]"
              title="Kunci periode deterministik untuk ID dokumen"
            >
              {periodeKey || 'periode-kosong'}
            </span>
          </div>
        </div>
      </div>

      {/* Card Control Taftisan (3 Status) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {(['belum_taftisan', 'siap_ujian', 'selesai_terverifikasi'] as TaftisanControlStatus[]).map(
          (statusKey) => {
            const meta = STATUS_META[statusKey];
            const Icon = meta.icon;
            const isSelected = statusFilter === statusKey;
            return (
              <button
                key={statusKey}
                type="button"
                onClick={() =>
                  setStatusFilter((prev) => (prev === statusKey ? 'all' : statusKey))
                }
                className={`text-left border rounded-xl p-4 transition-all cursor-pointer ${meta.cardClass} ${
                  isSelected ? meta.activeRing : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-semibold text-slate-600 leading-snug">
                      {meta.label}
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                      {counts[statusKey]}
                    </p>
                  </div>
                  <span className={`p-2 rounded-lg border shrink-0 ${meta.badgeClass}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-2">
                  {isSelected ? 'Filter aktif — klik untuk tampilkan semua' : 'Klik untuk memfilter status ini'}
                </p>
              </button>
            );
          }
        )}
      </div>

      {/* Compact 1-Row Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap lg:flex-nowrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari santri, kelas, atau nama kitab/dirosah..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          />
        </div>

        <select
          value={jenjangFilter}
          disabled={userJenjangAkses !== 'Semua'}
          onChange={(e) => {
            setJenjangFilter(e.target.value);
            setKelasFilter('Semua');
            setDirosahFilter('Semua');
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

        <select
          value={dirosahFilter}
          onChange={(e) => setDirosahFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="Semua">Semua Dirosah</option>
          {scopedDirosah.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nama}
            </option>
          ))}
        </select>
      </div>

      {/* Empty Dirosah Guidance */}
      {scopedDirosah.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-900">
            Katalog Dirosah Tersimpan Belum Ada
          </p>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Taftisan Kitab membutuhkan ID Dirosah dari koleksi Firestore. Tambahkan kitab/mata pelajaran terlebih dahulu pada menu Katalog Dirosah di Laporan Belajar.
          </p>
          {onOpenAkademik && (
            <button
              type="button"
              onClick={onOpenAkademik}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Buka Laporan Belajar & Katalog Dirosah
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 tabular-nums">
              Menampilkan <strong className="text-slate-900">{visibleRows.length}</strong> dari{' '}
              <strong className="text-slate-900">{allRows.length}</strong> baris
            </div>
            <div className="flex items-center gap-2">
              {statusFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                >
                  Semua status
                </button>
              )}
              {savingBatch && (
                <IslamicLoadingState variant="inline" label="Menyimpan..." />
              )}
              <button
                type="button"
                disabled={savingBatch || dirtyInlineCount === 0}
                onClick={handleSaveAllInline}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {savingBatch
                  ? 'Menyimpan...'
                  : dirtyInlineCount > 0
                    ? `Simpan Semua (${dirtyInlineCount})`
                    : 'Simpan Semua'}
              </button>
            </div>
          </div>

          {visibleRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Tidak ada data yang cocok dengan filter saat ini.
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="sm:hidden divide-y divide-slate-100">
                {visibleRows.slice(0, 80).map((row) => {
                  const meta = STATUS_META[row.status];
                  const editable = canEditRow(row);
                  return (
                    <div key={row.rowKey} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-slate-900 truncate">
                            {row.santri.namaLengkap}
                          </p>
                          {row.santri.namaArab && (
                            <p
                              dir="rtl"
                              lang="ar"
                              className="font-arabic text-sm text-slate-600 text-right truncate"
                            >
                              {row.santri.namaArab}
                            </p>
                          )}
                          <p className="text-xs text-slate-500">
                            {row.santri.jenjang || 'Madin'} · {row.santri.kelasMarhalah}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-medium text-slate-800">{row.dirosah.nama}</span>
                          {row.dirosah.namaArab && (
                            <span
                              dir="rtl"
                              lang="ar"
                              className="font-arabic text-slate-500 ml-2"
                            >
                              {row.dirosah.namaArab}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-900 shrink-0">
                          {row.taftisan ? row.taftisan.nilaiTaftisan : '—'}
                        </span>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        {editable && (
                          <button
                            type="button"
                            onClick={() => openInputModal(row)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {row.taftisan ? 'Edit Taftisan' : 'Input Taftisan'}
                          </button>
                        )}
                        {isAdmin && row.taftisan && (
                          <button
                            type="button"
                            disabled={deletingId === row.docId}
                            onClick={() => handleDelete(row)}
                            className="p-1.5 text-red-700 bg-red-50 border border-red-200 rounded-lg disabled:opacity-50"
                            aria-label="Hapus nilai taftisan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-5">Santri</th>
                      <th className="py-2.5 px-4">Kitab / Dirosah</th>
                      <th className="py-2.5 px-4 text-center">Nilai Taftisan</th>
                      <th className="py-2.5 px-4">Status Kontrol</th>
                      <th className="py-2.5 px-5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {visibleRows.slice(0, 120).map((row) => {
                      const meta = STATUS_META[row.status];
                      const editable = canEditRow(row);
                      return (
                        <tr key={row.rowKey} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-5">
                            <div className="font-medium text-slate-900">
                              {row.santri.namaLengkap}
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                              <span>
                                {row.santri.jenjang || 'Madin'} · {row.santri.kelasMarhalah}
                              </span>
                              {row.santri.namaArab && (
                                <span dir="rtl" lang="ar" className="font-arabic text-slate-600">
                                  {row.santri.namaArab}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-800">{row.dirosah.nama}</div>
                            {row.dirosah.namaArab && (
                              <div
                                dir="rtl"
                                lang="ar"
                                className="font-arabic text-xs text-slate-500 text-right max-w-[200px]"
                              >
                                {row.dirosah.namaArab}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            {editable ? (
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="any"
                                aria-label={`Nilai taftisan ${row.santri.namaLengkap}`}
                                value={
                                  inlineScores[row.docId] !== undefined
                                    ? inlineScores[row.docId]
                                    : row.taftisan
                                      ? String(row.taftisan.nilaiTaftisan)
                                      : ''
                                }
                                onChange={(e) =>
                                  setInlineScores((prev) => ({
                                    ...prev,
                                    [row.docId]: e.target.value,
                                  }))
                                }
                                placeholder="0–100"
                                className="w-20 px-2 py-1 text-center text-sm font-mono tabular-nums border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                              />
                            ) : row.taftisan ? (
                              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                {row.taftisan.nilaiTaftisan}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-xs">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded border ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            {row.examReport && (
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {row.examReport.isLocked || row.examReport.statusVerifikasi === 'Dikunci'
                                  ? 'Nilai ujian sudah dikunci'
                                  : row.examReport.disetujuiWali
                                    ? 'Sudah disetujui Wali Kelas'
                                    : 'Sudah input ujian (menunggu verifikasi Wali)'}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {editable && (
                                <button
                                  type="button"
                                  onClick={() => openInputModal(row)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  {row.taftisan ? 'Edit' : 'Input'}
                                </button>
                              )}
                              {isAdmin && row.taftisan && (
                                <button
                                  type="button"
                                  disabled={deletingId === row.docId}
                                  onClick={() => handleDelete(row)}
                                  className="p-1.5 text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg disabled:opacity-50 cursor-pointer"
                                  aria-label="Hapus nilai taftisan"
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
              {visibleRows.length > 120 && (
                <div className="px-5 py-2.5 border-t border-slate-100 text-xs text-slate-500 text-center">
                  Menampilkan 120 baris pertama. Gunakan filter kelas, dirosah, atau pencarian untuk mempersempit hasil.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Input / Edit Taftisan Modal */}
      {editingRow && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => setEditingRow(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {editingRow.taftisan ? 'Perbarui Nilai Taftisan' : 'Input Nilai Taftisan'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingRow.santri.namaLengkap} · {editingRow.dirosah.nama}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                aria-label="Tutup modal"
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                  {formError}
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Periode</span>
                  <span className="font-medium text-slate-900">{periodeLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">ID Dokumen</span>
                  <span className="font-mono text-[11px] text-teal-800 truncate max-w-[220px]" title={editingRow.docId}>
                    {editingRow.docId}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="nilai-taftisan-input"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Nilai Taftisan (0–100)
                  </label>
                  <input
                    id="nilai-taftisan-input"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    required
                    value={nilaiDraft}
                    onChange={(e) => setNilaiDraft(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>
                <div>
                  <label
                    htmlFor="status-kitab-select"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Kelengkapan Kitab
                  </label>
                  <select
                    id="status-kitab-select"
                    value={statusKitabDraft}
                    onChange={(e) =>
                      setStatusKitabDraft(e.target.value as StatusTaftisanKitab)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Lengkap">Lengkap</option>
                    <option value="Sebagian">Sebagian</option>
                    <option value="Belum">Belum</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="catatan-taftisan-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Catatan Pemeriksa (Opsional)
                </label>
                <textarea
                  id="catatan-taftisan-input"
                  rows={2}
                  maxLength={250}
                  value={catatanDraft}
                  onChange={(e) => setCatatanDraft(e.target.value)}
                  placeholder="Misal: Makna pegon lengkap sampai bab shalat..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Taftisan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isSuperAdmin && (
        <BatchUploadModal
          open={batchUploadOpen}
          onClose={() => setBatchUploadOpen(false)}
          spec={TAFTISAN_TEMPLATE_SPEC}
          activePondokId={activePondokId}
          onValidateRows={(rawRows) =>
            validateTaftisanBatch({
              rawRows,
              santriList,
              dirosahList,
              existingTaftisan: taftisanList,
              defaultPeriodeLabel: periodeLabel,
              activePondokId,
              currentUserUid,
              isAdmin,
              userJenjangAkses,
            })
          }
        />
      )}
      <StatusToast
        message={toast?.message || null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
};
