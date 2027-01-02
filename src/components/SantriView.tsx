import React, { useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  Download,
  Edit3,
  FileSpreadsheet,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { BatchUploadModal } from './BatchUploadModal';
import { IslamicLoadingState } from './IslamicLoadingState';
import { SearchableSelect } from './SearchableSelect';
import { StatusToast } from './StatusToast';
import { SANTRI_TEMPLATE_SPEC, validateSantriBatch } from '../lib/batchImport';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  downloadCSV,
  formatTanggalIndonesia,
  generateNextNisnPPMT,
  getNextNisSequence,
  getTodayISO,
  parseNisPesantrenPPMT,
  sanitizeIdSegment,
} from '../lib/format';
import {
  computeSharedEmailsForJenjang,
  DEFAULT_KELAS_BY_JENJANG,
  getKelasOptionsForJenjang,
  JENJANG_LIST,
  JENJANG_RUBRICS,
} from '../lib/jenjangConfig';
import {
  formatLamaMondok,
  formatMutationNote,
  getSantriCategory,
  getSantriNisPesantren,
  getSantriNisSekolahFormal,
  getSantriSubLabel,
  isSentinelKontak,
  isSentinelWali,
  matchesSantriDualNis,
  parseMutationNote,
  SANTRI_CATEGORY_META,
  SantriStatusCategory,
  SENTINEL_EMPTY_KONTAK,
  SENTINEL_EMPTY_WALI,
} from '../lib/santriStatus';
import {
  AbsensiSantri,
  DEFAULT_KKM,
  FIELD_LIMITS,
  JenisKelamin,
  JenjangAkses,
  JenjangPendidikan,
  KelasPerJenjangMap,
  LaporanAkademik,
  PONDOK_CODE,
  Santri,
  StaffAdmin,
  StatusSantri,
} from '../types/pesantren';

interface SantriViewProps {
  santriList: Santri[];
  absensiList: AbsensiSantri[];
  laporanList: LaporanAkademik[];
  staffList: StaffAdmin[];
  kkmNilai?: number;
  kelasPerJenjang?: KelasPerJenjangMap;
  currentUserUid: string;
  currentUserEmail: string;
  activePondokId?: string;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  userJenjangAkses: JenjangAkses;
  onAddLaporanForSantri: (santriId: string) => void;
  onSantriSaved?: (saved: Santri) => void;
}

interface SantriFormState {
  nisPesantren: string;
  nisSekolahFormal: string;
  namaLengkap: string;
  namaArab: string;
  jenisKelamin: JenisKelamin;
  jenjang: JenjangPendidikan;
  kelasMarhalah: string;
  asrama: string;
  alamatRumah: string;
  namaWali: string;
  namaWaliArab: string;
  kontakWali: string;
  status: StatusSantri;
  tanggalMasuk: string;
  targetHafalanJuz: number;
  capaianHafalanJuz: number;
}

type StatusTabFilter = 'semua' | SantriStatusCategory;
type DrawerTab = 'profil' | 'mutasi' | 'riwayat';
type FormStage = 1 | 2;

export const SantriView: React.FC<SantriViewProps> = ({
  santriList,
  absensiList,
  laporanList,
  staffList,
  kkmNilai = DEFAULT_KKM,
  kelasPerJenjang,
  currentUserUid,
  currentUserEmail,
  activePondokId = 'default',
  isAdmin,
  isSuperAdmin = false,
  userJenjangAkses,
  onAddLaporanForSantri,
  onSantriSaved,
}) => {
  const defaultJenjang: JenjangPendidikan =
    userJenjangAkses === 'Semua' ? 'Madin' : userJenjangAkses;

  const buildDefaultForm = (): SantriFormState => {
    const firstKelas =
      getKelasOptionsForJenjang(defaultJenjang, kelasPerJenjang)[0] ||
      JENJANG_RUBRICS[defaultJenjang].defaultKelas;
    return {
      nisPesantren: '',
      nisSekolahFormal: '',
      namaLengkap: '',
      namaArab: '',
      jenisKelamin: 'Putra',
      jenjang: defaultJenjang,
      kelasMarhalah: firstKelas,
      asrama: '',
      alamatRumah: '',
      namaWali: '',
      namaWaliArab: '',
      kontakWali: '',
      status: 'Menetap',
      tanggalMasuk: '',
      targetHafalanJuz: 0,
      capaianHafalanJuz: 0,
    };
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [jenjangFilter, setJenjangFilter] = useState<string>(
    userJenjangAkses === 'Semua' ? 'Semua' : userJenjangAkses
  );
  const [kelasFilter, setKelasFilter] = useState('Semua');
  const [statusTab, setStatusTab] = useState<StatusTabFilter>('aktif');

  // 2-stage Create/Edit modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formStage, setFormStage] = useState<FormStage>(1);
  const [editingSantri, setEditingSantri] = useState<Santri | null>(null);
  const [form, setForm] = useState<SantriFormState>(buildDefaultForm);
  const [nisnDate, setNisnDate] = useState<string>(getTodayISO());
  const [devOverrideEnabled, setDevOverrideEnabled] = useState(false);
  const [devOverrideReason, setDevOverrideReason] = useState('');
  const [devOverrideConfirmed, setDevOverrideConfirmed] = useState(false);
  const [txDuplicateNis, setTxDuplicateNis] = useState<string | null>(null);
  const [alamatError, setAlamatError] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Class catalog management modal
  const [isKelasModalOpen, setIsKelasModalOpen] = useState(false);
  const [kelasModalJenjang, setKelasModalJenjang] = useState<JenjangPendidikan>(defaultJenjang);
  const [newKelasNama, setNewKelasNama] = useState('');
  const [savingKelas, setSavingKelas] = useState(false);

  // Detail & Mutation drawer
  const [selectedSantriId, setSelectedSantriId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('profil');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Mutation form state
  const [mutasiTarget, setMutasiTarget] = useState<SantriStatusCategory>('alumni');
  const [mutasiAktifMode, setMutasiAktifMode] = useState<'Menetap' | 'Kalong'>('Menetap');
  const [mutasiTanggal, setMutasiTanggal] = useState<string>(getTodayISO());
  const [mutasiCatatan, setMutasiCatatan] = useState<string>('');
  const [mutasiConfirmStep, setMutasiConfirmStep] = useState(false);
  const [mutasiError, setMutasiError] = useState<string | null>(null);
  const [mutasiSaving, setMutasiSaving] = useState(false);

  const [batchUploadOpen, setBatchUploadOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const selectedSantri = useMemo(
    () => (selectedSantriId ? santriList.find((s) => s.id === selectedSantriId) || null : null),
    [selectedSantriId, santriList]
  );

  const normalizedActivePondokId = activePondokId || 'default';

  const tenantSantriList = useMemo(() => {
    return santriList.filter(
      (s) => (s.pondokId || 'default') === normalizedActivePondokId
    );
  }, [santriList, normalizedActivePondokId]);

  const nextAutoNisSeq = useMemo(() => {
    return getNextNisSequence(
      tenantSantriList.map((s) => getSantriNisPesantren(s)),
      PONDOK_CODE
    );
  }, [tenantSantriList]);

  const scopedSantri = useMemo(() => {
    if (userJenjangAkses === 'Semua') return santriList;
    return santriList.filter((s) => (s.jenjang || 'Madin') === userJenjangAkses);
  }, [santriList, userJenjangAkses]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusTabFilter, number> = {
      semua: scopedSantri.length,
      aktif: 0,
      alumni: 0,
      boyong: 0,
      dikeluarkan: 0,
    };
    scopedSantri.forEach((s) => {
      counts[getSantriCategory(s)] += 1;
    });
    return counts;
  }, [scopedSantri]);

  const kelasOptions = useMemo(() => {
    const fromSantri = scopedSantri.map((s) => s.kelasMarhalah);
    const fromConfig = JENJANG_LIST.flatMap((j) =>
      userJenjangAkses === 'Semua' || userJenjangAkses === j
        ? getKelasOptionsForJenjang(j, kelasPerJenjang)
        : []
    );
    const unique = Array.from(new Set([...fromSantri, ...fromConfig])).sort();
    return ['Semua', ...unique];
  }, [scopedSantri, kelasPerJenjang, userJenjangAkses]);

  const filteredSantri = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedSantri.filter((s) => {
      const sJenjang = s.jenjang || 'Madin';
      const category = getSantriCategory(s);
      const matchQuery =
        !q ||
        s.namaLengkap.toLowerCase().includes(q) ||
        (s.namaArab && s.namaArab.toLowerCase().includes(q)) ||
        matchesSantriDualNis(s, q) ||
        s.kelasMarhalah.toLowerCase().includes(q) ||
        (s.alamatRumah && s.alamatRumah.toLowerCase().includes(q)) ||
        s.namaWali.toLowerCase().includes(q);
      const matchJenjang = jenjangFilter === 'Semua' || sJenjang === jenjangFilter;
      const matchKelas = kelasFilter === 'Semua' || s.kelasMarhalah === kelasFilter;
      const matchStatus = statusTab === 'semua' || category === statusTab;
      return matchQuery && matchJenjang && matchKelas && matchStatus;
    });
  }, [scopedSantri, searchQuery, jenjangFilter, kelasFilter, statusTab]);

  // Detect potential re-admission of Daftar Merah santri
  const daftarMerahMatch = useMemo(() => {
    if (editingSantri) return null;
    const cleanName = form.namaLengkap.trim().toLowerCase().replace(/\s+/g, ' ');
    const cleanPhone = form.kontakWali.replace(/\D/g, '');
    const cleanNisPesantren = form.nisPesantren.trim().toUpperCase();
    const cleanNisSekolah = form.nisSekolahFormal.trim().toUpperCase();

    return (
      santriList.find((s) => {
        const isBlacklisted = s.status === 'Dikeluarkan' || Boolean(s.daftarMerah);
        if (!isBlacklisted) return false;
        const sName = s.namaLengkap.trim().toLowerCase().replace(/\s+/g, ' ');
        const sPhone = s.kontakWali.replace(/\D/g, '');
        const sNisPesantren = getSantriNisPesantren(s).trim().toUpperCase();
        const sNisSekolah = getSantriNisSekolahFormal(s).toUpperCase();

        const nameMatch = cleanName.length >= 3 && sName === cleanName;
        const phoneMatch = cleanPhone.length >= 8 && sPhone === cleanPhone;
        const nisPesantrenMatch =
          cleanNisPesantren.length >= 4 && sNisPesantren === cleanNisPesantren;
        const nisSekolahMatch =
          cleanNisSekolah.length >= 4 && sNisSekolah !== '' && sNisSekolah === cleanNisSekolah;
        return nameMatch || phoneMatch || nisPesantrenMatch || nisSekolahMatch;
      }) || null
    );
  }, [editingSantri, form.namaLengkap, form.kontakWali, form.nisPesantren, form.nisSekolahFormal, santriList]);

  // Tenant-scoped duplicate NIS Pesantren detection
  const duplicateNisMatch = useMemo(() => {
    const cleanNis = form.nisPesantren.trim().toUpperCase();
    if (!cleanNis || cleanNis.length < 2) return null;
    if (editingSantri && !(isSuperAdmin && devOverrideEnabled)) return null;
    return (
      tenantSantriList.find((s) => {
        if (editingSantri && s.id === editingSantri.id) return false;
        const existingPrimary = (s.nis || '').trim().toUpperCase();
        const existingPesantren = getSantriNisPesantren(s).trim().toUpperCase();
        return existingPrimary === cleanNis || existingPesantren === cleanNis;
      }) || null
    );
  }, [tenantSantriList, form.nisPesantren, editingSantri, isSuperAdmin, devOverrideEnabled]);

  const isNisRedState = Boolean(
    duplicateNisMatch || (txDuplicateNis && txDuplicateNis === form.nisPesantren.trim().toUpperCase())
  );

  const parsedNisPreview = useMemo(() => {
    return parseNisPesantrenPPMT(form.nisPesantren, PONDOK_CODE);
  }, [form.nisPesantren]);

  const formKelasOptions = useMemo(() => {
    const list = getKelasOptionsForJenjang(form.jenjang, kelasPerJenjang);
    if (
      form.kelasMarhalah &&
      !list.some((k) => k.toLowerCase() === form.kelasMarhalah.trim().toLowerCase())
    ) {
      return [form.kelasMarhalah, ...list];
    }
    return list;
  }, [form.jenjang, form.kelasMarhalah, kelasPerJenjang]);

  const computeAutoNisForDate = (isoDate: string) =>
    generateNextNisnPPMT(
      tenantSantriList.map((s) => getSantriNisPesantren(s)),
      PONDOK_CODE,
      isoDate || getTodayISO()
    );

  const openCreateModal = () => {
    const todayIso = getTodayISO();
    const autoNisn = computeAutoNisForDate(todayIso);
    setEditingSantri(null);
    setNisnDate(todayIso);
    setDevOverrideEnabled(false);
    setDevOverrideReason('');
    setDevOverrideConfirmed(false);
    setTxDuplicateNis(null);
    setAlamatError(false);
    setFormStage(1);
    setForm({
      ...buildDefaultForm(),
      nisPesantren: autoNisn,
      nisSekolahFormal: '',
      tanggalMasuk: todayIso,
      alamatRumah: '',
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (santri: Santri) => {
    setEditingSantri(santri);
    setNisnDate(santri.tanggalMasuk || getTodayISO());
    setDevOverrideEnabled(false);
    setDevOverrideReason('');
    setDevOverrideConfirmed(false);
    setTxDuplicateNis(null);
    setAlamatError(false);
    setFormStage(1);
    setForm({
      nisPesantren: getSantriNisPesantren(santri),
      nisSekolahFormal: getSantriNisSekolahFormal(santri),
      namaLengkap: santri.namaLengkap,
      namaArab: santri.namaArab || '',
      jenisKelamin: santri.jenisKelamin,
      jenjang: santri.jenjang || 'Madin',
      kelasMarhalah: santri.kelasMarhalah,
      asrama: santri.asrama || '',
      alamatRumah: santri.alamatRumah || '',
      namaWali: isSentinelWali(santri.namaWali) ? '' : santri.namaWali,
      namaWaliArab: santri.namaWaliArab || '',
      kontakWali: isSentinelKontak(santri.kontakWali) ? '' : santri.kontakWali,
      status: santri.status,
      tanggalMasuk: santri.tanggalMasuk || '',
      targetHafalanJuz: santri.targetHafalanJuz ?? 0,
      capaianHafalanJuz: santri.capaianHafalanJuz ?? 0,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const openDetailDrawer = (santri: Santri, tab: DrawerTab = 'profil') => {
    setSelectedSantriId(santri.id);
    setDrawerTab(tab);
    setConfirmDeleteId(null);
    const cat = getSantriCategory(santri);
    setMutasiTarget(cat === 'aktif' ? 'alumni' : cat);
    setMutasiAktifMode(santri.status === 'Kalong' ? 'Kalong' : 'Menetap');
    setMutasiTanggal(santri.tanggalDikeluarkan || getTodayISO());
    setMutasiCatatan(parseMutationNote(santri.alasanDikeluarkan));
    setMutasiConfirmStep(false);
    setMutasiError(null);
  };

  const persistKelasPerJenjang = async (nextMap: KelasPerJenjangMap) => {
    if (!isAdmin) return;
    setSavingKelas(true);
    try {
      await setDoc(doc(db, 'pengaturan', 'akademik'), {
        kkmNilai,
        kelasPerJenjang: nextMap,
        updatedBy: currentUserUid,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'pengaturan/akademik');
    } finally {
      setSavingKelas(false);
    }
  };

  const handleAddKelasToJenjang = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newKelasNama.trim().slice(0, FIELD_LIMITS.KELAS_MAX);
    if (!clean) return;
    const currentList = getKelasOptionsForJenjang(kelasModalJenjang, kelasPerJenjang);
    if (
      currentList.some((k) => k.toLowerCase() === clean.toLowerCase()) ||
      currentList.length >= 30
    ) {
      setNewKelasNama('');
      return;
    }
    const nextMap: KelasPerJenjangMap = {
      ...(kelasPerJenjang || {}),
      [kelasModalJenjang]: [...currentList, clean],
    };
    await persistKelasPerJenjang(nextMap);
    setNewKelasNama('');
  };

  const handleRemoveKelasFromJenjang = async (kelasName: string) => {
    const currentList = getKelasOptionsForJenjang(kelasModalJenjang, kelasPerJenjang);
    const filtered = currentList.filter((k) => k !== kelasName);
    if (filtered.length === 0) return;
    const nextMap: KelasPerJenjangMap = {
      ...(kelasPerJenjang || {}),
      [kelasModalJenjang]: filtered,
    };
    await persistKelasPerJenjang(nextMap);
  };

  const handleResetKelasJenjang = async () => {
    const nextMap: KelasPerJenjangMap = {
      ...(kelasPerJenjang || {}),
      [kelasModalJenjang]: [...DEFAULT_KELAS_BY_JENJANG[kelasModalJenjang]],
    };
    await persistKelasPerJenjang(nextMap);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setTxDuplicateNis(null);

    if (!editingSantri && daftarMerahMatch) {
      setFormError(
        `Santri "${daftarMerahMatch.namaLengkap}" (${getSantriNisPesantren(daftarMerahMatch)}) tercatat di Daftar Merah (Dikeluarkan) dan tidak dapat diterima kembali.`
      );
      return;
    }

    const isUsingDevOverride = Boolean(isSuperAdmin && devOverrideEnabled);
    const nisPesantren = form.nisPesantren.trim().toUpperCase().slice(0, FIELD_LIMITS.NIS_MAX);
    const nisSekolahFormal = form.nisSekolahFormal
      .trim()
      .slice(0, FIELD_LIMITS.NIS_SEKOLAH_MAX);
    const namaLengkap = form.namaLengkap.trim();
    const kelasMarhalah = form.kelasMarhalah.trim();
    const alamatRumah = form.alamatRumah.trim().replace(/\s+/g, ' ');
    setAlamatError(false);

    if (!nisPesantren || !FIELD_LIMITS.ID_PATTERN.test(nisPesantren) || nisPesantren.length < 2) {
      setFormStage(1);
      setFormError('NIS Pesantren wajib valid (minimal 2 karakter, huruf/angka/-/_).');
      return;
    }

    if (duplicateNisMatch) {
      setFormStage(1);
      setTxDuplicateNis(nisPesantren);
      setFormError(
        `NIS Pesantren ${nisPesantren} sudah terdaftar atas nama "${duplicateNisMatch.namaLengkap}" pada pondokId "${normalizedActivePondokId}". Penyimpanan diblokir untuk mencegah duplikasi.`
      );
      return;
    }

    if (isUsingDevOverride) {
      if (devOverrideReason.trim().length < 5) {
        setFormStage(1);
        setFormError('Alasan Override Manual Developer wajib diisi (minimal 5 karakter).');
        return;
      }
      if (!devOverrideConfirmed) {
        setFormStage(1);
        setFormError('Centang konfirmasi Override Manual Developer sebelum menyimpan.');
        return;
      }
    }

    if (namaLengkap.length < 2) {
      setFormStage(1);
      setFormError('Nama lengkap santri wajib diisi (minimal 2 karakter).');
      return;
    }
    if (!kelasMarhalah) {
      setFormStage(1);
      setFormError('Pilih atau tulis kelas / marhalah.');
      return;
    }
    if (!alamatRumah || alamatRumah.length < FIELD_LIMITS.ALAMAT_RUMAH_MIN) {
      setFormStage(1);
      setAlamatError(true);
      setFormError(
        `Alamat rumah lengkap wajib diisi (minimal ${FIELD_LIMITS.ALAMAT_RUMAH_MIN} karakter, contoh: Jalan/Dusun, Desa, Kecamatan, Kota/Kab).`
      );
      return;
    }
    if (alamatRumah.length > FIELD_LIMITS.ALAMAT_RUMAH_MAX) {
      setFormStage(1);
      setAlamatError(true);
      setFormError(`Alamat rumah maksimal ${FIELD_LIMITS.ALAMAT_RUMAH_MAX} karakter.`);
      return;
    }

    const rawWali = form.namaWali.trim();
    const rawKontak = form.kontakWali.trim();
    const rawAsrama = form.asrama.trim();

    if (rawWali && rawWali.length < 2) {
      setFormStage(2);
      setFormError('Nama wali minimal 2 karakter atau kosongkan dulu.');
      return;
    }
    if (rawKontak && rawKontak.length < 6) {
      setFormStage(2);
      setFormError('No. WA wali minimal 6 digit atau kosongkan dulu.');
      return;
    }

    const effectiveJenjang: JenjangPendidikan =
      userJenjangAkses === 'Semua' ? form.jenjang : userJenjangAkses;
    const asramaFinal = (rawAsrama || JENJANG_RUBRICS[effectiveJenjang].defaultAsrama).slice(
      0,
      FIELD_LIMITS.ASRAMA_MAX
    );
    const waliFinal = (rawWali || SENTINEL_EMPTY_WALI).slice(0, FIELD_LIMITS.NAMA_MAX);
    const kontakFinal = (rawKontak || SENTINEL_EMPTY_KONTAK).slice(0, FIELD_LIMITS.KONTAK_MAX);

    const targetEmails = computeSharedEmailsForJenjang(
      effectiveJenjang,
      staffList,
      currentUserEmail
    );

    const tanggalMasuk = form.tanggalMasuk.trim();
    if (tanggalMasuk && !/^\d{4}-\d{2}-\d{2}$/.test(tanggalMasuk)) {
      setFormStage(1);
      setFormError('Format Tanggal Masuk tidak valid.');
      return;
    }

    const targetJuzCreate = Math.min(30, Math.max(0, Number(form.targetHafalanJuz) || 0));
    const capaianJuzCreate = Math.min(30, Math.max(0, Number(form.capaianHafalanJuz) || 0));
    const overrideReasonClean = devOverrideReason.trim().slice(0, 300);

    setSaving(true);
    try {
      // Secondary tenant-scoped server check before committing (covers legacy random-ID docs too)
      const shouldVerifyUniqueness = !editingSantri || isUsingDevOverride;
      if (shouldVerifyUniqueness) {
        try {
          const santriCol = collection(db, 'santri');
          const checks =
            normalizedActivePondokId === 'default'
              ? [
                  getDocs(query(santriCol, where('nis', '==', nisPesantren))),
                  getDocs(query(santriCol, where('nisPesantren', '==', nisPesantren))),
                ]
              : [
                  getDocs(
                    query(
                      santriCol,
                      where('pondokId', '==', normalizedActivePondokId),
                      where('nis', '==', nisPesantren)
                    )
                  ),
                  getDocs(
                    query(
                      santriCol,
                      where('pondokId', '==', normalizedActivePondokId),
                      where('nisPesantren', '==', nisPesantren)
                    )
                  ),
                ];
          const [snapByNis, snapByNisPesantren] = await Promise.all(checks);
          const allDocs = [...snapByNis.docs, ...snapByNisPesantren.docs];
          const conflicting = allDocs.find((d) => {
            if (editingSantri && d.id === editingSantri.id) return false;
            const data = d.data() as Partial<Santri>;
            return (data.pondokId || 'default') === normalizedActivePondokId;
          });
          if (conflicting) {
            const conflictingData = conflicting.data() as Partial<Santri>;
            setFormStage(1);
            setTxDuplicateNis(nisPesantren);
            setFormError(
              `NIS Pesantren ${nisPesantren} sudah terdaftar atas nama "${conflictingData.namaLengkap || conflicting.id}" pada pondokId "${normalizedActivePondokId}". Penyimpanan ditolak otomatis.`
            );
            setSaving(false);
            return;
          }
        } catch {
          // If scoped list query is restricted by role RBAC, rely on deterministic transaction check below.
        }
      }

      if (editingSantri) {
        // Preserve existing targetHafalanJuz / capaianHafalanJuz (for academic/mukhafadhoh)
        // by only sending edited fields in tx.update.
        const updateFields = {
          nisSekolahFormal,
          tanggalMasuk,
          alamatRumah: alamatRumah.slice(0, FIELD_LIMITS.ALAMAT_RUMAH_MAX),
          namaLengkap: namaLengkap.slice(0, FIELD_LIMITS.NAMA_MAX),
          namaArab: form.namaArab.trim().slice(0, FIELD_LIMITS.ARAB_NAMA_MAX),
          jenisKelamin: form.jenisKelamin,
          jenjang: effectiveJenjang,
          kelasMarhalah: kelasMarhalah.slice(0, FIELD_LIMITS.KELAS_MAX),
          asrama: asramaFinal,
          namaWali: waliFinal,
          namaWaliArab: form.namaWaliArab.trim().slice(0, FIELD_LIMITS.ARAB_NAMA_MAX),
          kontakWali: kontakFinal,
          sharedWithEmails: targetEmails,
        };
        const updatePayload: Record<string, unknown> = {
          ...updateFields,
          updatedAt: serverTimestamp(),
        };

        // Only send NIS / override fields when Developer explicitly activates override
        // so non-developer updates never violate firestore.rules isSuperAdmin() guards.
        const prevNis = getSantriNisPesantren(editingSantri).trim().toUpperCase();
        const nisChanged =
          isUsingDevOverride &&
          (nisPesantren !== prevNis || nisPesantren !== (editingSantri.nis || '').trim().toUpperCase());
        if (isUsingDevOverride) {
          if (nisChanged) {
            updatePayload.nis = nisPesantren;
            updatePayload.nisPesantren = nisPesantren;
          }
          updatePayload.nisOverride = true;
          updatePayload.nisOverrideReason = overrideReasonClean;
          updatePayload.nisOverrideBy = currentUserUid;
          updatePayload.nisOverrideAt = serverTimestamp();
        }

        await runTransaction(db, async (tx) => {
          const targetRef = doc(db, 'santri', editingSantri.id);
          if (isUsingDevOverride) {
            const detRef = doc(
              db,
              'santri',
              `santri-${sanitizeIdSegment(normalizedActivePondokId)}-${sanitizeIdSegment(nisPesantren)}`
            );
            if (detRef.id !== targetRef.id) {
              const detSnap = await tx.get(detRef);
              if (detSnap.exists()) {
                throw new Error('DUPLICATE_NIS');
              }
            }
          }
          tx.update(targetRef, updatePayload);
        });

        const mergedSantri: Santri = {
          ...editingSantri,
          ...updateFields,
          ...(nisChanged ? { nis: nisPesantren, nisPesantren } : {}),
          ...(isUsingDevOverride
            ? {
                nisOverride: true,
                nisOverrideReason: overrideReasonClean,
                nisOverrideBy: currentUserUid,
              }
            : {}),
        };
        onSantriSaved?.(mergedSantri);
        setSelectedSantriId((prev) => (prev === editingSantri.id ? editingSantri.id : prev));
        setToast({ message: `Data ${namaLengkap} diperbarui permanen.`, tone: 'success' });
      } else {
        const docId = `santri-${sanitizeIdSegment(normalizedActivePondokId)}-${sanitizeIdSegment(nisPesantren)}`;
        const isDikeluarkan = form.status === 'Dikeluarkan';
        const createFields = {
          nis: nisPesantren,
          nisPesantren,
          nisSekolahFormal,
          tanggalMasuk,
          alamatRumah: alamatRumah.slice(0, FIELD_LIMITS.ALAMAT_RUMAH_MAX),
          namaLengkap: namaLengkap.slice(0, FIELD_LIMITS.NAMA_MAX),
          namaArab: form.namaArab.trim().slice(0, FIELD_LIMITS.ARAB_NAMA_MAX),
          jenisKelamin: form.jenisKelamin,
          jenjang: effectiveJenjang,
          kelasMarhalah: kelasMarhalah.slice(0, FIELD_LIMITS.KELAS_MAX),
          asrama: asramaFinal,
          namaWali: waliFinal,
          namaWaliArab: form.namaWaliArab.trim().slice(0, FIELD_LIMITS.ARAB_NAMA_MAX),
          kontakWali: kontakFinal,
          status: form.status,
          daftarMerah: isDikeluarkan,
          alasanDikeluarkan: '',
          tanggalDikeluarkan: '',
          targetHafalanJuz: targetJuzCreate,
          capaianHafalanJuz: capaianJuzCreate,
          pondokId: normalizedActivePondokId,
          sharedWithEmails: targetEmails,
          createdBy: currentUserUid,
        };
        const createPayload: Record<string, unknown> = {
          ...createFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (isUsingDevOverride) {
          createPayload.nisOverride = true;
          createPayload.nisOverrideReason = overrideReasonClean;
          createPayload.nisOverrideBy = currentUserUid;
          createPayload.nisOverrideAt = serverTimestamp();
        }

        await runTransaction(db, async (tx) => {
          const ref = doc(db, 'santri', docId);
          const snap = await tx.get(ref);
          if (snap.exists()) {
            throw new Error('DUPLICATE_NIS');
          }
          tx.set(ref, createPayload);
        });

        onSantriSaved?.({
          id: docId,
          ...createFields,
          ...(isUsingDevOverride
            ? {
                nisOverride: true,
                nisOverrideReason: overrideReasonClean,
                nisOverrideBy: currentUserUid,
              }
            : {}),
        });
        setToast({ message: `Santri ${namaLengkap} berhasil ditambahkan.`, tone: 'success' });
      }
      setEditingSantri(null);
      setIsModalOpen(false);
    } catch (error) {
      if (error instanceof Error && error.message === 'DUPLICATE_NIS') {
        setFormStage(1);
        setTxDuplicateNis(nisPesantren);
        setFormError(
          `NIS Pesantren ${nisPesantren} baru saja terdaftar oleh pengguna lain pada pondokId "${normalizedActivePondokId}". Silakan muat ulang nomor urut otomatis.`
        );
        return;
      }
      handleFirestoreError(
        error,
        editingSantri ? OperationType.UPDATE : OperationType.CREATE,
        editingSantri ? `santri/${editingSantri.id}` : 'santri'
      );
      setFormError('Gagal menyimpan data santri. Periksa kembali isian atau koneksi.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMutation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSantri || !isAdmin) return;
    setMutasiError(null);

    if (mutasiTarget !== 'aktif' && !mutasiTanggal) {
      setMutasiError('Tanggal mutasi wajib diisi.');
      return;
    }
    if (mutasiTarget === 'boyong' && mutasiCatatan.trim().length < 3) {
      setMutasiError('Tuliskan alasan atau keterangan pindah boyong.');
      return;
    }
    if (mutasiTarget === 'dikeluarkan' && !mutasiConfirmStep) {
      setMutasiConfirmStep(true);
      return;
    }

    const nextStatus: StatusSantri =
      mutasiTarget === 'aktif'
        ? mutasiAktifMode
        : mutasiTarget === 'alumni'
          ? 'Alumni'
          : mutasiTarget === 'boyong'
            ? 'Izin Pulang'
            : 'Dikeluarkan';

    const nextDaftarMerah = mutasiTarget === 'dikeluarkan';
    const nextTanggal = mutasiTarget === 'aktif' ? '' : mutasiTanggal;
    const nextAlasan =
      mutasiTarget === 'aktif' ? '' : formatMutationNote(mutasiTarget, mutasiCatatan);

    setMutasiSaving(true);
    try {
      await updateDoc(doc(db, 'santri', selectedSantri.id), {
        status: nextStatus,
        daftarMerah: nextDaftarMerah,
        tanggalDikeluarkan: nextTanggal,
        alasanDikeluarkan: nextAlasan,
        updatedAt: serverTimestamp(),
      });
      setMutasiConfirmStep(false);
      setDrawerTab('profil');
      setToast({
        message: `Status ${selectedSantri.namaLengkap} diubah menjadi ${SANTRI_CATEGORY_META[mutasiTarget].label}. Riwayat akademik tetap tersimpan.`,
        tone: 'success',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `santri/${selectedSantri.id}`);
      setMutasiError('Gagal menyimpan perubahan status.');
    } finally {
      setMutasiSaving(false);
    }
  };

  const handleDelete = async (santri: Santri) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'santri', santri.id));
      setConfirmDeleteId(null);
      if (selectedSantriId === santri.id) {
        setSelectedSantriId(null);
      }
      setToast({ message: `Data ${santri.namaLengkap} dihapus.`, tone: 'success' });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `santri/${santri.id}`);
    }
  };

  const handleExportCSV = () => {
    downloadCSV(
      'database-santri-maktab.csv',
      [
        'NIS Pesantren',
        'NIS Sekolah Formal',
        'Nama Lengkap',
        'Putra/Putri',
        'Jenjang',
        'Kelas / Marhalah',
        'Asrama',
        'Nama Wali',
        'Kontak Wali',
        'Status',
        'Tanggal Masuk',
        'Alamat Rumah Lengkap',
      ],
      filteredSantri.map((s) => [
        getSantriNisPesantren(s),
        getSantriNisSekolahFormal(s) || '-',
        s.namaLengkap,
        s.jenisKelamin,
        s.jenjang || 'Madin',
        s.kelasMarhalah,
        s.asrama,
        isSentinelWali(s.namaWali) ? '' : s.namaWali,
        isSentinelKontak(s.kontakWali) ? '' : s.kontakWali,
        SANTRI_CATEGORY_META[getSantriCategory(s)].label,
        s.tanggalMasuk || '',
        s.alamatRumah || '',
      ])
    );
  };

  const detailLaporan = useMemo(() => {
    if (!selectedSantri) return [];
    return laporanList.filter((l) => l.santriId === selectedSantri.id);
  }, [selectedSantri, laporanList]);

  const detailAbsensi = useMemo(() => {
    if (!selectedSantri) return [];
    return absensiList.filter((a) => a.santriId === selectedSantri.id).slice(0, 8);
  }, [selectedSantri, absensiList]);

  const statusTabs: Array<{ id: StatusTabFilter; label: string }> = [
    { id: 'aktif', label: 'Aktif' },
    { id: 'alumni', label: 'Lulus / Alumni' },
    { id: 'boyong', label: 'Boyong' },
    { id: 'dikeluarkan', label: 'Dikeluarkan' },
    { id: 'semua', label: 'Semua' },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            {isAdmin ? 'Database Santri' : 'Daftar Santri'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {statusCounts.aktif} aktif · {statusCounts.alumni} alumni · {statusCounts.boyong} boyong · {statusCounts.dikeluarkan} dikeluarkan
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setIsKelasModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              Kelola Kelas
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setBatchUploadOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Batch Upload
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredSantri.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh CSV
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Santri
            </button>
          )}
        </div>
      </div>

      {/* Status Quick Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {statusTabs.map((tab) => {
          const active = statusTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`tabular-nums ${
                  active ? 'text-teal-100' : 'text-slate-400'
                }`}
              >
                {statusCounts[tab.id]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact Search & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col md:flex-row md:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama, NIS Pesantren / Sekolah Formal, kelas, atau wali..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {userJenjangAkses === 'Semua' && (
            <select
              value={jenjangFilter}
              onChange={(e) => {
                setJenjangFilter(e.target.value);
                setKelasFilter('Semua');
              }}
              aria-label="Filter Jenjang"
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            >
              <option value="Semua">Semua Jenjang</option>
              {JENJANG_LIST.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
          )}
          <select
            value={kelasFilter}
            onChange={(e) => setKelasFilter(e.target.value)}
            aria-label="Filter Kelas"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 max-w-[190px]"
          >
            {kelasOptions.map((k) => (
              <option key={k} value={k}>
                {k === 'Semua' ? 'Semua Kelas' : k}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Notice for Daftar Merah tab */}
      {statusTab === 'dikeluarkan' && (
        <div className="bg-red-50/70 border border-red-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-red-900">
          <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Santri berstatus <strong>Dikeluarkan</strong> tercatat di Daftar Merah dan diblokir bila didaftarkan ulang. Seluruh riwayat nilai tetap tersimpan.
          </p>
        </div>
      )}

      {/* Core Data Table (5 columns only) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredSantri.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              {scopedSantri.length === 0
                ? 'Belum ada data santri terdaftar'
                : 'Tidak ada santri pada filter ini'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {isAdmin
                ? 'Tambahkan santri baru atau pilih tab status lain untuk melihat data santri.'
                : 'Belum ada data santri yang diinput oleh Admin / TU pada jenjang ini.'}
            </p>
            {isAdmin && scopedSantri.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Santri Pertama
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile List */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredSantri.map((s) => {
                const category = getSantriCategory(s);
                const meta = SANTRI_CATEGORY_META[category];
                return (
                  <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium text-sm text-slate-900 truncate">
                        {s.namaLengkap}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        <span className="font-mono tabular-nums text-slate-700">
                          {getSantriNisPesantren(s)}
                        </span>{' '}
                        · {s.jenjang || 'Madin'} / {s.kelasMarhalah}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate font-mono tabular-nums">
                        Sekolah: {getSantriNisSekolahFormal(s) || '-'}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        Alamat: {s.alamatRumah || 'Belum diisi'}
                      </p>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full border ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openDetailDrawer(s)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Detail / Edit
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-5">Nama Lengkap</th>
                    <th className="py-3 px-4">NIS Pesantren</th>
                    <th className="py-3 px-4">Jenjang / Kelas</th>
                    <th className="py-3 px-4">Alamat Rumah</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredSantri.map((s) => {
                    const category = getSantriCategory(s);
                    const meta = SANTRI_CATEGORY_META[category];
                    const nisPesantrenVal = getSantriNisPesantren(s);
                    const nisSekolahVal = getSantriNisSekolahFormal(s);
                    return (
                      <tr
                        key={s.id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900">
                            {s.namaLengkap}
                          </div>
                          {s.namaArab && (
                            <div
                              dir="rtl"
                              lang="ar"
                              className="font-arabic text-sm text-slate-500 text-right max-w-[240px]"
                            >
                              {s.namaArab}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums text-xs text-slate-700">
                            {nisPesantrenVal}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
                            Sekolah: {nisSekolahVal || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          <span>{s.jenjang || 'Madin'}</span>
                          <span className="text-slate-300 mx-1.5">/</span>
                          <span>{s.kelasMarhalah}</span>
                        </td>
                        <td className="py-3 px-4 max-w-[220px]">
                          {s.alamatRumah ? (
                            <span
                              title={s.alamatRumah}
                              className="block truncate text-xs text-slate-700"
                            >
                              {s.alamatRumah}
                            </span>
                          ) : (
                            <span className="text-xs text-amber-600 italic">
                              Belum diisi
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openDetailDrawer(s)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
                          >
                            Detail / Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Detail & Mutasi Status Drawer */}
      {selectedSantri && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail Santri"
          className="fixed inset-0 z-40 bg-slate-950/30 flex justify-end"
          onClick={() => setSelectedSantriId(null)}
        >
          <div
            className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900 truncate">
                    {selectedSantri.namaLengkap}
                  </h2>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full border shrink-0 ${
                      SANTRI_CATEGORY_META[getSantriCategory(selectedSantri)].badgeClass
                    }`}
                  >
                    {SANTRI_CATEGORY_META[getSantriCategory(selectedSantri)].label}
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {getSantriNisPesantren(selectedSantri)} · {selectedSantri.jenjang || 'Madin'} / {selectedSantri.kelasMarhalah}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSantriId(null)}
                aria-label="Tutup detail santri"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Drawer Tabs */}
            <div className="px-6 border-b border-slate-200 flex items-center gap-5 text-xs font-medium">
              {(
                [
                  { id: 'profil', label: 'Profil' },
                  ...(isAdmin ? [{ id: 'mutasi' as DrawerTab, label: 'Mutasi Status' }] : []),
                  { id: 'riwayat', label: `Riwayat Belajar (${detailLaporan.length})` },
                ] as Array<{ id: DrawerTab; label: string }>
              ).map((tab) => {
                const active = drawerTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setDrawerTab(tab.id);
                      setMutasiConfirmStep(false);
                      setMutasiError(null);
                    }}
                    className={`py-3 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'border-teal-700 text-teal-800'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {drawerTab === 'profil' && (
                <>
                  {selectedSantri.namaArab && (
                    <p
                      dir="rtl"
                      lang="ar"
                      className="font-arabic text-xl text-slate-800 text-right pb-3 border-b border-slate-100"
                    >
                      {selectedSantri.namaArab}
                    </p>
                  )}

                  {getSantriCategory(selectedSantri) !== 'aktif' && (
                    <div
                      className={`border rounded-lg p-3.5 text-xs space-y-1 ${
                        getSantriCategory(selectedSantri) === 'dikeluarkan'
                          ? 'bg-red-50/70 border-red-200 text-red-900'
                          : getSantriCategory(selectedSantri) === 'boyong'
                            ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                            : 'bg-sky-50/70 border-sky-200 text-sky-900'
                      }`}
                    >
                      <p className="font-semibold">
                        Status: {SANTRI_CATEGORY_META[getSantriCategory(selectedSantri)].label}
                      </p>
                      {selectedSantri.tanggalDikeluarkan && (
                        <p>
                          Tanggal: {formatTanggalIndonesia(selectedSantri.tanggalDikeluarkan)}
                        </p>
                      )}
                      {parseMutationNote(selectedSantri.alasanDikeluarkan) && (
                        <p>
                          Catatan: {parseMutationNote(selectedSantri.alasanDikeluarkan)}
                        </p>
                      )}
                    </div>
                  )}

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">NIS Pesantren</dt>
                      <dd className="font-mono text-xs font-medium text-slate-900 mt-1 tabular-nums">
                        {getSantriNisPesantren(selectedSantri)}
                        {selectedSantri.nisOverride && (
                          <span className="mt-1 block rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-sans font-normal text-amber-800">
                            Override manual Developer
                            {selectedSantri.nisOverrideReason
                              ? `: ${selectedSantri.nisOverrideReason}`
                              : ''}
                            {selectedSantri.nisOverrideAt &&
                            typeof selectedSantri.nisOverrideAt.toDate === 'function'
                              ? ` (${selectedSantri.nisOverrideAt
                                  .toDate()
                                  .toLocaleDateString('id-ID')})`
                              : ''}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">NIS Sekolah Formal</dt>
                      <dd className="font-mono text-xs text-slate-700 mt-1 tabular-nums">
                        {getSantriNisSekolahFormal(selectedSantri) || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Jenjang / Kelas</dt>
                      <dd className="font-medium text-slate-900 mt-0.5">
                        {selectedSantri.jenjang || 'Madin'} / {selectedSantri.kelasMarhalah}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Tanggal Masuk / Bergabung</dt>
                      <dd className="font-medium text-slate-900 mt-0.5">
                        {selectedSantri.tanggalMasuk ? (
                          <>
                            <span>{formatTanggalIndonesia(selectedSantri.tanggalMasuk)}</span>
                            {formatLamaMondok(selectedSantri.tanggalMasuk, selectedSantri.tanggalDikeluarkan) && (
                              <span className="block text-[11px] font-normal text-slate-500">
                                Lama mondok: {formatLamaMondok(selectedSantri.tanggalMasuk, selectedSantri.tanggalDikeluarkan)}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400 font-normal">-</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Kategori / Jenis</dt>
                      <dd className="font-medium text-slate-900 mt-0.5">
                        {selectedSantri.jenisKelamin} · {getSantriSubLabel(selectedSantri.status)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Asrama / Kamar</dt>
                      <dd className="font-medium text-slate-900 mt-0.5">
                        {selectedSantri.asrama || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Tenant (pondokId)</dt>
                      <dd className="font-mono text-xs text-slate-700 mt-1">
                        {selectedSantri.pondokId || activePondokId}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Nama Wali</dt>
                      <dd className="font-medium text-slate-900 mt-0.5">
                        {isSentinelWali(selectedSantri.namaWali)
                          ? 'Belum diisi'
                          : selectedSantri.namaWali}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">No. WA Wali</dt>
                      <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                        {isSentinelKontak(selectedSantri.kontakWali)
                          ? 'Belum diisi'
                          : selectedSantri.kontakWali}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs text-slate-500">Alamat Rumah Lengkap</dt>
                      <dd className="text-sm text-slate-900 mt-0.5 leading-relaxed">
                        {selectedSantri.alamatRumah ? (
                          selectedSantri.alamatRumah
                        ) : (
                          <span className="text-xs text-amber-700 italic">
                            Belum diisi — silakan lengkapi melalui Edit Data Santri.
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>

                  {isAdmin && (
                    <div className="pt-5 border-t border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(selectedSantri)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit Data Santri
                        </button>
                        <button
                          type="button"
                          onClick={() => setDrawerTab('mutasi')}
                          className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                        >
                          Mutasi Status
                        </button>
                      </div>

                      <div className="pt-3 border-t border-slate-100">
                        {confirmDeleteId === selectedSantri.id ? (
                          <div className="bg-red-50 border border-red-200 rounded-lg p-3 space-y-2.5 text-xs">
                            <p className="text-red-900">
                              Hapus permanen data <strong>{selectedSantri.namaLengkap}</strong>? Untuk lulus/boyong/dikeluarkan, gunakan tab <strong>Mutasi Status</strong> agar riwayat tetap tersimpan.
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDelete(selectedSantri)}
                                className="px-3 py-1.5 font-medium text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                              >
                                Ya, Hapus Permanen
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 rounded-md cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(selectedSantri.id)}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus permanen entri salah input
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {drawerTab === 'mutasi' && isAdmin && (
                <form onSubmit={handleSaveMutation} className="space-y-4">
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                    Perubahan status dilakukan dengan <strong>update / merge</strong> dokumen santri. Seluruh riwayat nilai, mukhafadhoh, akhlak, dan syahadah tetap tersimpan dan tidak dihapus.
                  </div>

                  {mutasiError && (
                    <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {mutasiError}
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-700">
                      Pilih Status Tujuan
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['aktif', 'alumni', 'boyong', 'dikeluarkan'] as SantriStatusCategory[]).map(
                        (cat) => {
                          const selected = mutasiTarget === cat;
                          const meta = SANTRI_CATEGORY_META[cat];
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => {
                                setMutasiTarget(cat);
                                setMutasiConfirmStep(false);
                                setMutasiError(null);
                              }}
                              className={`text-left p-3 rounded-lg border text-xs transition-colors cursor-pointer ${
                                selected
                                  ? `${meta.badgeClass} font-semibold`
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {meta.label}
                            </button>
                          );
                        }
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {SANTRI_CATEGORY_META[mutasiTarget].description}
                    </p>
                  </div>

                  {mutasiTarget === 'aktif' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mode Mukim
                      </label>
                      <select
                        value={mutasiAktifMode}
                        onChange={(e) =>
                          setMutasiAktifMode(e.target.value as 'Menetap' | 'Kalong')
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="Menetap">Aktif — Mukim (Menetap)</option>
                        <option value="Kalong">Aktif — Kalong (Pulang Pergi)</option>
                      </select>
                    </div>
                  )}

                  {mutasiTarget !== 'aktif' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {mutasiTarget === 'alumni'
                            ? 'Tanggal / Tahun Lulus'
                            : mutasiTarget === 'boyong'
                              ? 'Tanggal Boyong'
                              : 'Tanggal Dikeluarkan'}
                        </label>
                        <input
                          type="date"
                          required
                          value={mutasiTanggal}
                          onChange={(e) => {
                            setMutasiTanggal(e.target.value);
                            setMutasiConfirmStep(false);
                          }}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {mutasiTarget === 'alumni'
                            ? 'Catatan Kelulusan (Opsional)'
                            : mutasiTarget === 'boyong'
                              ? 'Alasan / Keterangan Pindah (Wajib)'
                              : 'Alasan Dikeluarkan'}
                        </label>
                        <textarea
                          rows={3}
                          maxLength={FIELD_LIMITS.ALASAN_KELUAR_MAX - 10}
                          required={mutasiTarget === 'boyong'}
                          value={mutasiCatatan}
                          onChange={(e) => {
                            setMutasiCatatan(e.target.value);
                            setMutasiConfirmStep(false);
                          }}
                          placeholder={
                            mutasiTarget === 'alumni'
                              ? 'Contoh: Khotam Madin Wustho angkatan 2026...'
                              : mutasiTarget === 'boyong'
                                ? 'Contoh: Pindah domisili bersama orang tua...'
                                : 'Catatan keputusan pengasuh...'
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                    </>
                  )}

                  {mutasiTarget === 'dikeluarkan' && mutasiConfirmStep && (
                    <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-xs text-red-900 space-y-1">
                      <p className="font-semibold">
                        Konfirmasi Pengeluaran Santri
                      </p>
                      <p>
                        Santri <strong>{selectedSantri.namaLengkap}</strong> akan dipindahkan ke status <strong>Dikeluarkan (Daftar Merah)</strong>. Data akademik tetap tersimpan. Klik tombol konfirmasi di bawah untuk melanjutkan.
                      </p>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                      {mutasiSaving && (
                        <IslamicLoadingState
                          variant="inline"
                          label="Menyimpan mutasi..."
                          className="mr-auto"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMutasiConfirmStep(false);
                          setDrawerTab('profil');
                        }}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={mutasiSaving}
                      className={`px-4 py-2 text-xs font-medium text-white disabled:opacity-60 rounded-lg cursor-pointer ${
                        mutasiTarget === 'dikeluarkan'
                          ? 'bg-red-700 hover:bg-red-800'
                          : 'bg-teal-700 hover:bg-teal-800'
                      }`}
                    >
                      {mutasiSaving
                        ? 'Menyimpan...'
                        : mutasiTarget === 'dikeluarkan' && mutasiConfirmStep
                          ? 'Konfirmasi Keluarkan'
                          : 'Simpan Perubahan Status'}
                    </button>
                  </div>
                </form>
              )}

              {drawerTab === 'riwayat' && (
                <div className="space-y-6">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Laporan Pembelajaran ({detailLaporan.length})
                      </h3>
                      {getSantriCategory(selectedSantri) !== 'dikeluarkan' && (
                        <button
                          type="button"
                          onClick={() => {
                            const id = selectedSantri.id;
                            setSelectedSantriId(null);
                            onAddLaporanForSantri(id);
                          }}
                          className="text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                        >
                          + Input Nilai
                        </button>
                      )}
                    </div>

                    {detailLaporan.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Belum ada laporan akademik tercatat untuk santri ini.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                        {detailLaporan.map((lap) => (
                          <div key={lap.id} className="p-3.5 space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-900">
                                {lap.periode} · {lap.kitabMateri}
                              </span>
                              <span className="font-medium text-teal-700">
                                {lap.predikat}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500">
                              {lap.hafalanSuratTerakhir} · {lap.jenisPeriode}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Presensi Terkini
                    </h3>
                    {detailAbsensi.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Belum ada catatan absensi.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                        {detailAbsensi.map((a) => (
                          <div
                            key={a.id}
                            className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                          >
                            <span className="text-slate-600 tabular-nums">
                              {formatTanggalIndonesia(a.tanggal)} · {a.sesi}
                            </span>
                            <span className="font-medium text-slate-900">{a.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2-Stage Create / Edit Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingSantri ? 'Edit Data Santri' : 'Tambah Santri'}
          className="fixed inset-0 z-50 bg-slate-950/35 flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {editingSantri ? 'Edit Data Santri' : 'Tambah Santri Baru'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Isi bagian inti terlebih dahulu; data pelengkap boleh menyusul.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Tutup form santri"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 2-Stage Selector */}
            <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setFormStage(1)}
                className={`py-2 px-3 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                  formStage === 1
                    ? 'bg-white text-teal-800 border-teal-200'
                    : 'bg-transparent text-slate-600 border-transparent hover:bg-white/60'
                }`}
              >
                1. Data Inti (Wajib)
              </button>
              <button
                type="button"
                onClick={() => setFormStage(2)}
                className={`py-2 px-3 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                  formStage === 2
                    ? 'bg-white text-teal-800 border-teal-200'
                    : 'bg-transparent text-slate-600 border-transparent hover:bg-white/60'
                }`}
              >
                2. Data Pelengkap (Opsional)
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {formError && (
                  <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                    {formError}
                  </div>
                )}

                {daftarMerahMatch && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2.5 text-xs text-red-900">
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <p>
                      <strong>Peringatan Daftar Merah:</strong> Data cocok dengan santri yang pernah dikeluarkan ({daftarMerahMatch.namaLengkap} · {getSantriNisPesantren(daftarMerahMatch)}).
                    </p>
                  </div>
                )}

                {formStage === 1 ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nama Lengkap *
                        </label>
                        <input
                          type="text"
                          required
                          value={form.namaLengkap}
                          onChange={(e) => setForm({ ...form, namaLengkap: e.target.value })}
                          placeholder="Nama sesuai akta"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nama Arab (Opsional)
                        </label>
                        <input
                          type="text"
                          dir="rtl"
                          lang="ar"
                          maxLength={FIELD_LIMITS.ARAB_NAMA_MAX}
                          value={form.namaArab}
                          onChange={(e) => setForm({ ...form, namaArab: e.target.value })}
                          placeholder="أحمد زيدان"
                          className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                    </div>

                    <div
                      className={`rounded-xl border p-3.5 space-y-3 ${
                        isNisRedState
                          ? 'border-red-300 bg-red-50/60'
                          : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Lock className={`w-3.5 h-3.5 ${isNisRedState ? 'text-red-600' : 'text-slate-500'}`} />
                          <span className={`text-xs font-medium ${isNisRedState ? 'text-red-900' : 'text-slate-800'}`}>
                            Generator NIS Pesantren (Otomatis: {PONDOK_CODE} + DDMMYYYY + NNNN)
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border ${
                            isNisRedState
                              ? 'border-red-300 bg-red-100 text-red-800'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {parsedNisPreview
                            ? `Urutan otomatis: #${parsedNisPreview.seqStr}`
                            : editingSantri
                            ? 'Format khusus'
                            : `Urutan berikut: #${String(nextAutoNisSeq).padStart(4, '0')}`}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className={`block text-xs font-medium mb-1 ${isNisRedState ? 'text-red-800' : 'text-slate-700'}`}>
                            Setting Tanggal / Tanggal Masuk
                          </label>
                          <input
                            type="date"
                            value={form.tanggalMasuk}
                            onChange={(e) => {
                              const val = e.target.value;
                              const effectiveDate = val || getTodayISO();
                              setNisnDate(effectiveDate);
                              setTxDuplicateNis(null);
                              if (!editingSantri && !devOverrideEnabled) {
                                setForm({
                                  ...form,
                                  tanggalMasuk: val,
                                  nisPesantren: computeAutoNisForDate(effectiveDate),
                                });
                              } else {
                                setForm({ ...form, tanggalMasuk: val });
                              }
                            }}
                            className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                          />
                          <p className="text-[11px] text-slate-500 mt-1">
                            Bebas pilih tanggal lampau (backdate); otomatis menyusun DDMMYYYY pada NIS.
                          </p>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className={`block text-xs font-medium ${isNisRedState ? 'text-red-800' : 'text-slate-700'}`}>
                              NIS Pesantren (Madin / TPQ) *
                            </label>
                            {!editingSantri && !devOverrideEnabled && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTxDuplicateNis(null);
                                  setForm({
                                    ...form,
                                    nisPesantren: computeAutoNisForDate(
                                      form.tanggalMasuk || nisnDate || getTodayISO()
                                    ),
                                  });
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Segarkan Urutan
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            required
                            readOnly={!(isSuperAdmin && devOverrideEnabled)}
                            value={form.nisPesantren}
                            onChange={(e) => {
                              if (!(isSuperAdmin && devOverrideEnabled)) return;
                              setTxDuplicateNis(null);
                              setForm({
                                ...form,
                                nisPesantren: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                              });
                            }}
                            placeholder="PPMT010120270001"
                            className={`w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border focus:outline-none ${
                              isNisRedState
                                ? 'border-red-400 bg-red-50 text-red-900 ring-1 ring-red-300'
                                : isSuperAdmin && devOverrideEnabled
                                ? 'border-amber-400 bg-white text-slate-900 focus:ring-2 focus:ring-amber-500/20'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          />
                          {isNisRedState ? (
                            <p className="mt-1 flex items-start gap-1 text-[11px] font-medium text-red-700">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>
                                {duplicateNisMatch
                                  ? `Duplikat! NIS sudah terdaftar atas nama "${duplicateNisMatch.namaLengkap}". Penyimpanan diblokir.`
                                  : `Duplikat! NIS ${txDuplicateNis} sudah terdaftar di pondokId "${normalizedActivePondokId}". Penyimpanan diblokir.`}
                              </span>
                            </p>
                          ) : parsedNisPreview ? (
                            <p className="mt-1 text-[11px] text-slate-500 font-mono">
                              {parsedNisPreview.prefix} · {parsedNisPreview.datePart.slice(0, 2)}/
                              {parsedNisPreview.datePart.slice(2, 4)}/{parsedNisPreview.datePart.slice(4, 8)} · #{parsedNisPreview.seqStr}
                            </p>
                          ) : (
                            <p className="mt-1 text-[11px] text-amber-700">
                              Format di luar pola standar {PONDOK_CODE}DDMMYYYYNNNN.
                            </p>
                          )}
                        </div>
                      </div>

                      {isSuperAdmin && (
                        <div className="pt-2.5 border-t border-slate-200/80 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-amber-800">
                              Override Manual (Khusus Developer)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const next = !devOverrideEnabled;
                                setDevOverrideEnabled(next);
                                setTxDuplicateNis(null);
                                if (!next) {
                                  setDevOverrideReason('');
                                  setDevOverrideConfirmed(false);
                                  if (editingSantri) {
                                    setForm({
                                      ...form,
                                      nisPesantren: getSantriNisPesantren(editingSantri),
                                    });
                                  } else {
                                    setForm({
                                      ...form,
                                      nisPesantren: computeAutoNisForDate(
                                        form.tanggalMasuk || nisnDate || getTodayISO()
                                      ),
                                    });
                                  }
                                }
                              }}
                              className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                                devOverrideEnabled
                                  ? 'border-amber-400 bg-amber-100 text-amber-900'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {devOverrideEnabled ? 'Kembali ke Otomatis' : 'Aktifkan Override'}
                            </button>
                          </div>

                          {devOverrideEnabled && (
                            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                              <div>
                                <label className="block text-[11px] font-medium text-amber-900 mb-1">
                                  Alasan Override Manual (tersimpan di audit) *
                                </label>
                                <textarea
                                  rows={2}
                                  maxLength={300}
                                  value={devOverrideReason}
                                  onChange={(e) => setDevOverrideReason(e.target.value)}
                                  placeholder="Contoh: Penyesuaian urutan migrasi buku induk lama."
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                                />
                              </div>
                              <label className="flex items-start gap-2 text-[11px] text-amber-900 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={devOverrideConfirmed}
                                  onChange={(e) => setDevOverrideConfirmed(e.target.checked)}
                                  className="mt-0.5 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                                />
                                <span>
                                  Saya mengonfirmasi perubahan manual NIS Pesantren ini sebagai Developer dan bertanggung jawab atas catatan auditnya.
                                </span>
                              </label>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          pondokId (Tenant)
                        </label>
                        <input
                          type="text"
                          readOnly
                          disabled
                          value={editingSantri?.pondokId || normalizedActivePondokId}
                          className="w-full px-3 py-2 text-sm font-mono bg-slate-50 text-slate-500 border border-slate-200 rounded-lg cursor-not-allowed"
                        />
                      </div>

                      {!editingSantri ? (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Status Awal *
                          </label>
                          <select
                            value={form.status}
                            onChange={(e) =>
                              setForm({ ...form, status: e.target.value as StatusSantri })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                          >
                            <option value="Menetap">Aktif — Mukim (Menetap)</option>
                            <option value="Kalong">Aktif — Kalong (Pulang Pergi)</option>
                          </select>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Status Saat Ini
                          </label>
                          <div className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-600 flex items-center justify-between">
                            <span>
                              {SANTRI_CATEGORY_META[getSantriCategory(editingSantri)].label}
                            </span>
                            <span className="text-[11px] text-slate-400">Ubah via Mutasi</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Jenjang *
                        </label>
                        <SearchableSelect
                          disabled={userJenjangAkses !== 'Semua'}
                          value={form.jenjang}
                          searchPlaceholder="Cari jenjang..."
                          options={JENJANG_LIST.map((j) => ({
                            value: j,
                            label: j === 'TPQ' ? "TPQ & Qur'an" : j,
                          }))}
                          onChange={(val) => {
                            const nextJ = val as JenjangPendidikan;
                            const nextKelas =
                              getKelasOptionsForJenjang(nextJ, kelasPerJenjang)[0] ||
                              JENJANG_RUBRICS[nextJ].defaultKelas;
                            setForm({
                              ...form,
                              jenjang: nextJ,
                              kelasMarhalah: nextKelas,
                            });
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Kelas / Marhalah *
                        </label>
                        <SearchableSelect
                          value={form.kelasMarhalah}
                          allowCustom
                          searchPlaceholder="Cari atau ketik kelas..."
                          options={formKelasOptions.map((k) => ({
                            value: k,
                            label: k,
                          }))}
                          onChange={(val) => setForm({ ...form, kelasMarhalah: val })}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Putra / Putri
                      </label>
                      <select
                        value={form.jenisKelamin}
                        onChange={(e) =>
                          setForm({ ...form, jenisKelamin: e.target.value as JenisKelamin })
                        }
                        className="w-full sm:w-1/2 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                      >
                        <option value="Putra">Putra</option>
                        <option value="Putri">Putri</option>
                      </select>
                    </div>

                    <div>
                      <label className={`block text-xs font-medium mb-1 ${alamatError ? 'text-red-700' : 'text-slate-700'}`}>
                        Alamat Rumah Lengkap *
                      </label>
                      <textarea
                        rows={2}
                        required
                        maxLength={FIELD_LIMITS.ALAMAT_RUMAH_MAX}
                        value={form.alamatRumah}
                        onChange={(e) => {
                          setAlamatError(false);
                          setForm({ ...form, alamatRumah: e.target.value });
                        }}
                        placeholder="Jalan / Dusun, RT/RW, Desa/Kelurahan, Kecamatan, Kota/Kabupaten"
                        className={`w-full px-3 py-2 text-sm rounded-lg border focus:outline-none focus:ring-2 ${
                          alamatError
                            ? 'border-red-400 bg-red-50 text-red-900 focus:ring-red-400/20 focus:border-red-500'
                            : 'border-slate-200 bg-white focus:ring-teal-700/20 focus:border-teal-700'
                        }`}
                      />
                      <p className={`text-[11px] mt-1 ${alamatError ? 'text-red-600 font-medium' : 'text-slate-500'}`}>
                        {alamatError
                          ? `Wajib diisi minimal ${FIELD_LIMITS.ALAMAT_RUMAH_MIN} karakter sebelum menyimpan.`
                          : `Wajib diisi (${form.alamatRumah.trim().length}/${FIELD_LIMITS.ALAMAT_RUMAH_MAX} karakter).`}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nama Wali
                        </label>
                        <input
                          type="text"
                          value={form.namaWali}
                          onChange={(e) => setForm({ ...form, namaWali: e.target.value })}
                          placeholder="Boleh diisi menyusul"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          No. WA Wali
                        </label>
                        <input
                          type="text"
                          value={form.kontakWali}
                          onChange={(e) => setForm({ ...form, kontakWali: e.target.value })}
                          placeholder="08xxxxxxxxxx"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nama Wali (Arab — Opsional)
                        </label>
                        <input
                          type="text"
                          dir="rtl"
                          lang="ar"
                          maxLength={FIELD_LIMITS.ARAB_NAMA_MAX}
                          value={form.namaWaliArab}
                          onChange={(e) => setForm({ ...form, namaWaliArab: e.target.value })}
                          placeholder="السيد عبد الله"
                          className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Asrama / Kamar
                        </label>
                        <input
                          type="text"
                          value={form.asrama}
                          onChange={(e) => setForm({ ...form, asrama: e.target.value })}
                          placeholder={JENJANG_RUBRICS[form.jenjang].defaultAsrama}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        NIS Sekolah Formal (Opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.NIS_SEKOLAH_MAX}
                        value={form.nisSekolahFormal}
                        onChange={(e) =>
                          setForm({ ...form, nisSekolahFormal: e.target.value })
                        }
                        placeholder="Boleh kosong dulu — teks/angka bebas saat sudah diterima"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        Terpisah dari NIS Pesantren. Dapat dilengkapi kapan saja tanpa menghambat penyimpanan data.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Sticky Footer */}
              <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                {saving ? (
                  <IslamicLoadingState variant="inline" label="Menyimpan data santri..." />
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                )}
                <div className="flex items-center gap-2">
                  {formStage === 1 && (
                    <button
                      type="button"
                      onClick={() => setFormStage(2)}
                      className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      Data Pelengkap
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving || Boolean(daftarMerahMatch) || isNisRedState}
                    className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Data'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Kelola Kelas per Jenjang Modal */}
      {isKelasModalOpen && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/35 flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Kelola Kelas per Jenjang
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sesuaikan pilihan kelas / marhalah untuk Madin, TPQ, dan Sekolah.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsKelasModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {JENJANG_LIST.map((j) => (
                  <button
                    key={j}
                    type="button"
                    onClick={() => setKelasModalJenjang(j)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      kelasModalJenjang === j
                        ? 'bg-white text-slate-900 border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {j}
                  </button>
                ))}
              </div>

              <form onSubmit={handleAddKelasToJenjang} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.KELAS_MAX}
                  value={newKelasNama}
                  onChange={(e) => setNewKelasNama(e.target.value)}
                  placeholder={`Tambah kelas baru (${kelasModalJenjang})...`}
                  className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <button
                  type="submit"
                  disabled={savingKelas || !newKelasNama.trim()}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {savingKelas ? '...' : 'Tambah'}
                </button>
              </form>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {getKelasOptionsForJenjang(kelasModalJenjang, kelasPerJenjang).map(
                  (kelasName) => (
                    <div
                      key={kelasName}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="text-slate-800">{kelasName}</span>
                      <button
                        type="button"
                        disabled={savingKelas}
                        onClick={() => handleRemoveKelasFromJenjang(kelasName)}
                        aria-label={`Hapus kelas ${kelasName}`}
                        className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={savingKelas}
                  onClick={handleResetKelasJenjang}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Default
                </button>
                <button
                  type="button"
                  onClick={() => setIsKelasModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isAdmin && (
        <BatchUploadModal
          open={batchUploadOpen}
          onClose={() => setBatchUploadOpen(false)}
          spec={SANTRI_TEMPLATE_SPEC}
          activePondokId={activePondokId}
          onValidateRows={(rawRows) =>
            validateSantriBatch({
              rawRows,
              existingSantri: santriList,
              staffList,
              activePondokId,
              currentUserUid,
              currentUserEmail,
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
