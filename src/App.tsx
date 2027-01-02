import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Award,
  BookMarked,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Database,
  FileText,
  GraduationCap,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  ScrollText,
  Shield,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AbsensiGuruView } from './components/AbsensiGuruView';
import { AbsensiView } from './components/AbsensiView';
import { AkademikView } from './components/AkademikView';
import { AlumniSyahadahView } from './components/AlumniSyahadahView';
import { BankSoalView } from './components/BankSoalView';
import { BantuanQnaModal } from './components/BantuanQnaModal';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IslamicLoadingState } from './components/IslamicLoadingState';
import { LoginScreen } from './components/LoginScreen';
import { MukhafadhohView } from './components/MukhafadhohView';
import { NilaiAkhlakMingguanView } from './components/NilaiAkhlakMingguanView';
import { PengaturanStafView } from './components/PengaturanStafView';
import { PenggajianView } from './components/PenggajianView';
import { PortalWaliView } from './components/PortalWaliView';
import { RaportPrintView } from './components/RaportPrintView';
import { SantriView } from './components/SantriView';
import { SyahadahView } from './components/SyahadahView';
import { TaftisanKitabView } from './components/TaftisanKitabView';
import { TranskripView } from './components/TranskripView';
import { WaliKelasDashboardView } from './components/WaliKelasDashboardView';
import { applyWindowBranding, getCachedIdentitas, resolveLogoUrl } from './lib/branding';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  checkSessionValidity,
  clearSessionMarkers,
  isSessionLoginInProgress,
  markSessionActive,
  SessionInvalidReason,
  setLogoutNotice,
} from './lib/sessionGuard';
import { seedSamplePesantrenData } from './lib/seedData';
import { computeSharedEmailsForJenjang, getJenjangLabel } from './lib/jenjangConfig';
import { buildWaDevHref } from './lib/waDev';
import {
  AbsensiSantri,
  ActiveModule,
  BankSoal,
  DEFAULT_BOBOT_KATEGORI,
  DEFAULT_FAVICON_URL,
  DEFAULT_KKM,
  DEFAULT_NAMA_PONDOK,
  DEFAULT_PONDOK_ID,
  DEFAULT_SCOPE,
  DEFAULT_SEMESTER,
  DEFAULT_TAHUN_AJARAN,
  DirektoriPengajar,
  DirosahItem,
  IdentitasPondok,
  JenisSyahadah,
  JenjangAkses,
  JenjangPendidikan,
  KalamHikmah,
  KelasPerJenjangMap,
  LaporanAkademik,
  NilaiAkhlakMingguan,
  Pengajar,
  PengaturanAkademikConfig,
  PenggajianPengajar,
  PermohonanSyahadahAlumni,
  ProfilTtd,
  Santri,
  SetoranMukhafadhoh,
  StaffAdmin,
  SUPER_ADMIN_EMAIL,
  Syahadah,
  TaftisanKitab,
  TemplateSoal,
} from './types/pesantren';

const MODULE_TITLES: Record<ActiveModule, string> = {
  dashboard: 'Dashboard Utama',
  waliKelas: 'Meja Wali Kelas',
  taftisan: 'Taftisan & Kartu',
  akhlakMingguan: 'Akhlak Mingguan',
  mukhafadhoh: 'Mukhafadhoh',
  akademik: 'Input Nilai & KKM',
  raport: 'Raport',
  transkrip: 'Transkrip Nilai',
  syahadah: 'Syahadah',
  alumniSyahadah: 'Layanan Alumni',
  bankSoal: 'Bank Soal',
  absensi: 'Absensi Santri',
  absensiGuru: 'Absensi Guru',
  waliPortal: 'Hasil Belajar (Wali)',
  santri: 'Database Santri',
  penggajian: 'Penggajian Pengajar',
  staf: 'Akses Staf',
};

function MainWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [staffDoc, setStaffDoc] = useState<StaffAdmin | null>(null);
  const [authCheckingRole, setAuthCheckingRole] = useState(false);

  const [activeModule, setActiveModule] = useState<ActiveModule>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Domain collections state
  const [santriList, setSantriList] = useState<Santri[]>([]);
  const [direktoriPengajarList, setDirektoriPengajarList] = useState<DirektoriPengajar[]>([]);
  const [pengajarList, setPengajarList] = useState<Pengajar[]>([]);
  const [absensiList, setAbsensiList] = useState<AbsensiSantri[]>([]);
  const [laporanList, setLaporanList] = useState<LaporanAkademik[]>([]);
  const [penggajianList, setPenggajianList] = useState<PenggajianPengajar[]>([]);
  const [dirosahList, setDirosahList] = useState<DirosahItem[]>([]);
  const [staffList, setStaffList] = useState<StaffAdmin[]>([]);
  const [kalamList, setKalamList] = useState<KalamHikmah[]>([]);
  const [profilTtdList, setProfilTtdList] = useState<ProfilTtd[]>([]);
  const [taftisanList, setTaftisanList] = useState<TaftisanKitab[]>([]);
  const [akhlakList, setAkhlakList] = useState<NilaiAkhlakMingguan[]>([]);
  const [setoranList, setSetoranList] = useState<SetoranMukhafadhoh[]>([]);
  const [syahadahList, setSyahadahList] = useState<Syahadah[]>([]);
  const [permohonanAlumniList, setPermohonanAlumniList] = useState<PermohonanSyahadahAlumni[]>([]);
  const [bankSoalList, setBankSoalList] = useState<BankSoal[]>([]);
  const [templateSoalList, setTemplateSoalList] = useState<TemplateSoal[]>([]);
  const [prefillAlumniSyahadah, setPrefillAlumniSyahadah] = useState<{
    permohonanId: string;
    santriId?: string;
    namaAlumni: string;
    namaAlumniArab?: string;
    jenisSyahadah: JenisSyahadah;
  } | null>(null);
  const [activeScope, setActiveScope] = useState<JenjangPendidikan>(DEFAULT_SCOPE);
  const [kkmNilai, setKkmNilai] = useState<number>(DEFAULT_KKM);
  const [kelasPerJenjang, setKelasPerJenjang] = useState<KelasPerJenjangMap>({});
  const [akademikConfig, setAkademikConfig] = useState<PengaturanAkademikConfig>({
    kkmNilai: DEFAULT_KKM,
    kelasPerJenjang: {},
    tahunAjaranAktif: DEFAULT_TAHUN_AJARAN,
    semesterAktif: DEFAULT_SEMESTER,
    tanggalRaport: '',
    bobotKategori: { ...DEFAULT_BOBOT_KATEGORI },
  });
  const [identitas, setIdentitas] = useState<IdentitasPondok>(() => getCachedIdentitas());
  const [bantuanModal, setBantuanModal] = useState<{
    open: boolean;
    reason: 'wa-belum-diset' | 'manual';
  }>({ open: false, reason: 'manual' });
  const [dataLoading, setDataLoading] = useState(true);
  const [asyncError, setAsyncError] = useState<Error | null>(null);
  const [seeding, setSeeding] = useState(false);
  const syncedRosterIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    applyWindowBranding(identitas);
  }, [identitas]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('bantuan') === 'wa-belum-diset') {
      setBantuanModal({ open: true, reason: 'wa-belum-diset' });
      sp.delete('bantuan');
      const nextQs = sp.toString();
      const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  // Deep-link state to open "Catat Laporan" or "Raport PDF" prefilled for a santri
  const [preselectedSantriId, setPreselectedSantriId] = useState<string | null>(null);
  const [raportSantriId, setRaportSantriId] = useState<string | null>(null);
  const [openLaporanSignal, setOpenLaporanSignal] = useState(0);

  const clearLocalSessionState = React.useCallback(() => {
    setUser(null);
    setStaffDoc(null);
    setSantriList([]);
    setDirektoriPengajarList([]);
    setPengajarList([]);
    setAbsensiList([]);
    setLaporanList([]);
    setPenggajianList([]);
    setDirosahList([]);
    setStaffList([]);
    setKalamList([]);
    setProfilTtdList([]);
    setTaftisanList([]);
    setAkhlakList([]);
    setSetoranList([]);
    setSyahadahList([]);
    setPermohonanAlumniList([]);
    setBankSoalList([]);
    setTemplateSoalList([]);
    setPrefillAlumniSyahadah(null);
    setPreselectedSantriId(null);
    setRaportSantriId(null);
    setActiveModule('dashboard');
    setDataLoading(false);
    setAuthCheckingRole(false);
  }, []);

  const forcingSignOutRef = useRef(false);
  const forceSessionLogout = React.useCallback(
    async (reason: SessionInvalidReason) => {
      if (forcingSignOutRef.current) return;
      forcingSignOutRef.current = true;
      clearSessionMarkers();
      if (reason === 'expired') {
        setLogoutNotice(
          'Sesi berakhir karena sudah melewati pergantian hari. Silakan masuk kembali.'
        );
      } else {
        setLogoutNotice(
          'Sesi sebelumnya telah berakhir. Silakan masuk kembali untuk melanjutkan.'
        );
      }
      clearLocalSessionState();
      try {
        await signOut(auth);
      } catch {
        // Ignore signOut network errors; local state is already cleared.
      } finally {
        forcingSignOutRef.current = false;
        setAuthReady(true);
      }
    },
    [clearLocalSessionState]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      if (!currentUser) {
        clearLocalSessionState();
        setAuthReady(true);
        return;
      }

      const sessionCheck = checkSessionValidity();
      if (!sessionCheck.valid) {
        if (isSessionLoginInProgress()) {
          // Brand-new login initiated from LoginScreen right now
          markSessionActive();
        } else {
          await forceSessionLogout(sessionCheck.reason || 'missing');
          return;
        }
      }

      setUser(currentUser);
      setAuthCheckingRole(true);
      try {
        const snap = await getDoc(doc(db, 'admins', currentUser.uid));
        if (snap.exists()) {
          setStaffDoc({ id: snap.id, ...(snap.data() as Omit<StaffAdmin, 'id'>) });
        } else {
          setStaffDoc(null);
        }
      } catch {
        setStaffDoc(null);
      } finally {
        setAuthCheckingRole(false);
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [clearLocalSessionState, forceSessionLogout]);

  // Re-verify active session when tab regains visibility/focus or crosses midnight
  useEffect(() => {
    if (!user) return;
    const verifyActiveSession = () => {
      if (isSessionLoginInProgress()) return;
      const check = checkSessionValidity();
      if (!check.valid) {
        void forceSessionLogout(check.reason || 'expired');
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        verifyActiveSession();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', verifyActiveSession);
    const intervalId = window.setInterval(verifyActiveSession, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', verifyActiveSession);
      window.clearInterval(intervalId);
    };
  }, [user, forceSessionLogout]);

  const isSuperAdmin = Boolean(
    user?.emailVerified && user?.email === SUPER_ADMIN_EMAIL
  );
  const isAuthorized = Boolean(isSuperAdmin || staffDoc !== null);
  const isMuassis = Boolean(isSuperAdmin || staffDoc?.role === 'muassis');
  const isAdmin = Boolean(isMuassis || staffDoc?.role === 'admin');
  const canAccessPayroll = Boolean(
    isMuassis || staffDoc?.role === 'bendahara'
  );
  const isAsatidz = Boolean(
    !isAdmin && !canAccessPayroll && staffDoc?.role === 'akademik'
  );
  const userJenjangAkses: JenjangAkses = isAdmin
    ? 'Semua'
    : staffDoc?.jenjangAkses || 'Semua';
  const userDirosahAkses: string[] = isAsatidz
    ? staffDoc?.dirosahAkses || []
    : [];
  const userKelasWali: string[] = isAsatidz
    ? staffDoc?.kelasWali || []
    : [];
  const kelasWaliKey = userKelasWali.join('|');
  const activePondokId = staffDoc?.pondokId?.trim() || DEFAULT_PONDOK_ID;

  const allowedScopes = React.useMemo<JenjangPendidikan[]>(() => {
    const configured =
      identitas.enabledScopes && identitas.enabledScopes.length > 0
        ? identitas.enabledScopes
        : (['Madin', 'TPQ', 'Sekolah'] as JenjangPendidikan[]);
    if (!isAdmin && userJenjangAkses !== 'Semua') {
      return [userJenjangAkses];
    }
    return configured;
  }, [identitas.enabledScopes, isAdmin, userJenjangAkses]);

  useEffect(() => {
    if (!allowedScopes.includes(activeScope)) {
      const preferred = identitas.defaultScope && allowedScopes.includes(identitas.defaultScope)
        ? identitas.defaultScope
        : allowedScopes[0] || DEFAULT_SCOPE;
      setActiveScope(preferred);
    }
  }, [allowedScopes, activeScope, identitas.defaultScope]);

  const autoLandedUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authReady || !user || !isAuthorized) {
      if (!user) {
        autoLandedUidRef.current = null;
      }
      return;
    }
    if (autoLandedUidRef.current !== user.uid) {
      autoLandedUidRef.current = user.uid;
      if (isAsatidz) {
        setActiveModule('akademik');
      }
    }
  }, [authReady, user, isAuthorized, isAsatidz]);

  useEffect(() => {
    if (!authReady || !user || !isAuthorized) {
      return;
    }

    setDataLoading(true);
    setAsyncError(null);
    const email = user.email || '';

    const buildQuery = (colName: string) => {
      if (colName === 'pengajar' || colName === 'penggajianPengajar') {
        return isMuassis
          ? collection(db, colName)
          : query(
              collection(db, colName),
              where('sharedWithEmails', 'array-contains', email)
            );
      }
      if (isAdmin || canAccessPayroll) {
        return collection(db, colName);
      }
      if (colName === 'laporanAkademik') {
        return query(
          collection(db, 'laporanAkademik'),
          where('createdBy', '==', user.uid)
        );
      }
      return query(
        collection(db, colName),
        where('sharedWithEmails', 'array-contains', email)
      );
    };

    const loadedSet = new Set<string>();
    const markLoaded = (key: string) => {
      loadedSet.add(key);
      if (loadedSet.size >= 6) {
        setDataLoading(false);
      }
    };

    const handleSnapError = (err: unknown, path: string) => {
      setDataLoading(false);
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        setAsyncError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    };

    // Safety guard: never leave user stranded on skeleton if network stalls
    const safetyTimer = window.setTimeout(() => {
      setDataLoading(false);
    }, 6000);

    const unsubSantri = onSnapshot(
      buildQuery('santri'),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Santri, 'id'>) }))
          .sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap));
        setSantriList(rows);
        markLoaded('santri');
      },
      (err) => handleSnapError(err, 'santri')
    );

    const unsubDirektoriPengajar = onSnapshot(
      buildQuery('direktoriPengajar'),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<DirektoriPengajar, 'id'>),
          }))
          .sort((a, b) => a.nama.localeCompare(b.nama));
        setDirektoriPengajarList(rows);
        markLoaded('direktoriPengajar');
      },
      (err) => handleSnapError(err, 'direktoriPengajar')
    );

    let unsubPengajar = () => {};
    if (canAccessPayroll) {
      unsubPengajar = onSnapshot(
        buildQuery('pengajar'),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Pengajar, 'id'>) }))
            .sort((a, b) => a.nama.localeCompare(b.nama));
          setPengajarList(rows);
          markLoaded('pengajar');
        },
        (err) => handleSnapError(err, 'pengajar')
      );
    } else {
      setPengajarList([]);
      markLoaded('pengajar');
    }

    const unsubAbsensi = onSnapshot(
      buildQuery('absensiSantri'),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AbsensiSantri, 'id'>) }))
          .sort((a, b) => b.tanggal.localeCompare(a.tanggal));
        setAbsensiList(rows);
        markLoaded('absensiSantri');
      },
      (err) => handleSnapError(err, 'absensiSantri')
    );

    const baseLaporanMap = new Map<string, LaporanAkademik>();
    const waliLaporanMaps = new Map<string, LaporanAkademik[]>();
    const flushLaporan = () => {
      const merged = new Map<string, LaporanAkademik>();
      baseLaporanMap.forEach((v, k) => merged.set(k, v));
      waliLaporanMaps.forEach((rows) => {
        rows.forEach((r) => merged.set(r.id, r));
      });
      setLaporanList(
        Array.from(merged.values()).sort((a, b) =>
          b.tanggalInput.localeCompare(a.tanggalInput)
        )
      );
    };

    const unsubLaporan = onSnapshot(
      buildQuery('laporanAkademik'),
      (snap) => {
        baseLaporanMap.clear();
        snap.docs.forEach((d) => {
          baseLaporanMap.set(d.id, {
            id: d.id,
            ...(d.data() as Omit<LaporanAkademik, 'id'>),
          });
        });
        flushLaporan();
        markLoaded('laporanAkademik');
      },
      (err) => handleSnapError(err, 'laporanAkademik')
    );

    const extraUnsubs: Array<() => void> = [];
    if (isAsatidz && userKelasWali.length > 0) {
      userKelasWali.forEach((entry) => {
        const hasJenjang = entry.includes(' - ');
        if (!hasJenjang) return;
        const [jenjangPart, ...rest] = entry.split(' - ');
        const kelasPart = rest.join(' - ').trim();
        if (!jenjangPart || !kelasPart) return;

        const qLapWali = query(
          collection(db, 'laporanAkademik'),
          where('jenjang', '==', jenjangPart.trim()),
          where('kelasMarhalah', '==', kelasPart)
        );
        extraUnsubs.push(
          onSnapshot(
            qLapWali,
            (snap) => {
              waliLaporanMaps.set(
                entry,
                snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<LaporanAkademik, 'id'>),
                }))
              );
              flushLaporan();
            },
            () => {
              // Ignore if kelasWali revoked mid-session
            }
          )
        );

        const qSantriWali = query(
          collection(db, 'santri'),
          where('jenjang', '==', jenjangPart.trim()),
          where('kelasMarhalah', '==', kelasPart)
        );
        extraUnsubs.push(
          onSnapshot(
            qSantriWali,
            (snap) => {
              const waliRows = snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<Santri, 'id'>),
              }));
              setSantriList((prev) => {
                const map = new Map(prev.map((s) => [s.id, s]));
                waliRows.forEach((r) => map.set(r.id, r));
                return Array.from(map.values()).sort((a, b) =>
                  a.namaLengkap.localeCompare(b.namaLengkap)
                );
              });
            },
            () => {}
          )
        );

        const qAbsWali = query(
          collection(db, 'absensiSantri'),
          where('jenjang', '==', jenjangPart.trim()),
          where('kelasMarhalah', '==', kelasPart)
        );
        extraUnsubs.push(
          onSnapshot(
            qAbsWali,
            (snap) => {
              const waliRows = snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<AbsensiSantri, 'id'>),
              }));
              setAbsensiList((prev) => {
                const map = new Map(prev.map((a) => [a.id, a]));
                waliRows.forEach((r) => map.set(r.id, r));
                return Array.from(map.values()).sort((a, b) =>
                  b.tanggal.localeCompare(a.tanggal)
                );
              });
            },
            () => {}
          )
        );
      });
    }

    let unsubPenggajian = () => {};
    if (canAccessPayroll) {
      unsubPenggajian = onSnapshot(
        buildQuery('penggajianPengajar'),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<PenggajianPengajar, 'id'>),
            }))
            .sort((a, b) => a.pengajarNama.localeCompare(b.pengajarNama));
          setPenggajianList(rows);
          markLoaded('penggajianPengajar');
        },
        (err) => handleSnapError(err, 'penggajianPengajar')
      );
    } else {
      setPenggajianList([]);
      markLoaded('penggajianPengajar');
    }

    const unsubDirosah = onSnapshot(
      buildQuery('dirosah'),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<DirosahItem, 'id'>),
          }))
          .sort((a, b) => a.nama.localeCompare(b.nama));
        setDirosahList(rows);
        markLoaded('dirosah');
      },
      (err) => handleSnapError(err, 'dirosah')
    );

    const unsubPengaturan = onSnapshot(
      doc(db, 'pengaturan', 'akademik'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PengaturanAkademikConfig>;
          const val = Number(data.kkmNilai);
          const safeKkm =
            !Number.isNaN(val) && val >= 0 && val <= 100 ? val : DEFAULT_KKM;
          setKkmNilai(safeKkm);
          setKelasPerJenjang(data.kelasPerJenjang || {});
          setAkademikConfig({
            kkmNilai: safeKkm,
            kelasPerJenjang: data.kelasPerJenjang || {},
            tahunAjaranAktif: data.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN,
            semesterAktif: data.semesterAktif || DEFAULT_SEMESTER,
            tanggalRaport: data.tanggalRaport || '',
            bobotKategori: data.bobotKategori || { ...DEFAULT_BOBOT_KATEGORI },
          });
        } else {
          setKkmNilai(DEFAULT_KKM);
          setKelasPerJenjang({});
          setAkademikConfig({
            kkmNilai: DEFAULT_KKM,
            kelasPerJenjang: {},
            tahunAjaranAktif: DEFAULT_TAHUN_AJARAN,
            semesterAktif: DEFAULT_SEMESTER,
            tanggalRaport: '',
            bobotKategori: { ...DEFAULT_BOBOT_KATEGORI },
          });
        }
      },
      () => {
        setKkmNilai(DEFAULT_KKM);
        setKelasPerJenjang({});
      }
    );

    const unsubIdentitas = onSnapshot(
      doc(db, 'pengaturan', 'identitas'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<IdentitasPondok>;
          setIdentitas({
            namaPondok: data.namaPondok?.trim() || DEFAULT_NAMA_PONDOK,
            logoDataUrl: data.logoDataUrl || '',
            logoPondokUrl: data.logoPondokUrl || '',
            alamatPondok: data.alamatPondok || '',
            namaPengasuh: data.namaPengasuh || '',
            namaPondokArab: data.namaPondokArab || '',
            alamatPondokArab: data.alamatPondokArab || '',
            namaPengasuhArab: data.namaPengasuhArab || '',
            defaultScope: data.defaultScope || DEFAULT_SCOPE,
            enabledScopes: data.enabledScopes && data.enabledScopes.length > 0
              ? data.enabledScopes
              : ['Madin', 'TPQ', 'Sekolah'],
            showKalamHarian: data.showKalamHarian !== false,
            pondokId: data.pondokId || DEFAULT_PONDOK_ID,
            bannerKopUrl: data.bannerKopUrl || '',
            ttdPengasuhUrl: data.ttdPengasuhUrl || '',
            stempelPondokUrl: data.stempelPondokUrl || '',
            previewCoverUrl: data.previewCoverUrl || '',
            watermarkUrl: data.watermarkUrl || '',
            bgHalaman1Url: data.bgHalaman1Url || '',
            bgHalaman2Url: data.bgHalaman2Url || '',
            raportTemplate: data.raportTemplate,
          });
        }
      },
      () => {
        // Ignore if not configured yet
      }
    );

    // Kalam Hikmah Harian (post-login authenticated staff only)
    const kalamQuery = isSuperAdmin
      ? collection(db, 'kalamHikmah')
      : query(
          collection(db, 'kalamHikmah'),
          where('pondokId', '==', activePondokId)
        );
    const unsubKalam = onSnapshot(
      kalamQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<KalamHikmah, 'id'>),
          }))
          .sort((a, b) => (a.urutan ?? 100) - (b.urutan ?? 100));
        setKalamList(rows);
      },
      () => {
        setKalamList([]);
      }
    );

    // Profil Tanda Tangan Digital Wali Kelas / Asatidz
    const profilTtdQuery = isSuperAdmin
      ? collection(db, 'profilTtd')
      : query(
          collection(db, 'profilTtd'),
          where('pondokId', '==', activePondokId)
        );
    const unsubProfilTtd = onSnapshot(
      profilTtdQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ProfilTtd, 'id'>),
        }));
        setProfilTtdList(rows);
      },
      () => {
        setProfilTtdList([]);
      }
    );

    // Taftisan Kitab (prasyarat ujian semester — filtered by activePondokId for non-superadmin)
    const taftisanQuery = isSuperAdmin
      ? collection(db, 'taftisanKitab')
      : query(
          collection(db, 'taftisanKitab'),
          where('pondokId', '==', activePondokId)
        );
    const unsubTaftisan = onSnapshot(
      taftisanQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TaftisanKitab, 'id'>),
        }));
        setTaftisanList(rows);
      },
      () => {
        setTaftisanList([]);
      }
    );

    // Nilai Akhlak Mingguan (tenant-scoped)
    const akhlakQuery = isSuperAdmin
      ? collection(db, 'nilaiAkhlakMingguan')
      : query(
          collection(db, 'nilaiAkhlakMingguan'),
          where('pondokId', '==', activePondokId)
        );
    const unsubAkhlak = onSnapshot(
      akhlakQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NilaiAkhlakMingguan, 'id'>),
        }));
        setAkhlakList(rows);
      },
      () => {
        setAkhlakList([]);
      }
    );

    // Setoran Mukhafadhoh (tenant-scoped)
    const setoranQuery = isSuperAdmin
      ? collection(db, 'setoranMukhafadhoh')
      : query(
          collection(db, 'setoranMukhafadhoh'),
          where('pondokId', '==', activePondokId)
        );
    const unsubSetoran = onSnapshot(
      setoranQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SetoranMukhafadhoh, 'id'>),
        }));
        setSetoranList(rows);
      },
      () => {
        setSetoranList([]);
      }
    );

    // Ijazah / Syahadah (tenant-scoped)
    const syahadahQuery = isSuperAdmin
      ? collection(db, 'syahadah')
      : query(
          collection(db, 'syahadah'),
          where('pondokId', '==', activePondokId)
        );
    const unsubSyahadah = onSnapshot(
      syahadahQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Syahadah, 'id'>),
          }))
          .sort((a, b) => (b.tanggalTerbit || '').localeCompare(a.tanggalTerbit || ''));
        setSyahadahList(rows);
      },
      () => {
        setSyahadahList([]);
      }
    );

    // Layanan Insidental Alumni — Permohonan Syahadah (tenant-scoped)
    const permohonanAlumniQuery = isSuperAdmin
      ? collection(db, 'permohonanSyahadahAlumni')
      : query(
          collection(db, 'permohonanSyahadahAlumni'),
          where('pondokId', '==', activePondokId)
        );
    const unsubPermohonanAlumni = onSnapshot(
      permohonanAlumniQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PermohonanSyahadahAlumni, 'id'>),
          }))
          .sort((a, b) => (b.tanggalPengajuan || '').localeCompare(a.tanggalPengajuan || ''));
        setPermohonanAlumniList(rows);
      },
      () => {
        setPermohonanAlumniList([]);
      }
    );

    // Template & Preset Soal (tenant-scoped)
    const templateSoalQuery = isSuperAdmin
      ? collection(db, 'templateSoal')
      : query(
          collection(db, 'templateSoal'),
          where('pondokId', '==', activePondokId)
        );
    const unsubTemplateSoal = onSnapshot(
      templateSoalQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TemplateSoal, 'id'>),
        }));
        setTemplateSoalList(rows);
      },
      () => {
        setTemplateSoalList([]);
      }
    );

    // Bank Soal Ready-to-Print (tenant-scoped)
    const bankSoalQuery = isSuperAdmin
      ? collection(db, 'bankSoal')
      : query(
          collection(db, 'bankSoal'),
          where('pondokId', '==', activePondokId)
        );
    const unsubBankSoal = onSnapshot(
      bankSoalQuery,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BankSoal, 'id'>),
          }))
          .sort((a, b) => (b.tanggalUjian || '').localeCompare(a.tanggalUjian || ''));
        setBankSoalList(rows);
      },
      () => {
        setBankSoalList([]);
      }
    );

    let unsubAdmins = () => {};
    if (isAdmin) {
      unsubAdmins = onSnapshot(
        collection(db, 'admins'),
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StaffAdmin, 'id'>),
          }));
          setStaffList(rows);
        },
        (err) => handleSnapError(err, 'admins')
      );
    }

    return () => {
      window.clearTimeout(safetyTimer);
      unsubSantri();
      unsubDirektoriPengajar();
      unsubPengajar();
      unsubAbsensi();
      unsubLaporan();
      extraUnsubs.forEach((fn) => fn());
      unsubPenggajian();
      unsubDirosah();
      unsubPengaturan();
      unsubIdentitas();
      unsubKalam();
      unsubProfilTtd();
      unsubTaftisan();
      unsubAkhlak();
      unsubSetoran();
      unsubSyahadah();
      unsubPermohonanAlumni();
      unsubBankSoal();
      unsubTemplateSoal();
      unsubAdmins();
    };
  }, [authReady, user, isAuthorized, isSuperAdmin, isMuassis, isAdmin, isAsatidz, canAccessPayroll, kelasWaliKey, activePondokId]);

  // Backfill non-financial teacher roster from existing payroll records (runs once per missing teacher for Muassis/Bendahara)
  useEffect(() => {
    if (!canAccessPayroll || dataLoading || !user || pengajarList.length === 0) return;
    const existingIds = new Set(direktoriPengajarList.map((d) => d.id));
    const missing = pengajarList.filter(
      (p) => !existingIds.has(p.id) && !syncedRosterIdsRef.current.has(p.id)
    );
    if (missing.length === 0) return;

    missing.forEach((p) => syncedRosterIdsRef.current.add(p.id));
    const sharedEmails = computeSharedEmailsForJenjang('Semua', staffList, user.email || '');
    const batch = writeBatch(db);
    missing.forEach((p) => {
      batch.set(doc(db, 'direktoriPengajar', p.id), {
        nip: p.nip,
        nama: p.nama,
        jenjang: p.jenjang || 'Semua',
        jabatan: p.jabatan,
        bidangAjar: p.bidangAjar,
        status: p.status,
        sharedWithEmails: sharedEmails,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    batch.commit().catch(() => {
      // Non-blocking sync; will retry next session if offline
    });
  }, [canAccessPayroll, dataLoading, user, pengajarList, direktoriPengajarList, staffList]);

  if (asyncError) {
    throw asyncError;
  }

  const handleSeedSample = async () => {
    if (!user || !user.email) return;
    setSeeding(true);
    try {
      await seedSamplePesantrenData(user.uid, user.email, staffList, canAccessPayroll);
    } finally {
      setSeeding(false);
    }
  };

  const handleQuickAddLaporan = (santriId?: string) => {
    setPreselectedSantriId(santriId || null);
    setActiveModule('akademik');
    setOpenLaporanSignal((c) => c + 1);
  };

  const handleSignOut = async () => {
    clearSessionMarkers();
    clearLocalSessionState();
    await signOut(auth);
  };

  const handleSantriSaved = React.useCallback((saved: Santri) => {
    setSantriList((prev) => {
      const idx = prev.findIndex((s) => s.id === saved.id);
      const next =
        idx >= 0
          ? prev.map((s) => (s.id === saved.id ? saved : s))
          : [...prev, saved];
      return next.sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap));
    });
  }, []);

  if (!authReady || authCheckingRole) {
    return (
      <IslamicLoadingState
        variant="fullscreen"
        label="Memeriksa sesi staf..."
        onRetry={() => window.location.reload()}
      />
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h1 className="text-lg font-bold text-slate-900">
            Akun Belum Terotorisasi
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Akun Google Anda ({user.email}) belum terdaftar sebagai staf Maktab. Berikan informasi di bawah ini kepada Administrator Pondok untuk mendapatkan akses:
          </p>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-xs">
            <div>
              <span className="text-slate-500">Email:</span>{' '}
              <span className="font-mono text-slate-900">{user.email}</span>
            </div>
            <div>
              <span className="text-slate-500">UID Staf:</span>{' '}
              <span className="font-mono text-slate-900 break-all">{user.uid}</span>
            </div>
          </div>
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              Keluar & Ganti Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  type NavItemDef = {
    id: ActiveModule;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    inDev?: boolean;
  };

  type NavGroupDef = {
    id: string;
    title: string;
    items: NavItemDef[];
  };

  const scopeTitleSuffix =
    activeScope === 'TPQ' ? "TPQ" : activeScope === 'Sekolah' ? 'Sekolah' : 'Madin';

  const navGroups: NavGroupDef[] = [
    {
      id: 'ringkasan',
      title: 'Ringkasan',
      items: [
        { id: 'dashboard', label: 'Dashboard Utama', icon: LayoutDashboard },
        ...(userKelasWali.length > 0 || isAdmin
          ? [{ id: 'waliKelas' as ActiveModule, label: 'Meja Wali Kelas', icon: UserCheck }]
          : []),
      ],
    },
    {
      id: 'santri',
      title: 'Santri',
      items: [
        { id: 'santri', label: isAdmin ? 'Database Santri' : 'Daftar Santri', icon: Database },
        { id: 'absensi', label: 'Absensi Santri', icon: CalendarCheck },
      ],
    },
    {
      id: 'akademik',
      title: `Akademik ${scopeTitleSuffix}`,
      items: [
        { id: 'akademik', label: 'Input Nilai & KKM', icon: BookOpen },
        { id: 'akhlakMingguan', label: 'Akhlak Mingguan', icon: HeartHandshake },
        { id: 'mukhafadhoh', label: 'Mukhafadhoh', icon: BookMarked },
        { id: 'taftisan', label: 'Taftisan & Kartu', icon: ClipboardCheck },
        { id: 'bankSoal', label: 'Bank Soal', icon: ClipboardList },
      ],
    },
    {
      id: 'dokumen',
      title: 'Dokumen & Alumni',
      items: [
        { id: 'raport', label: 'Raport', icon: FileText },
        { id: 'transkrip', label: 'Transkrip Nilai', icon: ScrollText },
        { id: 'syahadah', label: 'Syahadah', icon: Award },
        { id: 'alumniSyahadah', label: 'Layanan Alumni', icon: Users },
        { id: 'waliPortal', label: 'Portal Wali', icon: GraduationCap, inDev: true },
      ],
    },
    // Strict RBAC: Kepegawaian group ONLY renders when user can access /pengajar & /penggajianPengajar
    ...(canAccessPayroll
      ? [
          {
            id: 'kepegawaian',
            title: 'Kepegawaian',
            items: [
              { id: 'penggajian' as ActiveModule, label: 'Penggajian Pengajar', icon: Wallet },
              { id: 'absensiGuru' as ActiveModule, label: 'Absensi Guru', icon: UserCheck, inDev: true },
            ],
          },
        ]
      : []),
  ];

  const allVisibleNavItems = navGroups.flatMap((g) => g.items);
  const activeNavTitle =
    activeModule === 'staf'
      ? 'Akses Staf & Pengaturan'
      : allVisibleNavItems.find((item) => item.id === activeModule)?.label ||
        MODULE_TITLES[activeModule];
  const resolvedLogoSrc = resolveLogoUrl(identitas) || DEFAULT_FAVICON_URL;
  const roleLabel = isSuperAdmin
    ? 'Developer'
    : staffDoc?.role === 'muassis'
      ? 'Muassis / Kyai'
      : staffDoc?.role === 'admin'
        ? 'Staff TU & Admin'
        : staffDoc?.role === 'bendahara'
          ? 'Bendahara'
          : getJenjangLabel(userJenjangAkses);

  const renderSidebarNav = (onSelect?: () => void) => (
    <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
      {navGroups.map((group) => (
        <div key={group.id} className="space-y-1">
          <p className="px-3 text-[11px] font-medium text-slate-400">
            {group.title}
          </p>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveModule(item.id);
                  onSelect?.();
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-teal-50 text-teal-800 font-semibold'
                    : 'text-slate-600 font-normal hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-teal-700' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.inDev && (
                  <span className="text-[10px] font-medium text-slate-400 shrink-0">
                    Pratinjau
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const renderSidebarFooter = (onSelect?: () => void) => (
    <div className="p-3.5 border-t border-slate-200 space-y-2.5">
      {isAdmin && (
        <button
          type="button"
          onClick={() => {
            setActiveModule('staf');
            onSelect?.();
          }}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
            activeModule === 'staf'
              ? 'bg-teal-50 text-teal-800'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Shield className={`w-3.5 h-3.5 shrink-0 ${activeModule === 'staf' ? 'text-teal-700' : 'text-slate-400'}`} />
          <span className="truncate">Akses Staf &amp; Pengaturan</span>
        </button>
      )}
      <div className="px-1 text-xs space-y-0.5">
        <p className="font-medium text-slate-900 truncate">
          {staffDoc?.displayName || (isSuperAdmin ? 'Developer Sistem' : user.displayName || 'Staf Pondok')}
        </p>
        <p className="text-slate-500 truncate">{roleLabel}</p>
        {isAsatidz && userDirosahAkses.length > 0 && (
          <p className="text-[11px] text-teal-700 truncate">
            {userDirosahAkses.join(', ')}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={handleSignOut}
        className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
      >
        <LogOut className="w-3.5 h-3.5" />
        Keluar
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 print:hidden">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <img
            src={resolvedLogoSrc}
            alt={identitas.namaPondok}
            className="w-7 h-7 rounded-md object-contain shrink-0"
          />
          <span className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap truncate">
            {identitas.namaPondok}
          </span>
        </div>

        {renderSidebarNav()}
        {renderSidebarFooter()}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/30 flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={resolvedLogoSrc}
                  alt={identitas.namaPondok}
                  className="w-6 h-6 rounded-md object-contain shrink-0"
                />
                <span className="text-base font-semibold text-slate-900 truncate">
                  {identitas.namaPondok}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu navigasi"
                className="p-2 text-slate-500 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarNav(() => setMobileMenuOpen(false))}
            {renderSidebarFooter(() => setMobileMenuOpen(false))}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 print:pl-0 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30 print:hidden">
          <div className="h-14 sm:h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sm:gap-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka menu navigasi"
                className="lg:hidden p-2 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-lg"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="text-sm text-slate-500 truncate flex items-center gap-2 min-w-0">
                <span className="lg:hidden font-semibold text-slate-900 truncate max-w-[140px]">
                  {identitas.namaPondok}
                </span>
                <span className="lg:hidden text-slate-300">/</span>
                <span className="font-semibold text-slate-900 truncate">
                  {activeNavTitle}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={buildWaDevHref({
                  pondok: identitas.namaPondok,
                  role: isSuperAdmin
                    ? 'Developer'
                    : staffDoc?.role === 'muassis'
                      ? 'Muassis'
                      : staffDoc?.role === 'admin'
                        ? 'Staff TU & Admin'
                        : staffDoc?.role === 'bendahara'
                          ? 'Bendahara'
                          : 'Asatidz',
                  modul: activeNavTitle,
                })}
                aria-label="Hubungi bantuan developer"
                title="Bantuan Developer"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                <span>WA Dev</span>
              </a>
              <button
                type="button"
                onClick={() => handleQuickAddLaporan()}
                className="px-3.5 py-1.5 min-h-[36px] text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAsatidz ? 'Input Nilai' : 'Catat Laporan'}
              </button>
            </div>
          </div>

          {/* Single consistent scope switcher sub-header (no duplication in sidebar) */}
          {allowedScopes.length > 1 && (
            <div className="px-4 sm:px-6 lg:px-8 py-2 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-4 overflow-x-auto">
              <div
                role="tablist"
                aria-label="Pemilih jenjang pendidikan"
                className="inline-flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg shrink-0"
              >
                {(['Madin', 'TPQ', 'Sekolah'] as JenjangPendidikan[])
                  .filter((s) => allowedScopes.includes(s))
                  .map((scope) => {
                    const isSelected = activeScope === scope;
                    const label =
                      scope === 'TPQ'
                        ? "TPQ & Qur'an"
                        : scope === 'Madin'
                          ? 'Madin'
                          : 'Sekolah';
                    return (
                      <button
                        key={scope}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setActiveScope(scope)}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
              </div>
              <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap shrink-0">
                Tenant: <span className="font-mono text-slate-700">{activePondokId}</span>
              </span>
            </div>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {dataLoading ? (
            <IslamicLoadingState
              variant="section"
              label="Memuat data pondok..."
              onRetry={() => window.location.reload()}
            />
          ) : (
            <>
              {(activeModule === 'dashboard' ||
                (activeModule === 'penggajian' && !canAccessPayroll) ||
                (activeModule === 'staf' && !isAdmin)) && (
                <DashboardView
                  santriList={santriList}
                  pengajarCount={
                    canAccessPayroll ? pengajarList.length : direktoriPengajarList.length
                  }
                  absensiList={absensiList}
                  laporanList={laporanList}
                  penggajianList={penggajianList}
                  kkmNilai={kkmNilai}
                  userJenjangAkses={userJenjangAkses}
                  userDirosahAkses={userDirosahAkses}
                  isAsatidz={isAsatidz}
                  canAccessPayroll={canAccessPayroll}
                  isAdmin={isAdmin}
                  onNavigate={setActiveModule}
                  onQuickAddLaporan={() => handleQuickAddLaporan()}
                  onSeedSample={handleSeedSample}
                  seeding={seeding}
                  kalamList={kalamList}
                  showKalamHarian={identitas.showKalamHarian !== false}
                  userKelasWali={userKelasWali}
                />
              )}

              {activeModule === 'waliKelas' && (userKelasWali.length > 0 || isAdmin) && (
                <WaliKelasDashboardView
                  santriList={santriList}
                  dirosahList={dirosahList}
                  taftisanList={taftisanList}
                  laporanList={laporanList}
                  absensiList={absensiList}
                  akhlakList={akhlakList}
                  setoranList={setoranList}
                  akademikConfig={akademikConfig}
                  userKelasWali={userKelasWali}
                  currentUserUid={user.uid}
                  isAdmin={isAdmin}
                  onNavigate={setActiveModule}
                  onPrintRaport={(santriId) => {
                    setRaportSantriId(santriId);
                    setActiveModule('raport');
                  }}
                />
              )}

              {activeModule === 'akhlakMingguan' && (
                <NilaiAkhlakMingguanView
                  santriList={santriList}
                  dirosahList={dirosahList}
                  akhlakList={akhlakList}
                  akademikConfig={akademikConfig}
                  activeScope={activeScope}
                  activePondokId={activePondokId}
                  currentUserUid={user.uid}
                  isAdmin={isAdmin}
                  isSuperAdmin={isSuperAdmin}
                  isMuassis={isMuassis}
                  userJenjangAkses={userJenjangAkses}
                  userDirosahAkses={userDirosahAkses}
                  userKelasWali={userKelasWali}
                  onOpenAkademik={() => setActiveModule('akademik')}
                />
              )}

              {activeModule === 'mukhafadhoh' && (
                <MukhafadhohView
                  santriList={santriList}
                  dirosahList={dirosahList}
                  setoranList={setoranList}
                  akademikConfig={akademikConfig}
                  activeScope={activeScope}
                  activePondokId={activePondokId}
                  currentUserUid={user.uid}
                  isAdmin={isAdmin}
                  userJenjangAkses={userJenjangAkses}
                  userKelasWali={userKelasWali}
                  onOpenAkademik={() => setActiveModule('akademik')}
                />
              )}

              {activeModule === 'taftisan' && (
                <TaftisanKitabView
                  santriList={santriList}
                  dirosahList={dirosahList}
                  taftisanList={taftisanList}
                  laporanList={laporanList}
                  akademikConfig={akademikConfig}
                  activeScope={activeScope}
                  activePondokId={activePondokId}
                  currentUserUid={user.uid}
                  isAdmin={isAdmin}
                  isSuperAdmin={isSuperAdmin}
                  userJenjangAkses={userJenjangAkses}
                  userDirosahAkses={userDirosahAkses}
                  onOpenAkademik={() => setActiveModule('akademik')}
                />
              )}

              {activeModule === 'santri' && (
                <SantriView
                  santriList={santriList}
                  absensiList={absensiList}
                  laporanList={laporanList}
                  staffList={staffList}
                  kkmNilai={kkmNilai}
                  kelasPerJenjang={kelasPerJenjang}
                  currentUserUid={user.uid}
                  currentUserEmail={user.email || ''}
                  activePondokId={activePondokId}
                  isAdmin={isAdmin}
                  isSuperAdmin={isSuperAdmin}
                  userJenjangAkses={userJenjangAkses}
                  onAddLaporanForSantri={(id) => handleQuickAddLaporan(id)}
                  onSantriSaved={handleSantriSaved}
                />
              )}

              {activeModule === 'absensi' && (
                <AbsensiView
                  santriList={santriList}
                  absensiList={absensiList}
                  staffList={staffList}
                  currentUserUid={user.uid}
                  currentUserEmail={user.email || ''}
                  userJenjangAkses={userJenjangAkses}
                />
              )}

              {activeModule === 'absensiGuru' && (
                <AbsensiGuruView
                  direktoriPengajarList={direktoriPengajarList}
                  userJenjangAkses={userJenjangAkses}
                />
              )}

              {activeModule === 'waliPortal' && (
                <PortalWaliView
                  mode="live"
                  santriList={santriList}
                  laporanList={laporanList}
                  dirosahList={dirosahList}
                  kkmNilai={kkmNilai}
                  initialUnlocked={false}
                />
              )}

              {activeModule === 'raport' && (
                <RaportPrintView
                  santriList={santriList}
                  laporanList={laporanList}
                  absensiList={absensiList}
                  identitas={identitas}
                  akademikConfig={akademikConfig}
                  initialSantriId={raportSantriId}
                  waliKelasName={
                    userKelasWali.length > 0 ? staffDoc?.displayName || '' : ''
                  }
                  profilTtdList={profilTtdList}
                  akhlakList={akhlakList}
                  setoranList={setoranList}
                />
              )}

              {activeModule === 'transkrip' && (
                <TranskripView
                  santriList={santriList}
                  laporanList={laporanList}
                  dirosahList={dirosahList}
                  akhlakList={akhlakList}
                  setoranList={setoranList}
                  identitas={identitas}
                  akademikConfig={akademikConfig}
                  profilTtdList={profilTtdList}
                />
              )}

              {activeModule === 'syahadah' && (
                <SyahadahView
                  santriList={santriList}
                  syahadahList={syahadahList}
                  identitas={identitas}
                  profilTtdList={profilTtdList}
                  activePondokId={activePondokId}
                  currentUserUid={user.uid}
                  isAdmin={isAdmin}
                  isMuassis={isMuassis}
                  prefillAlumni={prefillAlumniSyahadah}
                  onClearPrefillAlumni={() => setPrefillAlumniSyahadah(null)}
                />
              )}

              {activeModule === 'alumniSyahadah' && (
                <AlumniSyahadahView
                  santriList={santriList}
                  permohonanList={permohonanAlumniList}
                  activePondokId={activePondokId}
                  currentUserUid={user.uid}
                  isAdmin={isAdmin}
                  onIssueSyahadahForAlumni={(alumni) => {
                    setPrefillAlumniSyahadah(alumni);
                    setActiveModule('syahadah');
                  }}
                />
              )}

              {activeModule === 'bankSoal' && (
                <BankSoalView
                  bankSoalList={bankSoalList}
                  templateSoalList={templateSoalList}
                  dirosahList={dirosahList}
                  identitas={identitas}
                  akademikConfig={akademikConfig}
                  activeScope={activeScope}
                  activePondokId={activePondokId}
                  currentUserUid={user.uid}
                  isAdmin={isAdmin}
                  isSuperAdmin={isSuperAdmin}
                  userJenjangAkses={userJenjangAkses}
                />
              )}

              {activeModule === 'akademik' && (
                <AkademikView
                  santriList={santriList}
                  pengajarList={direktoriPengajarList}
                  laporanList={laporanList}
                  dirosahList={dirosahList}
                  staffList={staffList}
                  kkmNilai={kkmNilai}
                  kelasPerJenjang={kelasPerJenjang}
                  akademikConfig={akademikConfig}
                  currentUserUid={user.uid}
                  currentUserEmail={user.email || ''}
                  currentUserDisplayName={
                    staffDoc?.displayName || user.displayName || ''
                  }
                  activePondokId={activePondokId}
                  isAdmin={isAdmin}
                  isSuperAdmin={isSuperAdmin}
                  isAsatidz={isAsatidz}
                  canAccessPayroll={canAccessPayroll}
                  userJenjangAkses={userJenjangAkses}
                  userDirosahAkses={userDirosahAkses}
                  userKelasWali={userKelasWali}
                  preselectedSantriId={preselectedSantriId}
                  openCreateSignal={openLaporanSignal}
                  onClearPreselected={() => setPreselectedSantriId(null)}
                  onPrintRaport={(santriId) => {
                    setRaportSantriId(santriId);
                    setActiveModule('raport');
                  }}
                  taftisanList={taftisanList}
                  onNavigateTaftisan={() => setActiveModule('taftisan')}
                />
              )}

              {activeModule === 'penggajian' && canAccessPayroll && (
                <PenggajianView
                  pengajarList={pengajarList}
                  direktoriPengajarList={direktoriPengajarList}
                  penggajianList={penggajianList}
                  laporanList={laporanList}
                  staffList={staffList}
                  currentUserUid={user.uid}
                  currentUserEmail={user.email || ''}
                  isMuassis={isMuassis}
                />
              )}

              {activeModule === 'staf' && isAdmin && (
                <PengaturanStafView
                  staffList={staffList}
                  currentUserUid={user.uid}
                  isSuperAdmin={isSuperAdmin}
                  isMuassis={isMuassis}
                  identitas={identitas}
                  akademikConfig={akademikConfig}
                  santriList={santriList}
                  direktoriPengajarList={direktoriPengajarList}
                  pengajarList={pengajarList}
                  absensiList={absensiList}
                  laporanList={laporanList}
                  penggajianList={penggajianList}
                  dirosahList={dirosahList}
                  staffDoc={staffDoc}
                  kalamList={kalamList}
                  currentUserProfilTtd={
                    profilTtdList.find((p) => p.uid === user.uid) || null
                  }
                  pondokId={activePondokId}
                />
              )}
            </>
          )}
        </main>
      </div>

      <BantuanQnaModal
        open={bantuanModal.open}
        reason={bantuanModal.reason}
        onClose={() => setBantuanModal({ open: false, reason: 'manual' })}
        pondok={identitas.namaPondok}
        role={
          isSuperAdmin
            ? 'Developer'
            : staffDoc?.role === 'muassis'
              ? 'Muassis'
              : staffDoc?.role === 'admin'
                ? 'Staff TU & Admin'
                : staffDoc?.role === 'bendahara'
                  ? 'Bendahara'
                  : 'Asatidz'
        }
        modul={activeNavTitle}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainWorkspace />
    </ErrorBoundary>
  );
}
