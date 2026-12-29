# Panduan Backfill `pondokId` & Pengetatan Aturan Multi-Tenant

Dokumen ini berisi langkah aman untuk mengisi field `pondokId` pada dokumen lama sebelum mengganti `firestore.rules` dengan draft multi-tenant ketat (`docs/firestore.rules.strict-multitenant.draft`).

## Prasyarat
- Export / backup Firestore terlebih dahulu (`gcloud firestore export gs://<bucket-backup>/<folder>`).
- Siapkan kredensial Firebase Admin lokal melalui environment variable `GOOGLE_APPLICATION_CREDENTIALS` atau `gcloud auth application-default login` (jangan pernah commit file JSON service account ke repo).
- Pastikan paket `firebase-admin` tersedia pada lingkungan eksekusi script (misal folder utilitas terpisah atau `npm i -D firebase-admin`).

## Langkah Eksekusi
1. **Dry-Run (Wajib pertama kali — tidak menulis apa pun)**
   ```bash
   FIREBASE_PROJECT_ID=proud-era-qbpf3 node scripts/backfill-pondok-id.mjs
   ```
   Periksa kolom `missing pondokId` pada setiap koleksi.

2. **Apply (Setelah backup & jumlah dry-run sesuai)**
   ```bash
   FIREBASE_PROJECT_ID=proud-era-qbpf3 node scripts/backfill-pondok-id.mjs --apply
   ```
   Script bersifat idempoten: hanya mengisi dokumen yang belum memiliki `pondokId` atau bernilai string kosong. Dokumen yang sudah punya `pondokId` tidak diubah.

3. **Verifikasi Ulang (Harus `missing=0` di semua koleksi)**
   ```bash
   FIREBASE_PROJECT_ID=proud-era-qbpf3 node scripts/backfill-pondok-id.mjs
   ```

4. **Pastikan Query Frontend Menyertakan Filter Tenant**
   Sebelum mengaktifkan strict rules, pastikan semua query `list` non-superadmin pada koleksi `santri`, `laporanAkademik`, `dirosah`, `kalamHikmah`, `profilTtd`, `taftisanKitab`, `nilaiAkhlakMingguan`, `setoranMukhafadhoh`, `syahadah`, `permohonanSyahadahAlumni`, `templateSoal`, dan `bankSoal` selalu menggunakan `where('pondokId', '==', activePondokId)`.

5. **Pengetatan `firestore.rules`**
   - Tinjau perbandingan `firestore.rules` vs `docs/firestore.rules.strict-multitenant.draft`.
   - Salin isi draft ke `firestore.rules` HANYA setelah langkah 3 dan 4 selesai.
   - Jalankan validasi & deploy:
     ```bash
     npx eslint firestore.rules
     ```
     Lalu deploy rules ke proyek `proud-era-qbpf3`.

## Catatan Isolasi
- Aturan isolasi **`/pengajar`** dan **`/penggajianPengajar`** TIDAK diubah pada draft rules (tetap terbatas pada `muassis` / `bendahara`).
- Validasi **`hasValidTaftisan()`** tetap hanya aktif saat `isUjianSemester == true` dan tidak memblokir verifikasi/lock Wali Kelas maupun Admin.
