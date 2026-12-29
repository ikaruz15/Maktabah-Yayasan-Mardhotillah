import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  SkipForward,
  Upload,
  X,
} from 'lucide-react';
import {
  BatchTemplateSpec,
  BatchValidationResult,
  commitWriteBatchOps,
  downloadBatchTemplateCSV,
  downloadBatchTemplateXLSX,
  downloadInvalidRowsCSV,
  MAX_OPS_PER_BATCH,
  parseSpreadsheetFile,
} from '../lib/batchImport';

interface BatchUploadModalProps {
  open: boolean;
  onClose: () => void;
  spec: BatchTemplateSpec;
  activePondokId: string;
  onValidateRows: (rows: Array<Record<string, string>>) => BatchValidationResult;
}

export const BatchUploadModal: React.FC<BatchUploadModalProps> = ({
  open,
  onClose,
  spec,
  activePondokId,
  onValidateRows,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchValidationResult | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'valid' | 'skipped' | 'invalid'>('all');
  const [committing, setCommitting] = useState(false);
  const [progress, setProgress] = useState<{
    doneBatches: number;
    totalBatches: number;
    doneOps: number;
    totalOps: number;
  } | null>(null);
  const [commitSuccess, setCommitSuccess] = useState<string | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);

  const resetState = () => {
    setFileName('');
    setParseError(null);
    setResult(null);
    setFilterMode('all');
    setProgress(null);
    setCommitSuccess(null);
    setCommitError(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleClose = () => {
    if (committing) return;
    resetState();
    onClose();
  };

  const handleFileChange = async (file?: File | null) => {
    if (!file) return;
    setParseError(null);
    setCommitSuccess(null);
    setCommitError(null);
    setResult(null);
    setFileName(file.name);
    try {
      const { rows } = await parseSpreadsheetFile(file);
      const validated = onValidateRows(rows);
      setResult(validated);
      setFilterMode(validated.errorCount > 0 ? 'invalid' : 'all');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Gagal membaca file CSV/XLSX.');
    }
  };

  const visibleRows = useMemo(() => {
    if (!result) return [];
    if (filterMode === 'valid') {
      return result.rows.filter((r) => r.action === 'create' || r.action === 'update');
    }
    if (filterMode === 'skipped') {
      return result.rows.filter((r) => r.action === 'skipped');
    }
    if (filterMode === 'invalid') {
      return result.rows.filter((r) => r.action === 'invalid');
    }
    return result.rows;
  }, [result, filterMode]);

  const executableOps = useMemo(() => {
    if (!result) return [];
    return result.rows
      .filter(
        (r) =>
          (r.action === 'create' || r.action === 'update') &&
          typeof r.applyToBatch === 'function'
      )
      .map((r) => r.applyToBatch!);
  }, [result]);

  const canCommit =
    Boolean(result) &&
    result!.errorCount === 0 &&
    executableOps.length > 0 &&
    !committing &&
    !commitSuccess;

  const handleCommit = async () => {
    if (!canCommit || !result) return;
    setCommitError(null);
    setCommitting(true);
    try {
      const totalBatches = Math.ceil(executableOps.length / MAX_OPS_PER_BATCH);
      setProgress({
        doneBatches: 0,
        totalBatches,
        doneOps: 0,
        totalOps: executableOps.length,
      });
      const res = await commitWriteBatchOps(
        executableOps,
        (doneBatches, totalBatchesNow, doneOps, totalOps) => {
          setProgress({ doneBatches, totalBatches: totalBatchesNow, doneOps, totalOps });
        }
      );
      setCommitSuccess(
        `Selesai (${res.batchesCommitted} batch): inserted=${result.insertedCount}, updated=${result.updatedCount}, skipped=${result.skippedCount}, error=${result.errorCount} pada pondok "${activePondokId || 'default'}".`
      );
    } catch (err) {
      setCommitError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan batch ke Firestore. Periksa hak akses dan struktur data.'
      );
    } finally {
      setCommitting(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-start justify-center p-4 overflow-y-auto print:hidden">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-5xl my-6 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-teal-700 shrink-0" />
              <span>{spec.title}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{spec.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={committing}
            aria-label="Tutup modal batch upload"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Step 1: Download Template & Upload */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <p className="text-xs font-bold text-slate-800">1. Unduh Template &amp; Panduan</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => downloadBatchTemplateXLSX(spec)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Template .XLSX
                </button>
                <button
                  type="button"
                  onClick={() => downloadBatchTemplateCSV(spec)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Template .CSV
                </button>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-4">
                {spec.notes.map((n, idx) => (
                  <li key={idx}>{n}</li>
                ))}
                <li>
                  Tenant aktif:{' '}
                  <strong className="font-mono text-slate-800">{activePondokId || 'default'}</strong>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-3 border-2 border-dashed border-slate-300 hover:border-teal-500 rounded-xl p-5 flex flex-col items-center justify-center text-center gap-3 bg-white transition-colors">
              <Upload className="w-7 h-7 text-teal-700" />
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-slate-800">
                  2. Pilih File CSV atau Excel (.xlsx / .xls)
                </p>
                <p className="text-xs text-slate-500">
                  {fileName
                    ? `File dimuat: ${fileName}`
                    : 'Deduplikasi otomatis + preview validasi sebelum commit upsert.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={committing}
                  onClick={() => inputRef.current?.click()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {fileName ? 'Ganti File' : 'Pilih File'}
                </button>
                {fileName && !committing && (
                  <button
                    type="button"
                    onClick={resetState}
                    className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>

          {parseError && (
            <div className="p-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {commitError && (
            <div className="p-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{commitError}</span>
            </div>
          )}

          {commitSuccess && (
            <div className="p-3.5 text-xs text-emerald-950 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              <span className="font-semibold">{commitSuccess}</span>
            </div>
          )}

          {progress && committing && (
            <div className="space-y-1.5 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <span>
                  Menyimpan batch {progress.doneBatches}/{progress.totalBatches} (maks{' '}
                  {MAX_OPS_PER_BATCH} op/batch)
                </span>
                <span>
                  {progress.doneOps}/{progress.totalOps} dokumen
                </span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-teal-700 transition-all"
                  style={{
                    width: `${Math.round((progress.doneOps / Math.max(1, progress.totalOps)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Validation Summary (Inserted / Updated / Skipped / Error) */}
          {result && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="border border-emerald-200 rounded-lg p-3 bg-emerald-50/50">
                  <p className="text-[11px] font-medium text-emerald-800">Inserted (Baru)</p>
                  <p className="text-lg font-bold text-emerald-900">{result.insertedCount}</p>
                </div>
                <div className="border border-sky-200 rounded-lg p-3 bg-sky-50/50">
                  <p className="text-[11px] font-medium text-sky-800">Updated (Perbarui)</p>
                  <p className="text-lg font-bold text-sky-900">{result.updatedCount}</p>
                </div>
                <div className="border border-amber-200 rounded-lg p-3 bg-amber-50/50">
                  <p className="text-[11px] font-medium text-amber-800">Skipped (Duplikat File)</p>
                  <p className="text-lg font-bold text-amber-900">{result.skippedCount}</p>
                </div>
                <div className="border border-red-200 rounded-lg p-3 bg-red-50/50">
                  <p className="text-[11px] font-medium text-red-800">Error (Invalid)</p>
                  <p className="text-lg font-bold text-red-900">{result.errorCount}</p>
                </div>
              </div>

              {result.duplicateWarnings.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50/80 border border-amber-200 text-xs text-amber-950 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <SkipForward className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      Peringatan Baris Kembar ({result.duplicateWarnings.length} baris dibersihkan otomatis sebelum commit):
                    </span>
                  </p>
                  <ul className="list-disc pl-5 text-[11px] text-amber-900 space-y-0.5 max-h-24 overflow-auto">
                    {result.duplicateWarnings.slice(0, 10).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                    {result.duplicateWarnings.length > 10 && (
                      <li>...dan {result.duplicateWarnings.length - 10} baris kembar lainnya.</li>
                    )}
                  </ul>
                </div>
              )}

              {result.errorCount > 0 && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-red-950">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                    <span>
                      <strong>Commit diblokir:</strong> Terdapat {result.errorCount} baris error. Perbaiki lalu unggah ulang agar semua data valid sebelum ditulis.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadInvalidRowsCSV(
                        spec,
                        result.rows.filter((r) => r.action === 'invalid')
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-red-900 bg-white border border-red-300 hover:bg-red-100 rounded-lg cursor-pointer self-start sm:self-auto shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh Baris Error (.csv)
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex bg-slate-100 p-1 rounded-lg">
                  {(
                    [
                      { key: 'all', label: `Semua (${result.totalRows})` },
                      {
                        key: 'valid',
                        label: `Valid (${result.rows.filter((r) => r.action === 'create' || r.action === 'update').length})`,
                      },
                      { key: 'skipped', label: `Skipped (${result.skippedCount})` },
                      { key: 'invalid', label: `Error (${result.errorCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setFilterMode(f.key)}
                      className={`px-3 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                        filterMode === f.key ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-slate-500">
                  Dokumen upsert: <strong>{executableOps.length}</strong> (batch &le; {MAX_OPS_PER_BATCH})
                </span>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 text-left w-14">Baris</th>
                        <th className="px-3 py-2 text-left">Ringkasan</th>
                        <th className="px-3 py-2 text-left hidden md:table-cell">ID Deterministik</th>
                        <th className="px-3 py-2 text-center w-24">Skor</th>
                        <th className="px-3 py-2 text-left">Status &amp; Validasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleRows.slice(0, 200).map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={
                            row.action === 'invalid'
                              ? 'bg-red-50/40'
                              : row.action === 'skipped'
                                ? 'bg-amber-50/40'
                                : 'bg-white'
                          }
                        >
                          <td className="px-3 py-2 font-mono text-slate-500 align-top">
                            #{row.rowNumber}
                          </td>
                          <td className="px-3 py-2 align-top">
                            <p className="font-semibold text-slate-900">{row.summary}</p>
                            <p className="text-[11px] text-slate-500">{row.detail}</p>
                          </td>
                          <td className="px-3 py-2 font-mono text-[10px] text-slate-500 hidden md:table-cell align-top break-all max-w-[200px]">
                            {row.docId}
                          </td>
                          <td className="px-3 py-2 text-center font-semibold text-slate-800 align-top">
                            {row.scoreLabel || '-'}
                          </td>
                          <td className="px-3 py-2 align-top space-y-1">
                            {row.action === 'invalid' ? (
                              <>
                                <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-red-100 text-red-800 rounded">
                                  Error
                                </span>
                                <p className="text-[11px] text-red-700 leading-snug">
                                  {row.errors.join(' ')}
                                </p>
                              </>
                            ) : row.action === 'skipped' ? (
                              <>
                                <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-900 rounded">
                                  Skipped
                                </span>
                                <p className="text-[11px] text-amber-800 leading-snug">
                                  {(row.warnings || []).join(' ')}
                                </p>
                              </>
                            ) : (
                              <>
                                <span
                                  className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded ${
                                    row.action === 'update'
                                      ? 'bg-sky-100 text-sky-900'
                                      : 'bg-emerald-100 text-emerald-900'
                                  }`}
                                >
                                  {row.action === 'update' ? 'Update' : 'Insert'}
                                </span>
                                {row.warnings && row.warnings.length > 0 && (
                                  <p className="text-[11px] text-amber-800 leading-snug">
                                    {row.warnings.join(' ')}
                                  </p>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {visibleRows.length > 200 && (
                  <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                    Menampilkan 200 baris pertama dari {visibleRows.length} baris. Seluruh baris tetap divalidasi.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2 bg-slate-50 rounded-b-xl">
          <button
            type="button"
            onClick={handleClose}
            disabled={committing}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
          >
            {commitSuccess ? 'Selesai' : 'Tutup'}
          </button>
          {!commitSuccess && (
            <button
              type="button"
              disabled={!canCommit}
              onClick={handleCommit}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg cursor-pointer"
            >
              {committing
                ? 'Menyimpan...'
                : `Commit Upsert (${executableOps.length} Dokumen)`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
