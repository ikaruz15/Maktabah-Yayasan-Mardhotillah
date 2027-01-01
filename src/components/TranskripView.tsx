import React, { useMemo, useState } from 'react';
import { Printer, ScrollText } from 'lucide-react';
import { resolveLogoUrl } from '../lib/branding';
import {
  averageNumericScores,
  formatTanggalIndonesia,
  getPredikatArab,
  getTodayISO,
  hitungPredikat,
  hitungRataLaporan,
} from '../lib/format';
import {
  BahasaDokumen,
  DEFAULT_FAVICON_URL,
  DEFAULT_KKM,
  DEFAULT_NAMA_PONDOK,
  DirosahItem,
  IdentitasPondok,
  JenjangPendidikan,
  LaporanAkademik,
  NilaiAkhlakMingguan,
  PengaturanAkademikConfig,
  ProfilTtd,
  Santri,
  SetoranMukhafadhoh,
} from '../types/pesantren';

interface TranskripViewProps {
  santriList: Santri[];
  laporanList: LaporanAkademik[];
  dirosahList: DirosahItem[];
  akhlakList: NilaiAkhlakMingguan[];
  setoranList: SetoranMukhafadhoh[];
  identitas: IdentitasPondok;
  akademikConfig?: PengaturanAkademikConfig;
  profilTtdList: ProfilTtd[];
}

export const TranskripView: React.FC<TranskripViewProps> = ({
  santriList,
  laporanList,
  dirosahList,
  akhlakList,
  setoranList,
  identitas,
  akademikConfig,
  profilTtdList,
}) => {
  const kkmNilai = akademikConfig?.kkmNilai ?? DEFAULT_KKM;
  const tanggalCetak = akademikConfig?.tanggalRaport || getTodayISO();

  const [selectedSantriId, setSelectedSantriId] = useState<string>(santriList[0]?.id || '');
  const [jenjangFilter, setJenjangFilter] = useState<'Semua' | JenjangPendidikan>('Semua');
  const [bahasa, setBahasa] = useState<BahasaDokumen>('dwibahasa');
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [onlyVerified, setOnlyVerified] = useState<boolean>(false);

  const isArabMode = bahasa === 'arab';
  const isDwibahasa = bahasa === 'dwibahasa';

  const activeSantri = useMemo(
    () => santriList.find((s) => s.id === selectedSantriId) || santriList[0] || null,
    [santriList, selectedSantriId]
  );

  const filteredReports = useMemo(() => {
    if (!activeSantri) return [];
    return laporanList.filter((l) => {
      if (l.santriId !== activeSantri.id) return false;
      if (jenjangFilter !== 'Semua' && (l.jenjang || 'Madin') !== jenjangFilter) return false;
      if (onlyVerified && !(l.isLocked || l.statusVerifikasi === 'Dikunci' || l.disetujuiWali)) {
        return false;
      }
      return true;
    });
  }, [activeSantri, laporanList, jenjangFilter, onlyVerified]);

  const dirosahByName = useMemo(() => {
    const map = new Map<string, DirosahItem>();
    dirosahList.forEach((d) => map.set(d.nama.trim().toLowerCase(), d));
    return map;
  }, [dirosahList]);

  // Aggregate across periods per dirosah/subject
  const transcriptRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        nama: string;
        namaArab: string;
        jenjang: string;
        periods: Set<string>;
        scores: number[];
        akhlakScores: number[];
        verifiedCount: number;
      }
    >();

    filteredReports.forEach((lap) => {
      const cleanName = lap.kitabMateri.trim();
      const key = `${lap.jenjang || 'Madin'}__${cleanName.toLowerCase()}`;
      const catalog = dirosahByName.get(cleanName.toLowerCase());
      const entry = map.get(key) || {
        key,
        nama: cleanName,
        namaArab: catalog?.namaArab || '',
        jenjang: lap.jenjang || 'Madin',
        periods: new Set<string>(),
        scores: [],
        akhlakScores: [],
        verifiedCount: 0,
      };
      const avgLap = hitungRataLaporan(
        lap.nilaiTahfidz,
        lap.nilaiDiniyah,
        lap.nilaiAkhlak,
        lap.aspekTambahan || [],
        lap.nilaiSyafaat || 0
      );
      entry.periods.add(lap.periode);
      entry.scores.push(avgLap);
      entry.akhlakScores.push(Number(lap.nilaiAkhlak) || 0);
      if (lap.isLocked || lap.statusVerifikasi === 'Dikunci' || lap.disetujuiWali) {
        entry.verifiedCount += 1;
      }
      map.set(key, entry);
    });

    return Array.from(map.values())
      .map((e) => {
        const avg = averageNumericScores(e.scores) ?? 0;
        const predikat = hitungPredikat(avg, avg, avg, [], 0);
        return {
          ...e,
          avg,
          avgAkhlak: averageNumericScores(e.akhlakScores),
          predikat,
          periodCount: e.periods.size,
          totalEntries: e.scores.length,
        };
      })
      .sort((a, b) => a.nama.localeCompare(b.nama));
  }, [filteredReports, dirosahByName]);

  const cumulativeAvg = useMemo(
    () => averageNumericScores(transcriptRows.map((r) => r.avg)) ?? 0,
    [transcriptRows]
  );
  const cumulativePredikat = useMemo(
    () => hitungPredikat(cumulativeAvg, cumulativeAvg, cumulativeAvg, [], 0),
    [cumulativeAvg]
  );

  const akhlakAvg = useMemo(() => {
    if (!activeSantri) return null;
    const rows = akhlakList.filter((a) => a.santriId === activeSantri.id);
    return {
      avg: averageNumericScores(rows.map((r) => r.nilaiAkhlak)),
      count: rows.length,
    };
  }, [activeSantri, akhlakList]);

  const mukhafadhohAvg = useMemo(() => {
    if (!activeSantri) return null;
    const rows = setoranList.filter((m) => m.santriId === activeSantri.id);
    return {
      avg: averageNumericScores(rows.map((r) => r.nilaiProporsional)),
      count: rows.length,
    };
  }, [activeSantri, setoranList]);

  const logoSrc = resolveLogoUrl(identitas) || DEFAULT_FAVICON_URL;
  const pengasuhProfil = profilTtdList.find(
    (p) =>
      identitas.namaPengasuh &&
      p.namaTampilan.trim().toLowerCase() === identitas.namaPengasuh.trim().toLowerCase()
  );

  return (
    <div className="space-y-6">
      {/* Control Bar (Hidden when printing) */}
      <div className="print:hidden space-y-3">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 flex items-center gap-2">
              <ScrollText className="w-5 h-5 text-teal-700 shrink-0" />
              <span>Transkrip Nilai Dirosah</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Rekap kumulatif lintas periode/semester per santri, siap cetak A4/F4 &amp; PDF.
            </p>
          </div>
          <button
            type="button"
            disabled={!activeSantri}
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer self-start md:self-auto"
          >
            <Printer className="w-4 h-4" />
            Cetak / Simpan PDF
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap lg:flex-nowrap gap-2.5 items-center">
          <select
            value={activeSantri?.id || ''}
            onChange={(e) => setSelectedSantriId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white flex-1 min-w-[200px]"
          >
            {santriList.length === 0 ? (
              <option value="">Belum ada data santri</option>
            ) : (
              santriList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.namaLengkap} · {s.jenjang || 'Madin'} - {s.kelasMarhalah}
                </option>
              ))
            )}
          </select>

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

          <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200/70 gap-0.5">
            {(['latin', 'arab', 'dwibahasa'] as BahasaDokumen[]).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBahasa(b)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                  bahasa === b
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                {b === 'latin' ? 'Latin' : b === 'arab' ? 'العربية' : 'Dwibahasa'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as 'A4' | 'F4')}
              className="px-2.5 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white"
            >
              <option value="A4">A4</option>
              <option value="F4">F4</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyVerified}
                onChange={(e) => setOnlyVerified(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              Terverifikasi
            </label>
          </div>
        </div>
      </div>

      {/* Printable Sheet */}
      {!activeSantri ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Pilih santri untuk melihat dan mencetak transkrip nilai dirosah.
        </div>
      ) : (
        <article
          dir={isArabMode ? 'rtl' : 'ltr'}
          className={`raport-sheet bg-white border border-slate-300 shadow-sm mx-auto rounded-xl p-6 sm:p-10 space-y-6 ${
            paperSize === 'F4' ? 'max-w-[215mm] min-h-[330mm]' : 'max-w-[210mm] min-h-[297mm]'
          }`}
        >
          {/* Kop Lembaga */}
          <header className="border-b-2 border-emerald-900 pb-4 flex items-center gap-4">
            <img
              src={logoSrc}
              alt={identitas.namaPondok || DEFAULT_NAMA_PONDOK}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith(DEFAULT_FAVICON_URL)) {
                  e.currentTarget.src = DEFAULT_FAVICON_URL;
                }
              }}
              className="w-16 h-16 object-contain shrink-0"
            />
            <div className="flex-1 text-center space-y-0.5">
              {isArabMode && identitas.namaPondokArab ? (
                <h2 dir="rtl" lang="ar" className="font-arabic text-2xl font-bold text-emerald-950">
                  {identitas.namaPondokArab}
                </h2>
              ) : (
                <>
                  <h2 className="text-lg sm:text-xl font-bold text-emerald-950 uppercase tracking-wide">
                    {identitas.namaPondok || DEFAULT_NAMA_PONDOK}
                  </h2>
                  {isDwibahasa && identitas.namaPondokArab && (
                    <p dir="rtl" lang="ar" className="font-arabic text-lg text-emerald-900 leading-snug">
                      {identitas.namaPondokArab}
                    </p>
                  )}
                </>
              )}
              {(identitas.alamatPondok || identitas.alamatPondokArab) && (
                <p className="text-xs text-slate-600">
                  {isArabMode && identitas.alamatPondokArab
                    ? identitas.alamatPondokArab
                    : identitas.alamatPondok}
                </p>
              )}
            </div>
            <div className="w-16 hidden sm:block shrink-0" />
          </header>

          {/* Title */}
          <div className="text-center space-y-1">
            {isArabMode ? (
              <h3 dir="rtl" lang="ar" className="font-arabic text-xl font-bold text-slate-900">
                كَشْفُ الدَّرَجَاتِ التَّرَاكُمِيُّ (التَّرَانْسْكْرِيْب)
              </h3>
            ) : (
              <>
                <h3 className="text-base font-bold uppercase tracking-wider text-slate-900">
                  Transkrip Nilai Dirosah
                </h3>
                {isDwibahasa && (
                  <p dir="rtl" lang="ar" className="font-arabic text-base text-slate-700">
                    كَشْفُ الدَّرَجَاتِ التَّرَاكُمِيُّ لِلدِّرَاسَةِ
                  </p>
                )}
              </>
            )}
          </div>

          {/* Identity */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-xs border border-slate-200 rounded-lg p-4 bg-slate-50/50">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">
                {isArabMode ? 'الاِسْمُ الكَامِلُ' : 'Nama Santri'}
              </span>
              <span className="font-semibold text-slate-900 text-right">
                {isArabMode && activeSantri.namaArab ? (
                  <span dir="rtl" lang="ar" className="font-arabic text-sm">{activeSantri.namaArab}</span>
                ) : (
                  <>
                    {activeSantri.namaLengkap}
                    {isDwibahasa && activeSantri.namaArab && (
                      <span dir="rtl" lang="ar" className="font-arabic block text-slate-700">
                        {activeSantri.namaArab}
                      </span>
                    )}
                  </>
                )}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">{isArabMode ? 'رَقْمُ القَيْدِ' : 'NIS'}</span>
              <span className="font-mono font-semibold text-slate-900">{activeSantri.nis}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">{isArabMode ? 'المَرْحَلَةُ / الفَصْلُ' : 'Jenjang / Kelas'}</span>
              <span className="font-medium text-slate-900">
                {activeSantri.jenjang || 'Madin'} · {activeSantri.kelasMarhalah}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">{isArabMode ? 'نِطَاقُ الكَشْفِ' : 'Cakupan'}</span>
              <span className="font-medium text-slate-900">
                {jenjangFilter === 'Semua' ? 'Semua Jenjang' : jenjangFilter}
                {onlyVerified ? ' (Terverifikasi)' : ' (Semua Status)'}
              </span>
            </div>
            {activeSantri.tanggalMasuk && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">
                  {isArabMode ? 'تَارِيْخُ الاِلْتِحَاقِ' : 'Tanggal Masuk'}
                </span>
                <span className="font-medium text-slate-900">
                  {formatTanggalIndonesia(activeSantri.tanggalMasuk)}
                </span>
              </div>
            )}
          </section>

          {/* Transcript Table */}
          <section className="overflow-x-auto">
            {transcriptRows.length === 0 ? (
              <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center text-xs text-slate-500">
                Belum ada riwayat nilai dirosah untuk filter yang dipilih.
              </div>
            ) : (
              <table className="w-full border-collapse text-xs border border-slate-300">
                <thead>
                  <tr className="bg-emerald-950 text-emerald-50">
                    <th className="border border-emerald-900 px-2.5 py-2 text-center w-10">No</th>
                    <th className="border border-emerald-900 px-3 py-2 text-left">
                      {isArabMode ? 'المَادَّةُ / الكِتَابُ' : 'Kitab / Dirosah'}
                    </th>
                    <th className="border border-emerald-900 px-2.5 py-2 text-center">
                      {isArabMode ? 'الفَتَرَاتُ' : 'Periode'}
                    </th>
                    <th className="border border-emerald-900 px-2.5 py-2 text-center">
                      {isArabMode ? 'المُعَدَّلُ' : 'Rata-Rata'}
                    </th>
                    <th className="border border-emerald-900 px-3 py-2 text-center">
                      {isArabMode ? 'التَّقْدِيْرُ' : 'Predikat'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {transcriptRows.map((row, idx) => (
                    <tr key={row.key} className="raport-avoid-break">
                      <td className="border border-slate-300 px-2.5 py-2 text-center font-mono tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-300 px-3 py-2">
                        <div className="font-semibold text-slate-900">
                          {isArabMode && row.namaArab ? (
                            <span dir="rtl" lang="ar" className="font-arabic text-sm">{row.namaArab}</span>
                          ) : (
                            row.nama
                          )}
                        </div>
                        {isDwibahasa && row.namaArab && (
                          <div dir="rtl" lang="ar" className="font-arabic text-xs text-slate-600 text-right">
                            {row.namaArab}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-500">
                          {row.jenjang} · {row.verifiedCount}/{row.totalEntries} terverifikasi
                        </div>
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-center font-mono tabular-nums">
                        {row.periodCount}
                      </td>
                      <td
                        className={`border border-slate-300 px-2.5 py-2 text-center font-mono font-bold tabular-nums ${
                          row.avg < kkmNilai ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {row.avg}
                      </td>
                      <td className="border border-slate-300 px-3 py-2 text-center">
                        {isArabMode ? (
                          <span dir="rtl" lang="ar" className="font-arabic text-sm text-emerald-900">
                            {getPredikatArab(row.predikat)}
                          </span>
                        ) : (
                          <>
                            <span className="font-medium text-slate-800">{row.predikat}</span>
                            {isDwibahasa && (
                              <span dir="rtl" lang="ar" className="font-arabic text-xs text-emerald-900 block">
                                {getPredikatArab(row.predikat)}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Cumulative Summary */}
          <section className="raport-avoid-break grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="border border-slate-300 rounded-lg p-3 bg-slate-50/50">
              <p className="text-slate-500">{isArabMode ? 'المُعَدَّلُ التَّرَاكُمِيُّ' : 'Rata-Rata Kumulatif'}</p>
              <p className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${cumulativeAvg < kkmNilai ? 'text-red-700' : 'text-emerald-900'}`}>
                {transcriptRows.length > 0 ? cumulativeAvg : '—'}
              </p>
              {transcriptRows.length > 0 && (
                <p className="text-[11px] text-slate-600">
                  {cumulativePredikat} ·{' '}
                  <span dir="rtl" lang="ar" className="font-arabic">{getPredikatArab(cumulativePredikat)}</span>
                </p>
              )}
            </div>
            <div className="border border-slate-300 rounded-lg p-3 bg-slate-50/50">
              <p className="text-slate-500">{isArabMode ? 'الأَخْلَاقُ الأُسْبُوْعِيَّةُ' : 'Rata-Rata Akhlak Mingguan'}</p>
              <p className="text-xl font-bold font-mono tabular-nums mt-0.5 text-slate-900">
                {akhlakAvg?.avg ?? '—'}
              </p>
              <p className="text-[11px] text-slate-500">{akhlakAvg?.count || 0} pekan tercatat</p>
            </div>
            <div className="border border-slate-300 rounded-lg p-3 bg-slate-50/50">
              <p className="text-slate-500">{isArabMode ? 'المُحَافَظَةُ' : 'Rata-Rata Mukhafadhoh'}</p>
              <p className="text-xl font-bold font-mono tabular-nums mt-0.5 text-slate-900">
                {mukhafadhohAvg?.avg ?? '—'}
              </p>
              <p className="text-[11px] text-slate-500">{mukhafadhohAvg?.count || 0} setoran tercatat</p>
            </div>
          </section>

          {/* Signature Footer */}
          <footer className="raport-avoid-break pt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-6 text-xs">
            <div className="text-slate-500">
              {isArabMode ? 'تَارِيْخُ الإِصْدَارِ: ' : 'Ditetapkan tanggal: '}
              <strong className="text-slate-800">{formatTanggalIndonesia(tanggalCetak)}</strong>
            </div>
            <div className="text-center min-w-[200px]">
              <p className="text-slate-600">
                {isArabMode ? 'مُدِيْرُ المَعْهَدِ / الرَّئِيْسُ' : 'Pengasuh / Pimpinan Pondok'}
              </p>
              <div className="h-16 flex items-center justify-center relative my-1">
                {identitas.stempelPondokUrl && (
                  <img
                    src={identitas.stempelPondokUrl}
                    alt="Stempel Pondok"
                    className="h-14 w-14 object-contain opacity-70 absolute left-6"
                  />
                )}
                {(identitas.ttdPengasuhUrl || pengasuhProfil?.ttdDataUrl) && (
                  <img
                    src={identitas.ttdPengasuhUrl || pengasuhProfil?.ttdDataUrl}
                    alt="TTD Pengasuh"
                    className="h-14 max-w-[140px] object-contain relative z-10"
                  />
                )}
              </div>
              <p className="font-semibold text-slate-900 border-t border-slate-400 pt-1">
                {isArabMode && identitas.namaPengasuhArab
                  ? identitas.namaPengasuhArab
                  : identitas.namaPengasuh || 'Pengasuh Pondok'}
              </p>
            </div>
          </footer>
        </article>
      )}
    </div>
  );
};
