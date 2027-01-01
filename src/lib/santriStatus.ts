import { Santri, StatusSantri } from '../types/pesantren';

export type SantriStatusCategory = 'aktif' | 'alumni' | 'boyong' | 'dikeluarkan';

export const SENTINEL_EMPTY_WALI = 'Belum diisi';
export const SENTINEL_EMPTY_KONTAK = '000000';

export const SANTRI_CATEGORY_META: Record<
  SantriStatusCategory,
  {
    label: string;
    badgeClass: string;
    activeTabClass: string;
    description: string;
  }
> = {
  aktif: {
    label: 'Aktif',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    activeTabClass: 'bg-white text-slate-900 border border-slate-200',
    description: 'Santri aktif mengikuti kegiatan belajar (Mukim / Kalong).',
  },
  alumni: {
    label: 'Lulus / Alumni',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    activeTabClass: 'bg-white text-sky-900 border border-sky-200',
    description: 'Seluruh riwayat nilai, mukhafadhoh, akhlak, dan syahadah tetap tersimpan.',
  },
  boyong: {
    label: 'Boyong',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    activeTabClass: 'bg-white text-amber-900 border border-amber-200',
    description: 'Santri pindah atau pulang permanen sebelum lulus.',
  },
  dikeluarkan: {
    label: 'Dikeluarkan',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
    activeTabClass: 'bg-red-50 text-red-800 border border-red-200',
    description: 'Otomatis masuk Daftar Merah dan diblokir bila didaftarkan ulang.',
  },
};

/**
 * Maps existing Firestore StatusSantri values into the 4 clean UI categories
 * WITHOUT altering the Firestore schema or Security Rules enum.
 *
 * Mapping:
 * - Dikeluarkan / daftarMerah === true -> 'dikeluarkan'
 * - Alumni                             -> 'alumni'
 * - Izin Pulang                        -> 'boyong'
 * - Menetap / Aktif / Kalong           -> 'aktif'
 */
export function getSantriCategory(
  santri: Pick<Santri, 'status' | 'daftarMerah'>
): SantriStatusCategory {
  if (santri.status === 'Dikeluarkan' || Boolean(santri.daftarMerah)) {
    return 'dikeluarkan';
  }
  if (santri.status === 'Alumni') return 'alumni';
  if (santri.status === 'Izin Pulang') return 'boyong';
  return 'aktif';
}

export function getSantriSubLabel(status: StatusSantri): string {
  switch (status) {
    case 'Menetap':
    case 'Aktif':
      return 'Mukim';
    case 'Kalong':
      return 'Kalong';
    case 'Izin Pulang':
      return 'Boyong';
    case 'Alumni':
      return 'Lulus / Alumni';
    case 'Dikeluarkan':
      return 'Dikeluarkan';
    default:
      return status;
  }
}

export function isSentinelWali(val?: string): boolean {
  return !val || val.trim() === '' || val.trim() === SENTINEL_EMPTY_WALI;
}

export function isSentinelKontak(val?: string): boolean {
  return !val || val.trim() === '' || val.trim() === SENTINEL_EMPTY_KONTAK;
}

export function formatMutationNote(
  category: SantriStatusCategory,
  note: string
): string {
  const clean = note.trim();
  if (!clean) {
    if (category === 'boyong') return '[Boyong]';
    if (category === 'alumni') return '[Lulus]';
    return '';
  }
  const stripped = clean.replace(/^\[(Boyong|Lulus)\]\s*/i, '');
  if (category === 'boyong') return `[Boyong] ${stripped}`.slice(0, 300);
  if (category === 'alumni') return `[Lulus] ${stripped}`.slice(0, 300);
  return stripped.slice(0, 300);
}

export function parseMutationNote(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/^\[(Boyong|Lulus)\]\s*/i, '').trim();
}

export function formatRupiahDigits(value: number | string): string {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return `Rp ${Number(digits).toLocaleString('id-ID')}`;
}

export function parseRupiahDigits(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 0;
  return Number(digits);
}

/**
 * Returns the primary pesantren NIS (Madin/TPQ), safely falling back to legacy `nis`.
 */
export function getSantriNisPesantren(
  santri: Pick<Santri, 'nis' | 'nisPesantren'>
): string {
  const explicit = santri.nisPesantren?.trim();
  return explicit || santri.nis || '';
}

/**
 * Returns the optional formal school NIS (trimmed), or empty string if not set yet.
 */
export function getSantriNisSekolahFormal(
  santri: Pick<Santri, 'nisSekolahFormal'>
): string {
  return santri.nisSekolahFormal?.trim() || '';
}

/**
 * Matches a search query against a student's name, Arabic name, class, wali,
 * and both separate IDs (nisPesantren / legacy nis and nisSekolahFormal).
 */
export function matchesSantriDualNis(
  santri: Pick<Santri, 'nis' | 'nisPesantren' | 'nisSekolahFormal'>,
  queryLower: string
): boolean {
  if (!queryLower) return true;
  return (
    santri.nis.toLowerCase().includes(queryLower) ||
    getSantriNisPesantren(santri).toLowerCase().includes(queryLower) ||
    getSantriNisSekolahFormal(santri).toLowerCase().includes(queryLower)
  );
}

/**
 * Formats duration between `tanggalMasuk` (YYYY-MM-DD) and today (or optional end date)
 * in a concise Indonesian label (e.g. "2 thn 4 bln", "5 bln", "< 1 bln").
 */
export function formatLamaMondok(tanggalMasuk?: string, endDateIso?: string): string {
  if (!tanggalMasuk || !/^\d{4}-\d{2}-\d{2}$/.test(tanggalMasuk)) return '';
  const start = new Date(`${tanggalMasuk}T00:00:00`);
  const end =
    endDateIso && /^\d{4}-\d{2}-\d{2}$/.test(endDateIso)
      ? new Date(`${endDateIso}T00:00:00`)
      : new Date();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return '';
  }

  let months =
    (end.getFullYear() - start.getFullYear()) * 12 +
    (end.getMonth() - start.getMonth());
  if (end.getDate() < start.getDate()) {
    months -= 1;
  }
  if (months < 1) return '< 1 bln';
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  if (years > 0 && remMonths > 0) return `${years} thn ${remMonths} bln`;
  if (years > 0) return `${years} thn`;
  return `${remMonths} bln`;
}


