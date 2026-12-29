import { ButirSoal, TemplateSoal, TemplateSoalSection } from '../types/pesantren';

export interface BuiltInTemplatePreset {
  id: string;
  kode: string;
  nama: string;
  namaArab: string;
  deskripsi: string;
  sections: TemplateSoalSection[];
  totalSoal: number;
  totalPoin: number;
}

export const BUILT_IN_TEMPLATE_PRESETS: BuiltInTemplatePreset[] = [
  {
    id: 'preset-essay-10',
    kode: 'essay-10',
    nama: '10 Soal Essay',
    namaArab: 'عَشَرَةُ أَسْئِلَةٍ مَقَالِيَّةٍ',
    deskripsi: 'Format uraian standar Madin: 10 butir essay dengan bobot merata @10 poin (total 100 poin).',
    sections: [
      {
        tipe: 'essay',
        label: 'Bagian I — Soal Uraian (Essay)',
        labelArab: 'القِسْمُ الأَوَّلُ — الأَسْئِلَةُ المَقَالِيَّةُ',
        jumlahSoal: 10,
        bobotPerSoal: 10,
      },
    ],
    totalSoal: 10,
    totalPoin: 100,
  },
  {
    id: 'preset-pg15-essay5',
    kode: 'pg15-essay5',
    nama: '15 Pilihan Ganda + 5 Essay',
    namaArab: '١٥ اخْتِيَارًا مِنْ مُتَعَدِّدٍ + ٥ أَسْئِلَةٍ مَقَالِيَّةٍ',
    deskripsi: 'Format kombinasi: 15 PG @4 poin (60 poin) + 5 Essay @8 poin (40 poin), bobot essay lebih tinggi.',
    sections: [
      {
        tipe: 'pg',
        label: 'Bagian I — Pilihan Ganda',
        labelArab: 'القِسْمُ الأَوَّلُ — الاِخْتِيَارُ مِنْ مُتَعَدِّدٍ',
        jumlahSoal: 15,
        bobotPerSoal: 4,
      },
      {
        tipe: 'essay',
        label: 'Bagian II — Soal Uraian (Essay)',
        labelArab: 'القِسْمُ الثَّانِي — الأَسْئِلَةُ المَقَالِيَّةُ',
        jumlahSoal: 5,
        bobotPerSoal: 8,
      },
    ],
    totalSoal: 20,
    totalPoin: 100,
  },
];

export function computeTemplateTotals(sections: TemplateSoalSection[]): {
  totalSoal: number;
  totalPoin: number;
  jumlahPg: number;
  jumlahEssay: number;
} {
  let totalSoal = 0;
  let totalPoin = 0;
  let jumlahPg = 0;
  let jumlahEssay = 0;
  for (const s of sections) {
    const qty = Math.max(0, Math.round(Number(s.jumlahSoal) || 0));
    const weight = Math.max(0, Number(s.bobotPerSoal) || 0);
    totalSoal += qty;
    totalPoin += qty * weight;
    if (s.tipe === 'pg') jumlahPg += qty;
    if (s.tipe === 'essay') jumlahEssay += qty;
  }
  return {
    totalSoal,
    totalPoin: Math.round(totalPoin * 100) / 100,
    jumlahPg,
    jumlahEssay,
  };
}

export function generateButirFromTemplate(
  sections: TemplateSoalSection[],
  existing?: ButirSoal[]
): ButirSoal[] {
  const existingPg = (existing || []).filter((b) => b.tipe === 'pg');
  const existingEssay = (existing || []).filter((b) => b.tipe === 'essay');
  let pgCursor = 0;
  let essayCursor = 0;
  let nomor = 1;
  const result: ButirSoal[] = [];

  for (const sec of sections) {
    const qty = Math.max(0, Math.round(sec.jumlahSoal));
    for (let i = 0; i < qty; i += 1) {
      const reused =
        sec.tipe === 'pg' ? existingPg[pgCursor++] : existingEssay[essayCursor++];
      result.push({
        id: reused?.id || `q-${sec.tipe}-${nomor}`,
        nomor,
        tipe: sec.tipe,
        pertanyaan: reused?.pertanyaan || '',
        pertanyaanArab: reused?.pertanyaanArab || '',
        ...(sec.tipe === 'pg'
          ? {
              opsiA: reused?.opsiA || '',
              opsiB: reused?.opsiB || '',
              opsiC: reused?.opsiC || '',
              opsiD: reused?.opsiD || '',
            }
          : {}),
        kunciJawaban: reused?.kunciJawaban || '',
        bobotPoin: Number(sec.bobotPerSoal) || 1,
      });
      nomor += 1;
    }
  }
  return result;
}

export function validateSoalAgainstTemplate(
  butirSoal: ButirSoal[],
  template: Pick<TemplateSoal, 'sections' | 'totalSoal' | 'totalPoin'>
): {
  valid: boolean;
  warnings: string[];
  actualPg: number;
  actualEssay: number;
  actualTotalPoin: number;
  expectedPg: number;
  expectedEssay: number;
} {
  const expected = computeTemplateTotals(template.sections);
  const actualPg = butirSoal.filter((b) => b.tipe === 'pg').length;
  const actualEssay = butirSoal.filter((b) => b.tipe === 'essay').length;
  const actualTotalPoin =
    Math.round(butirSoal.reduce((sum, b) => sum + (Number(b.bobotPoin) || 0), 0) * 100) / 100;

  const warnings: string[] = [];
  if (actualPg !== expected.jumlahPg) {
    warnings.push(`Jumlah PG ${actualPg}/${expected.jumlahPg} butir.`);
  }
  if (actualEssay !== expected.jumlahEssay) {
    warnings.push(`Jumlah Essay ${actualEssay}/${expected.jumlahEssay} butir.`);
  }
  if (Math.abs(actualTotalPoin - template.totalPoin) > 0.01) {
    warnings.push(`Total poin ${actualTotalPoin}/${template.totalPoin} poin.`);
  }
  const pgAvg =
    actualPg > 0
      ? butirSoal
          .filter((b) => b.tipe === 'pg')
          .reduce((s, b) => s + (Number(b.bobotPoin) || 0), 0) / actualPg
      : 0;
  const essayAvg =
    actualEssay > 0
      ? butirSoal
          .filter((b) => b.tipe === 'essay')
          .reduce((s, b) => s + (Number(b.bobotPoin) || 0), 0) / actualEssay
      : 0;
  if (actualPg > 0 && actualEssay > 0 && essayAvg <= pgAvg) {
    warnings.push('Bobot poin Essay disarankan lebih tinggi daripada Pilihan Ganda.');
  }

  return {
    valid: warnings.length === 0,
    warnings,
    actualPg,
    actualEssay,
    actualTotalPoin,
    expectedPg: expected.jumlahPg,
    expectedEssay: expected.jumlahEssay,
  };
}
