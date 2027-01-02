import * as XLSX from 'xlsx';
import {
  doc,
  serverTimestamp,
  WriteBatch,
  writeBatch,
} from 'firebase/firestore';
import { BUILT_IN_TEMPLATE_PRESETS, validateSoalAgainstTemplate } from './bankSoalPresets';
import { db } from './firebase';
import {
  buildAkhlakMingguanDocId,
  buildTaftisanDocId,
  downloadCSV,
  getTodayISO,
  hitungPredikat,
  isValidTaftisanNumericScore,
  normalizePeriodKey,
  sanitizeIdSegment,
} from './format';
import { computeSharedEmailsForJenjang } from './jenjangConfig';
import {
  BahasaDokumen,
  BankSoal,
  ButirSoal,
  DirektoriPengajar,
  DirosahItem,
  FIELD_LIMITS,
  JenisKelamin,
  JenisPeriode,
  JenisUjianSoal,
  JenjangAkses,
  JenjangPendidikan,
  LaporanAkademik,
  NilaiAkhlakMingguan,
  Santri,
  SemesterAktif,
  StaffAdmin,
  StatusBankSoal,
  StatusSantri,
  StatusTaftisanKitab,
  TaftisanKitab,
  TemplateSoal,
  TipeSoal,
} from '../types/pesantren';

export type BatchModuleKey = 'santri' | 'laporan' | 'taftisan' | 'akhlak' | 'bankSoal';

export const MAX_OPS_PER_BATCH = 400;

export type BatchRowAction = 'create' | 'update' | 'skipped' | 'invalid';

export interface BatchRowResult {
  rowNumber: number; // 1-based Excel/CSV data row (excluding header)
  docId: string;
  action: BatchRowAction;
  summary: string;
  detail: string;
  scoreLabel?: string;
  errors: string[];
  warnings?: string[];
  raw: Record<string, string>;
  // Firestore write callback executed only after ALL errors are cleared
  applyToBatch?: (batch: WriteBatch) => void;
}

export interface BatchValidationResult {
  rows: BatchRowResult[];
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  duplicateWarnings: string[];
  targetDocCount: number; // unique documents to write
}

export interface BatchTemplateSpec {
  module: BatchModuleKey;
  title: string;
  subtitle: string;
  fileBaseName: string;
  headers: string[];
  sampleRows: (string | number)[][];
  notes: string[];
}

function normStr(val: unknown): string {
  return String(val ?? '').trim();
}

function normKey(val: unknown): string {
  return normStr(val).toLowerCase().replace(/\s+/g, ' ');
}

function parseStrictNumber(raw: string): number | null {
  if (raw === '') return null;
  const normalized = raw.replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function parseBoolFlag(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'ya' || v === 'yes' || v === 'ujian';
}

/**
 * Deduplicate valid rows that share the same deterministic docId inside a single uploaded file.
 * Keeps the LAST occurrence (upsert semantics) and marks earlier duplicates as 'skipped' with a warning.
 */
function deduplicateInFile(rows: BatchRowResult[], keyLabel: string): string[] {
  const lastIndexByDocId = new Map<string, number>();
  rows.forEach((row, idx) => {
    if (row.action === 'invalid' || !row.docId || row.docId === '-') return;
    lastIndexByDocId.set(row.docId, idx);
  });

  const duplicateWarnings: string[] = [];
  rows.forEach((row, idx) => {
    if (row.action === 'invalid' || !row.docId || row.docId === '-') return;
    const winnerIdx = lastIndexByDocId.get(row.docId);
    if (winnerIdx !== undefined && winnerIdx !== idx) {
      const winnerRowNumber = rows[winnerIdx].rowNumber;
      row.action = 'skipped';
      row.applyToBatch = undefined;
      row.warnings = [
        ...(row.warnings || []),
        `Duplikat ${keyLabel} di file — dilewati (pakai baris #${winnerRowNumber}).`,
      ];
      duplicateWarnings.push(
        `Baris #${row.rowNumber} kembar dengan baris #${winnerRowNumber} (${row.docId}); memakai baris #${winnerRowNumber}.`
      );
    }
  });

  return duplicateWarnings;
}

function finalizeResult(rows: BatchRowResult[], duplicateWarnings: string[]): BatchValidationResult {
  const insertedCount = rows.filter((r) => r.action === 'create' && r.applyToBatch).length;
  const updatedCount = rows.filter((r) => r.action === 'update' && r.applyToBatch).length;
  const skippedCount = rows.filter((r) => r.action === 'skipped').length;
  const errorCount = rows.filter((r) => r.action === 'invalid').length;
  const targetDocCount = rows.filter((r) => r.action !== 'invalid' && r.action !== 'skipped' && r.applyToBatch).length;

  return {
    rows,
    totalRows: rows.length,
    insertedCount,
    updatedCount,
    skippedCount,
    errorCount,
    duplicateWarnings,
    targetDocCount,
  };
}

/**
 * Parse .csv, .xlsx, or .xls File into normalized string row objects keyed by trimmed header name.
 */
export async function parseSpreadsheetFile(
  file: File
): Promise<{ headers: string[]; rows: Array<Record<string, string>> }> {
  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith('.csv');

  let workbook: XLSX.WorkBook;
  if (isCsv) {
    const text = await file.text();
    const cleaned = text.replace(/^\uFEFF/, '');
    workbook = XLSX.read(cleaned, { type: 'string', raw: false });
  } else {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array', raw: false });
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File tidak memiliki lembar kerja (sheet).');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    throw new Error('File kosong. Gunakan template yang tersedia.');
  }

  const rawHeaders = (matrix[0] as unknown[]).map((h) => normStr(h));
  const headers = rawHeaders.filter((h) => h.length > 0);
  if (headers.length === 0) {
    throw new Error('Baris header kolom tidak ditemukan.');
  }

  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const arr = matrix[i] as unknown[];
    const rowObj: Record<string, string> = {};
    let hasValue = false;
    rawHeaders.forEach((header, colIdx) => {
      if (!header) return;
      const cellVal = normStr(arr[colIdx]);
      if (cellVal !== '') hasValue = true;
      rowObj[header] = cellVal;
    });
    if (hasValue) rows.push(rowObj);
  }

  if (rows.length === 0) {
    throw new Error('Tidak ada baris data setelah header.');
  }

  return { headers, rows };
}

function getField(row: Record<string, string>, ...aliases: string[]): string {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const target = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
    const foundKey = keys.find(
      (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === target
    );
    if (foundKey !== undefined) {
      return normStr(row[foundKey]);
    }
  }
  return '';
}

export function downloadBatchTemplateXLSX(spec: BatchTemplateSpec): void {
  const data = [spec.headers, ...spec.sampleRows];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = spec.headers.map((h) => ({ wch: Math.max(16, Math.min(34, h.length + 6)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template');
  XLSX.writeFile(wb, `${spec.fileBaseName}.xlsx`);
}

export function downloadBatchTemplateCSV(spec: BatchTemplateSpec): void {
  downloadCSV(`${spec.fileBaseName}.csv`, spec.headers, spec.sampleRows);
}

export function downloadInvalidRowsCSV(
  spec: BatchTemplateSpec,
  invalidRows: BatchRowResult[]
): void {
  const headers = ['Baris', ...spec.headers, 'Keterangan_Error'];
  const rows = invalidRows.map((r) => [
    r.rowNumber,
    ...spec.headers.map((h) => r.raw[h] ?? ''),
    r.errors.join(' | '),
  ]);
  downloadCSV(`${spec.fileBaseName}-error.csv`, headers, rows);
}

/**
 * Commit write operations in safe Firestore writeBatch chunks (<= 400 ops/batch).
 */
export async function commitWriteBatchOps(
  ops: Array<(batch: WriteBatch) => void>,
  onProgress?: (doneBatches: number, totalBatches: number, doneOps: number, totalOps: number) => void
): Promise<{ batchesCommitted: number; opsCommitted: number }> {
  const totalOps = ops.length;
  if (totalOps === 0) return { batchesCommitted: 0, opsCommitted: 0 };
  const totalBatches = Math.ceil(totalOps / MAX_OPS_PER_BATCH);
  let doneOps = 0;

  for (let b = 0; b < totalBatches; b += 1) {
    const start = b * MAX_OPS_PER_BATCH;
    const chunk = ops.slice(start, start + MAX_OPS_PER_BATCH);
    const batch = writeBatch(db);
    for (const op of chunk) {
      op(batch);
    }
    await batch.commit();
    doneOps += chunk.length;
    onProgress?.(b + 1, totalBatches, doneOps, totalOps);
  }

  return { batchesCommitted: totalBatches, opsCommitted: doneOps };
}

// ============================================================================
// TEMPLATE SPECS
// ============================================================================
export const SANTRI_TEMPLATE_SPEC: BatchTemplateSpec = {
  module: 'santri',
  title: 'Batch Upload Data Santri (Admin / TU & Developer)',
  subtitle: 'Mode upsert anti-duplikasi berbasis pondokId + NISN ternormalisasi (santri-<pondokId>-<NISN>).',
  fileBaseName: 'template-batch-santri',
  headers: [
    'nis',
    'namaLengkap',
    'namaArab',
    'jenisKelamin',
    'jenjang',
    'kelasMarhalah',
    'asrama',
    'namaWali',
    'namaWaliArab',
    'kontakWali',
    'alamatRumah',
    'status',
    'targetHafalanJuz',
    'capaianHafalanJuz',
  ],
  sampleRows: [
    [
      'PPMT291220260001',
      'Ahmad Fauzi',
      'أحمد فوزي',
      'Putra',
      'Madin',
      'Ula 1',
      'Asrama Umar',
      'H. Abdul Karim',
      'الحاج عبد الكريم',
      '081234567890',
      'Jl. KH. Hasyim Asyari No. 12, Desa Tebuireng, Kec. Diwek, Kab. Jombang',
      'Menetap',
      5,
      1,
    ],
  ],
  notes: [
    'jenisKelamin: Putra atau Putri. jenjang: Madin, TPQ, atau Sekolah.',
    'status: Menetap, Kalong, Alumni, Dikeluarkan, Aktif, atau Izin Pulang.',
    'Duplikat NISN di dalam file dibersihkan otomatis (baris terakhir dipakai, baris sebelumnya dilewati).',
  ],
};

export const LAPORAN_TEMPLATE_SPEC: BatchTemplateSpec = {
  module: 'laporan',
  title: 'Batch Upload Nilai / Laporan Akademik (Developer)',
  subtitle: 'Upsert deterministik per periode + dirosah + santri. Nilai ujian semester wajib lolos prasyarat taftisanKitab.',
  fileBaseName: 'template-batch-laporan-akademik',
  headers: [
    'periode',
    'jenisPeriode',
    'tahunAjaran',
    'semester',
    'tanggalInput',
    'santriNisAtauNama',
    'dirosahNama',
    'pengajarNama',
    'isUjianSemester',
    'hafalanSuratTerakhir',
    'capaianJuz',
    'nilaiTahfidz',
    'nilaiDiniyah',
    'nilaiAkhlak',
    'nilaiSyafaat',
    'catatanPerkembangan',
  ],
  sampleRows: [
    [
      'Semester Ganjil 2025/2026',
      'Semester',
      '2025/2026',
      'Ganjil',
      getTodayISO(),
      'PPMT291220260001',
      'Nahwu Jurumiyah',
      'Ust. Ahmad',
      'ya',
      'Al-Mulk',
      1,
      85,
      88,
      90,
      0,
      'Perkembangan baik dan aktif saat musyawarah.',
    ],
  ],
  notes: [
    'Jika isUjianSemester = ya/true/1, wajib sudah ada nilai numerik pada taftisanKitab (<periodeKey>_<dirosahId>_<santriId>).',
    'nilaiTahfidz, nilaiDiniyah, nilaiAkhlak, nilaiSyafaat wajib angka 0–100. capaianJuz: 0–30.',
    'Khusus Developer (Super Admin). Baris duplikat di file otomatis memakai baris terakhir.',
  ],
};

export const TAFTISAN_TEMPLATE_SPEC: BatchTemplateSpec = {
  module: 'taftisan',
  title: 'Batch Upload Taftisan Kitab (Developer)',
  subtitle: 'ID deterministik <periodeKey>_<dirosahId>_<santriId> (prasyarat ujian semester).',
  fileBaseName: 'template-batch-taftisan',
  headers: [
    'periode',
    'santriNisAtauNama',
    'dirosahNama',
    'nilaiTaftisan',
    'statusKitab',
    'catatan',
  ],
  sampleRows: [
    ['Semester Ganjil 2025/2026', 'PPMT291220260001', 'Nahwu Jurumiyah', 85, 'Lengkap', 'Kitab rapi & berharakat'],
  ],
  notes: [
    'santriNisAtauNama bisa diisi ID santri, NISN, atau nama lengkap persis.',
    'dirosahNama bisa diisi ID dirosah atau nama dirosah persis di katalog.',
    'Khusus Developer (Super Admin). nilaiTaftisan wajib angka 0–100.',
  ],
};

export const AKHLAK_TEMPLATE_SPEC: BatchTemplateSpec = {
  module: 'akhlak',
  title: 'Batch Upload Nilai Akhlak Mingguan (Developer)',
  subtitle: 'ID deterministik <bulan>_M<mingguKe>_<dirosahId>_<santriId> untuk rekap bulanan & semester.',
  fileBaseName: 'template-batch-akhlak-mingguan',
  headers: [
    'bulan',
    'mingguKe',
    'tahunAjaran',
    'semester',
    'santriNisAtauNama',
    'dirosahNama',
    'nilaiAkhlak',
    'catatan',
  ],
  sampleRows: [
    ['2026-12', 1, '2025/2026', 'Ganjil', 'PPMT291220260001', 'Nahwu Jurumiyah', 90, 'Disiplin & hormat kepada ustadz'],
  ],
  notes: [
    'bulan format YYYY-MM (contoh: 2026-12). mingguKe: bilangan bulat 1–5.',
    'semester: Ganjil atau Genap. nilaiAkhlak wajib angka 0–100.',
    'Khusus Developer (Super Admin). Baris duplikat di file otomatis memakai baris terakhir.',
  ],
};

export const BANK_SOAL_TEMPLATE_SPEC: BatchTemplateSpec = {
  module: 'bankSoal',
  title: 'Batch Upload Bank Soal (Developer)',
  subtitle: 'Satu baris = satu butir soal. Baris dengan naskah sama digabung dengan ID deterministik.',
  fileBaseName: 'template-batch-bank-soal',
  headers: [
    'judul',
    'judulArab',
    'dirosahNama',
    'jenjang',
    'kelasMarhalah',
    'tahunAjaran',
    'semester',
    'jenisUjian',
    'templateKode',
    'bahasaDokumen',
    'statusDokumen',
    'durasiMenit',
    'tipe',
    'pertanyaan',
    'pertanyaanArab',
    'opsiA',
    'opsiB',
    'opsiC',
    'opsiD',
    'kunciJawaban',
    'bobotPoin',
  ],
  sampleRows: [
    [
      'UAS Nahwu Jurumiyah',
      'اختبار النحو الآجرومية',
      'Nahwu Jurumiyah',
      'Madin',
      'Ula 1',
      '2025/2026',
      'Ganjil',
      'UAS',
      'essay-10',
      'dwibahasa',
      'Draft',
      90,
      'essay',
      'Jelaskan pengertian Kalam menurut kitab Al-Jurumiyah!',
      'اشرح معنى الكلام عند ابن آجروم!',
      '',
      '',
      '',
      '',
      'Lafadz yang tersusun, memberi faidah, dan berbahasa Arab.',
      10,
    ],
  ],
  notes: [
    'templateKode contoh: essay-10 atau pg15-essay5 (atau kode template kustom aktif).',
    'tipe: pg atau essay. bobotPoin: angka > 0 hingga 100 per butir.',
    'Khusus Developer (Super Admin). Duplikat teks soal dalam satu naskah otomatis dilewati.',
  ],
};

// ============================================================================
// VALIDATORS
// ============================================================================

export function validateSantriBatch(params: {
  rawRows: Array<Record<string, string>>;
  existingSantri: Santri[];
  staffList: StaffAdmin[];
  activePondokId: string;
  currentUserUid: string;
  currentUserEmail: string;
  userJenjangAkses: JenjangAkses;
}): BatchValidationResult {
  const {
    rawRows,
    existingSantri,
    staffList,
    activePondokId,
    currentUserUid,
    currentUserEmail,
    userJenjangAkses,
  } = params;

  const pondokId = activePondokId || 'default';
  const existingById = new Map<string, Santri>();
  const existingByTenantNis = new Map<string, Santri>();
  existingSantri.forEach((s) => {
    existingById.set(s.id, s);
    const sPondok = s.pondokId?.trim() || 'default';
    if (sPondok === pondokId) {
      existingByTenantNis.set(s.nis.trim().toUpperCase(), s);
    }
  });

  const validJenjang: JenjangPendidikan[] = ['TPQ', 'Madin', 'Sekolah'];
  const validStatus: StatusSantri[] = [
    'Menetap',
    'Kalong',
    'Alumni',
    'Dikeluarkan',
    'Aktif',
    'Izin Pulang',
  ];

  const rows: BatchRowResult[] = rawRows.map((raw, idx) => {
    const rowNumber = idx + 1;
    const errors: string[] = [];
    const warnings: string[] = [];

    const nis = getField(raw, 'nis', 'nisn');
    const namaLengkap = getField(raw, 'namaLengkap', 'nama', 'namaSantri');
    const namaArab = getField(raw, 'namaArab');
    const jkRaw = getField(raw, 'jenisKelamin', 'jk', 'gender');
    const jenjangRaw = getField(raw, 'jenjang');
    const kelasMarhalah = getField(raw, 'kelasMarhalah', 'kelas', 'marhalah');
    const asrama = getField(raw, 'asrama', 'kamar');
    const namaWali = getField(raw, 'namaWali', 'wali');
    const namaWaliArab = getField(raw, 'namaWaliArab');
    const kontakWali = getField(raw, 'kontakWali', 'noWali', 'hpWali', 'teleponWali');
    const alamatRumah = getField(raw, 'alamatRumah', 'alamat', 'alamatLengkap');
    const statusRaw = getField(raw, 'status') || 'Menetap';
    const targetRaw = getField(raw, 'targetHafalanJuz', 'targetJuz') || '0';
    const capaianRaw = getField(raw, 'capaianHafalanJuz', 'capaianJuz') || '0';

    if (!nis || !FIELD_LIMITS.ID_PATTERN.test(nis) || nis.length < 2 || nis.length > 32) {
      errors.push('NISN wajib 2–32 karakter (huruf, angka, _ atau -).');
    }
    if (namaLengkap.length < 2 || namaLengkap.length > 120) {
      errors.push('namaLengkap wajib 2–120 karakter.');
    }

    const jenisKelamin: JenisKelamin =
      jkRaw.toLowerCase() === 'putri' || jkRaw.toLowerCase() === 'p'
        ? 'Putri'
        : jkRaw.toLowerCase() === 'putra' || jkRaw.toLowerCase() === 'l'
          ? 'Putra'
          : (errors.push('jenisKelamin harus Putra atau Putri.'), 'Putra');

    const matchedJenjang = validJenjang.find(
      (j) => j.toLowerCase() === jenjangRaw.toLowerCase()
    );
    const jenjang: JenjangPendidikan = matchedJenjang || 'Madin';
    if (!matchedJenjang) {
      errors.push('jenjang harus Madin, TPQ, atau Sekolah.');
    } else if (userJenjangAkses !== 'Semua' && jenjang !== userJenjangAkses) {
      errors.push(`Akses dibatasi pada jenjang ${userJenjangAkses}.`);
    }

    if (!kelasMarhalah || kelasMarhalah.length > 60) {
      errors.push('kelasMarhalah wajib diisi (maks 60 karakter).');
    }
    if (!asrama || asrama.length > 60) {
      errors.push('asrama wajib diisi (maks 60 karakter).');
    }
    if (namaWali.length < 2 || namaWali.length > 120) {
      errors.push('namaWali wajib 2–120 karakter.');
    }
    if (kontakWali.length < 6 || kontakWali.length > 30) {
      errors.push('kontakWali wajib 6–30 karakter.');
    }
    if (alamatRumah && alamatRumah.length > FIELD_LIMITS.ALAMAT_RUMAH_MAX) {
      errors.push(`alamatRumah maksimal ${FIELD_LIMITS.ALAMAT_RUMAH_MAX} karakter.`);
    }

    const matchedStatus = validStatus.find(
      (s) => s.toLowerCase() === statusRaw.toLowerCase()
    );
    const status: StatusSantri = matchedStatus || 'Menetap';
    if (!matchedStatus) {
      errors.push(`status tidak valid ("${statusRaw}").`);
    }

    const targetJuz = parseStrictNumber(targetRaw);
    const capaianJuz = parseStrictNumber(capaianRaw);
    if (targetJuz === null || targetJuz < 0 || targetJuz > 30) {
      errors.push('targetHafalanJuz harus angka 0–30.');
    }
    if (capaianJuz === null || capaianJuz < 0 || capaianJuz > 30) {
      errors.push('capaianHafalanJuz harus angka 0–30.');
    }

    const normalizedNis = nis.toUpperCase();
    const deterministicId = `santri-${sanitizeIdSegment(pondokId)}-${sanitizeIdSegment(normalizedNis)}`
      .slice(0, 128)
      .replace(/-+$/g, '');
    const existingMatch =
      existingByTenantNis.get(normalizedNis) || existingById.get(deterministicId);
    const docId = existingMatch?.id || deterministicId;

    if (docId.length > 128) {
      errors.push('ID dokumen melebihi 128 karakter.');
    }

    if (existingMatch && (existingMatch.status === 'Dikeluarkan' || existingMatch.daftarMerah)) {
      warnings.push('Tercatat pada Daftar Merah (Dikeluarkan).');
    }

    const isInvalid = errors.length > 0;
    const isUpdate = Boolean(existingMatch);
    const isDikeluarkan = status === 'Dikeluarkan';
    const sharedWithEmails = computeSharedEmailsForJenjang(
      jenjang,
      staffList,
      currentUserEmail
    );

    return {
      rowNumber,
      docId: nis ? docId : '-',
      action: isInvalid ? 'invalid' : isUpdate ? 'update' : 'create',
      summary: `${namaLengkap || '(tanpa nama)'} · ${nis || '-'}`,
      detail: `${jenjang} — ${kelasMarhalah || '-'} · Wali: ${namaWali || '-'}`,
      scoreLabel: `Juz ${capaianJuz ?? 0}/${targetJuz ?? 0}`,
      errors,
      warnings,
      raw,
      applyToBatch: isInvalid
        ? undefined
        : (batch) => {
            const ref = doc(db, 'santri', docId);
            const common = {
              namaLengkap: namaLengkap.slice(0, 120),
              namaArab: namaArab.slice(0, 180),
              jenisKelamin,
              jenjang,
              kelasMarhalah: kelasMarhalah.slice(0, 60),
              asrama: asrama.slice(0, 60),
              namaWali: namaWali.slice(0, 120),
              namaWaliArab: namaWaliArab.slice(0, 180),
              kontakWali: kontakWali.slice(0, 30),
              ...(alamatRumah ? { alamatRumah: alamatRumah.slice(0, FIELD_LIMITS.ALAMAT_RUMAH_MAX) } : {}),
              status,
              daftarMerah: isDikeluarkan,
              alasanDikeluarkan: isDikeluarkan ? existingMatch?.alasanDikeluarkan || '' : '',
              tanggalDikeluarkan: isDikeluarkan
                ? existingMatch?.tanggalDikeluarkan || getTodayISO()
                : '',
              targetHafalanJuz: Math.round((targetJuz ?? 0) * 10) / 10,
              capaianHafalanJuz: Math.round((capaianJuz ?? 0) * 10) / 10,
              pondokId,
              sharedWithEmails,
              updatedAt: serverTimestamp(),
            };
            if (isUpdate) {
              batch.update(ref, common);
            } else {
              batch.set(ref, {
                ...common,
                nis: nis.slice(0, 32),
                createdBy: currentUserUid,
                createdAt: serverTimestamp(),
              });
            }
          },
    };
  });

  const duplicateWarnings = deduplicateInFile(rows, 'pondokId + NISN');
  return finalizeResult(rows, duplicateWarnings);
}

export function validateLaporanBatch(params: {
  rawRows: Array<Record<string, string>>;
  santriList: Santri[];
  dirosahList: DirosahItem[];
  pengajarList: DirektoriPengajar[];
  taftisanList: TaftisanKitab[];
  existingLaporan: LaporanAkademik[];
  staffList: StaffAdmin[];
  defaultTahunAjaran: string;
  defaultSemester: SemesterAktif;
  activePondokId: string;
  currentUserUid: string;
  currentUserEmail: string;
  isAdmin: boolean;
  userJenjangAkses: JenjangAkses;
}): BatchValidationResult {
  const {
    rawRows,
    santriList,
    dirosahList,
    pengajarList,
    taftisanList,
    existingLaporan,
    staffList,
    defaultTahunAjaran,
    defaultSemester,
    activePondokId,
    currentUserUid,
    currentUserEmail,
    isAdmin,
    userJenjangAkses,
  } = params;

  const pondokId = activePondokId || 'default';
  const existingById = new Map<string, LaporanAkademik>();
  const existingByComposite = new Map<string, LaporanAkademik>();
  existingLaporan.forEach((lap) => {
    existingById.set(lap.id, lap);
    const pKey = lap.periodeKey || normalizePeriodKey(lap.periode);
    const dKey = lap.dirosahId || normKey(lap.kitabMateri);
    const isUjian = Boolean(lap.isUjianSemester);
    existingByComposite.set(`${lap.santriId}__${dKey}__${pKey}__${isUjian ? 'u' : 'h'}`, lap);
  });

  const taftisanById = new Map<string, TaftisanKitab>();
  taftisanList.forEach((t) => taftisanById.set(t.id, t));

  const validJenisPeriode: JenisPeriode[] = ['Pekanan', 'Bulanan', 'Semester'];

  const findSantri = (key: string): Santri | undefined => {
    const lk = normKey(key);
    return santriList.find(
      (s) =>
        s.id.toLowerCase() === lk ||
        s.nis.toLowerCase() === lk ||
        normKey(s.namaLengkap) === lk
    );
  };

  const findDirosah = (key: string): DirosahItem | undefined => {
    const lk = normKey(key);
    return dirosahList.find(
      (d) => d.id.toLowerCase() === lk || normKey(d.nama) === lk
    );
  };

  const findPengajar = (key: string): DirektoriPengajar | undefined => {
    const lk = normKey(key);
    if (!lk) return pengajarList[0];
    return pengajarList.find(
      (p) => p.id.toLowerCase() === lk || normKey(p.nama) === lk
    );
  };

  const rows: BatchRowResult[] = rawRows.map((raw, idx) => {
    const rowNumber = idx + 1;
    const errors: string[] = [];

    const periode = getField(raw, 'periode');
    const periodeKey = normalizePeriodKey(periode);
    const jenisPeriodeRaw = getField(raw, 'jenisPeriode') || 'Semester';
    const tahunAjaran = getField(raw, 'tahunAjaran') || defaultTahunAjaran;
    const semesterRaw = getField(raw, 'semester') || defaultSemester;
    const tanggalInput = getField(raw, 'tanggalInput') || getTodayISO();
    const santriRef = getField(raw, 'santriNisAtauNama', 'santriId', 'nis', 'namaSantri');
    const dirosahRef = getField(raw, 'dirosahNama', 'dirosahId', 'kitabMateri');
    const pengajarRef = getField(raw, 'pengajarNama', 'pengajarId', 'pengajar');
    const isUjianSemester = parseBoolFlag(getField(raw, 'isUjianSemester', 'ujianSemester'));
    const hafalanSuratTerakhir = getField(raw, 'hafalanSuratTerakhir', 'suratTerakhir') || '-';
    const capaianJuzRaw = getField(raw, 'capaianJuz') || '0';
    const nilaiTahfidzRaw = getField(raw, 'nilaiTahfidz');
    const nilaiDiniyahRaw = getField(raw, 'nilaiDiniyah');
    const nilaiAkhlakRaw = getField(raw, 'nilaiAkhlak');
    const nilaiSyafaatRaw = getField(raw, 'nilaiSyafaat') || '0';
    const catatanPerkembangan = getField(raw, 'catatanPerkembangan', 'catatan').slice(0, 600);

    if (!periode || periode.length < 3 || periode.length > 40) {
      errors.push('periode wajib 3–40 karakter.');
    }
    const matchedJenis = validJenisPeriode.find(
      (j) => j.toLowerCase() === jenisPeriodeRaw.toLowerCase()
    );
    const jenisPeriode: JenisPeriode = matchedJenis || 'Semester';
    if (!matchedJenis) errors.push('jenisPeriode harus Pekanan, Bulanan, atau Semester.');

    const semester: SemesterAktif =
      semesterRaw.toLowerCase() === 'genap'
        ? 'Genap'
        : semesterRaw.toLowerCase() === 'ganjil'
          ? 'Ganjil'
          : (errors.push('semester harus Ganjil atau Genap.'), defaultSemester);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalInput)) {
      errors.push('tanggalInput harus format YYYY-MM-DD.');
    }

    const santri = findSantri(santriRef);
    if (!santri) errors.push(`Santri tidak ditemukan ("${santriRef || '-'}").`);
    const dirosah = findDirosah(dirosahRef);
    if (!dirosah) errors.push(`Dirosah tidak ditemukan ("${dirosahRef || '-'}").`);
    const pengajar = findPengajar(pengajarRef);
    if (!pengajar) errors.push(`Pengajar tidak ditemukan di direktori ("${pengajarRef || '-'}").`);

    if (santri && userJenjangAkses !== 'Semua' && (santri.jenjang || 'Madin') !== userJenjangAkses) {
      errors.push(`Akses dibatasi pada jenjang ${userJenjangAkses}.`);
    }

    const capaianJuz = parseStrictNumber(capaianJuzRaw);
    const nilaiTahfidz = parseStrictNumber(nilaiTahfidzRaw);
    const nilaiDiniyah = parseStrictNumber(nilaiDiniyahRaw);
    const nilaiAkhlak = parseStrictNumber(nilaiAkhlakRaw);
    const nilaiSyafaat = parseStrictNumber(nilaiSyafaatRaw);

    if (capaianJuz === null || capaianJuz < 0 || capaianJuz > 30) {
      errors.push('capaianJuz harus angka 0–30.');
    }
    if (nilaiTahfidz === null || nilaiTahfidz < 0 || nilaiTahfidz > 100) {
      errors.push('nilaiTahfidz harus angka 0–100.');
    }
    if (nilaiDiniyah === null || nilaiDiniyah < 0 || nilaiDiniyah > 100) {
      errors.push('nilaiDiniyah harus angka 0–100.');
    }
    if (nilaiAkhlak === null || nilaiAkhlak < 0 || nilaiAkhlak > 100) {
      errors.push('nilaiAkhlak harus angka 0–100.');
    }
    if (nilaiSyafaat === null || nilaiSyafaat < 0 || nilaiSyafaat > 100) {
      errors.push('nilaiSyafaat harus angka 0–100.');
    }

    // Enforce firestore.rules hasValidTaftisan() when isUjianSemester === true
    let taftisanDocId = '';
    if (isUjianSemester && santri && dirosah && periodeKey) {
      taftisanDocId = buildTaftisanDocId(periodeKey, dirosah.id, santri.id);
      const tDoc = taftisanById.get(taftisanDocId);
      if (!tDoc || !isValidTaftisanNumericScore(tDoc.nilaiTaftisan)) {
        errors.push(`Prasyarat taftisanKitab belum ada (${taftisanDocId}).`);
      }
    }

    const compositeKey =
      santri && dirosah && periodeKey
        ? `${santri.id}__${dirosah.id}__${periodeKey}__${isUjianSemester ? 'u' : 'h'}`
        : '';
    const deterministicId =
      santri && dirosah && periodeKey
        ? `lap-${sanitizeIdSegment(periodeKey)}-${sanitizeIdSegment(dirosah.id)}-${sanitizeIdSegment(santri.id)}-${isUjianSemester ? 'u' : 'h'}`
            .slice(0, 128)
            .replace(/-+$/g, '')
        : '';
    const existingMatch =
      (compositeKey ? existingByComposite.get(compositeKey) : undefined) ||
      (deterministicId ? existingById.get(deterministicId) : undefined);
    const docId = existingMatch?.id || deterministicId;

    if (existingMatch && !isAdmin && (existingMatch.isLocked || existingMatch.statusVerifikasi === 'Dikunci')) {
      errors.push('Laporan sudah Dikunci.');
    }

    const isInvalid = errors.length > 0;
    const isUpdate = Boolean(existingMatch);
    const effectiveJenjang = santri?.jenjang || 'Madin';
    const sharedWithEmails = computeSharedEmailsForJenjang(
      effectiveJenjang,
      staffList,
      currentUserEmail
    );

    const predikat = hitungPredikat(
      nilaiTahfidz ?? 0,
      nilaiDiniyah ?? 0,
      nilaiAkhlak ?? 0,
      [],
      nilaiSyafaat ?? 0
    );

    return {
      rowNumber,
      docId: docId || '-',
      action: isInvalid ? 'invalid' : isUpdate ? 'update' : 'create',
      summary: `${santri?.namaLengkap || santriRef || '-'} · ${isUjianSemester ? 'Ujian' : jenisPeriode}`,
      detail: `${dirosah?.nama || dirosahRef || '-'} · ${periode || '-'}`,
      scoreLabel:
        nilaiDiniyah !== null && nilaiTahfidz !== null && nilaiAkhlak !== null
          ? `T:${nilaiTahfidz} D:${nilaiDiniyah} A:${nilaiAkhlak}`
          : '-',
      errors,
      raw,
      applyToBatch:
        isInvalid ||
        !santri ||
        !dirosah ||
        !pengajar ||
        capaianJuz === null ||
        nilaiTahfidz === null ||
        nilaiDiniyah === null ||
        nilaiAkhlak === null ||
        nilaiSyafaat === null
          ? undefined
          : (batch) => {
              const ref = doc(db, 'laporanAkademik', docId);
              const common = {
                jenjang: effectiveJenjang,
                pengajarId: pengajar.id,
                pengajarNama: pengajar.nama.slice(0, 120),
                periode: periode.slice(0, 40),
                jenisPeriode,
                tanggalInput,
                hafalanSuratTerakhir: hafalanSuratTerakhir.slice(0, 100),
                capaianJuz: Math.round(capaianJuz * 10) / 10,
                nilaiTahfidz: Math.round(nilaiTahfidz),
                kitabMateri: dirosah.nama.slice(0, 120),
                nilaiDiniyah: Math.round(nilaiDiniyah),
                nilaiAkhlak: Math.round(nilaiAkhlak),
                aspekTambahan: existingMatch?.aspekTambahan || [],
                nilaiSyafaat: Math.round(nilaiSyafaat),
                predikat,
                catatanPerkembangan,
                tahunAjaran: tahunAjaran.slice(0, 20),
                semester,
                pondokId,
                dirosahId: dirosah.id,
                periodeKey,
                isUjianSemester,
                ...(isUjianSemester ? { taftisanDocId } : { taftisanDocId: '' }),
                sharedWithEmails,
                updatedAt: serverTimestamp(),
              };
              if (isUpdate) {
                batch.update(ref, common);
              } else {
                batch.set(ref, {
                  ...common,
                  santriId: santri.id,
                  santriNama: santri.namaLengkap.slice(0, 120),
                  kelasMarhalah: santri.kelasMarhalah.slice(0, 60),
                  statusVerifikasi: 'Draf',
                  isLocked: false,
                  createdBy: currentUserUid,
                  createdAt: serverTimestamp(),
                });
              }
            },
    };
  });

  const duplicateWarnings = deduplicateInFile(rows, 'periode + dirosah + santri');
  return finalizeResult(rows, duplicateWarnings);
}

export function validateTaftisanBatch(params: {
  rawRows: Array<Record<string, string>>;
  santriList: Santri[];
  dirosahList: DirosahItem[];
  existingTaftisan: TaftisanKitab[];
  defaultPeriodeLabel: string;
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  userJenjangAkses: JenjangAkses;
}): BatchValidationResult {
  const {
    rawRows,
    santriList,
    dirosahList,
    existingTaftisan,
    defaultPeriodeLabel,
    activePondokId,
    currentUserUid,
    isAdmin,
    userJenjangAkses,
  } = params;

  const existingById = new Map<string, TaftisanKitab>();
  existingTaftisan.forEach((t) => existingById.set(t.id, t));
  const validStatusKitab: StatusTaftisanKitab[] = ['Lengkap', 'Sebagian', 'Belum'];

  const findSantri = (key: string): Santri | undefined => {
    const lk = normKey(key);
    return santriList.find(
      (s) =>
        s.id.toLowerCase() === lk ||
        s.nis.toLowerCase() === lk ||
        normKey(s.namaLengkap) === lk
    );
  };

  const findDirosah = (key: string): DirosahItem | undefined => {
    const lk = normKey(key);
    return dirosahList.find(
      (d) => d.id.toLowerCase() === lk || normKey(d.nama) === lk
    );
  };

  const rows: BatchRowResult[] = rawRows.map((raw, idx) => {
    const rowNumber = idx + 1;
    const errors: string[] = [];

    const periodeRaw = getField(raw, 'periode', 'periodeKey') || defaultPeriodeLabel;
    const periodeKey = normalizePeriodKey(periodeRaw);
    const santriRef = getField(raw, 'santriNisAtauNama', 'santriId', 'nis', 'namaSantri', 'santri');
    const dirosahRef = getField(raw, 'dirosahNama', 'dirosahId', 'dirosah', 'mapel', 'kitab');
    const nilaiRaw = getField(raw, 'nilaiTaftisan', 'nilai', 'skor');
    const statusRaw = getField(raw, 'statusKitab', 'status') || 'Lengkap';
    const catatan = getField(raw, 'catatan').slice(0, 250);

    if (!periodeKey) errors.push('periode wajib diisi.');

    const santri = findSantri(santriRef);
    if (!santri) errors.push(`Santri tidak ditemukan ("${santriRef || '-'}").`);
    const dirosah = findDirosah(dirosahRef);
    if (!dirosah) errors.push(`Dirosah tidak ditemukan ("${dirosahRef || '-'}").`);

    if (santri && userJenjangAkses !== 'Semua' && (santri.jenjang || 'Madin') !== userJenjangAkses) {
      errors.push(`Akses dibatasi pada jenjang ${userJenjangAkses}.`);
    }

    const score = parseStrictNumber(nilaiRaw);
    if (score === null || score < 0 || score > 100) {
      errors.push('nilaiTaftisan harus angka antara 0 sampai 100.');
    }

    const matchedStatus = validStatusKitab.find(
      (st) => st.toLowerCase() === statusRaw.toLowerCase()
    );
    if (!matchedStatus) {
      errors.push('statusKitab harus Lengkap, Sebagian, atau Belum.');
    }

    const docId =
      santri && dirosah && periodeKey
        ? buildTaftisanDocId(periodeKey, dirosah.id, santri.id)
        : '';
    if (docId && docId.length > 128) {
      errors.push('ID dokumen melebihi 128 karakter.');
    }

    const existing = docId ? existingById.get(docId) : undefined;
    if (existing && !isAdmin && existing.createdBy !== currentUserUid) {
      errors.push('Data sudah diinput staf lain (hanya Admin/pembuat dapat mengubah).');
    }

    const isInvalid = errors.length > 0;
    const isUpdate = Boolean(existing);
    const pondokId = activePondokId || 'default';

    return {
      rowNumber,
      docId: docId || '-',
      action: isInvalid ? 'invalid' : isUpdate ? 'update' : 'create',
      summary: `${santri?.namaLengkap || santriRef || '-'}`,
      detail: `${dirosah?.nama || dirosahRef || '-'} · ${periodeKey || '-'}`,
      scoreLabel: score !== null ? `${score}` : '-',
      errors,
      raw,
      applyToBatch:
        isInvalid || !santri || !dirosah || score === null || !matchedStatus
          ? undefined
          : (batch) => {
              const ref = doc(db, 'taftisanKitab', docId);
              if (isUpdate) {
                batch.update(ref, {
                  santriNama: santri.namaLengkap.slice(0, 120),
                  dirosahNama: dirosah.nama.slice(0, 120),
                  jenjang: santri.jenjang || 'Madin',
                  kelasMarhalah: santri.kelasMarhalah.slice(0, 60),
                  nilaiTaftisan: score,
                  statusKitab: matchedStatus,
                  catatan,
                  updatedAt: serverTimestamp(),
                });
              } else {
                batch.set(ref, {
                  santriId: santri.id,
                  santriNama: santri.namaLengkap.slice(0, 120),
                  dirosahId: dirosah.id,
                  dirosahNama: dirosah.nama.slice(0, 120),
                  jenjang: santri.jenjang || 'Madin',
                  kelasMarhalah: santri.kelasMarhalah.slice(0, 60),
                  periodeKey,
                  nilaiTaftisan: score,
                  statusKitab: matchedStatus,
                  catatan,
                  pondokId,
                  createdBy: currentUserUid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            },
    };
  });

  const duplicateWarnings = deduplicateInFile(rows, 'periode + dirosah + santri');
  return finalizeResult(rows, duplicateWarnings);
}

export function validateAkhlakBatch(params: {
  rawRows: Array<Record<string, string>>;
  santriList: Santri[];
  dirosahList: DirosahItem[];
  existingAkhlak: NilaiAkhlakMingguan[];
  defaultBulan: string;
  defaultTahunAjaran: string;
  defaultSemester: SemesterAktif;
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  userJenjangAkses: JenjangAkses;
}): BatchValidationResult {
  const {
    rawRows,
    santriList,
    dirosahList,
    existingAkhlak,
    defaultBulan,
    defaultTahunAjaran,
    defaultSemester,
    activePondokId,
    currentUserUid,
    isAdmin,
    userJenjangAkses,
  } = params;

  const existingById = new Map<string, NilaiAkhlakMingguan>();
  existingAkhlak.forEach((a) => existingById.set(a.id, a));

  const findSantri = (key: string): Santri | undefined => {
    const lk = normKey(key);
    return santriList.find(
      (s) =>
        s.id.toLowerCase() === lk ||
        s.nis.toLowerCase() === lk ||
        normKey(s.namaLengkap) === lk
    );
  };

  const findDirosah = (key: string): DirosahItem | undefined => {
    const lk = normKey(key);
    return dirosahList.find(
      (d) => d.id.toLowerCase() === lk || normKey(d.nama) === lk
    );
  };

  const rows: BatchRowResult[] = rawRows.map((raw, idx) => {
    const rowNumber = idx + 1;
    const errors: string[] = [];

    const bulan = getField(raw, 'bulan') || defaultBulan;
    const mingguRaw = getField(raw, 'mingguKe', 'minggu');
    const tahunAjaran = getField(raw, 'tahunAjaran') || defaultTahunAjaran;
    const semesterRaw = getField(raw, 'semester') || defaultSemester;
    const santriRef = getField(raw, 'santriNisAtauNama', 'santriId', 'nis', 'namaSantri', 'santri');
    const dirosahRef = getField(raw, 'dirosahNama', 'dirosahId', 'dirosah', 'mapel');
    const nilaiRaw = getField(raw, 'nilaiAkhlak', 'nilai', 'skor');
    const catatan = getField(raw, 'catatan').slice(0, 250);

    if (!/^\d{4}-\d{2}$/.test(bulan)) {
      errors.push('bulan harus format YYYY-MM.');
    }
    const mingguNum = parseStrictNumber(mingguRaw);
    const mingguKe = mingguNum !== null ? Math.round(mingguNum) : NaN;
    if (mingguNum === null || !Number.isInteger(mingguNum) || mingguKe < 1 || mingguKe > 5) {
      errors.push('mingguKe harus bilangan bulat 1–5.');
    }
    if (tahunAjaran.length < 4 || tahunAjaran.length > 20) {
      errors.push('tahunAjaran wajib 4–20 karakter.');
    }
    const semester: SemesterAktif =
      semesterRaw.toLowerCase() === 'genap'
        ? 'Genap'
        : semesterRaw.toLowerCase() === 'ganjil'
          ? 'Ganjil'
          : (errors.push('semester harus Ganjil atau Genap.'), defaultSemester);

    const santri = findSantri(santriRef);
    if (!santri) errors.push(`Santri tidak ditemukan ("${santriRef || '-'}").`);
    const dirosah = findDirosah(dirosahRef);
    if (!dirosah) errors.push(`Dirosah tidak ditemukan ("${dirosahRef || '-'}").`);

    if (santri && userJenjangAkses !== 'Semua' && (santri.jenjang || 'Madin') !== userJenjangAkses) {
      errors.push(`Akses dibatasi pada jenjang ${userJenjangAkses}.`);
    }

    const score = parseStrictNumber(nilaiRaw);
    if (score === null || score < 0 || score > 100) {
      errors.push('nilaiAkhlak harus angka antara 0 sampai 100.');
    }

    const docId =
      santri && dirosah && /^\d{4}-\d{2}$/.test(bulan) && mingguKe >= 1 && mingguKe <= 5
        ? buildAkhlakMingguanDocId(bulan, mingguKe, dirosah.id, santri.id)
        : '';
    if (docId && docId.length > 128) {
      errors.push('ID dokumen melebihi 128 karakter.');
    }

    const existing = docId ? existingById.get(docId) : undefined;
    if (existing && !isAdmin) {
      if (existing.isLocked || existing.statusVerifikasi === 'Dikunci') {
        errors.push('Data sudah Dikunci wali kelas/admin.');
      } else if (existing.createdBy !== currentUserUid) {
        errors.push('Data dibuat staf lain (hanya Admin/pembuat dapat mengubah).');
      }
    }

    const isInvalid = errors.length > 0;
    const isUpdate = Boolean(existing);
    const pondokId = activePondokId || 'default';

    return {
      rowNumber,
      docId: docId || '-',
      action: isInvalid ? 'invalid' : isUpdate ? 'update' : 'create',
      summary: `${santri?.namaLengkap || santriRef || '-'}`,
      detail: `${dirosah?.nama || dirosahRef || '-'} · ${bulan} M${Number.isFinite(mingguKe) ? mingguKe : '?'}`,
      scoreLabel: score !== null ? `${Math.round(score)}` : '-',
      errors,
      raw,
      applyToBatch:
        isInvalid || !santri || !dirosah || score === null
          ? undefined
          : (batch) => {
              const ref = doc(db, 'nilaiAkhlakMingguan', docId);
              if (isUpdate) {
                batch.update(ref, {
                  santriNama: santri.namaLengkap.slice(0, 120),
                  dirosahNama: dirosah.nama.slice(0, 120),
                  jenjang: santri.jenjang || 'Madin',
                  kelasMarhalah: santri.kelasMarhalah.slice(0, 60),
                  tahunAjaran: tahunAjaran.slice(0, 20),
                  semester,
                  nilaiAkhlak: Math.round(score),
                  catatan,
                  updatedAt: serverTimestamp(),
                });
              } else {
                batch.set(ref, {
                  santriId: santri.id,
                  santriNama: santri.namaLengkap.slice(0, 120),
                  dirosahId: dirosah.id,
                  dirosahNama: dirosah.nama.slice(0, 120),
                  jenjang: santri.jenjang || 'Madin',
                  kelasMarhalah: santri.kelasMarhalah.slice(0, 60),
                  bulan,
                  mingguKe,
                  tahunAjaran: tahunAjaran.slice(0, 20),
                  semester,
                  nilaiAkhlak: Math.round(score),
                  catatan,
                  statusVerifikasi: 'Draf',
                  isLocked: false,
                  pondokId,
                  createdBy: currentUserUid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            },
    };
  });

  const duplicateWarnings = deduplicateInFile(rows, 'bulan + minggu + dirosah + santri');
  return finalizeResult(rows, duplicateWarnings);
}

export function validateBankSoalBatch(params: {
  rawRows: Array<Record<string, string>>;
  dirosahList: DirosahItem[];
  templateSoalList: TemplateSoal[];
  existingBankSoal: BankSoal[];
  defaultTahunAjaran: string;
  defaultSemester: SemesterAktif;
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  userJenjangAkses: JenjangAkses;
}): BatchValidationResult {
  const {
    rawRows,
    dirosahList,
    templateSoalList,
    existingBankSoal,
    defaultTahunAjaran,
    defaultSemester,
    activePondokId,
    currentUserUid,
    isAdmin,
    userJenjangAkses,
  } = params;

  const existingById = new Map<string, BankSoal>();
  existingBankSoal.forEach((b) => existingById.set(b.id, b));

  const savedCodes = new Set(templateSoalList.map((t) => t.kode.toLowerCase()));
  const allTemplates: TemplateSoal[] = [
    ...templateSoalList,
    ...BUILT_IN_TEMPLATE_PRESETS.filter((p) => !savedCodes.has(p.kode.toLowerCase())).map((p) => ({
      id: p.id,
      kode: p.kode,
      nama: p.nama,
      namaArab: p.namaArab,
      deskripsi: p.deskripsi,
      jenjang: 'Semua' as JenjangAkses,
      sections: p.sections,
      totalSoal: p.totalSoal,
      totalPoin: p.totalPoin,
      aktif: true,
      isSystemPreset: true,
      pondokId: activePondokId || 'default',
      createdBy: 'system',
    })),
  ];

  const validJenjang: JenjangPendidikan[] = ['TPQ', 'Madin', 'Sekolah'];
  const validJenisUjian: JenisUjianSoal[] = ['UTS', 'UAS', 'Taftisan', 'Harian', 'Custom'];
  const validBahasa: BahasaDokumen[] = ['latin', 'arab', 'dwibahasa'];
  const validStatus: StatusBankSoal[] = ['Draft', 'Siap Cetak', 'Final'];

  const findDirosah = (key: string): DirosahItem | undefined => {
    const lk = normKey(key);
    return dirosahList.find(
      (d) => d.id.toLowerCase() === lk || normKey(d.nama) === lk
    );
  };

  const findTemplate = (key: string): TemplateSoal | undefined => {
    const lk = normKey(key);
    return allTemplates.find(
      (t) => t.id.toLowerCase() === lk || t.kode.toLowerCase() === lk || normKey(t.nama) === lk
    );
  };

  interface GroupedNaskah {
    docId: string;
    judul: string;
    judulArab: string;
    dirosah: DirosahItem;
    jenjang: JenjangPendidikan;
    kelasMarhalah: string;
    tahunAjaran: string;
    semester: SemesterAktif;
    jenisUjian: JenisUjianSoal;
    template: TemplateSoal;
    bahasaDokumen: BahasaDokumen;
    statusDokumen: StatusBankSoal;
    durasiMenit?: number;
    butir: ButirSoal[];
    seenTexts: Set<string>;
    rowIndices: number[];
  }

  const groups = new Map<string, GroupedNaskah>();
  const rows: BatchRowResult[] = [];
  const duplicateWarnings: string[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const errors: string[] = [];

    const judul = getField(raw, 'judul', 'judulNaskah');
    const judulArab = getField(raw, 'judulArab');
    const dirosahRef = getField(raw, 'dirosahNama', 'dirosahId', 'dirosah');
    const jenjangRaw = getField(raw, 'jenjang') || 'Madin';
    const kelasMarhalah = getField(raw, 'kelasMarhalah', 'kelas') || 'Ula 1';
    const tahunAjaran = getField(raw, 'tahunAjaran') || defaultTahunAjaran;
    const semesterRaw = getField(raw, 'semester') || defaultSemester;
    const jenisRaw = getField(raw, 'jenisUjian', 'jenis') || 'UAS';
    const templateRef = getField(raw, 'templateKode', 'templateId', 'template') || 'essay-10';
    const bahasaRaw = getField(raw, 'bahasaDokumen', 'bahasa') || 'dwibahasa';
    const statusRaw = getField(raw, 'statusDokumen', 'status') || 'Draft';
    const durasiRaw = getField(raw, 'durasiMenit', 'durasi');
    const tipeRaw = getField(raw, 'tipe', 'tipeSoal').toLowerCase();
    const pertanyaan = getField(raw, 'pertanyaan', 'soal');
    const pertanyaanArab = getField(raw, 'pertanyaanArab', 'soalArab');
    const opsiA = getField(raw, 'opsiA', 'a');
    const opsiB = getField(raw, 'opsiB', 'b');
    const opsiC = getField(raw, 'opsiC', 'c');
    const opsiD = getField(raw, 'opsiD', 'd');
    const kunciJawaban = getField(raw, 'kunciJawaban', 'kunci');
    const bobotRaw = getField(raw, 'bobotPoin', 'bobot', 'poin');

    if (judul.length < 2 || judul.length > 140) {
      errors.push('judul wajib 2–140 karakter.');
    }
    const dirosah = findDirosah(dirosahRef);
    if (!dirosah) errors.push(`Dirosah tidak ditemukan ("${dirosahRef || '-'}").`);

    const matchedJenjang = validJenjang.find(
      (j) => j.toLowerCase() === jenjangRaw.toLowerCase()
    );
    const jenjang: JenjangPendidikan = matchedJenjang || 'Madin';
    if (!matchedJenjang) {
      errors.push('jenjang harus Madin, TPQ, atau Sekolah.');
    } else if (userJenjangAkses !== 'Semua' && jenjang !== userJenjangAkses) {
      errors.push(`Akses dibatasi pada jenjang ${userJenjangAkses}.`);
    }

    const semester: SemesterAktif =
      semesterRaw.toLowerCase() === 'genap'
        ? 'Genap'
        : semesterRaw.toLowerCase() === 'ganjil'
          ? 'Ganjil'
          : (errors.push('semester harus Ganjil atau Genap.'), defaultSemester);

    const matchedJenis = validJenisUjian.find(
      (j) => j.toLowerCase() === jenisRaw.toLowerCase()
    );
    const jenisUjian: JenisUjianSoal = matchedJenis || 'UAS';
    if (!matchedJenis) errors.push(`jenisUjian tidak valid ("${jenisRaw}").`);

    const template = findTemplate(templateRef);
    if (!template) errors.push(`templateKode tidak ditemukan ("${templateRef}").`);

    const matchedBahasa = validBahasa.find(
      (b) => b.toLowerCase() === bahasaRaw.toLowerCase()
    );
    const bahasaDokumen: BahasaDokumen = matchedBahasa || 'dwibahasa';
    if (!matchedBahasa) errors.push('bahasaDokumen harus latin, arab, atau dwibahasa.');

    const matchedStatus = validStatus.find(
      (s) => s.toLowerCase() === statusRaw.toLowerCase()
    );
    const statusDokumen: StatusBankSoal = matchedStatus || 'Draft';
    if (!matchedStatus) errors.push('statusDokumen harus Draft, Siap Cetak, atau Final.');
    if (statusDokumen === 'Final' && !isAdmin) {
      errors.push('Hanya Admin yang dapat menetapkan status Final.');
    }

    const parsedDurasi = durasiRaw ? parseStrictNumber(durasiRaw) : null;
    if (durasiRaw && (parsedDurasi === null || parsedDurasi < 5 || parsedDurasi > 300)) {
      errors.push('durasiMenit harus 5–300 menit.');
    }

    const tipe: TipeSoal =
      tipeRaw === 'pg' || tipeRaw === 'pilihan ganda'
        ? 'pg'
        : tipeRaw === 'essay' || tipeRaw === 'uraian'
          ? 'essay'
          : (errors.push('tipe harus pg atau essay.'), 'essay');

    if (!pertanyaan && !pertanyaanArab) {
      errors.push('Isi minimal pertanyaan atau pertanyaanArab.');
    }
    const bobotPoin = parseStrictNumber(bobotRaw);
    if (bobotPoin === null || bobotPoin <= 0 || bobotPoin > 100) {
      errors.push('bobotPoin harus angka > 0 hingga 100.');
    }

    const docId =
      dirosah && judul
        ? `soal-${sanitizeIdSegment(dirosah.id)}-${sanitizeIdSegment(kelasMarhalah)}-${sanitizeIdSegment(tahunAjaran)}-${sanitizeIdSegment(semester)}-${sanitizeIdSegment(judul)}`
            .slice(0, 120)
            .replace(/-+$/g, '')
        : '';

    const existing = docId ? existingById.get(docId) : undefined;
    if (existing && !isAdmin) {
      if (existing.statusDokumen === 'Final') {
        errors.push('Naskah sudah berstatus Final (terkunci).');
      } else if (existing.createdBy !== currentUserUid) {
        errors.push('Naskah dibuat staf lain.');
      }
    }

    let isDupQuestion = false;
    if (errors.length === 0 && dirosah && template && bobotPoin !== null) {
      let group = groups.get(docId);
      if (!group) {
        group = {
          docId,
          judul: judul.slice(0, 140),
          judulArab: judulArab.slice(0, 200),
          dirosah,
          jenjang,
          kelasMarhalah: kelasMarhalah.slice(0, 60),
          tahunAjaran: tahunAjaran.slice(0, 20),
          semester,
          jenisUjian,
          template,
          bahasaDokumen,
          statusDokumen,
          durasiMenit: parsedDurasi !== null ? Math.round(parsedDurasi) : undefined,
          butir: [],
          seenTexts: new Set(),
          rowIndices: [],
        };
        groups.set(docId, group);
      }

      const qSig = `${tipe}__${normKey(pertanyaan)}__${normKey(pertanyaanArab)}`;
      if (group.seenTexts.has(qSig)) {
        isDupQuestion = true;
        duplicateWarnings.push(
          `Baris #${rowNumber}: teks soal duplikat di dalam naskah "${judul}" — dilewati otomatis.`
        );
      } else {
        group.seenTexts.add(qSig);
        const nomor = group.butir.length + 1;
        group.butir.push({
          id: `q-${tipe}-${nomor}`,
          nomor,
          tipe,
          pertanyaan: pertanyaan.slice(0, 600),
          pertanyaanArab: pertanyaanArab.slice(0, 600),
          ...(tipe === 'pg'
            ? {
                opsiA: opsiA.slice(0, 200),
                opsiB: opsiB.slice(0, 200),
                opsiC: opsiC.slice(0, 200),
                opsiD: opsiD.slice(0, 200),
              }
            : {}),
          kunciJawaban: kunciJawaban.slice(0, 500),
          bobotPoin,
        });
        group.rowIndices.push(idx);
      }
    }

    rows.push({
      rowNumber,
      docId: docId || '-',
      action:
        errors.length > 0
          ? 'invalid'
          : isDupQuestion
            ? 'skipped'
            : existing
              ? 'update'
              : 'create',
      summary: `${judul || '-'} · ${tipe.toUpperCase()}`,
      detail: `${dirosah?.nama || dirosahRef || '-'} · ${kelasMarhalah} (${template?.kode || templateRef})`,
      scoreLabel: bobotPoin !== null ? `${bobotPoin} pt` : '-',
      errors,
      warnings: isDupQuestion ? ['Soal duplikat dalam naskah yang sama — dilewati otomatis.'] : undefined,
      raw,
    });
  });

  // Group-level validation (totalSoal <= 100, totalPoin <= 1000, preset check on non-Draft)
  const pondokId = activePondokId || 'default';
  groups.forEach((group) => {
    const check = validateSoalAgainstTemplate(group.butir, group.template);
    const groupErrors: string[] = [];
    if (group.butir.length > 100) {
      groupErrors.push('Jumlah butir melebihi batas 100 soal per naskah.');
    }
    if (check.actualTotalPoin <= 0 || check.actualTotalPoin > 1000) {
      groupErrors.push(`Total poin naskah (${check.actualTotalPoin}) harus 1–1000.`);
    }
    if (group.statusDokumen !== 'Draft' && !check.valid) {
      groupErrors.push(`Preset "${group.template.nama}": ${check.warnings.join(' ')}`);
    }

    if (groupErrors.length > 0) {
      group.rowIndices.forEach((rIdx) => {
        rows[rIdx].action = 'invalid';
        rows[rIdx].errors.push(...groupErrors);
      });
      return;
    }

    const existing = existingById.get(group.docId);
    const isUpdate = Boolean(existing);
    const firstRowIdx = group.rowIndices[0];
    group.rowIndices.forEach((rIdx) => {
      if (!check.valid) {
        rows[rIdx].warnings = [
          ...(rows[rIdx].warnings || []),
          `Draft disimpan (belum cocok preset: ${check.warnings.join(' ')})`,
        ];
      }
    });

    rows[firstRowIdx].applyToBatch = (batch) => {
      const ref = doc(db, 'bankSoal', group.docId);
      const common = {
        judul: group.judul,
        judulArab: group.judulArab,
        dirosahId: group.dirosah.id,
        dirosahNama: group.dirosah.nama.slice(0, 120),
        dirosahNamaArab: (group.dirosah.namaArab || '').slice(0, 180),
        jenjang: group.jenjang,
        kelasMarhalah: group.kelasMarhalah,
        tahunAjaran: group.tahunAjaran,
        semester: group.semester,
        jenisUjian: group.jenisUjian,
        ...(group.durasiMenit !== undefined ? { durasiMenit: group.durasiMenit } : {}),
        templateId: group.template.id,
        templateNama: group.template.nama.slice(0, 100),
        bahasaDokumen: group.bahasaDokumen,
        butirSoal: group.butir,
        jumlahPg: check.actualPg,
        jumlahEssay: check.actualEssay,
        totalSoal: group.butir.length,
        totalPoin: check.actualTotalPoin,
        statusDokumen: group.statusDokumen,
        updatedAt: serverTimestamp(),
      };
      if (isUpdate) {
        batch.update(ref, common);
      } else {
        batch.set(ref, {
          ...common,
          pondokId,
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
        });
      }
    };
  });

  return finalizeResult(rows, duplicateWarnings);
}
