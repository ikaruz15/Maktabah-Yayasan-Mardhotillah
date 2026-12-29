/**
 * Idempotent multi-tenant backfill script for Firestore (`pondokId = 'default'`).
 *
 * SAFETY:
 * - Runs in DRY-RUN mode by default (makes NO writes).
 * - Requires explicit `--apply` flag to commit batch writes.
 * - Does NOT contain hardcoded credentials. Uses Application Default Credentials
 *   (GOOGLE_APPLICATION_CREDENTIALS or `gcloud auth application-default login`).
 *
 * USAGE:
 *   node scripts/backfill-pondok-id.mjs              # dry-run
 *   node scripts/backfill-pondok-id.mjs --apply      # commit updates
 *   node scripts/backfill-pondok-id.mjs --pondok=ppm-al-hikmah --apply
 */

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const applyMode = args.includes('--apply');
const pondokArg = args.find((a) => a.startsWith('--pondok='));
const TARGET_PONDOK_ID = pondokArg ? pondokArg.split('=')[1].trim() : 'default';

if (!/^[a-zA-Z0-9_-]{1,60}$/.test(TARGET_PONDOK_ID)) {
  console.error(`Invalid pondokId: "${TARGET_PONDOK_ID}". Allowed: [a-zA-Z0-9_-], max 60 chars.`);
  process.exit(1);
}

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || 'proud-era-qbpf3';
const COLLECTIONS = [
  'admins',
  'santri',
  'direktoriPengajar',
  'pengajar',
  'absensiSantri',
  'laporanAkademik',
  'penggajianPengajar',
  'dirosah',
  'pengaturan',
  'kalamHikmah',
  'profilTtd',
  'taftisanKitab',
  'nilaiAkhlakMingguan',
  'setoranMukhafadhoh',
  'syahadah',
  'permohonanSyahadahAlumni',
  'templateSoal',
  'bankSoal',
];

const BATCH_LIMIT = 400;

async function main() {
  console.log('='.repeat(64));
  console.log(`Multi-Tenant Backfill pondokId -> "${TARGET_PONDOK_ID}"`);
  console.log(`Project: ${PROJECT_ID}`);
  console.log(`Mode: ${applyMode ? 'APPLY (WRITING TO FIRESTORE)' : 'DRY-RUN (READ ONLY)'}`);
  console.log('='.repeat(64));

  initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  });

  const db = getFirestore();
  let totalScanned = 0;
  let totalMissing = 0;
  let totalUpdated = 0;

  for (const colName of COLLECTIONS) {
    const snap = await db.collection(colName).get();
    const pendingDocs = [];

    for (const docSnap of snap.docs) {
      totalScanned += 1;
      const data = docSnap.data() || {};
      const existingPondok = typeof data.pondokId === 'string' ? data.pondokId.trim() : '';
      if (!existingPondok) {
        pendingDocs.push(docSnap.ref);
      }
    }

    totalMissing += pendingDocs.length;
    console.log(
      `[${colName.padEnd(20)}] scanned=${String(snap.size).padStart(5)} | missing pondokId=${String(pendingDocs.length).padStart(5)}`
    );

    if (applyMode && pendingDocs.length > 0) {
      for (let i = 0; i < pendingDocs.length; i += BATCH_LIMIT) {
        const chunk = pendingDocs.slice(i, i + BATCH_LIMIT);
        const batch = db.batch();
        for (const ref of chunk) {
          batch.update(ref, { pondokId: TARGET_PONDOK_ID });
        }
        await batch.commit();
        totalUpdated += chunk.length;
      }
    }
  }

  console.log('-'.repeat(64));
  console.log(`TOTAL scanned=${totalScanned} | missing=${totalMissing} | updated=${totalUpdated}`);
  if (!applyMode && totalMissing > 0) {
    console.log('\nDry-run selesai. Jalankan ulang dengan flag --apply untuk menulis perubahan.');
  } else if (applyMode) {
    console.log('\nBackfill selesai. Verifikasi dengan menjalankan ulang dry-run (missing harus 0).');
  } else {
    console.log('\nSemua dokumen sudah memiliki pondokId. Siap beralih ke strict rules draft.');
  }
}

main().catch((err) => {
  console.error('Backfill gagal:', err);
  process.exit(1);
});
