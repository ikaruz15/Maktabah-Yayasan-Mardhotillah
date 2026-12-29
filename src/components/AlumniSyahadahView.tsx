import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Award,
  CheckCircle2,
  Clock,
  Edit3,
  GraduationCap,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatTanggalIndonesia, generateDocId, getTodayISO } from '../lib/format';
import {
  JenisSyahadah,
  PermohonanSyahadahAlumni,
  Santri,
  StatusPermohonanAlumni,
} from '../types/pesantren';

interface AlumniSyahadahViewProps {
  santriList: Santri[];
  permohonanList: PermohonanSyahadahAlumni[];
  activePondokId: string;
  currentUserUid: string;
  isAdmin: boolean;
  onIssueSyahadahForAlumni: (alumni: {
    permohonanId: string;
    santriId?: string;
    namaAlumni: string;
    namaAlumniArab?: string;
    jenisSyahadah: JenisSyahadah;
  }) => void;
}

const JENIS_OPTIONS: JenisSyahadah[] = ['Imrithi', 'Alfiyah', "Al-Qur'an", 'Madin', 'Custom'];

const STATUS_META: Record<
  StatusPermohonanAlumni,
  { badge: string; icon: React.ComponentType<{ className?: string }> }
> = {
  Antrean: { badge: 'bg-amber-50 text-amber-900 border-amber-200', icon: Clock },
  Verifikasi: { badge: 'bg-sky-50 text-sky-900 border-sky-200', icon: CheckCircle2 },
  Ditolak: { badge: 'bg-red-50 text-red-900 border-red-200', icon: XCircle },
  Terbit: { badge: 'bg-emerald-50 text-emerald-900 border-emerald-200', icon: Award },
};

export const AlumniSyahadahView: React.FC<AlumniSyahadahViewProps> = ({
  santriList,
  permohonanList,
  activePondokId,
  currentUserUid,
  isAdmin,
  onIssueSyahadahForAlumni,
}) => {
  const alumniSantri = useMemo(
    () => santriList.filter((s) => s.status === 'Alumni'),
    [santriList]
  );

  const [statusFilter, setStatusFilter] = useState<'Semua' | StatusPermohonanAlumni>('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PermohonanSyahadahAlumni | null>(null);
  const [santriId, setSantriId] = useState('');
  const [nis, setNis] = useState('');
  const [namaAlumni, setNamaAlumni] = useState('');
  const [namaAlumniArab, setNamaAlumniArab] = useState('');
  const [tahunLulus, setTahunLulus] = useState(String(new Date().getFullYear()));
  const [kontakPemohon, setKontakPemohon] = useState('');
  const [jenisSyahadah, setJenisSyahadah] = useState<JenisSyahadah>('Madin');
  const [alasanPermohonan, setAlasanPermohonan] = useState('');
  const [statusPermohonan, setStatusPermohonan] = useState<StatusPermohonanAlumni>('Antrean');
  const [catatanAdmin, setCatatanAdmin] = useState('');
  const [nomorSyahadah, setNomorSyahadah] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const counts = useMemo(() => {
    const c: Record<StatusPermohonanAlumni, number> = {
      Antrean: 0,
      Verifikasi: 0,
      Ditolak: 0,
      Terbit: 0,
    };
    permohonanList.forEach((p) => {
      c[p.statusPermohonan] += 1;
    });
    return c;
  }, [permohonanList]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return permohonanList
      .filter((p) => {
        if (statusFilter !== 'Semua' && p.statusPermohonan !== statusFilter) return false;
        if (!q) return true;
        return (
          p.namaAlumni.toLowerCase().includes(q) ||
          (p.nis || '').toLowerCase().includes(q) ||
          (p.tahunLulus || '').includes(q) ||
          (p.nomorSyahadah || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.tanggalPengajuan.localeCompare(a.tanggalPengajuan));
  }, [permohonanList, statusFilter, searchQuery]);

  const openCreate = () => {
    setEditing(null);
    setSantriId('');
    setNis('');
    setNamaAlumni('');
    setNamaAlumniArab('');
    setTahunLulus(String(new Date().getFullYear()));
    setKontakPemohon('');
    setJenisSyahadah('Madin');
    setAlasanPermohonan('');
    setStatusPermohonan('Antrean');
    setCatatanAdmin('');
    setNomorSyahadah('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (item: PermohonanSyahadahAlumni) => {
    setEditing(item);
    setSantriId(item.santriId || '');
    setNis(item.nis || '');
    setNamaAlumni(item.namaAlumni);
    setNamaAlumniArab(item.namaAlumniArab || '');
    setTahunLulus(item.tahunLulus || '');
    setKontakPemohon(item.kontakPemohon || '');
    setJenisSyahadah(item.jenisSyahadah);
    setAlasanPermohonan(item.alasanPermohonan || '');
    setStatusPermohonan(item.statusPermohonan);
    setCatatanAdmin(item.catatanAdmin || '');
    setNomorSyahadah(item.nomorSyahadah || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (namaAlumni.trim().length < 2) {
      setFormError('Nama alumni wajib diisi minimal 2 karakter.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const patch: Record<string, unknown> = {
          nis: nis.trim().slice(0, 32),
          namaAlumni: namaAlumni.trim().slice(0, 120),
          namaAlumniArab: namaAlumniArab.trim().slice(0, 180),
          tahunLulus: tahunLulus.trim().slice(0, 12),
          kontakPemohon: kontakPemohon.trim().slice(0, 40),
          jenisSyahadah,
          alasanPermohonan: alasanPermohonan.trim().slice(0, 350),
          updatedAt: serverTimestamp(),
        };
        if (isAdmin) {
          patch.statusPermohonan = statusPermohonan;
          patch.catatanAdmin = catatanAdmin.trim().slice(0, 350);
          patch.nomorSyahadah = nomorSyahadah.trim().slice(0, 60);
          patch.processedBy = currentUserUid;
          patch.processedAt = serverTimestamp();
        }
        await updateDoc(doc(db, 'permohonanSyahadahAlumni', editing.id), patch);
      } else {
        const docId = generateDocId('alm');
        await setDoc(doc(db, 'permohonanSyahadahAlumni', docId), {
          santriId: santriId || '',
          nis: nis.trim().slice(0, 32),
          namaAlumni: namaAlumni.trim().slice(0, 120),
          namaAlumniArab: namaAlumniArab.trim().slice(0, 180),
          tahunLulus: tahunLulus.trim().slice(0, 12),
          kontakPemohon: kontakPemohon.trim().slice(0, 40),
          jenisSyahadah,
          alasanPermohonan: alasanPermohonan.trim().slice(0, 350),
          tanggalPengajuan: getTodayISO(),
          statusPermohonan: 'Antrean',
          pondokId: activePondokId || 'default',
          createdBy: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        editing ? OperationType.UPDATE : OperationType.CREATE,
        'permohonanSyahadahAlumni'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: PermohonanSyahadahAlumni) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'permohonanSyahadahAlumni', item.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `permohonanSyahadahAlumni/${item.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <GraduationCap className="w-6 h-6 text-teal-700 shrink-0" />
            <span>Layanan Alumni (Syahadah)</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Antrean terpisah dari daftar santri aktif untuk pengajuan, verifikasi, dan penerbitan syahadah alumni.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer self-start md:self-auto"
        >
          <Plus className="w-4 h-4" />
          Ajukan Permohonan
        </button>
      </div>

      {/* 4-Status Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(['Antrean', 'Verifikasi', 'Ditolak', 'Terbit'] as StatusPermohonanAlumni[]).map((st) => {
          const meta = STATUS_META[st];
          const Icon = meta.icon;
          const active = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter((prev) => (prev === st ? 'Semua' : st))}
              className={`text-left bg-white border rounded-xl p-4 flex items-start justify-between gap-3 cursor-pointer ${
                active ? 'border-teal-500 ring-2 ring-teal-500/30' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div>
                <p className="text-xs font-semibold text-slate-600">{st}</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {counts[st]}
                </p>
              </div>
              <span className={`p-2 rounded-lg border ${meta.badge}`}>
                <Icon className="w-4 h-4" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Search */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama alumni, NIS, tahun lulus, atau nomor syahadah..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
        </div>
        {statusFilter !== 'Semua' && (
          <button
            type="button"
            onClick={() => setStatusFilter('Semua')}
            className="px-3 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg cursor-pointer"
          >
            Tampilkan Semua Status
          </button>
        )}
      </div>

      {/* List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredList.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada permohonan syahadah alumni pada filter ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Alumni &amp; Tahun Lulus</th>
                  <th className="py-2.5 px-4">Jenis &amp; Pengajuan</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredList.map((item) => {
                  const meta = STATUS_META[item.statusPermohonan];
                  const canEdit =
                    isAdmin ||
                    (item.statusPermohonan === 'Antrean' && item.createdBy === currentUserUid);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900">{item.namaAlumni}</div>
                        <div className="text-xs text-slate-500">
                          {item.nis ? `${item.nis} · ` : ''}
                          {item.tahunLulus ? `Lulus ${item.tahunLulus}` : 'Tahun lulus belum diisi'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-semibold text-slate-800">{item.jenisSyahadah}</div>
                        <div className="text-slate-500">
                          {formatTanggalIndonesia(item.tanggalPengajuan)}
                          {item.nomorSyahadah ? ` · No. ${item.nomorSyahadah}` : ''}
                        </div>
                        {item.catatanAdmin && (
                          <div className="text-slate-600 mt-0.5 italic">Catatan: {item.catatanAdmin}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${meta.badge}`}>
                          {item.statusPermohonan}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isAdmin && item.statusPermohonan !== 'Ditolak' && (
                            <button
                              type="button"
                              onClick={() =>
                                onIssueSyahadahForAlumni({
                                  permohonanId: item.id,
                                  santriId: item.santriId || undefined,
                                  namaAlumni: item.namaAlumni,
                                  namaAlumniArab: item.namaAlumniArab,
                                  jenisSyahadah: item.jenisSyahadah,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                            >
                              <Award className="w-3.5 h-3.5" />
                              Terbitkan
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className="p-1.5 text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                              aria-label="Edit permohonan"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              className="p-1.5 text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg cursor-pointer"
                              aria-label="Hapus permohonan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Proses Permohonan Alumni' : 'Pengajuan Syahadah Alumni'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                  {formError}
                </div>
              )}

              {!editing && alumniSantri.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih dari Arsip Santri Alumni (opsional)
                  </label>
                  <select
                    value={santriId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSantriId(id);
                      const s = alumniSantri.find((x) => x.id === id);
                      if (s) {
                        setNamaAlumni(s.namaLengkap);
                        setNamaAlumniArab(s.namaArab || '');
                        setNis(s.nis || '');
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">-- Input manual --</option>
                    {alumniSantri.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.namaLengkap} ({s.nis})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Alumni</label>
                  <input
                    type="text"
                    required
                    value={namaAlumni}
                    onChange={(e) => setNamaAlumni(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Arab (opsional)</label>
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={namaAlumniArab}
                    onChange={(e) => setNamaAlumniArab(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-arabic border border-slate-200 rounded-lg text-right"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NIS (opsional)</label>
                  <input
                    type="text"
                    value={nis}
                    onChange={(e) => setNis(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tahun Lulus</label>
                  <input
                    type="text"
                    maxLength={12}
                    value={tahunLulus}
                    onChange={(e) => setTahunLulus(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jenis Syahadah</label>
                  <select
                    value={jenisSyahadah}
                    onChange={(e) => setJenisSyahadah(e.target.value as JenisSyahadah)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {JENIS_OPTIONS.map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kontak Pemohon (opsional)</label>
                <input
                  type="text"
                  maxLength={40}
                  value={kontakPemohon}
                  onChange={(e) => setKontakPemohon(e.target.value)}
                  placeholder="No. WA / telepon"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alasan / Keperluan</label>
                <textarea
                  rows={2}
                  maxLength={350}
                  value={alasanPermohonan}
                  onChange={(e) => setAlasanPermohonan(e.target.value)}
                  placeholder="Misal: Penggantian syahadah hilang / legalisir studi lanjut..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {editing && isAdmin && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Status Permohonan</label>
                      <select
                        value={statusPermohonan}
                        onChange={(e) => setStatusPermohonan(e.target.value as StatusPermohonanAlumni)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="Antrean">Antrean</option>
                        <option value="Verifikasi">Verifikasi</option>
                        <option value="Ditolak">Ditolak</option>
                        <option value="Terbit">Terbit</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Nomor Syahadah (opsional)</label>
                      <input
                        type="text"
                        value={nomorSyahadah}
                        onChange={(e) => setNomorSyahadah(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Catatan Admin</label>
                    <input
                      type="text"
                      maxLength={350}
                      value={catatanAdmin}
                      onChange={(e) => setCatatanAdmin(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Kirim Permohonan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
