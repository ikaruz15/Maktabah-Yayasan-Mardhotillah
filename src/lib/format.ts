import {
  BobotKategori,
  DEFAULT_BOBOT_KATEGORI,
  NilaiKategori,
  PredikatAkademik,
} from '../types/pesantren';

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function formatTanggalIndonesia(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatBulanIndonesia(monthStr: string): string {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr;
  const [y, m] = monthStr.split('-').map(Number);
  const date = new Date(y, m - 1, 1);
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function sanitizeIdSegment(val: string): string {
  return val
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'item';
}

export function hitungRataDasarLaporan(
  nilai1: number,
  nilai2: number,
  nilai3: number,
  aspekTambahan: { nama: string; nilai: number }[] = []
): number {
  const scores = [nilai1, nilai2, nilai3, ...aspekTambahan.map((a) => a.nilai)];
  if (scores.length === 0) return 0;
  const total = scores.reduce((sum, val) => sum + (Number(val) || 0), 0);
  return Math.round(total / scores.length);
}

export function hitungRataLaporan(
  nilai1: number,
  nilai2: number,
  nilai3: number,
  aspekTambahan: { nama: string; nilai: number }[] = [],
  nilaiSyafaat = 0
): number {
  const dasar = hitungRataDasarLaporan(nilai1, nilai2, nilai3, aspekTambahan);
  const syafaat = Math.max(0, Number(nilaiSyafaat) || 0);
  return Math.min(100, dasar + syafaat);
}

export function hitungPredikat(
  nilaiTahfidz: number,
  nilaiDiniyah: number,
  nilaiAkhlak: number,
  aspekTambahan: { nama: string; nilai: number }[] = [],
  nilaiSyafaat = 0
): PredikatAkademik {
  const rata = hitungRataLaporan(
    nilaiTahfidz,
    nilaiDiniyah,
    nilaiAkhlak,
    aspekTambahan,
    nilaiSyafaat
  );
  if (rata >= 90) return 'Mumtaz';
  if (rata >= 80) return 'Jayyid Jiddan';
  if (rata >= 70) return 'Jayyid';
  if (rata >= 60) return 'Maqbul';
  return 'Perlu Bimbingan';
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatDateInputToDDMMYYYY(isoDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const [y, m, d] = isoDate.split('-');
    return `${d}${m}${y}`;
  }
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = String(now.getFullYear());
  return `${d}${m}${y}`;
}

export const NIS_PESANTREN_PPMT_REGEX = /^PPMT(\d{2})(\d{2})(\d{4})(\d{4})$/;

export function parseNisPesantrenPPMT(
  raw: string,
  pondokCode = 'PPMT'
): { prefix: string; datePart: string; seqStr: string; seqNum: number } | null {
  const val = (raw || '').trim().toUpperCase();
  const re = new RegExp(`^(${pondokCode})(\\d{8})(\\d{4})$`);
  const match = val.match(re);
  if (!match) return null;
  return {
    prefix: match[1],
    datePart: match[2],
    seqStr: match[3],
    seqNum: Number(match[3]),
  };
}

export function getNextNisSequence(
  existingNisList: string[],
  pondokCode = 'PPMT'
): number {
  let maxSeq = 0;
  const used = new Set<number>();

  existingNisList.forEach((raw) => {
    const parsed = parseNisPesantrenPPMT(raw, pondokCode);
    if (parsed && parsed.seqNum > 0) {
      used.add(parsed.seqNum);
      if (parsed.seqNum > maxSeq) maxSeq = parsed.seqNum;
    }
  });

  let candidate = maxSeq + 1;
  if (candidate > 9999) {
    candidate = 1;
    while (used.has(candidate) && candidate <= 9999) {
      candidate += 1;
    }
  }
  return candidate;
}

export function generateNextNisnPPMT(
  existingNisList: string[],
  pondokCode = 'PPMT',
  isoDateOrDDMMYYYY?: string
): string {
  const datePart =
    isoDateOrDDMMYYYY && /^\d{8}$/.test(isoDateOrDDMMYYYY)
      ? isoDateOrDDMMYYYY
      : formatDateInputToDDMMYYYY(isoDateOrDDMMYYYY || getTodayISO());

  const prefix = `${pondokCode}${datePart}`;
  const normalizedSet = new Set(
    existingNisList.map((n) => (n || '').trim().toUpperCase()).filter(Boolean)
  );

  let nextNum = getNextNisSequence(existingNisList, pondokCode);
  let guard = 0;
  while (
    guard < 9999 &&
    normalizedSet.has(`${prefix}${String(nextNum).padStart(4, '0')}`)
  ) {
    nextNum = nextNum >= 9999 ? 1 : nextNum + 1;
    guard += 1;
  }

  return `${prefix}${String(nextNum).padStart(4, '0')}`;
}

export function generateDocId(prefix: string, slug?: string): string {
  const cleanPrefix = sanitizeIdSegment(prefix).slice(0, 16);
  const cleanSlug = slug ? sanitizeIdSegment(slug).slice(0, 40) : '';
  let uniquePart = '';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    uniquePart = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  } else {
    uniquePart = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  }
  return cleanSlug
    ? `${cleanPrefix}-${cleanSlug}-${uniquePart}`
    : `${cleanPrefix}-${uniquePart}`;
}

export function hitungNilaiBerbobot(
  nilaiKategori?: NilaiKategori,
  bobotKategori: BobotKategori = DEFAULT_BOBOT_KATEGORI
): number | null {
  if (!nilaiKategori) return null;
  const parts: Array<{ score: number; weight: number }> = [];
  if (typeof nilaiKategori.harian === 'number' && !Number.isNaN(nilaiKategori.harian)) {
    parts.push({ score: Math.min(100, Math.max(0, nilaiKategori.harian)), weight: Math.max(0, bobotKategori.harian || 0) });
  }
  if (typeof nilaiKategori.pts === 'number' && !Number.isNaN(nilaiKategori.pts)) {
    parts.push({ score: Math.min(100, Math.max(0, nilaiKategori.pts)), weight: Math.max(0, bobotKategori.pts || 0) });
  }
  if (typeof nilaiKategori.pas === 'number' && !Number.isNaN(nilaiKategori.pas)) {
    parts.push({ score: Math.min(100, Math.max(0, nilaiKategori.pas)), weight: Math.max(0, bobotKategori.pas || 0) });
  }
  if (typeof nilaiKategori.praktikHafalan === 'number' && !Number.isNaN(nilaiKategori.praktikHafalan)) {
    parts.push({ score: Math.min(100, Math.max(0, nilaiKategori.praktikHafalan)), weight: Math.max(0, bobotKategori.praktikHafalan || 0) });
  }
  const totalWeight = parts.reduce((sum, p) => sum + p.weight, 0);
  if (parts.length === 0 || totalWeight <= 0) return null;
  const weightedSum = parts.reduce((sum, p) => sum + p.score * p.weight, 0);
  return Math.round(weightedSum / totalWeight);
}

export function containsArabicText(text: string): boolean {
  if (!text) return false;
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

export function getPredikatArab(predikat: PredikatAkademik): string {
  switch (predikat) {
    case 'Mumtaz':
      return 'مُمْتَازٌ';
    case 'Jayyid Jiddan':
      return 'جَيِّدٌ جِدًّا';
    case 'Jayyid':
      return 'جَيِّدٌ';
    case 'Maqbul':
      return 'مَقْبُوْلٌ';
    default:
      return 'يَحْتَاجُ إِلَى إِرْشَادٍ';
  }
}

export function normalizePeriodKey(periode: string): string {
  return (periode || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function getEffectiveKkmForDirosah(
  dirosah?: { kkmNilai?: number } | null,
  fallbackKkm = 60
): number {
  const custom = dirosah?.kkmNilai;
  if (typeof custom === 'number' && !Number.isNaN(custom) && custom >= 0 && custom <= 100) {
    return custom;
  }
  return fallbackKkm;
}

export function buildTaftisanDocId(
  periodeKey: string,
  dirosahId: string,
  santriId: string
): string {
  const cleanPeriode = normalizePeriodKey(periodeKey);
  const cleanDirosah = (dirosahId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanSantri = (santriId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanPeriode || !cleanDirosah || !cleanSantri) return '';
  return `${cleanPeriode}_${cleanDirosah}_${cleanSantri}`;
}

export function isValidTaftisanNumericScore(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100;
}

export function getTaftisanControlStatus(params: {
  hasTaftisanScore: boolean;
  hasExamScore: boolean;
  isVerifiedOrLocked: boolean;
}): 'belum_taftisan' | 'siap_ujian' | 'selesai_terverifikasi' {
  if (params.hasExamScore && params.isVerifiedOrLocked) {
    return 'selesai_terverifikasi';
  }
  if (params.hasTaftisanScore) {
    return 'siap_ujian';
  }
  return 'belum_taftisan';
}

export function buildAkhlakMingguanDocId(
  bulan: string,
  mingguKe: number,
  dirosahId: string,
  santriId: string
): string {
  const cleanBulan = (bulan || '').trim();
  const wk = Math.round(Number(mingguKe));
  const cleanDirosah = (dirosahId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanSantri = (santriId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!/^\d{4}-\d{2}$/.test(cleanBulan) || wk < 1 || wk > 5 || !cleanDirosah || !cleanSantri) {
    return '';
  }
  return `${cleanBulan}_M${wk}_${cleanDirosah}_${cleanSantri}`;
}

export function hitungNilaiMukhafadhoh(
  capaianHad: number,
  targetHad: number
): number {
  const c = Number(capaianHad);
  const t = Number(targetHad);
  if (!Number.isFinite(c) || !Number.isFinite(t) || t <= 0 || c < 0) return 0;
  return Math.min(100, Math.round((c / t) * 100));
}

export function averageNumericScores(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / valid.length);
}

