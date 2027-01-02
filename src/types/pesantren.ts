import { Timestamp } from 'firebase/firestore';

export type StaffRole = 'muassis' | 'admin' | 'akademik' | 'bendahara';
export type JenjangPendidikan = 'TPQ' | 'Madin' | 'Sekolah';
export type JenjangAkses = 'Semua' | JenjangPendidikan;
export type JenisKelamin = 'Putra' | 'Putri';
export type StatusSantri =
  | 'Menetap'
  | 'Kalong'
  | 'Alumni'
  | 'Dikeluarkan'
  | 'Aktif'
  | 'Izin Pulang';
export type StatusPengajar = 'Aktif' | 'Cuti';
export type StatusAbsensi = 'Hadir' | 'Sakit' | 'Izin' | 'Alfa';
export type SesiAbsensi = 'Harian' | 'Subuh' | 'Diniyah' | 'Tahfidz';
export type JenisPeriode = 'Pekanan' | 'Bulanan' | 'Semester';
export type SemesterAktif = 'Ganjil' | 'Genap';
export type StatusVerifikasi = 'Draf' | 'Diajukan' | 'Dikunci';
export type PredikatAkademik = 'Mumtaz' | 'Jayyid Jiddan' | 'Jayyid' | 'Maqbul' | 'Perlu Bimbingan';
export type StatusPembayaran = 'Draf' | 'Disetujui' | 'Dibayar';

export const SUPER_ADMIN_EMAIL = 'muhamadaliidris97@gmail.com';
export const STAFF_EMAIL_DOMAIN = 'maktab.staff';
export const PONDOK_CODE = 'PPMT';
export const DEFAULT_PONDOK_ID = 'default';
export const DEFAULT_SCOPE: JenjangPendidikan = 'Madin';
export const DEFAULT_KKM = 60;
export const DEFAULT_NAMA_PONDOK = 'Maktab';
export const DEFAULT_FAVICON_URL = '/logo-madrasah.svg';
export const DEFAULT_TAHUN_AJARAN = '2026/2027';
export const DEFAULT_SEMESTER: SemesterAktif = 'Ganjil';

export type SatuanHad = 'bait' | 'ayat' | 'halaman' | 'baris' | 'maqra';
export const SATUAN_HAD_OPTIONS: ReadonlyArray<{
  value: SatuanHad;
  label: string;
  shortLabel: string;
}> = [
  { value: 'bait', label: 'Bait', shortLabel: 'Bait' },
  { value: 'ayat', label: 'Ayat', shortLabel: 'Ayat' },
  { value: 'halaman', label: 'Halaman', shortLabel: 'Hal.' },
  { value: 'baris', label: 'Baris', shortLabel: 'Baris' },
  { value: 'maqra', label: 'Maqra', shortLabel: 'Maqra' },
];
export type BahasaDokumen = 'latin' | 'arab' | 'dwibahasa';
export type StatusTaftisanKitab = 'Lengkap' | 'Sebagian' | 'Belum';
export type KualitasKelancaran =
  | 'Mumtaz'
  | 'Jayyid Jiddan'
  | 'Jayyid'
  | 'Maqbul'
  | 'Perlu Mengulang';
export type TaftisanControlStatus =
  | 'belum_taftisan'
  | 'siap_ujian'
  | 'selesai_terverifikasi';
export type JenisSyahadah = 'Imrithi' | 'Alfiyah' | "Al-Qur'an" | 'Madin' | 'Custom';
export type StatusSyahadah = 'Draft' | 'Terbit' | 'Dicabut';
export type StatusBarcodeSyahadah = 'Draft/Menyusul' | 'Aktif';
export type StatusPermohonanAlumni = 'Antrean' | 'Verifikasi' | 'Ditolak' | 'Terbit';

export interface BobotKategori {
  harian: number;
  pts: number;
  pas: number;
  praktikHafalan?: number;
}

export const DEFAULT_BOBOT_KATEGORI: BobotKategori = {
  harian: 30,
  pts: 25,
  pas: 35,
  praktikHafalan: 10,
};

export interface NilaiKategori {
  harian?: number;
  pts?: number;
  pas?: number;
  praktikHafalan?: number;
}

export type RaportPresetId = 'klasik' | 'minimalis' | 'ringkas';
export type RaportAccentColor = 'teal' | 'emerald' | 'navy' | 'slate';
export type RaportKopMode = 'logo-teks' | 'banner';
export type RaportBlockId = 'identitas' | 'nilai' | 'ringkasan' | 'catatan' | 'tandaTangan';
export type RaportSignatureCount = 1 | 2 | 3;

export interface RaportTemplateLabels {
  judulRaport?: string;
  judulNilai?: string;
  kolomKitab?: string;
  kolomSyafaat?: string;
  kolomAkhir?: string;
  kolomPredikat?: string;
  judulCatatan?: string;
  labelPredikatMumtaz?: string;
  labelPredikatJayyidJiddan?: string;
  labelPredikatJayyid?: string;
  labelPredikatMaqbul?: string;
  labelPredikatPerluBimbingan?: string;
}

export interface RaportCustomMargin {
  topMm: number;
  rightMm: number;
  bottomMm: number;
  leftMm: number;
}

export interface RaportTemplateConfig {
  preset: RaportPresetId;
  accentColor: RaportAccentColor;
  kopMode: RaportKopMode;
  showBasmalah: boolean;
  showSyafaat: boolean;
  showAsrama: boolean;
  showWatermark: boolean;
  customBgEnabled: boolean;
  bgOpacity?: number;
  marginMm: RaportCustomMargin;
  blockOrder: RaportBlockId[];
  signatureCount: RaportSignatureCount;
  labels: RaportTemplateLabels;
}

export const DEFAULT_RAPORT_BLOCK_ORDER: RaportBlockId[] = [
  'identitas',
  'nilai',
  'ringkasan',
  'catatan',
  'tandaTangan',
];

export const DEFAULT_RAPORT_LABELS: Required<RaportTemplateLabels> = {
  judulRaport: 'Laporan Hasil Belajar & Perkembangan Santri (Raport)',
  judulNilai: 'Capaian Hasil Belajar & Dirosah',
  kolomKitab: 'Kitab / Dirosah & Capaian',
  kolomSyafaat: 'Syafaat',
  kolomAkhir: 'Akhir',
  kolomPredikat: 'Predikat',
  judulCatatan: 'Catatan Wali Kelas & Perkembangan Adab',
  labelPredikatMumtaz: 'Mumtaz',
  labelPredikatJayyidJiddan: 'Jayyid Jiddan',
  labelPredikatJayyid: 'Jayyid',
  labelPredikatMaqbul: 'Maqbul',
  labelPredikatPerluBimbingan: 'Perlu Bimbingan',
};

export const DEFAULT_RAPORT_TEMPLATE: RaportTemplateConfig = {
  preset: 'minimalis',
  accentColor: 'teal',
  kopMode: 'logo-teks',
  showBasmalah: true,
  showSyafaat: true,
  showAsrama: true,
  showWatermark: true,
  customBgEnabled: false,
  bgOpacity: 100,
  marginMm: { topMm: 14, rightMm: 12, bottomMm: 14, leftMm: 12 },
  blockOrder: [...DEFAULT_RAPORT_BLOCK_ORDER],
  signatureCount: 3,
  labels: { ...DEFAULT_RAPORT_LABELS },
};

export interface IdentitasPondok {
  namaPondok: string;
  logoDataUrl: string;
  alamatPondok?: string;
  namaPengasuh?: string;
  namaPondokArab?: string;
  alamatPondokArab?: string;
  namaPengasuhArab?: string;
  defaultScope?: JenjangPendidikan;
  enabledScopes?: JenjangPendidikan[];
  showKalamHarian?: boolean;
  pondokId?: string;
  logoPondokUrl?: string;
  bannerKopUrl?: string;
  ttdPengasuhUrl?: string;
  stempelPondokUrl?: string;
  previewCoverUrl?: string;
  watermarkUrl?: string;
  bgHalaman1Url?: string;
  bgHalaman2Url?: string;
  raportTemplate?: RaportTemplateConfig;
}

export interface PengaturanAkademikConfig {
  kkmNilai: number;
  kelasPerJenjang?: KelasPerJenjangMap;
  tahunAjaranAktif?: string;
  semesterAktif?: SemesterAktif;
  tanggalRaport?: string;
  bobotKategori?: BobotKategori;
  pondokId?: string;
  wajibTaftisanDefault?: boolean;
}

export const ASSET_MAX_LENGTH = {
  logoDataUrl: 150000,
  logoPondokUrl: 120000,
  bannerKopUrl: 150000,
  ttdPengasuhUrl: 80000,
  stempelPondokUrl: 80000,
  previewCoverUrl: 120000,
  watermarkUrl: 80000,
  bgHalaman1Url: 140000,
  bgHalaman2Url: 140000,
  totalBudgetBytes: 820000,
} as const;

export type KelasPerJenjangMap = Partial<Record<JenjangPendidikan, string[]>>;

export const FIELD_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  USERNAME_PATTERN: /^[a-z0-9._-]+$/,
  NIS_MAX: 32,
  NIS_SEKOLAH_MAX: 40,
  NAMA_MAX: 120,
  KELAS_MAX: 60,
  ASRAMA_MAX: 60,
  KONTAK_MAX: 30,
  JABATAN_MAX: 80,
  BIDANG_MAX: 80,
  PERIODE_MAX: 40,
  SURAT_MAX: 100,
  KITAB_MAX: 120,
  ASPEK_NAMA_MAX: 80,
  ASPEK_ITEMS_MAX: 8,
  CATATAN_ABSENSI_MAX: 200,
  CATATAN_AKADEMIK_MAX: 600,
  CATATAN_WALI_MAX: 500,
  CATATAN_GAJI_MAX: 250,
  DIROSAH_NAMA_MAX: 120,
  DIROSAH_KETERANGAN_MAX: 150,
  ALASAN_KELUAR_MAX: 300,
  ALAMAT_RUMAH_MIN: 8,
  ALAMAT_RUMAH_MAX: 320,
  ALAMAT_PONDOK_MAX: 240,
  TAHUN_AJARAN_MAX: 20,
  KELAS_WALI_MAX: 10,
  SHARED_EMAILS_MAX: 25,
  PONDOK_ID_MAX: 60,
  ARAB_NAMA_MAX: 180,
  ARAB_ALAMAT_MAX: 320,
  KALAM_ARAB_MAX: 600,
  KALAM_TEXT_MAX: 500,
  KALAM_SUMBER_MAX: 160,
  TTD_DATA_URL_MAX: 80000,
} as const;

export interface AspekNilai {
  nama: string;
  nilai: number;
}

export interface StaffAdmin {
  id: string;
  uid: string;
  username: string;
  email: string;
  displayName: string;
  role: StaffRole;
  jenjangAkses: JenjangAkses;
  dirosahAkses?: string[];
  pengajarId?: string;
  kelasWali?: string[];
  pondokId?: string;
  namaArab?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Santri {
  id: string;
  nis: string;
  nisPesantren?: string;
  nisSekolahFormal?: string;
  namaLengkap: string;
  namaArab?: string;
  jenisKelamin: JenisKelamin;
  jenjang: JenjangPendidikan;
  kelasMarhalah: string;
  asrama: string;
  namaWali: string;
  namaWaliArab?: string;
  kontakWali: string;
  status: StatusSantri;
  daftarMerah?: boolean;
  alasanDikeluarkan?: string;
  tanggalDikeluarkan?: string;
  tanggalMasuk?: string;
  alamatRumah?: string;
  nisOverride?: boolean;
  nisOverrideReason?: string;
  nisOverrideBy?: string;
  nisOverrideAt?: Timestamp;
  targetHafalanJuz: number;
  capaianHafalanJuz: number;
  pondokId?: string;
  sharedWithEmails: string[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DirektoriPengajar {
  id: string;
  nip: string;
  nama: string;
  jenjang: JenjangAkses;
  jabatan: string;
  bidangAjar: string;
  status: StatusPengajar;
  sharedWithEmails: string[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Pengajar extends DirektoriPengajar {
  gajiPokok: number;
  tunjanganTetap: number;
  honorPerSesi: number;
}

export interface AbsensiSantri {
  id: string;
  santriId: string;
  santriNama: string;
  jenjang: JenjangPendidikan;
  kelasMarhalah: string;
  tanggal: string; // YYYY-MM-DD
  sesi: SesiAbsensi;
  status: StatusAbsensi;
  catatan: string;
  sharedWithEmails: string[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LaporanAkademik {
  id: string;
  santriId: string;
  santriNama: string;
  jenjang: JenjangPendidikan;
  kelasMarhalah: string;
  pengajarId: string;
  pengajarNama: string;
  periode: string;
  jenisPeriode: JenisPeriode;
  tanggalInput: string; // YYYY-MM-DD
  hafalanSuratTerakhir: string;
  capaianJuz: number;
  nilaiTahfidz: number;
  kitabMateri: string;
  nilaiDiniyah: number;
  nilaiAkhlak: number;
  aspekTambahan: AspekNilai[];
  nilaiSyafaat?: number;
  predikat: PredikatAkademik;
  catatanPerkembangan: string;
  isLocked?: boolean;
  statusVerifikasi?: StatusVerifikasi;
  lockedBy?: string;
  lockedAt?: Timestamp;
  tahunAjaran?: string;
  semester?: SemesterAktif;
  nilaiKategori?: NilaiKategori;
  catatanWaliKelas?: string;
  pondokId?: string;
  dirosahId?: string;
  periodeKey?: string;
  isUjianSemester?: boolean;
  taftisanDocId?: string;
  disetujuiWali?: boolean;
  disetujuiWaliBy?: string;
  disetujuiWaliAt?: Timestamp;
  sharedWithEmails: string[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PenggajianPengajar {
  id: string;
  pengajarId: string;
  pengajarNama: string;
  jabatan: string;
  bulanTahun: string; // YYYY-MM
  jumlahSesiHadir: number;
  gajiPokok: number;
  tunjanganTetap: number;
  honorPerSesi: number;
  totalHonorMengajar: number;
  potongan: number;
  totalGaji: number;
  statusPembayaran: StatusPembayaran;
  catatan: string;
  sharedWithEmails: string[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DirosahItem {
  id: string;
  nama: string;
  namaArab?: string;
  jenjang: JenjangAkses;
  keterangan: string;
  kkmNilai?: number;
  hadMukhafadhoh?: number;
  satuanHad?: SatuanHad;
  wajibTaftisan?: boolean;
  pondokId?: string;
  sharedWithEmails: string[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface KalamHikmah {
  id: string;
  teksArab: string;
  teksLatin?: string;
  terjemah: string;
  sumber?: string;
  aktif: boolean;
  urutan?: number;
  pondokId?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProfilTtd {
  id: string; // uid
  uid: string;
  namaTampilan: string;
  namaArab?: string;
  jabatan?: string;
  pengajarId?: string;
  ttdDataUrl: string;
  pondokId?: string;
  updatedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TaftisanKitab {
  id: string; // deterministic: <periodeKey>_<dirosahId>_<santriId>
  santriId: string;
  santriNama?: string;
  dirosahId: string;
  dirosahNama?: string;
  jenjang?: JenjangPendidikan;
  kelasMarhalah?: string;
  periodeKey: string;
  nilaiTaftisan: number;
  statusKitab?: StatusTaftisanKitab;
  catatan?: string;
  pondokId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NilaiAkhlakMingguan {
  id: string; // deterministic: <bulan>_M<mingguKe>_<dirosahId>_<santriId>
  santriId: string;
  santriNama?: string;
  dirosahId: string;
  dirosahNama?: string;
  jenjang: JenjangPendidikan;
  kelasMarhalah: string;
  bulan: string; // YYYY-MM
  mingguKe: number; // 1..5
  tahunAjaran: string;
  semester: SemesterAktif;
  nilaiAkhlak: number; // 0..100
  catatan?: string;
  statusVerifikasi?: StatusVerifikasi;
  disetujuiWali?: boolean;
  disetujuiWaliBy?: string;
  disetujuiWaliAt?: Timestamp;
  isLocked?: boolean;
  lockedBy?: string;
  lockedAt?: Timestamp;
  catatanWaliKelas?: string;
  pondokId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SetoranMukhafadhoh {
  id: string;
  santriId: string;
  santriNama?: string;
  dirosahId: string;
  dirosahNama?: string;
  jenjang: JenjangPendidikan;
  kelasMarhalah: string;
  tanggalSetoran: string; // YYYY-MM-DD
  tahunAjaran: string;
  semester: SemesterAktif;
  namaKitab: string;
  namaKitabArab?: string;
  rentangMateri?: string;
  capaianHad: number;
  targetHad: number;
  satuanHad: SatuanHad;
  nilaiProporsional: number; // 0..100 = min(100, round(capaianHad / targetHad * 100))
  kualitasKelancaran?: KualitasKelancaran;
  catatan?: string;
  disetujuiWali?: boolean;
  disetujuiWaliBy?: string;
  disetujuiWaliAt?: Timestamp;
  pondokId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Syahadah {
  id: string;
  santriId: string;
  santriNama: string;
  santriNamaArab?: string;
  jenjang?: JenjangPendidikan;
  kelasMarhalah?: string;
  jenisSyahadah: JenisSyahadah;
  judulDokumen: string;
  judulDokumenArab?: string;
  nomorSyahadah: string;
  tanggalTerbit: string; // YYYY-MM-DD
  keteranganCapaian?: string;
  predikat?: PredikatAkademik;
  nilaiAkhir?: number;
  statusDokumen: StatusSyahadah;
  statusBarcode: StatusBarcodeSyahadah;
  kodeVerifikasi: string;
  penandatanganUid?: string;
  penandatanganNama?: string;
  penandatanganNamaArab?: string;
  penandatanganJabatan?: string;
  ttdFallbackManual?: boolean;
  permohonanAlumniId?: string;
  pondokId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PermohonanSyahadahAlumni {
  id: string;
  santriId?: string;
  nis?: string;
  namaAlumni: string;
  namaAlumniArab?: string;
  tahunLulus?: string;
  kontakPemohon?: string;
  jenisSyahadah: JenisSyahadah;
  alasanPermohonan?: string;
  tanggalPengajuan: string; // YYYY-MM-DD
  statusPermohonan: StatusPermohonanAlumni;
  catatanAdmin?: string;
  syahadahId?: string;
  nomorSyahadah?: string;
  processedBy?: string;
  processedAt?: Timestamp;
  pondokId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type TipeSoal = 'pg' | 'essay';
export type JenisUjianSoal = 'UTS' | 'UAS' | 'Taftisan' | 'Harian' | 'Custom';
export type StatusBankSoal = 'Draft' | 'Siap Cetak' | 'Final';

export interface TemplateSoalSection {
  tipe: TipeSoal;
  label: string;
  labelArab?: string;
  jumlahSoal: number;
  bobotPerSoal: number;
}

export interface TemplateSoal {
  id: string;
  kode: string;
  nama: string;
  namaArab?: string;
  deskripsi?: string;
  jenjang?: JenjangAkses;
  sections: TemplateSoalSection[];
  totalSoal: number;
  totalPoin: number;
  aktif: boolean;
  isSystemPreset?: boolean;
  pondokId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ButirSoal {
  id: string;
  nomor: number;
  tipe: TipeSoal;
  pertanyaan: string;
  pertanyaanArab?: string;
  opsiA?: string;
  opsiB?: string;
  opsiC?: string;
  opsiD?: string;
  kunciJawaban?: string;
  bobotPoin: number;
}

export interface BankSoal {
  id: string;
  judul: string;
  judulArab?: string;
  dirosahId: string;
  dirosahNama: string;
  dirosahNamaArab?: string;
  jenjang: JenjangPendidikan;
  kelasMarhalah: string;
  tahunAjaran: string;
  semester: SemesterAktif;
  jenisUjian: JenisUjianSoal;
  tanggalUjian?: string;
  durasiMenit?: number;
  petunjuk?: string;
  petunjukArab?: string;
  templateId: string;
  templateNama: string;
  bahasaDokumen: BahasaDokumen;
  butirSoal: ButirSoal[];
  jumlahPg: number;
  jumlahEssay: number;
  totalSoal: number;
  totalPoin: number;
  statusDokumen: StatusBankSoal;
  pondokId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ActiveModule =
  | 'dashboard'
  | 'waliKelas'
  | 'santri'
  | 'absensi'
  | 'absensiGuru'
  | 'taftisan'
  | 'akhlakMingguan'
  | 'mukhafadhoh'
  | 'akademik'
  | 'raport'
  | 'transkrip'
  | 'syahadah'
  | 'alumniSyahadah'
  | 'bankSoal'
  | 'waliPortal'
  | 'penggajian'
  | 'staf';
