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
  Edit3,
  FileSpreadsheet,
  HeartHandshake,
  Lock,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { BatchUploadModal } from './BatchUploadModal';
import { IslamicLoadingState } from './IslamicLoadingState';
import { StatusToast } from './StatusToast';
import { AKHLAK_TEMPLATE_SPEC, validateAkhlakBatch } from '../lib/batchImport';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  averageNumericScores,
  buildAkhlakMingguanDocId,
  formatBulanIndonesia,
  getCurrentMonthISO,
} from '../lib/format';
import {
  DEFAULT_SEMESTER,
  DEFAULT_TAHUN_AJARAN,
  DirosahItem,
  JenjangAkses,
  JenjangPendidikan,
  NilaiAkhlakMingguan,
  PengaturanAkademikConfig,
  Santri,
} from '../types/pesantren';

interface NilaiAkhlakMingguanViewProps {
  santriList: Santri[];
  dirosahList: DirosahItem[];
  akhlakList: NilaiAkhlakMingguan[];
  akademikConfig?: PengaturanAkademikConfig;
  activeScope: JenjangPendidikan;
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  isMuassis: boolean;
  userJenjangAkses: JenjangAkses;
  userDirosahAkses?: string[];
  userKelasWali?: string[];
  onOpenAkademik?: () => void;
}

type AkhlakTab = 'mingguan' | 'bulanan' | 'semester';

interface InputTarget {
  docId: string;
  santri: Santri;
  dirosah: DirosahItem;
  existing?: NilaiAkhlakMingguan;
}

export const NilaiAkhlakMingguanView: React.FC<NilaiAkhlakMingguanViewProps> = ({
  santriList,
  dirosahList,
  akhlakList,
  akademikConfig,
  activeScope,
  activePondokId,
  currentUserUid,
  isAdmin,
  isSuperAdmin = false,
  isMuassis,
  userJenjangAkses,
  userDirosahAkses = [],
  userKelasWali = [],
  onOpenAkademik,
}) => {
  const tahunAjaran = akademikConfig?.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN;
  const semester = akademikConfig?.semesterAktif || DEFAULT_SEMESTER;

  const [activeTab, setActiveTab] = useState<AkhlakTab>('mingguan');
  const [bulan, setBulan] = useState(getCurrentMonthISO());
  const [mingguKe, setMingguKe] = useState<number>(1);
  const [jenjangFilter, setJenjangFilter] = useState<string>(
    userJenjangAkses === 'Semua' ? activeScope : userJenjangAkses
  );
  const [kelasFilter, setKelasFilter] = useState<string>('Semua');
  const [dirosahFilter, setDirosahFilter] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal state
  const [target, setTarget] = useState<InputTarget | null>(null);
  const [nilaiDraft, setNilaiDraft] = useState('90');
  const [catatanDraft, setCatatanDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [batchUploadOpen, setBatchUploadOpen] = useState(false);
  const [inlineScores, setInlineScores] = useState<Record<string, string>>({});
  const [inlineNotes, setInlineNotes] = useState<Record<string, string>>({});
  const [savingBatch, setSavingBatch] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const isWaliOf = (jenjang: string, kelas: string): boolean => {
    if (!userKelasWali || userKelasWali.length === 0) return false;
    return (
      userKelasWali.includes(kelas) ||
      userKelasWali.includes(`${jenjang} - ${kelas}`)
    );
  };

  const canVerify = (jenjang: string, kelas: string): boolean =>
    isAdmin || isWaliOf(jenjang, kelas);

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

  const akhlakById = useMemo(() => {
    const map = new Map<string, NilaiAkhlakMingguan>();
    akhlakList.forEach((a) => map.set(a.id, a));
    return map;
  }, [akhlakList]);

  const filteredSantri = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeSantri.filter((s) => {
      if (kelasFilter !== 'Semua' && s.kelasMarhalah !== kelasFilter) return false;
      if (!q) return true;
      return (
        s.namaLengkap.toLowerCase().includes(q) ||
        (s.namaArab || '').includes(q) ||
        s.kelasMarhalah.toLowerCase().includes(q)
      );
    });
  }, [activeSantri, kelasFilter, searchQuery]);

  const filteredDirosah = useMemo(
    () => scopedDirosah.filter((d) => dirosahFilter === 'Semua' || d.id === dirosahFilter),
    [scopedDirosah, dirosahFilter]
  );

  // Tab 1: Input Mingguan rows
  const weeklyRows = useMemo<InputTarget[]>(() => {
    const rows: InputTarget[] = [];
    filteredSantri.forEach((santri) => {
      filteredDirosah.forEach((dirosah) => {
        if (dirosah.jenjang !== 'Semua' && dirosah.jenjang !== (santri.jenjang || 'Madin')) {
          return;
        }
        const docId = buildAkhlakMingguanDocId(bulan, mingguKe, dirosah.id, santri.id);
        rows.push({
          docId,
          santri,
          dirosah,
          existing: docId ? akhlakById.get(docId) : undefined,
        });
      });
    });
    return rows;
  }, [filteredSantri, filteredDirosah, bulan, mingguKe, akhlakById]);

  // Tab 2: Rekap Bulanan (M1..M5 per santri × dirosah)
  const monthlyRows = useMemo(() => {
    return filteredSantri.flatMap((santri) =>
      filteredDirosah
        .filter((d) => d.jenjang === 'Semua' || d.jenjang === (santri.jenjang || 'Madin'))
        .map((dirosah) => {
          const weeks: Array<NilaiAkhlakMingguan | undefined> = [1, 2, 3, 4, 5].map((w) => {
            const id = buildAkhlakMingguanDocId(bulan, w, dirosah.id, santri.id);
            return id ? akhlakById.get(id) : undefined;
          });
          const filled = weeks.filter(Boolean) as NilaiAkhlakMingguan[];
          const avg = averageNumericScores(filled.map((r) => r.nilaiAkhlak));
          const verifiedCount = filled.filter(
            (r) => r.disetujuiWali || r.isLocked || r.statusVerifikasi === 'Dikunci'
          ).length;
          return {
            key: `${santri.id}_${dirosah.id}`,
            santri,
            dirosah,
            weeks,
            avg,
            filledCount: filled.length,
            verifiedCount,
          };
        })
    );
  }, [filteredSantri, filteredDirosah, bulan, akhlakById]);

  // Tab 3: Rekap Semester (per santri across all months & dirosah in active tahunAjaran + semester)
  const semesterRows = useMemo(() => {
    return filteredSantri
      .map((santri) => {
        const recs = akhlakList.filter(
          (a) =>
            a.santriId === santri.id &&
            a.tahunAjaran === tahunAjaran &&
            a.semester === semester &&
            (dirosahFilter === 'Semua' || a.dirosahId === dirosahFilter)
        );
        const avg = averageNumericScores(recs.map((r) => r.nilaiAkhlak));
        const verifiedCount = recs.filter(
          (r) => r.disetujuiWali || r.isLocked || r.statusVerifikasi === 'Dikunci'
        ).length;
        const monthSet = new Set(recs.map((r) => r.bulan));
        return {
          santri,
          totalRecords: recs.length,
          monthCount: monthSet.size,
          verifiedCount,
          avg,
        };
      })
      .sort((a, b) => {
        if (a.avg === null && b.avg === null) {
          return a.santri.namaLengkap.localeCompare(b.santri.namaLengkap);
        }
        if (a.avg === null) return 1;
        if (b.avg === null) return -1;
        return a.avg - b.avg;
      });
  }, [filteredSantri, akhlakList, tahunAjaran, semester, dirosahFilter]);

  const summaryStats = useMemo(() => {
    const inPeriod = akhlakList.filter(
      (a) => a.tahunAjaran === tahunAjaran && a.semester === semester
    );
    const inMonth = inPeriod.filter((a) => a.bulan === bulan);
    return {
      totalMonth: inMonth.length,
      avgMonth: averageNumericScores(inMonth.map((a) => a.nilaiAkhlak)),
      pendingVerify: inPeriod.filter(
        (a) => !a.disetujuiWali && !a.isLocked && a.statusVerifikasi !== 'Dikunci'
      ).length,
      avgSemester: averageNumericScores(inPeriod.map((a) => a.nilaiAkhlak)),
    };
  }, [akhlakList, tahunAjaran, semester, bulan]);

  const openModal = (row: InputTarget) => {
    setTarget(row);
    setNilaiDraft(row.existing ? String(row.existing.nilaiAkhlak) : '90');
    setCatatanDraft(row.existing?.catatan || '');
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    setFormError(null);
    if (!target.docId || target.docId.length > 128) {
      setFormError('ID dokumen tidak valid atau terlalu panjang (>128 karakter).');
      return;
    }
    const score = Number(nilaiDraft);
    if (nilaiDraft.trim() === '' || !Number.isFinite(score) || score < 0 || score > 100) {
      setFormError('Nilai akhlak harus angka antara 0 sampai 100.');
      return;
    }

    setSaving(true);
    try {
      const ref = doc(db, 'nilaiAkhlakMingguan', target.docId);
      if (target.existing) {
        await updateDoc(ref, {
          santriNama: target.santri.namaLengkap.slice(0, 120),
          dirosahNama: target.dirosah.nama.slice(0, 120),
          jenjang: target.santri.jenjang || 'Madin',
          kelasMarhalah: target.santri.kelasMarhalah.slice(0, 60),
          tahunAjaran,
          semester,
          nilaiAkhlak: Math.round(score),
          catatan: catatanDraft.trim().slice(0, 250),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          santriId: target.santri.id,
          santriNama: target.santri.namaLengkap.slice(0, 120),
          dirosahId: target.dirosah.id,
          dirosahNama: target.dirosah.nama.slice(0, 120),
          jenjang: target.santri.jenjang || 'Madin',
          kelasMarhalah: target.santri.kelasMarhalah.slice(0, 60),
          bulan,
          mingguKe: Math.round(mingguKe),
          tahunAjaran,
          semester,
          nilaiAkhlak: Math.round(score),
          catatan: catatanDraft.trim().slice(0, 250),
          statusVerifikasi: 'Draf',
          isLocked: false,
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setTarget(null);
      setToast({ message: 'Nilai akhlak tersimpan.', tone: 'success' });
    } catch (error) {
      handleFirestoreError(
        error,
        target.existing ? OperationType.UPDATE : OperationType.CREATE,
        `nilaiAkhlakMingguan/${target.docId}`
      );
    } finally {
      setSaving(false);
    }
  };

  const dirtyInlineCount = useMemo(() => {
    return Object.keys(inlineScores).length +
      Object.keys(inlineNotes).filter((k) => !(k in inlineScores)).length;
  }, [inlineScores, inlineNotes]);

  const handleSaveAllInline = async () => {
    const rowByDocId = new Map<string, InputTarget>();
    weeklyRows.forEach((r) => rowByDocId.set(r.docId, r));

    const touchedIds = Array.from(
      new Set([...Object.keys(inlineScores), ...Object.keys(inlineNotes)])
    ).filter((id) => {
      const val = inlineScores[id];
      if (val !== undefined && val.trim() === '') return false;
      return rowByDocId.has(id);
    });

    if (touchedIds.length === 0) return;

    const ops: Array<{
      id: string;
      row: InputTarget;
      score: number;
      note: string;
    }> = [];

    for (const id of touchedIds) {
      const row = rowByDocId.get(id);
      if (!row) continue;
      if (!id || id.length > 128) continue;
      const rawScore = inlineScores[id] ?? (row.existing ? String(row.existing.nilaiAkhlak) : '');
      if (rawScore.trim() === '') continue;
      const parsed = Number(rawScore);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setToast({
          message: `Nilai untuk ${row.santri.namaLengkap} harus antara 0–100.`,
          tone: 'error',
        });
        return;
      }
      const noteVal =
        inlineNotes[id] !== undefined ? inlineNotes[id] : row.existing?.catatan || '';
      ops.push({ id, row, score: Math.round(parsed), note: noteVal.trim().slice(0, 250) });
    }

    if (ops.length === 0) return;

    setSavingBatch(true);
    try {
      const CHUNK = 350;
      for (let i = 0; i < ops.length; i += CHUNK) {
        const chunk = ops.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const item of chunk) {
          const ref = doc(db, 'nilaiAkhlakMingguan', item.id);
          if (item.row.existing) {
            batch.update(ref, {
              santriNama: item.row.santri.namaLengkap.slice(0, 120),
              dirosahNama: item.row.dirosah.nama.slice(0, 120),
              jenjang: item.row.santri.jenjang || 'Madin',
              kelasMarhalah: item.row.santri.kelasMarhalah.slice(0, 60),
              tahunAjaran,
              semester,
              nilaiAkhlak: item.score,
              catatan: item.note,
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
              bulan,
              mingguKe: Math.round(mingguKe),
              tahunAjaran,
              semester,
              nilaiAkhlak: item.score,
              catatan: item.note,
              statusVerifikasi: 'Draf',
              isLocked: false,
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
      setInlineNotes({});
      setToast({ message: `${ops.length} nilai akhlak berhasil disimpan.`, tone: 'success' });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'nilaiAkhlakMingguan');
      setToast({ message: 'Sebagian nilai gagal disimpan. Periksa hak akses baris.', tone: 'error' });
    } finally {
      setSavingBatch(false);
    }
  };

  const handleStatusAction = async (
    rec: NilaiAkhlakMingguan,
    action: 'ajukan' | 'setujui' | 'kunci'
  ) => {
    setBusyId(rec.id);
    try {
      const ref = doc(db, 'nilaiAkhlakMingguan', rec.id);
      if (action === 'ajukan') {
        await updateDoc(ref, {
          statusVerifikasi: 'Diajukan',
          updatedAt: serverTimestamp(),
        });
      } else if (action === 'setujui') {
        await updateDoc(ref, {
          disetujuiWali: true,
          disetujuiWaliBy: currentUserUid,
          disetujuiWaliAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          statusVerifikasi: 'Dikunci',
          isLocked: true,
          lockedBy: currentUserUid,
          lockedAt: serverTimestamp(),
          ...(!rec.disetujuiWali
            ? {
                disetujuiWali: true,
                disetujuiWaliBy: currentUserUid,
                disetujuiWaliAt: serverTimestamp(),
              }
            : {}),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `nilaiAkhlakMingguan/${rec.id}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (rec: NilaiAkhlakMingguan) => {
    if (!isMuassis && !(isAdmin && !rec.isLocked && rec.statusVerifikasi !== 'Dikunci')) {
      return;
    }
    setBusyId(rec.id);
    try {
      await deleteDoc(doc(db, 'nilaiAkhlakMingguan', rec.id));
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `nilaiAkhlakMingguan/${rec.id}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const scoreTone = (val: number | null) => {
    if (val === null) return 'text-slate-400';
    if (val < 70) return 'text-red-700';
    if (val < 85) return 'text-amber-800';
    return 'text-emerald-800';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <HeartHandshake className="w-6 h-6 text-teal-700 shrink-0" />
            <span>Nilai Akhlak Mingguan</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Input akhlak per minggu (M1–M5) oleh asatidz per dirosah dengan rekap otomatis bulanan &amp; semester ({semester} {tahunAjaran}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setBatchUploadOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-xl cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Batch Upload
            </button>
          )}
          <div className="inline-flex bg-slate-100 p-1 rounded-xl">
          {(
            [
              { id: 'mingguan', label: 'Input Mingguan' },
              { id: 'bulanan', label: 'Rekap Bulanan' },
              { id: 'semester', label: 'Rekap Semester' },
            ] as Array<{ id: AkhlakTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* Subtle Inline Summary Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
          <span>
            Input {formatBulanIndonesia(bulan)}:{' '}
            <strong className="text-slate-900">{summaryStats.totalMonth}</strong>
          </span>
          <span className="text-slate-300">·</span>
          <span>
            Rata-rata bulan:{' '}
            <strong className={scoreTone(summaryStats.avgMonth)}>
              {summaryStats.avgMonth ?? '—'}
            </strong>
          </span>
          <span className="text-slate-300">·</span>
          <span>
            Rata-rata semester:{' '}
            <strong className={scoreTone(summaryStats.avgSemester)}>
              {summaryStats.avgSemester ?? '—'}
            </strong>
          </span>
          <span className="text-slate-300">·</span>
          <span>
            Menunggu verifikasi:{' '}
            <strong className="text-amber-800">{summaryStats.pendingVerify}</strong>
          </span>
        </div>
      </div>

      {/* Compact 1-Row Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap lg:flex-nowrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama santri atau kelas..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          />
        </div>

        {activeTab !== 'semester' && (
          <input
            type="month"
            value={bulan}
            onChange={(e) => setBulan(e.target.value)}
            className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white"
          />
        )}

        {activeTab === 'mingguan' && (
          <select
            value={mingguKe}
            onChange={(e) => setMingguKe(Number(e.target.value))}
            className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-lg bg-white"
          >
            {[1, 2, 3, 4, 5].map((w) => (
              <option key={w} value={w}>
                Minggu ke-{w}
              </option>
            ))}
          </select>
        )}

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

      {/* Empty Dirosah */}
      {scopedDirosah.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-900">
            Katalog Dirosah Tersimpan Belum Ada
          </p>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Tambahkan dirosah terlebih dahulu di Katalog Dirosah agar penilaian akhlak mingguan dapat ditautkan ke ID dirosah yang valid.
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
      ) : activeTab === 'mingguan' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-600 tabular-nums">
              <strong className="text-slate-900">{weeklyRows.length}</strong> baris · {formatBulanIndonesia(bulan)} Minggu ke-{mingguKe}
            </span>
            <div className="flex flex-wrap items-center gap-3">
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
          {weeklyRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Tidak ada santri/dirosah yang cocok dengan filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Santri</th>
                    <th className="py-2.5 px-4">Dirosah</th>
                    <th className="py-2.5 px-4 text-center w-28">Nilai (0–100)</th>
                    <th className="py-2.5 px-4">Status Verifikasi</th>
                    <th className="py-2.5 px-5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {weeklyRows.slice(0, 120).map((row) => {
                    const rec = row.existing;
                    const locked = Boolean(rec && (rec.isLocked || rec.statusVerifikasi === 'Dikunci'));
                    const canEdit = !rec ? true : isAdmin || (!locked && rec.createdBy === currentUserUid);
                    const verifyAllowed = canVerify(row.santri.jenjang || 'Madin', row.santri.kelasMarhalah);
                    const isBusy = rec ? busyId === rec.id : false;

                    return (
                      <tr key={row.docId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-5">
                          <div className="font-medium text-slate-900">{row.santri.namaLengkap}</div>
                          <div className="text-xs text-slate-500 flex items-center gap-2">
                            <span>{row.santri.kelasMarhalah}</span>
                            {row.santri.namaArab && (
                              <span dir="rtl" lang="ar" className="font-arabic text-slate-600">
                                {row.santri.namaArab}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-800">{row.dirosah.nama}</div>
                          {row.dirosah.namaArab && (
                            <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-500 text-right max-w-[180px]">
                              {row.dirosah.namaArab}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {canEdit ? (
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              aria-label={`Nilai akhlak ${row.santri.namaLengkap}`}
                              value={
                                inlineScores[row.docId] !== undefined
                                  ? inlineScores[row.docId]
                                  : rec
                                    ? String(rec.nilaiAkhlak)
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
                          ) : (
                            <span className={`font-mono font-semibold tabular-nums ${scoreTone(rec ? rec.nilaiAkhlak : null)}`}>
                              {rec ? rec.nilaiAkhlak : '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          {!rec ? (
                            <span className="text-xs text-slate-400">Belum diisi</span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {rec.disetujuiWali && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded border bg-emerald-50 text-emerald-900 border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Disetujui Wali
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded border ${
                                  locked
                                    ? 'bg-teal-50 text-teal-900 border-teal-200'
                                    : rec.statusVerifikasi === 'Diajukan'
                                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {locked && <Lock className="w-3 h-3" />}
                                {locked ? 'Dikunci' : rec.statusVerifikasi || 'Draf'}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openModal(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                {rec ? 'Edit' : 'Input'}
                              </button>
                            )}
                            {rec && !locked && rec.createdBy === currentUserUid && rec.statusVerifikasi !== 'Diajukan' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusAction(rec, 'ajukan')}
                                title="Ajukan ke Wali Kelas"
                                className="p-1.5 text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg disabled:opacity-50 cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {rec && !locked && verifyAllowed && !rec.disetujuiWali && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusAction(rec, 'setujui')}
                                title="Setujui Wali Kelas"
                                className="p-1.5 text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-50 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {rec && !locked && verifyAllowed && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusAction(rec, 'kunci')}
                                title="Kunci Nilai Akhlak"
                                className="p-1.5 text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 cursor-pointer"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {rec && (isMuassis || (isAdmin && !locked)) && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(rec)}
                                title="Hapus"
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
      ) : activeTab === 'bulanan' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-xs text-slate-600">
            Rekap Otomatis Bulanan · <strong className="text-slate-900">{formatBulanIndonesia(bulan)}</strong>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Santri &amp; Dirosah</th>
                  {[1, 2, 3, 4, 5].map((w) => (
                    <th key={w} className="py-2.5 px-3 text-center">M{w}</th>
                  ))}
                  <th className="py-2.5 px-4 text-center">Rata-rata</th>
                  <th className="py-2.5 px-5 text-right">Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {monthlyRows.slice(0, 120).map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50/80">
                    <td className="py-3 px-5">
                      <div className="font-medium text-slate-900">{row.santri.namaLengkap}</div>
                      <div className="text-xs text-slate-500">
                        {row.santri.kelasMarhalah} · {row.dirosah.nama}
                      </div>
                    </td>
                    {row.weeks.map((wk, idx) => (
                      <td key={idx} className="py-3 px-3 text-center font-mono tabular-nums text-xs">
                        {wk ? (
                          <span className={`font-semibold ${scoreTone(wk.nilaiAkhlak)}`}>
                            {wk.nilaiAkhlak}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    ))}
                    <td className="py-3 px-4 text-center">
                      <span className={`font-mono font-bold tabular-nums ${scoreTone(row.avg)}`}>
                        {row.avg ?? '—'}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right text-xs tabular-nums text-slate-600">
                      {row.verifiedCount}/{row.filledCount} terverifikasi
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-xs text-slate-600">
            Rekap Akhlak Semester · <strong className="text-slate-900">{semester} {tahunAjaran}</strong> (diurutkan dari nilai terendah untuk pembinaan)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Santri</th>
                  <th className="py-2.5 px-4 text-center">Bulan Terisi</th>
                  <th className="py-2.5 px-4 text-center">Minggu Terisi</th>
                  <th className="py-2.5 px-4 text-center">Rata-rata Semester</th>
                  <th className="py-2.5 px-5 text-right">Status Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {semesterRows.map((row) => (
                  <tr key={row.santri.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-5">
                      <div className="font-medium text-slate-900">{row.santri.namaLengkap}</div>
                      <div className="text-xs text-slate-500">{row.santri.kelasMarhalah}</div>
                    </td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums text-xs text-slate-700">
                      {row.monthCount}
                    </td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums text-xs text-slate-700">
                      {row.totalRecords}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`font-mono font-bold tabular-nums text-base ${scoreTone(row.avg)}`}>
                        {row.avg ?? '—'}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right text-xs tabular-nums text-slate-600">
                      {row.verifiedCount}/{row.totalRecords} terverifikasi
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Input / Edit Modal */}
      {target && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => setTarget(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {target.existing ? 'Edit Nilai Akhlak' : 'Input Nilai Akhlak'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {target.santri.namaLengkap} · {target.dirosah.nama}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
                aria-label="Tutup modal"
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
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Periode</span>
                  <span className="font-medium text-slate-900">
                    {formatBulanIndonesia(bulan)} · Minggu ke-{mingguKe}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">ID Dokumen</span>
                  <span className="font-mono text-[11px] text-teal-800 truncate max-w-[220px]" title={target.docId}>
                    {target.docId}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nilai Akhlak (0–100)
                </label>
                <input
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
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Adab / Sikap (Opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={250}
                  value={catatanDraft}
                  onChange={(e) => setCatatanDraft(e.target.value)}
                  placeholder="Misal: Tertib menyimak kitab & sopan kepada asatidz..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Nilai Akhlak'}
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
          spec={AKHLAK_TEMPLATE_SPEC}
          activePondokId={activePondokId}
          onValidateRows={(rawRows) =>
            validateAkhlakBatch({
              rawRows,
              santriList,
              dirosahList,
              existingAkhlak: akhlakList,
              defaultBulan: bulan,
              defaultTahunAjaran: tahunAjaran,
              defaultSemester: semester,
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
