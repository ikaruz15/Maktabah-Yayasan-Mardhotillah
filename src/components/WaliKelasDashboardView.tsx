import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  averageNumericScores,
  buildTaftisanDocId,
  getCurrentMonthISO,
  getTaftisanControlStatus,
  hitungRataLaporan,
  isValidTaftisanNumericScore,
  normalizePeriodKey,
} from '../lib/format';
import {
  AbsensiSantri,
  ActiveModule,
  DEFAULT_SEMESTER,
  DEFAULT_TAHUN_AJARAN,
  DirosahItem,
  FIELD_LIMITS,
  LaporanAkademik,
  NilaiAkhlakMingguan,
  PengaturanAkademikConfig,
  Santri,
  SetoranMukhafadhoh,
  TaftisanKitab,
} from '../types/pesantren';

interface WaliKelasDashboardViewProps {
  santriList: Santri[];
  dirosahList: DirosahItem[];
  taftisanList: TaftisanKitab[];
  laporanList: LaporanAkademik[];
  absensiList: AbsensiSantri[];
  akhlakList?: NilaiAkhlakMingguan[];
  setoranList?: SetoranMukhafadhoh[];
  akademikConfig?: PengaturanAkademikConfig;
  userKelasWali: string[];
  currentUserUid: string;
  isAdmin: boolean;
  onNavigate: (module: ActiveModule) => void;
  onPrintRaport: (santriId: string) => void;
}

export const WaliKelasDashboardView: React.FC<WaliKelasDashboardViewProps> = ({
  santriList,
  dirosahList,
  taftisanList,
  laporanList,
  absensiList,
  akhlakList = [],
  setoranList = [],
  akademikConfig,
  userKelasWali,
  currentUserUid,
  isAdmin,
  onNavigate,
  onPrintRaport,
}) => {
  const tahunAjaran = akademikConfig?.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN;
  const semester = akademikConfig?.semesterAktif || DEFAULT_SEMESTER;
  const currentMonth = getCurrentMonthISO();
  const defaultPeriodeLabel = `Semester ${semester} ${tahunAjaran}`;
  const periodeKey = useMemo(
    () => normalizePeriodKey(defaultPeriodeLabel),
    [defaultPeriodeLabel]
  );

  // Available classes for this Wali Kelas (or all classes if Admin without specific kelasWali)
  const managedClasses = useMemo(() => {
    if (userKelasWali.length > 0) return userKelasWali;
    if (!isAdmin) return [];
    const set = new Set<string>();
    santriList.forEach((s) => {
      if (s.status !== 'Alumni' && s.status !== 'Dikeluarkan' && !s.daftarMerah) {
        set.add(`${s.jenjang || 'Madin'} - ${s.kelasMarhalah}`);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [userKelasWali, isAdmin, santriList]);

  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteModalLap, setNoteModalLap] = useState<LaporanAkademik | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const matchesClass = (jenjang: string | undefined, kelas: string): boolean => {
    const j = jenjang || 'Madin';
    const fullKey = `${j} - ${kelas}`;
    if (selectedClass !== 'all') {
      return selectedClass === fullKey || selectedClass === kelas;
    }
    if (managedClasses.length === 0) return false;
    return managedClasses.includes(fullKey) || managedClasses.includes(kelas);
  };

  const classSantri = useMemo(
    () =>
      santriList.filter(
        (s) =>
          s.status !== 'Alumni' &&
          s.status !== 'Dikeluarkan' &&
          !s.daftarMerah &&
          matchesClass(s.jenjang, s.kelasMarhalah)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [santriList, selectedClass, managedClasses]
  );

  const classSantriById = useMemo(() => {
    const map = new Map<string, Santri>();
    classSantri.forEach((s) => map.set(s.id, s));
    return map;
  }, [classSantri]);

  const classLaporan = useMemo(
    () =>
      laporanList
        .filter((l) => matchesClass(l.jenjang, l.kelasMarhalah))
        .sort((a, b) => b.tanggalInput.localeCompare(a.tanggalInput)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [laporanList, selectedClass, managedClasses]
  );

  const antreanVerifikasi = useMemo(
    () =>
      classLaporan.filter(
        (l) => !(l.isLocked || l.statusVerifikasi === 'Dikunci')
      ),
    [classLaporan]
  );

  // 3-status Taftisan progress for the class(es)
  const taftisanCounts = useMemo(() => {
    const counts = {
      belum_taftisan: 0,
      siap_ujian: 0,
      selesai_terverifikasi: 0,
    };
    if (!periodeKey) return counts;
    const tMap = new Map(taftisanList.map((t) => [t.id, t]));
    const eMap = new Map<string, LaporanAkademik>();
    classLaporan.forEach((l) => {
      const lpKey = l.periodeKey || normalizePeriodKey(l.periode);
      if (lpKey !== periodeKey) return;
      if (!l.isUjianSemester && l.jenisPeriode !== 'Semester') return;
      if (l.dirosahId) eMap.set(`${l.santriId}__${l.dirosahId}`, l);
      eMap.set(`${l.santriId}__name:${l.kitabMateri.trim().toLowerCase()}`, l);
    });

    classSantri.forEach((s) => {
      dirosahList.forEach((d) => {
        if (d.jenjang !== 'Semua' && d.jenjang !== (s.jenjang || 'Madin')) return;
        const docId = buildTaftisanDocId(periodeKey, d.id, s.id);
        const t = docId ? tMap.get(docId) : undefined;
        const lap =
          eMap.get(`${s.id}__${d.id}`) ||
          eMap.get(`${s.id}__name:${d.nama.trim().toLowerCase()}`);
        const st = getTaftisanControlStatus({
          hasTaftisanScore: Boolean(t && isValidTaftisanNumericScore(t.nilaiTaftisan)),
          hasExamScore: Boolean(lap),
          isVerifiedOrLocked: Boolean(
            lap && (lap.isLocked || lap.statusVerifikasi === 'Dikunci' || lap.disetujuiWali)
          ),
        });
        counts[st] += 1;
      });
    });
    return counts;
  }, [classSantri, dirosahList, taftisanList, classLaporan, periodeKey]);

  // Rekap Akhlak Kelas (sinkron Akhlak Mingguan -> Bulanan & Semester + Mukhafadhoh)
  const pendingAkhlakCount = useMemo(
    () =>
      akhlakList.filter(
        (a) =>
          matchesClass(a.jenjang, a.kelasMarhalah) &&
          a.tahunAjaran === tahunAjaran &&
          a.semester === semester &&
          !a.disetujuiWali &&
          !a.isLocked &&
          a.statusVerifikasi !== 'Dikunci'
      ).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [akhlakList, selectedClass, managedClasses, tahunAjaran, semester]
  );

  const akhlakRows = useMemo(() => {
    return classSantri
      .map((s) => {
        const laps = classLaporan.filter((l) => l.santriId === s.id);
        const weeklySem = akhlakList.filter(
          (a) => a.santriId === s.id && a.tahunAjaran === tahunAjaran && a.semester === semester
        );
        const weeklyMonth = weeklySem.filter((a) => a.bulan === currentMonth);
        const weeklyVerified = weeklySem.filter(
          (a) => a.disetujuiWali || a.isLocked || a.statusVerifikasi === 'Dikunci'
        ).length;
        const avgWeeklySem = averageNumericScores(weeklySem.map((a) => a.nilaiAkhlak));
        const avgWeeklyMonth = averageNumericScores(weeklyMonth.map((a) => a.nilaiAkhlak));
        const avgLaporanAkhlak = averageNumericScores(
          laps.map((l) => Number(l.nilaiAkhlak) || 0)
        );
        const avgAkhlak = avgWeeklySem ?? avgLaporanAkhlak;

        const mkhSem = setoranList.filter(
          (m) => m.santriId === s.id && m.tahunAjaran === tahunAjaran && m.semester === semester
        );
        const avgMukhafadhoh = averageNumericScores(mkhSem.map((m) => m.nilaiProporsional));

        const abs = absensiList.filter((a) => a.santriId === s.id);
        const alfa = abs.filter((a) => a.status === 'Alfa').length;
        const izinSakit = abs.filter(
          (a) => a.status === 'Izin' || a.status === 'Sakit'
        ).length;
        const lockedCount = laps.filter(
          (l) => l.isLocked || l.statusVerifikasi === 'Dikunci'
        ).length;
        return {
          santri: s,
          avgAkhlak,
          avgWeeklyMonth,
          weeklyCount: weeklySem.length,
          weeklyVerified,
          avgMukhafadhoh,
          totalLaporan: laps.length,
          lockedCount,
          alfa,
          izinSakit,
        };
      })
      .sort((a, b) => {
        if (a.avgAkhlak === null && b.avgAkhlak === null) {
          return a.santri.namaLengkap.localeCompare(b.santri.namaLengkap);
        }
        if (a.avgAkhlak === null) return 1;
        if (b.avgAkhlak === null) return -1;
        return a.avgAkhlak - b.avgAkhlak;
      });
  }, [classSantri, classLaporan, absensiList, akhlakList, setoranList, tahunAjaran, semester, currentMonth]);

  const handleSetujuiWali = async (lap: LaporanAkademik) => {
    setBusyId(lap.id);
    try {
      await updateDoc(doc(db, 'laporanAkademik', lap.id), {
        disetujuiWali: true,
        disetujuiWaliBy: currentUserUid,
        disetujuiWaliAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `laporanAkademik/${lap.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleKunciNilai = async (lap: LaporanAkademik) => {
    setBusyId(lap.id);
    try {
      const patch: Record<string, unknown> = {
        isLocked: true,
        statusVerifikasi: 'Dikunci',
        lockedBy: currentUserUid,
        lockedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (!lap.disetujuiWali) {
        patch.disetujuiWali = true;
        patch.disetujuiWaliBy = currentUserUid;
        patch.disetujuiWaliAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'laporanAkademik', lap.id), patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `laporanAkademik/${lap.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCatatanAndApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteModalLap) return;
    setBusyId(noteModalLap.id);
    try {
      await updateDoc(doc(db, 'laporanAkademik', noteModalLap.id), {
        catatanWaliKelas: noteDraft.trim().slice(0, FIELD_LIMITS.CATATAN_WALI_MAX),
        disetujuiWali: true,
        disetujuiWaliBy: currentUserUid,
        disetujuiWaliAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNoteModalLap(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `laporanAkademik/${noteModalLap.id}`
      );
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
            <UserCheck className="w-6 h-6 text-teal-700 shrink-0" />
            <span>Meja Wali Kelas</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Verifikasi nilai dirosah, pantau progres taftisan kelas ({defaultPeriodeLabel}), rekap akhlak, dan cetak raport.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {managedClasses.length > 1 && (
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">
                Semua Kelas ({managedClasses.length})
              </option>
              {managedClasses.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => onNavigate('akhlakMingguan')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Akhlak Mingguan
            {pendingAkhlakCount > 0 && (
              <span className="font-mono text-[10px] font-bold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded">
                {pendingAkhlakCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('mukhafadhoh')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Mukhafadhoh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('akademik')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Rekap Nilai
          </button>
          <button
            type="button"
            onClick={() => onNavigate('raport')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Cetak Raport
          </button>
        </div>
      </div>

      {/* Progres Taftisan Kelas (3 Status) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="bg-white border border-amber-200 rounded-xl p-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-600">Belum Taftisan</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {taftisanCounts.belum_taftisan}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('taftisan')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:text-amber-900 mt-2 cursor-pointer"
            >
              Lengkapi di Taftisan
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <span className="p-2 rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
            <Clock className="w-4 h-4" />
          </span>
        </div>

        <div className="bg-white border border-sky-200 rounded-xl p-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-600">
              Sudah Ada Nilai Taftisan — Siap Ujian
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {taftisanCounts.siap_ujian}
            </p>
            <p className="text-[11px] text-slate-500 mt-2">
              Siap input ujian / menunggu verifikasi
            </p>
          </div>
          <span className="p-2 rounded-lg bg-sky-50 text-sky-900 border border-sky-200">
            <ClipboardCheck className="w-4 h-4" />
          </span>
        </div>

        <div className="bg-white border border-emerald-200 rounded-xl p-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-600">
              Sudah Nilai Ujian / Terverifikasi Wali Kelas
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {taftisanCounts.selesai_terverifikasi}
            </p>
            <p className="text-[11px] text-slate-500 mt-2">
              Siap masuk raport semester
            </p>
          </div>
          <span className="p-2 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200">
            <ShieldCheck className="w-4 h-4" />
          </span>
        </div>
      </div>

      {/* Main Split: Antrean Verifikasi + Rekap Akhlak Kelas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Antrean Verifikasi Dirosah
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Setujui nilai & tambahkan catatan wali sebelum mengunci nilai untuk raport.
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg tabular-nums">
              {antreanVerifikasi.length} menunggu
            </span>
          </div>

          {antreanVerifikasi.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-sm font-medium text-slate-800">
                Semua laporan dirosah pada kelas ini sudah terkunci.
              </p>
              <p className="text-xs text-slate-500">
                Anda dapat langsung membuka menu Cetak Raport PDF.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {antreanVerifikasi.slice(0, 30).map((lap) => {
                const avg = hitungRataLaporan(
                  lap.nilaiTahfidz,
                  lap.nilaiDiniyah,
                  lap.nilaiAkhlak,
                  lap.aspekTambahan || [],
                  lap.nilaiSyafaat || 0
                );
                const santriObj = classSantriById.get(lap.santriId);
                const isBusy = busyId === lap.id;
                return (
                  <div key={lap.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900">
                            {lap.santriNama}
                          </span>
                          {lap.isUjianSemester && (
                            <span className="text-[10px] font-semibold text-sky-900 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded">
                              Ujian Semester
                            </span>
                          )}
                          {lap.disetujuiWali && (
                            <span className="text-[10px] font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                              Disetujui Wali
                            </span>
                          )}
                        </div>
                        {santriObj?.namaArab && (
                          <p
                            dir="rtl"
                            lang="ar"
                            className="font-arabic text-sm text-slate-600 text-right"
                          >
                            {santriObj.namaArab}
                          </p>
                        )}
                        <p className="text-xs text-slate-500 mt-0.5">
                          {lap.kelasMarhalah} · {lap.kitabMateri} · {lap.periode}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-slate-900 text-base tabular-nums">
                          {avg}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500">
                          {lap.predikat}
                        </p>
                      </div>
                    </div>

                    {lap.catatanWaliKelas && (
                      <p className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-1.5">
                        Catatan Wali: {lap.catatanWaliKelas}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setNoteModalLap(lap);
                          setNoteDraft(lap.catatanWaliKelas || '');
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        Catatan & Setujui
                      </button>

                      {!lap.disetujuiWali && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSetujuiWali(lap)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Setujui Wali
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleKunciNilai(lap)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Kunci Nilai
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Rekap Akhlak Kelas
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Rata-rata nilai akhlak & ringkasan presensi santri (diurutkan dari yang perlu pembinaan).
            </p>
          </div>

          {akhlakRows.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Belum ada santri pada kelas ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {akhlakRows.map((row) => (
                <div
                  key={row.santri.id}
                  className="px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {row.santri.namaLengkap}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {row.weeklyCount > 0
                        ? `Akhlak ${row.weeklyVerified}/${row.weeklyCount} verif${row.avgWeeklyMonth !== null ? ` · Bln ${row.avgWeeklyMonth}` : ''}`
                        : `${row.lockedCount}/${row.totalLaporan} terkunci`}
                      {row.avgMukhafadhoh !== null ? ` · Mukh. ${row.avgMukhafadhoh}` : ''}
                      {' · '}
                      {row.alfa > 0 ? `${row.alfa} Alfa` : '0 Alfa'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-mono text-sm font-bold tabular-nums px-2 py-0.5 rounded border ${
                        row.avgAkhlak === null
                          ? 'text-slate-400 bg-slate-50 border-slate-200'
                          : row.avgAkhlak < 70
                            ? 'text-red-700 bg-red-50 border-red-200'
                            : row.avgAkhlak < 85
                              ? 'text-amber-800 bg-amber-50 border-amber-200'
                              : 'text-emerald-800 bg-emerald-50 border-emerald-200'
                      }`}
                    >
                      {row.avgAkhlak !== null ? row.avgAkhlak : '—'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onPrintRaport(row.santri.id)}
                      title="Buka Raport PDF"
                      className="p-1.5 text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Catatan Wali Kelas Modal */}
      {noteModalLap && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => setNoteModalLap(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Catatan Wali Kelas & Persetujuan
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {noteModalLap.santriNama} · {noteModalLap.kitabMateri}
              </p>
            </div>
            <form onSubmit={handleSaveCatatanAndApprove} className="p-5 space-y-4">
              <textarea
                rows={3}
                maxLength={FIELD_LIMITS.CATATAN_WALI_MAX}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Tulis catatan pembinaan wali kelas yang akan tampil di raport..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNoteModalLap(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyId === noteModalLap.id}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {busyId === noteModalLap.id ? 'Menyimpan...' : 'Simpan & Setujui Wali'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
