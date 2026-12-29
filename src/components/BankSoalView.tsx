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
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  LayoutTemplate,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BatchUploadModal } from './BatchUploadModal';
import { BANK_SOAL_TEMPLATE_SPEC, validateBankSoalBatch } from '../lib/batchImport';
import { resolveLogoUrl } from '../lib/branding';
import {
  BUILT_IN_TEMPLATE_PRESETS,
  computeTemplateTotals,
  generateButirFromTemplate,
  validateSoalAgainstTemplate,
} from '../lib/bankSoalPresets';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatTanggalIndonesia, generateDocId, getTodayISO } from '../lib/format';
import {
  BahasaDokumen,
  BankSoal,
  ButirSoal,
  DEFAULT_FAVICON_URL,
  DEFAULT_NAMA_PONDOK,
  DEFAULT_SEMESTER,
  DEFAULT_TAHUN_AJARAN,
  DirosahItem,
  IdentitasPondok,
  JenisUjianSoal,
  JenjangAkses,
  JenjangPendidikan,
  PengaturanAkademikConfig,
  SemesterAktif,
  StatusBankSoal,
  TemplateSoal,
  TemplateSoalSection,
  TipeSoal,
} from '../types/pesantren';

interface BankSoalViewProps {
  bankSoalList: BankSoal[];
  templateSoalList: TemplateSoal[];
  dirosahList: DirosahItem[];
  identitas: IdentitasPondok;
  akademikConfig?: PengaturanAkademikConfig;
  activeScope: JenjangPendidikan;
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  userJenjangAkses: JenjangAkses;
}

const JENIS_UJIAN_OPTIONS: JenisUjianSoal[] = ['UAS', 'UTS', 'Taftisan', 'Harian', 'Custom'];

const STATUS_BADGE: Record<StatusBankSoal, string> = {
  Draft: 'bg-amber-50 text-amber-900 border-amber-200',
  'Siap Cetak': 'bg-sky-50 text-sky-900 border-sky-200',
  Final: 'bg-emerald-50 text-emerald-900 border-emerald-200',
};

function toArabicDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

function makeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
}

export const BankSoalView: React.FC<BankSoalViewProps> = ({
  bankSoalList,
  templateSoalList,
  dirosahList,
  identitas,
  akademikConfig,
  activeScope,
  activePondokId,
  currentUserUid,
  isAdmin,
  isSuperAdmin = false,
  userJenjangAkses,
}) => {
  const [activeTab, setActiveTab] = useState<'soal' | 'template'>('soal');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | StatusBankSoal>('Semua');
  const [jenjangFilter, setJenjangFilter] = useState<'Semua' | JenjangPendidikan>('Semua');
  const [batchUploadOpen, setBatchUploadOpen] = useState(false);

  // Available templates = persisted active templates + built-in fallback presets not yet saved
  const mergedTemplates = useMemo<TemplateSoal[]>(() => {
    const savedCodes = new Set(templateSoalList.map((t) => t.kode));
    const fallback: TemplateSoal[] = BUILT_IN_TEMPLATE_PRESETS.filter(
      (p) => !savedCodes.has(p.kode)
    ).map((p) => ({
      id: p.id,
      kode: p.kode,
      nama: p.nama,
      namaArab: p.namaArab,
      deskripsi: p.deskripsi,
      jenjang: 'Semua',
      sections: p.sections,
      totalSoal: p.totalSoal,
      totalPoin: p.totalPoin,
      aktif: true,
      isSystemPreset: true,
      pondokId: activePondokId || 'default',
      createdBy: 'system',
    }));
    return [...templateSoalList, ...fallback];
  }, [templateSoalList, activePondokId]);

  const activeTemplates = useMemo(
    () => mergedTemplates.filter((t) => t.aktif),
    [mergedTemplates]
  );

  // Preview / Print state
  const [previewDoc, setPreviewDoc] = useState<BankSoal | null>(null);
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [bahasaPrint, setBahasaPrint] = useState<BahasaDokumen>('dwibahasa');
  const [includeKunci, setIncludeKunci] = useState(false);

  // Soal Editor Modal state
  const [soalModalOpen, setSoalModalOpen] = useState(false);
  const [editingSoal, setEditingSoal] = useState<BankSoal | null>(null);
  const [judul, setJudul] = useState('');
  const [judulArab, setJudulArab] = useState('');
  const [dirosahId, setDirosahId] = useState('');
  const [jenjang, setJenjang] = useState<JenjangPendidikan>(activeScope || 'Madin');
  const [kelasMarhalah, setKelasMarhalah] = useState('Ula 1');
  const [tahunAjaran, setTahunAjaran] = useState(
    akademikConfig?.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN
  );
  const [semester, setSemester] = useState<SemesterAktif>(
    akademikConfig?.semesterAktif || DEFAULT_SEMESTER
  );
  const [jenisUjian, setJenisUjian] = useState<JenisUjianSoal>('UAS');
  const [tanggalUjian, setTanggalUjian] = useState(getTodayISO());
  const [durasiMenit, setDurasiMenit] = useState('90');
  const [petunjuk, setPetunjuk] = useState('');
  const [petunjukArab, setPetunjukArab] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [bahasaDokumen, setBahasaDokumen] = useState<BahasaDokumen>('dwibahasa');
  const [statusDokumen, setStatusDokumen] = useState<StatusBankSoal>('Draft');
  const [butirSoal, setButirSoal] = useState<ButirSoal[]>([]);
  const [soalError, setSoalError] = useState<string | null>(null);
  const [savingSoal, setSavingSoal] = useState(false);

  // Template Editor Modal state
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<TemplateSoal | null>(null);
  const [tplKode, setTplKode] = useState('');
  const [tplNama, setTplNama] = useState('');
  const [tplNamaArab, setTplNamaArab] = useState('');
  const [tplDeskripsi, setTplDeskripsi] = useState('');
  const [tplJenjang, setTplJenjang] = useState<JenjangAkses>('Semua');
  const [tplAktif, setTplAktif] = useState(true);
  const [tplSections, setTplSections] = useState<TemplateSoalSection[]>([]);
  const [tplError, setTplError] = useState<string | null>(null);
  const [savingTpl, setSavingTpl] = useState(false);
  const [seedingPresets, setSeedingPresets] = useState(false);
  const [confirmDeleteSoalId, setConfirmDeleteSoalId] = useState<string | null>(null);
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);

  const selectedTemplate = useMemo(
    () =>
      mergedTemplates.find((t) => t.id === selectedTemplateId) ||
      activeTemplates[0] ||
      null,
    [mergedTemplates, activeTemplates, selectedTemplateId]
  );

  const validation = useMemo(() => {
    if (!selectedTemplate) return null;
    return validateSoalAgainstTemplate(butirSoal, selectedTemplate);
  }, [butirSoal, selectedTemplate]);

  const allowedJenjangOptions = useMemo<JenjangPendidikan[]>(() => {
    if (!isAdmin && userJenjangAkses !== 'Semua') return [userJenjangAkses];
    return ['Madin', 'TPQ', 'Sekolah'];
  }, [isAdmin, userJenjangAkses]);

  const filteredDirosahForForm = useMemo(
    () =>
      dirosahList.filter(
        (d) => d.jenjang === 'Semua' || d.jenjang === jenjang
      ),
    [dirosahList, jenjang]
  );

  const filteredBankSoal = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bankSoalList
      .filter((item) => {
        if (statusFilter !== 'Semua' && item.statusDokumen !== statusFilter) return false;
        if (jenjangFilter !== 'Semua' && item.jenjang !== jenjangFilter) return false;
        if (!q) return true;
        return (
          item.judul.toLowerCase().includes(q) ||
          item.dirosahNama.toLowerCase().includes(q) ||
          item.kelasMarhalah.toLowerCase().includes(q) ||
          item.templateNama.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.tanggalUjian || '').localeCompare(a.tanggalUjian || ''));
  }, [bankSoalList, statusFilter, jenjangFilter, searchQuery]);

  const openCreateSoal = () => {
    const defaultJenjang = allowedJenjangOptions.includes(activeScope)
      ? activeScope
      : allowedJenjangOptions[0];
    const matchingDirosah = dirosahList.find(
      (d) => d.jenjang === defaultJenjang || d.jenjang === 'Semua'
    ) || dirosahList[0];
    const tpl = activeTemplates[0] || mergedTemplates[0];
    setEditingSoal(null);
    setJenjang(defaultJenjang);
    setDirosahId(matchingDirosah?.id || '');
    setKelasMarhalah(
      akademikConfig?.kelasPerJenjang?.[defaultJenjang]?.[0] ||
        (defaultJenjang === 'Madin' ? 'Ula 1' : defaultJenjang === 'TPQ' ? 'Jilid 1' : 'Kelas 7')
    );
    setTahunAjaran(akademikConfig?.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN);
    setSemester(akademikConfig?.semesterAktif || DEFAULT_SEMESTER);
    setJenisUjian('UAS');
    setTanggalUjian(getTodayISO());
    setDurasiMenit('90');
    setJudul(
      matchingDirosah
        ? `Soal Ujian ${matchingDirosah.nama}`
        : 'Naskah Soal Ujian Madrasah'
    );
    setJudulArab(
      matchingDirosah?.namaArab
        ? `أَسْئِلَةُ الاِمْتِحَانِ — ${matchingDirosah.namaArab}`
        : 'أَسْئِلَةُ الاِمْتِحَانِ المَدْرَسِيِّ'
    );
    setPetunjuk('Bacalah basmalah sebelum mengerjakan. Kerjakan soal dengan teliti dan jujur.');
    setPetunjukArab('اِقْرَأِ البَسْمَلَةَ قَبْلَ الإِجَابَةِ، وَأَجِبْ عَنِ الأَسْئِلَةِ بِدِقَّةٍ وَأَمَانَةٍ.');
    setSelectedTemplateId(tpl?.id || '');
    setBahasaDokumen('dwibahasa');
    setStatusDokumen('Draft');
    setButirSoal(tpl ? generateButirFromTemplate(tpl.sections) : []);
    setSoalError(null);
    setSoalModalOpen(true);
  };

  const openEditSoal = (item: BankSoal) => {
    setEditingSoal(item);
    setJudul(item.judul);
    setJudulArab(item.judulArab || '');
    setDirosahId(item.dirosahId);
    setJenjang(item.jenjang);
    setKelasMarhalah(item.kelasMarhalah);
    setTahunAjaran(item.tahunAjaran);
    setSemester(item.semester);
    setJenisUjian(item.jenisUjian);
    setTanggalUjian(item.tanggalUjian || getTodayISO());
    setDurasiMenit(item.durasiMenit ? String(item.durasiMenit) : '90');
    setPetunjuk(item.petunjuk || '');
    setPetunjukArab(item.petunjukArab || '');
    setSelectedTemplateId(item.templateId);
    setBahasaDokumen(item.bahasaDokumen);
    setStatusDokumen(item.statusDokumen);
    setButirSoal(item.butirSoal.map((b) => ({ ...b })));
    setSoalError(null);
    setSoalModalOpen(true);
  };

  const handleApplyTemplateToSoal = (nextTemplateId: string) => {
    setSelectedTemplateId(nextTemplateId);
    const tpl = mergedTemplates.find((t) => t.id === nextTemplateId);
    if (!tpl) return;
    setButirSoal((prev) => generateButirFromTemplate(tpl.sections, prev));
  };

  const updateButir = (idx: number, patch: Partial<ButirSoal>) => {
    setButirSoal((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const addExtraButir = (tipe: TipeSoal) => {
    setButirSoal((prev) => {
      const nextNum = prev.length + 1;
      const defaultWeight = tipe === 'essay' ? 8 : 4;
      return [
        ...prev,
        {
          id: `q-${tipe}-${Date.now()}-${nextNum}`,
          nomor: nextNum,
          tipe,
          pertanyaan: '',
          pertanyaanArab: '',
          ...(tipe === 'pg' ? { opsiA: '', opsiB: '', opsiC: '', opsiD: '' } : {}),
          kunciJawaban: '',
          bobotPoin: defaultWeight,
        },
      ];
    });
  };

  const removeButir = (idx: number) => {
    setButirSoal((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((item, i) => ({ ...item, nomor: i + 1 }))
    );
  };

  const handleSaveSoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSoalError(null);

    if (judul.trim().length < 2) {
      setSoalError('Judul naskah soal wajib diisi minimal 2 karakter.');
      return;
    }
    const matchedDirosah = dirosahList.find((d) => d.id === dirosahId);
    if (!matchedDirosah) {
      setSoalError('Pilih mata pelajaran / dirosah terlebih dahulu.');
      return;
    }
    if (!selectedTemplate) {
      setSoalError('Pilih template/preset soal terlebih dahulu.');
      return;
    }
    if (butirSoal.length === 0) {
      setSoalError('Minimal harus ada 1 butir soal.');
      return;
    }

    const totalPoin =
      Math.round(butirSoal.reduce((sum, b) => sum + (Number(b.bobotPoin) || 0), 0) * 100) / 100;
    if (totalPoin <= 0 || totalPoin > 1000) {
      setSoalError('Total bobot poin harus antara 1 sampai 1000.');
      return;
    }

    const parsedDurasi = durasiMenit.trim() ? Math.round(Number(durasiMenit)) : undefined;
    if (parsedDurasi !== undefined && (parsedDurasi < 5 || parsedDurasi > 300)) {
      setSoalError('Durasi ujian harus antara 5 sampai 300 menit.');
      return;
    }

    // Strict check when marking as Final or Siap Cetak
    if (statusDokumen !== 'Draft' && validation && !validation.valid) {
      setSoalError(
        `Belum sesuai preset "${selectedTemplate.nama}": ${validation.warnings.join(' ')} Simpan sebagai Draft atau sesuaikan jumlah & bobot poin.`
      );
      return;
    }

    const effectiveStatus: StatusBankSoal = isAdmin
      ? statusDokumen
      : statusDokumen === 'Final'
        ? 'Siap Cetak'
        : statusDokumen;

    const sanitizedButir: ButirSoal[] = butirSoal.map((b, i) => ({
      id: b.id || `q-${b.tipe}-${i + 1}`,
      nomor: i + 1,
      tipe: b.tipe,
      pertanyaan: (b.pertanyaan || '').trim().slice(0, 600),
      pertanyaanArab: (b.pertanyaanArab || '').trim().slice(0, 600),
      ...(b.tipe === 'pg'
        ? {
            opsiA: (b.opsiA || '').trim().slice(0, 200),
            opsiB: (b.opsiB || '').trim().slice(0, 200),
            opsiC: (b.opsiC || '').trim().slice(0, 200),
            opsiD: (b.opsiD || '').trim().slice(0, 200),
          }
        : {}),
      kunciJawaban: (b.kunciJawaban || '').trim().slice(0, 500),
      bobotPoin: Math.max(0.5, Number(b.bobotPoin) || 1),
    }));

    const jumlahPg = sanitizedButir.filter((b) => b.tipe === 'pg').length;
    const jumlahEssay = sanitizedButir.filter((b) => b.tipe === 'essay').length;

    const payload: Record<string, unknown> = {
      judul: judul.trim().slice(0, 140),
      judulArab: judulArab.trim().slice(0, 200),
      dirosahId: matchedDirosah.id,
      dirosahNama: matchedDirosah.nama.slice(0, 120),
      dirosahNamaArab: (matchedDirosah.namaArab || '').slice(0, 180),
      jenjang,
      kelasMarhalah: (kelasMarhalah.trim() || 'Umum').slice(0, 60),
      tahunAjaran: tahunAjaran.trim().slice(0, 20),
      semester,
      jenisUjian,
      tanggalUjian: tanggalUjian || '',
      ...(parsedDurasi !== undefined ? { durasiMenit: parsedDurasi } : {}),
      petunjuk: petunjuk.trim().slice(0, 500),
      petunjukArab: petunjukArab.trim().slice(0, 600),
      templateId: selectedTemplate.id,
      templateNama: selectedTemplate.nama.slice(0, 100),
      bahasaDokumen,
      butirSoal: sanitizedButir,
      jumlahPg,
      jumlahEssay,
      totalSoal: sanitizedButir.length,
      totalPoin,
      statusDokumen: effectiveStatus,
      updatedAt: serverTimestamp(),
    };

    setSavingSoal(true);
    try {
      if (editingSoal) {
        await updateDoc(doc(db, 'bankSoal', editingSoal.id), payload);
        if (previewDoc?.id === editingSoal.id) {
          setPreviewDoc({
            ...editingSoal,
            ...(payload as unknown as Partial<BankSoal>),
          });
        }
      } else {
        const docId = generateDocId('soal');
        await setDoc(doc(db, 'bankSoal', docId), {
          ...payload,
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
        });
      }
      setSoalModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editingSoal ? OperationType.UPDATE : OperationType.CREATE,
        'bankSoal'
      );
    } finally {
      setSavingSoal(false);
    }
  };

  const handleDeleteSoal = async (item: BankSoal) => {
    try {
      await deleteDoc(doc(db, 'bankSoal', item.id));
      if (previewDoc?.id === item.id) setPreviewDoc(null);
      setConfirmDeleteSoalId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `bankSoal/${item.id}`);
    }
  };

  // Template management (Admin only)
  const handleSeedBuiltInPresets = async () => {
    if (!isAdmin) return;
    setSeedingPresets(true);
    try {
      const existingCodes = new Set(templateSoalList.map((t) => t.kode));
      const toCreate = BUILT_IN_TEMPLATE_PRESETS.filter((p) => !existingCodes.has(p.kode));
      if (toCreate.length === 0) return;
      const batch = writeBatch(db);
      for (const preset of toCreate) {
        const docId = preset.id;
        batch.set(doc(db, 'templateSoal', docId), {
          kode: preset.kode,
          nama: preset.nama,
          namaArab: preset.namaArab,
          deskripsi: preset.deskripsi,
          jenjang: 'Semua',
          sections: preset.sections,
          totalSoal: preset.totalSoal,
          totalPoin: preset.totalPoin,
          aktif: true,
          isSystemPreset: true,
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'templateSoal');
    } finally {
      setSeedingPresets(false);
    }
  };

  const openCreateTemplate = () => {
    setEditingTpl(null);
    setTplKode('');
    setTplNama('');
    setTplNamaArab('');
    setTplDeskripsi('');
    setTplJenjang('Semua');
    setTplAktif(true);
    setTplSections([
      {
        tipe: 'pg',
        label: 'Bagian I — Pilihan Ganda',
        labelArab: 'القِسْمُ الأَوَّلُ — الاِخْتِيَارُ مِنْ مُتَعَدِّدٍ',
        jumlahSoal: 10,
        bobotPerSoal: 5,
      },
      {
        tipe: 'essay',
        label: 'Bagian II — Essay',
        labelArab: 'القِسْمُ الثَّانِي — الأَسْئِلَةُ المَقَالِيَّةُ',
        jumlahSoal: 5,
        bobotPerSoal: 10,
      },
    ]);
    setTplError(null);
    setTplModalOpen(true);
  };

  const openEditTemplate = (tpl: TemplateSoal) => {
    setEditingTpl(tpl);
    setTplKode(tpl.kode);
    setTplNama(tpl.nama);
    setTplNamaArab(tpl.namaArab || '');
    setTplDeskripsi(tpl.deskripsi || '');
    setTplJenjang(tpl.jenjang || 'Semua');
    setTplAktif(tpl.aktif);
    setTplSections(tpl.sections.map((s) => ({ ...s })));
    setTplError(null);
    setTplModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setTplError(null);
    const cleanKode = makeSlug(tplKode || tplNama);
    if (cleanKode.length < 2) {
      setTplError('Kode template wajib minimal 2 karakter (huruf/angka/-).');
      return;
    }
    if (tplNama.trim().length < 2) {
      setTplError('Nama template wajib diisi minimal 2 karakter.');
      return;
    }
    if (tplSections.length === 0 || tplSections.length > 6) {
      setTplError('Template harus memiliki 1 sampai 6 bagian soal.');
      return;
    }
    const totals = computeTemplateTotals(tplSections);
    if (totals.totalSoal < 1 || totals.totalPoin <= 0) {
      setTplError('Total butir soal dan total poin harus lebih dari 0.');
      return;
    }

    const sanitizedSections: TemplateSoalSection[] = tplSections.map((s) => ({
      tipe: s.tipe,
      label: (s.label.trim() || (s.tipe === 'pg' ? 'Pilihan Ganda' : 'Essay')).slice(0, 80),
      labelArab: (s.labelArab || '').trim().slice(0, 120),
      jumlahSoal: Math.max(1, Math.min(100, Math.round(Number(s.jumlahSoal) || 1))),
      bobotPerSoal: Math.max(0.5, Math.min(100, Number(s.bobotPerSoal) || 1)),
    }));

    setSavingTpl(true);
    try {
      const payload = {
        kode: cleanKode,
        nama: tplNama.trim().slice(0, 100),
        namaArab: tplNamaArab.trim().slice(0, 160),
        deskripsi: tplDeskripsi.trim().slice(0, 300),
        jenjang: tplJenjang,
        sections: sanitizedSections,
        totalSoal: totals.totalSoal,
        totalPoin: totals.totalPoin,
        aktif: tplAktif,
        isSystemPreset: editingTpl?.isSystemPreset || false,
        updatedAt: serverTimestamp(),
      };
      const isPersistedEdit =
        editingTpl && templateSoalList.some((t) => t.id === editingTpl.id);
      if (isPersistedEdit && editingTpl) {
        await updateDoc(doc(db, 'templateSoal', editingTpl.id), payload);
      } else {
        const docId = generateDocId('tpl');
        await setDoc(doc(db, 'templateSoal', docId), {
          ...payload,
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
        });
      }
      setTplModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'templateSoal');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleDeleteTemplate = async (tpl: TemplateSoal) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'templateSoal', tpl.id));
      setConfirmDeleteTplId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `templateSoal/${tpl.id}`);
    }
  };

  const missingBuiltInsCount = BUILT_IN_TEMPLATE_PRESETS.filter(
    (p) => !templateSoalList.some((t) => t.kode === p.kode)
  ).length;

  const logoSrc = resolveLogoUrl(identitas) || DEFAULT_FAVICON_URL;
  const isArabPrint = bahasaPrint === 'arab';
  const isDwiPrint = bahasaPrint === 'dwibahasa';

  return (
    <div className="space-y-6">
      {/* Header & Tabs (hidden on print) */}
      <div className="print:hidden space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
              <ClipboardList className="w-6 h-6 text-teal-700 shrink-0" />
              <span>Bank Soal &amp; Template Ujian</span>
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Kelola preset soal (10 Essay, 15 PG + 5 Essay, atau kustom) dan cetak lembar soal siap pakai (A4/F4, Arab RTL / Latin / Dwibahasa).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'soal' ? (
              <>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => setBatchUploadOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    Batch Upload
                  </button>
                )}
                <button
                  type="button"
                  onClick={openCreateSoal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  Buat Naskah Soal
                </button>
              </>
            ) : isAdmin ? (
              <>
                {missingBuiltInsCount > 0 && (
                  <button
                    type="button"
                    disabled={seedingPresets}
                    onClick={handleSeedBuiltInPresets}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {seedingPresets ? 'Menyimpan...' : `Simpan ${missingBuiltInsCount} Preset Bawaan`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={openCreateTemplate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Template
                </button>
              </>
            ) : null}
          </div>
        </div>

        <div className="inline-flex bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('soal')}
            className={`inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeTab === 'soal' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            Bank Soal ({bankSoalList.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('template')}
            className={`inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeTab === 'template' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            Template &amp; Preset ({mergedTemplates.length})
          </button>
        </div>
      </div>

      {/* TAB 1: BANK SOAL */}
      {activeTab === 'soal' && !previewDoc && (
        <div className="space-y-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul soal, dirosah, kelas, atau template..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <select
              value={jenjangFilter}
              onChange={(e) => setJenjangFilter(e.target.value as 'Semua' | JenjangPendidikan)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Jenjang</option>
              <option value="Madin">Madin</option>
              <option value="TPQ">TPQ</option>
              <option value="Sekolah">Sekolah</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'Semua' | StatusBankSoal)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              <option value="Semua">Semua Status</option>
              <option value="Draft">Draft</option>
              <option value="Siap Cetak">Siap Cetak</option>
              <option value="Final">Final</option>
            </select>
          </div>

          {filteredBankSoal.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">Belum ada naskah soal</p>
              <p className="text-xs text-slate-500">
                Klik &ldquo;Buat Naskah Soal&rdquo; untuk mulai menyusun soal dari preset 10 Essay atau 15 PG + 5 Essay.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredBankSoal.map((item) => {
                const canEdit =
                  isAdmin || (item.createdBy === currentUserUid && item.statusDokumen !== 'Final');
                const canDelete =
                  isAdmin || (item.createdBy === currentUserUid && item.statusDokumen === 'Draft');
                return (
                  <div
                    key={item.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-800 bg-teal-50 px-2 py-0.5 rounded">
                          {item.jenjang} · {item.kelasMarhalah}
                        </span>
                        <span
                          className={`text-[11px] font-semibold border px-2 py-0.5 rounded ${STATUS_BADGE[item.statusDokumen]}`}
                        >
                          {item.statusDokumen}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        {item.judul}
                      </h3>
                      {item.judulArab && (
                        <p dir="rtl" lang="ar" className="font-arabic text-base text-slate-700 leading-snug">
                          {item.judulArab}
                        </p>
                      )}
                      <div className="text-xs text-slate-600 space-y-1 pt-1">
                        <p>
                          <span className="text-slate-400">Dirosah:</span>{' '}
                          <span className="font-medium text-slate-800">{item.dirosahNama}</span>
                        </p>
                        <p>
                          <span className="text-slate-400">Preset:</span> {item.templateNama}
                        </p>
                        <p>
                          <span className="text-slate-400">Komposisi:</span>{' '}
                          <span className="font-semibold text-slate-800">
                            {item.jumlahPg} PG + {item.jumlahEssay} Essay
                          </span>{' '}
                          · {item.totalPoin} poin
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewDoc(item);
                          setBahasaPrint(item.bahasaDokumen);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Pratinjau &amp; Cetak
                      </button>
                      <div className="flex items-center gap-1">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditSoal(item)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                            title="Edit soal"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          confirmDeleteSoalId === item.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteSoal(item)}
                                className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded cursor-pointer"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSoalId(null)}
                                className="px-2 py-1 text-[11px] text-slate-600 bg-slate-100 rounded cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSoalId(item.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                              title="Hapus soal"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PRINT PREVIEW MODE */}
      {previewDoc && (
        <div className="space-y-4">
          <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                ← Kembali
              </button>
              <div className="inline-flex bg-slate-100 p-1 rounded-lg">
                {(['latin', 'arab', 'dwibahasa'] as BahasaDokumen[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBahasaPrint(b)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      bahasaPrint === b ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {b === 'latin' ? 'Latin' : b === 'arab' ? 'العربية' : 'Dwibahasa'}
                  </button>
                ))}
              </div>
              <select
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as 'A4' | 'F4')}
                className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white"
              >
                <option value="A4">A4</option>
                <option value="F4">F4</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 px-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeKunci}
                  onChange={(e) => setIncludeKunci(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                Sertakan Kunci &amp; Rekap Bobot
              </label>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Cetak / Simpan PDF
            </button>
          </div>

          <article
            dir={isArabPrint ? 'rtl' : 'ltr'}
            className={`raport-sheet bg-white border border-slate-300 shadow-sm mx-auto rounded-xl p-6 sm:p-10 space-y-5 ${
              paperSize === 'F4' ? 'max-w-[215mm] min-h-[330mm]' : 'max-w-[210mm] min-h-[297mm]'
            }`}
          >
            {/* Kop Lembaga */}
            <header className="border-b-2 border-emerald-900 pb-3 flex items-center gap-4">
              <img
                src={logoSrc}
                alt={identitas.namaPondok || DEFAULT_NAMA_PONDOK}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  if (!e.currentTarget.src.endsWith(DEFAULT_FAVICON_URL)) {
                    e.currentTarget.src = DEFAULT_FAVICON_URL;
                  }
                }}
                className="w-14 h-14 object-contain shrink-0"
              />
              <div className="flex-1 text-center space-y-0.5">
                {isArabPrint && identitas.namaPondokArab ? (
                  <h2 dir="rtl" lang="ar" className="font-arabic text-2xl font-bold text-emerald-950">
                    {identitas.namaPondokArab}
                  </h2>
                ) : (
                  <>
                    <h2 className="text-lg font-bold text-emerald-950 uppercase tracking-wide">
                      {identitas.namaPondok || DEFAULT_NAMA_PONDOK}
                    </h2>
                    {isDwiPrint && identitas.namaPondokArab && (
                      <p dir="rtl" lang="ar" className="font-arabic text-lg text-emerald-900 leading-snug">
                        {identitas.namaPondokArab}
                      </p>
                    )}
                  </>
                )}
                {(identitas.alamatPondok || identitas.alamatPondokArab) && (
                  <p className="text-[11px] text-slate-600">
                    {isArabPrint && identitas.alamatPondokArab
                      ? identitas.alamatPondokArab
                      : identitas.alamatPondok}
                  </p>
                )}
              </div>
              <div className="w-14 hidden sm:block shrink-0" />
            </header>

            {/* Judul Naskah */}
            <div className="text-center space-y-1">
              {isArabPrint && previewDoc.judulArab ? (
                <h3 dir="rtl" lang="ar" className="font-arabic text-xl font-bold text-slate-900">
                  {previewDoc.judulArab}
                </h3>
              ) : (
                <>
                  <h3 className="text-base font-bold uppercase tracking-wide text-slate-900">
                    {previewDoc.judul}
                  </h3>
                  {isDwiPrint && previewDoc.judulArab && (
                    <p dir="rtl" lang="ar" className="font-arabic text-lg text-slate-800">
                      {previewDoc.judulArab}
                    </p>
                  )}
                </>
              )}
              <p className="text-xs text-slate-600">
                {previewDoc.jenisUjian} · {previewDoc.tahunAjaran} ({previewDoc.semester})
              </p>
            </div>

            {/* Metadata Box */}
            <div className="border border-slate-300 rounded-lg p-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              <div className="flex gap-2">
                <span className="font-semibold text-slate-600 shrink-0">
                  {isArabPrint ? 'المادة / الدرس:' : 'Dirosah / Kitab:'}
                </span>
                <span className="text-slate-900 font-medium">
                  {isArabPrint && previewDoc.dirosahNamaArab
                    ? previewDoc.dirosahNamaArab
                    : previewDoc.dirosahNama}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="font-semibold text-slate-600 shrink-0">
                  {isArabPrint ? 'الفصل / المرحلة:' : 'Jenjang / Kelas:'}
                </span>
                <span className="text-slate-900 font-medium">
                  {previewDoc.jenjang} — {previewDoc.kelasMarhalah}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="font-semibold text-slate-600 shrink-0">
                  {isArabPrint ? 'التاريخ:' : 'Tanggal:'}
                </span>
                <span className="text-slate-900">
                  {previewDoc.tanggalUjian ? formatTanggalIndonesia(previewDoc.tanggalUjian) : '................'}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="font-semibold text-slate-600 shrink-0">
                  {isArabPrint ? 'المدة:' : 'Durasi:'}
                </span>
                <span className="text-slate-900">
                  {previewDoc.durasiMenit ? `${previewDoc.durasiMenit} ${isArabPrint ? 'دقيقة' : 'menit'}` : '90 menit'}
                </span>
              </div>
              <div className="flex gap-2 pt-1.5 border-t border-slate-200">
                <span className="font-semibold text-slate-600 shrink-0">
                  {isArabPrint ? 'اسم الطالب:' : 'Nama Santri:'}
                </span>
                <span className="flex-1 border-b border-dotted border-slate-400" />
              </div>
              <div className="flex gap-2 pt-1.5 border-t border-slate-200">
                <span className="font-semibold text-slate-600 shrink-0">
                  {isArabPrint ? 'رقم الامتحان:' : 'No. Ujian:'}
                </span>
                <span className="flex-1 border-b border-dotted border-slate-400" />
              </div>
            </div>

            {/* Petunjuk */}
            {(previewDoc.petunjuk || previewDoc.petunjukArab) && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 space-y-1">
                {!isArabPrint && previewDoc.petunjuk && (
                  <p>
                    <strong className="text-slate-900">Petunjuk:</strong> {previewDoc.petunjuk}
                  </p>
                )}
                {(isArabPrint || isDwiPrint) && previewDoc.petunjukArab && (
                  <p dir="rtl" lang="ar" className="font-arabic text-sm text-slate-800">
                    {previewDoc.petunjukArab}
                  </p>
                )}
              </div>
            )}

            {/* Soal Pilihan Ganda */}
            {previewDoc.jumlahPg > 0 && (
              <section className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-950 border-b border-slate-300 pb-1">
                  {isArabPrint
                    ? 'القِسْمُ الأَوَّلُ — الاِخْتِيَارُ مِنْ مُتَعَدِّدٍ'
                    : isDwiPrint
                      ? 'I. Pilihan Ganda — الاِخْتِيَارُ مِنْ مُتَعَدِّدٍ'
                      : 'I. Pilihan Ganda'}
                </h4>
                <ol className="space-y-3 text-xs text-slate-900">
                  {previewDoc.butirSoal
                    .filter((b) => b.tipe === 'pg')
                    .map((q) => (
                      <li key={q.id} className="raport-avoid-break space-y-1.5">
                        <div className="flex items-start gap-2">
                          <span className="font-bold shrink-0">
                            {isArabPrint ? `${toArabicDigits(q.nomor)}.` : `${q.nomor}.`}
                          </span>
                          <div className="flex-1 space-y-0.5">
                            {!isArabPrint && (
                              <p className="leading-relaxed">
                                {q.pertanyaan || '........................................'}
                                <span className="text-[10px] text-slate-400 ml-1.5">({q.bobotPoin} poin)</span>
                              </p>
                            )}
                            {(isArabPrint || isDwiPrint) && q.pertanyaanArab && (
                              <p dir="rtl" lang="ar" className="font-arabic text-base leading-relaxed text-slate-900">
                                {q.pertanyaanArab}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-x-6 gap-y-1 pl-6 text-[11px] text-slate-800">
                          <p><strong>{isArabPrint ? 'أ.' : 'A.'}</strong> {q.opsiA || '................'}</p>
                          <p><strong>{isArabPrint ? 'ب.' : 'B.'}</strong> {q.opsiB || '................'}</p>
                          <p><strong>{isArabPrint ? 'ج.' : 'C.'}</strong> {q.opsiC || '................'}</p>
                          <p><strong>{isArabPrint ? 'د.' : 'D.'}</strong> {q.opsiD || '................'}</p>
                        </div>
                      </li>
                    ))}
                </ol>
              </section>
            )}

            {/* Soal Essay */}
            {previewDoc.jumlahEssay > 0 && (
              <section className="space-y-3 pt-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-950 border-b border-slate-300 pb-1">
                  {isArabPrint
                    ? 'الأَسْئِلَةُ المَقَالِيَّةُ'
                    : isDwiPrint
                      ? `${previewDoc.jumlahPg > 0 ? 'II.' : 'I.'} Uraian / Essay — الأَسْئِلَةُ المَقَالِيَّةُ`
                      : `${previewDoc.jumlahPg > 0 ? 'II.' : 'I.'} Uraian / Essay`}
                </h4>
                <ol className="space-y-4 text-xs text-slate-900">
                  {previewDoc.butirSoal
                    .filter((b) => b.tipe === 'essay')
                    .map((q) => (
                      <li key={q.id} className="raport-avoid-break space-y-2">
                        <div className="flex items-start gap-2">
                          <span className="font-bold shrink-0">
                            {isArabPrint ? `${toArabicDigits(q.nomor)}.` : `${q.nomor}.`}
                          </span>
                          <div className="flex-1 space-y-0.5">
                            {!isArabPrint && (
                              <p className="leading-relaxed">
                                {q.pertanyaan || '........................................'}
                                <span className="text-[10px] text-slate-400 ml-1.5">({q.bobotPoin} poin)</span>
                              </p>
                            )}
                            {(isArabPrint || isDwiPrint) && q.pertanyaanArab && (
                              <p dir="rtl" lang="ar" className="font-arabic text-base leading-relaxed text-slate-900">
                                {q.pertanyaanArab}
                              </p>
                            )}
                          </div>
                        </div>
                        {!includeKunci && (
                          <div className="pl-6 space-y-2.5 pt-1">
                            <div className="border-b border-dotted border-slate-300" />
                            <div className="border-b border-dotted border-slate-300" />
                          </div>
                        )}
                      </li>
                    ))}
                </ol>
              </section>
            )}

            {/* Kunci Jawaban & Rekap Bobot (opsional) */}
            {includeKunci && (
              <section className="pt-6 border-t-2 border-dashed border-slate-300 space-y-3 print:break-before-page">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-emerald-950">
                    Kunci Jawaban &amp; Rekap Bobot Poin
                  </h4>
                  <span className="text-xs font-semibold text-slate-700">
                    Total: {previewDoc.totalSoal} Soal · {previewDoc.totalPoin} Poin ({previewDoc.jumlahPg} PG + {previewDoc.jumlahEssay} Essay)
                  </span>
                </div>
                <table className="w-full text-xs border-collapse border border-slate-300">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5 text-center w-12">No</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left w-24">Tipe</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">Kunci / Pedoman Jawaban</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-center w-20">Bobot</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewDoc.butirSoal.map((q) => (
                      <tr key={q.id}>
                        <td className="border border-slate-300 px-2 py-1 text-center font-semibold">{q.nomor}</td>
                        <td className="border border-slate-300 px-2 py-1 uppercase text-[11px]">{q.tipe === 'pg' ? 'PG' : 'Essay'}</td>
                        <td className="border border-slate-300 px-2 py-1">{q.kunciJawaban || '-'}</td>
                        <td className="border border-slate-300 px-2 py-1 text-center font-semibold">{q.bobotPoin}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td colSpan={3} className="border border-slate-300 px-2 py-1.5 text-right">
                        Total Bobot Poin
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        {previewDoc.totalPoin}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </section>
            )}
          </article>
        </div>
      )}

      {/* TAB 2: TEMPLATE & PRESET SOAL */}
      {activeTab === 'template' && (
        <div className="space-y-4 print:hidden">
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 text-xs text-emerald-950">
            Struktur preset bersifat fleksibel: Admin dapat menambah kombinasi baru (PG, Essay, jumlah butir, dan bobot poin) kapan saja tanpa mengubah kode aplikasi.
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {mergedTemplates.map((tpl) => {
              const isSaved = templateSoalList.some((s) => s.id === tpl.id);
              return (
                <div
                  key={tpl.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-mono font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                        {tpl.kode}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                          isSaved
                            ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                            : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {isSaved ? (tpl.aktif ? 'Aktif di DB' : 'Nonaktif') : 'Preset Bawaan'}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{tpl.nama}</h3>
                    {tpl.namaArab && (
                      <p dir="rtl" lang="ar" className="font-arabic text-base text-emerald-900">
                        {tpl.namaArab}
                      </p>
                    )}
                    {tpl.deskripsi && (
                      <p className="text-xs text-slate-600 leading-relaxed">{tpl.deskripsi}</p>
                    )}
                    <div className="space-y-1.5 pt-2">
                      {tpl.sections.map((sec, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between text-xs bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-1.5"
                        >
                          <span className="font-medium text-slate-800">{sec.label}</span>
                          <span className="text-slate-600 whitespace-nowrap ml-2">
                            {sec.jumlahSoal} × {sec.bobotPerSoal} ={' '}
                            <strong className="text-slate-900">
                              {sec.jumlahSoal * sec.bobotPerSoal} poin
                            </strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-teal-800">
                      Total: {tpl.totalSoal} soal · {tpl.totalPoin} poin
                    </span>
                    {isAdmin && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditTemplate(tpl)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          {isSaved ? 'Edit' : 'Kustomisasi'}
                        </button>
                        {isSaved && (
                          confirmDeleteTplId === tpl.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteTemplate(tpl)}
                                className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded cursor-pointer"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTplId(null)}
                                className="px-2 py-1 text-[11px] text-slate-600 bg-slate-100 rounded cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTplId(tpl.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                              title="Hapus template"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MODAL EDITOR SOAL */}
      {soalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-start justify-center p-4 overflow-y-auto print:hidden">
          <form
            onSubmit={handleSaveSoal}
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-4xl my-6 flex flex-col max-h-[92vh]"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingSoal ? 'Edit Naskah Soal' : 'Buat Naskah Soal Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setSoalModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {soalError && (
                <div className="p-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg">
                  {soalError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Judul Naskah Soal *</span>
                  <input
                    type="text"
                    value={judul}
                    onChange={(e) => setJudul(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Judul Arab (RTL)</span>
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={judulArab}
                    onChange={(e) => setJudulArab(e.target.value)}
                    className="w-full px-3 py-2 text-base font-arabic border border-slate-200 rounded-lg"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Jenjang *</span>
                  <select
                    value={jenjang}
                    onChange={(e) => setJenjang(e.target.value as JenjangPendidikan)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {allowedJenjangOptions.map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Dirosah / Kitab *</span>
                  <select
                    value={dirosahId}
                    onChange={(e) => setDirosahId(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-- Pilih Dirosah --</option>
                    {(filteredDirosahForForm.length > 0 ? filteredDirosahForForm : dirosahList).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nama} ({d.jenjang})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Kelas / Marhalah *</span>
                  <input
                    type="text"
                    value={kelasMarhalah}
                    onChange={(e) => setKelasMarhalah(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Template / Preset Soal *</span>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => handleApplyTemplateToSoal(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {mergedTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nama} ({t.totalSoal} soal · {t.totalPoin} poin)
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-slate-700">Tahun Ajaran</span>
                    <input
                      type="text"
                      value={tahunAjaran}
                      onChange={(e) => setTahunAjaran(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-slate-700">Semester</span>
                    <select
                      value={semester}
                      onChange={(e) => setSemester(e.target.value as SemesterAktif)}
                      className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="Ganjil">Ganjil</option>
                      <option value="Genap">Genap</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-slate-700">Jenis</span>
                    <select
                      value={jenisUjian}
                      onChange={(e) => setJenisUjian(e.target.value as JenisUjianSoal)}
                      className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {JENIS_UJIAN_OPTIONS.map((j) => (
                        <option key={j} value={j}>{j}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-slate-700">Tanggal</span>
                    <input
                      type="date"
                      value={tanggalUjian}
                      onChange={(e) => setTanggalUjian(e.target.value)}
                      className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-slate-700">Durasi (m)</span>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={durasiMenit}
                      onChange={(e) => setDurasiMenit(e.target.value)}
                      className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                  </label>
                </div>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Bahasa Cetak Default</span>
                  <select
                    value={bahasaDokumen}
                    onChange={(e) => setBahasaDokumen(e.target.value as BahasaDokumen)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="dwibahasa">Dwibahasa (Latin + Arab)</option>
                    <option value="latin">Latin Saja</option>
                    <option value="arab">العربية (RTL)</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Status Dokumen</span>
                  <select
                    value={statusDokumen}
                    onChange={(e) => setStatusDokumen(e.target.value as StatusBankSoal)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Siap Cetak">Siap Cetak (Validasi Preset)</option>
                    {isAdmin && <option value="Final">Final (Terkunci Staf)</option>}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Petunjuk (Latin)</span>
                  <input
                    type="text"
                    value={petunjuk}
                    onChange={(e) => setPetunjuk(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Petunjuk Arab (RTL)</span>
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={petunjukArab}
                    onChange={(e) => setPetunjukArab(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg"
                  />
                </label>
              </div>

              {/* Validation Banner */}
              {validation && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                    validation.valid
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {validation.valid ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  )}
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      Validasi Preset: {validation.actualPg} PG + {validation.actualEssay} Essay ={' '}
                      {validation.actualTotalPoin} Poin
                    </p>
                    {!validation.valid && <p>{validation.warnings.join(' · ')}</p>}
                  </div>
                </div>
              )}

              {/* Question Items Editor */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Daftar Butir Soal ({butirSoal.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => addExtraButir('pg')}
                      className="px-2.5 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded cursor-pointer"
                    >
                      + Tambah PG
                    </button>
                    <button
                      type="button"
                      onClick={() => addExtraButir('essay')}
                      className="px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded cursor-pointer"
                    >
                      + Tambah Essay
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {butirSoal.map((q, idx) => (
                    <div
                      key={q.id}
                      className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/60 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">No. {q.nomor}</span>
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                            {q.tipe === 'pg' ? 'Pilihan Ganda' : 'Essay'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                            Bobot:
                            <input
                              type="number"
                              step="0.5"
                              min="0.5"
                              max="100"
                              value={q.bobotPoin}
                              onChange={(e) =>
                                updateButir(idx, { bobotPoin: Number(e.target.value) || 0 })
                              }
                              className="w-16 px-2 py-1 text-xs border border-slate-200 rounded bg-white text-center font-semibold"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => removeButir(idx)}
                            className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                            title="Hapus butir"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <textarea
                          rows={2}
                          value={q.pertanyaan}
                          onChange={(e) => updateButir(idx, { pertanyaan: e.target.value })}
                          placeholder="Teks soal (Latin / Indonesia)..."
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
                        />
                        <textarea
                          rows={2}
                          dir="rtl"
                          lang="ar"
                          value={q.pertanyaanArab || ''}
                          onChange={(e) => updateButir(idx, { pertanyaanArab: e.target.value })}
                          placeholder="نَصُّ السُّؤَالِ بِالعَرَبِيَّةِ..."
                          className="w-full px-2.5 py-1.5 text-sm font-arabic border border-slate-200 rounded bg-white"
                        />
                      </div>

                      {q.tipe === 'pg' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={q.opsiA || ''}
                            onChange={(e) => updateButir(idx, { opsiA: e.target.value })}
                            placeholder="Opsi A"
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                          />
                          <input
                            type="text"
                            value={q.opsiB || ''}
                            onChange={(e) => updateButir(idx, { opsiB: e.target.value })}
                            placeholder="Opsi B"
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                          />
                          <input
                            type="text"
                            value={q.opsiC || ''}
                            onChange={(e) => updateButir(idx, { opsiC: e.target.value })}
                            placeholder="Opsi C"
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                          />
                          <input
                            type="text"
                            value={q.opsiD || ''}
                            onChange={(e) => updateButir(idx, { opsiD: e.target.value })}
                            placeholder="Opsi D"
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                          />
                        </div>
                      )}

                      <input
                        type="text"
                        value={q.kunciJawaban || ''}
                        onChange={(e) => updateButir(idx, { kunciJawaban: e.target.value })}
                        placeholder={
                          q.tipe === 'pg'
                            ? 'Kunci jawaban (mis. A / B / C / D)'
                            : 'Pedoman / poin kunci jawaban essay'
                        }
                        className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2 bg-slate-50 rounded-b-xl">
              <button
                type="button"
                onClick={() => setSoalModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingSoal}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {savingSoal ? 'Menyimpan...' : 'Simpan Naskah Soal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL EDITOR TEMPLATE (ADMIN ONLY) */}
      {tplModalOpen && isAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-start justify-center p-4 overflow-y-auto print:hidden">
          <form
            onSubmit={handleSaveTemplate}
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl my-8"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingTpl ? 'Edit / Kustomisasi Template Soal' : 'Tambah Template Soal Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setTplModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {tplError && (
                <div className="p-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg">
                  {tplError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Kode Unik *</span>
                  <input
                    type="text"
                    value={tplKode}
                    onChange={(e) => setTplKode(e.target.value)}
                    placeholder="mis. pg20-essay5"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Jenjang</span>
                  <select
                    value={tplJenjang}
                    onChange={(e) => setTplJenjang(e.target.value as JenjangAkses)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Semua">Semua</option>
                    <option value="Madin">Madin</option>
                    <option value="TPQ">TPQ</option>
                    <option value="Sekolah">Sekolah</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Nama Template *</span>
                  <input
                    type="text"
                    value={tplNama}
                    onChange={(e) => setTplNama(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">Nama Arab (RTL)</span>
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={tplNamaArab}
                    onChange={(e) => setTplNamaArab(e.target.value)}
                    className="w-full px-3 py-2 text-base font-arabic border border-slate-200 rounded-lg"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Deskripsi</span>
                <input
                  type="text"
                  value={tplDeskripsi}
                  onChange={(e) => setTplDeskripsi(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Bagian Soal ({tplSections.length}/6)
                  </span>
                  {tplSections.length < 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        setTplSections((prev) => [
                          ...prev,
                          {
                            tipe: 'essay',
                            label: `Bagian ${prev.length + 1}`,
                            labelArab: '',
                            jumlahSoal: 5,
                            bobotPerSoal: 10,
                          },
                        ])
                      }
                      className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                    >
                      + Tambah Bagian
                    </button>
                  )}
                </div>
                {tplSections.map((sec, i) => (
                  <div
                    key={i}
                    className="border border-slate-200 rounded-lg p-3 bg-slate-50 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                  >
                    <label className="sm:col-span-3 space-y-1 text-[11px]">
                      <span className="font-semibold text-slate-600">Tipe</span>
                      <select
                        value={sec.tipe}
                        onChange={(e) =>
                          setTplSections((prev) =>
                            prev.map((s, idx) =>
                              idx === i ? { ...s, tipe: e.target.value as TipeSoal } : s
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                      >
                        <option value="pg">PG</option>
                        <option value="essay">Essay</option>
                      </select>
                    </label>
                    <label className="sm:col-span-4 space-y-1 text-[11px]">
                      <span className="font-semibold text-slate-600">Label Bagian</span>
                      <input
                        type="text"
                        value={sec.label}
                        onChange={(e) =>
                          setTplSections((prev) =>
                            prev.map((s, idx) => (idx === i ? { ...s, label: e.target.value } : s))
                          )
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                      />
                    </label>
                    <label className="sm:col-span-2 space-y-1 text-[11px]">
                      <span className="font-semibold text-slate-600">Jumlah</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={sec.jumlahSoal}
                        onChange={(e) =>
                          setTplSections((prev) =>
                            prev.map((s, idx) =>
                              idx === i ? { ...s, jumlahSoal: Number(e.target.value) || 1 } : s
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                      />
                    </label>
                    <label className="sm:col-span-2 space-y-1 text-[11px]">
                      <span className="font-semibold text-slate-600">Bobot/Butir</span>
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        max="100"
                        value={sec.bobotPerSoal}
                        onChange={(e) =>
                          setTplSections((prev) =>
                            prev.map((s, idx) =>
                              idx === i ? { ...s, bobotPerSoal: Number(e.target.value) || 1 } : s
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={tplSections.length <= 1}
                      onClick={() => setTplSections((prev) => prev.filter((_, idx) => idx !== i))}
                      className="sm:col-span-1 p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 mx-auto" />
                    </button>
                  </div>
                ))}
                <div className="text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">
                  Total Preset: {computeTemplateTotals(tplSections).totalSoal} butir ·{' '}
                  {computeTemplateTotals(tplSections).totalPoin} poin
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tplAktif}
                  onChange={(e) => setTplAktif(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                Template aktif dan dapat dipilih penyusun soal
              </label>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2 bg-slate-50 rounded-b-xl">
              <button
                type="button"
                onClick={() => setTplModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingTpl}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {savingTpl ? 'Menyimpan...' : 'Simpan Template'}
              </button>
            </div>
          </form>
        </div>
      )}

      {isSuperAdmin && (
        <BatchUploadModal
          open={batchUploadOpen}
          onClose={() => setBatchUploadOpen(false)}
          spec={BANK_SOAL_TEMPLATE_SPEC}
          activePondokId={activePondokId}
          onValidateRows={(rawRows) =>
            validateBankSoalBatch({
              rawRows,
              dirosahList,
              templateSoalList,
              existingBankSoal: bankSoalList,
              defaultTahunAjaran: akademikConfig?.tahunAjaranAktif || DEFAULT_TAHUN_AJARAN,
              defaultSemester: akademikConfig?.semesterAktif || DEFAULT_SEMESTER,
              activePondokId,
              currentUserUid,
              isAdmin,
              userJenjangAkses,
            })
          }
        />
      )}
    </div>
  );
};
